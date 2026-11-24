-- 02 · LMS extensions
-- Additive, idempotent changes on top of 01_schema.sql so the schema covers every
-- screen in the Figma "Dev spec" cards (modules, drafts, rubrics, multi-attempt quizzes,
-- multi-file submissions, notifications, audit log, activity tracking).
-- Safe to run repeatedly.

-- Views are recreated at the end; drop them first so column changes never conflict.
DROP VIEW IF EXISTS assessment_results_v;
DROP VIEW IF EXISTS assessments_v;

-- 1. Enum values -------------------------------------------------------------
-- NOTE: new enum values cannot be *used* in the same transaction they are added in,
-- so nothing below references 'rejected' or 'draft' as a literal.
ALTER TYPE account_status ADD VALUE IF NOT EXISTS 'rejected';
-- course_status: 'draft' (instructor still building) · 'active' (= Published) · 'archived'
ALTER TYPE course_status ADD VALUE IF NOT EXISTS 'draft';

-- 2. Users -------------------------------------------------------------------
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS department VARCHAR(120),
    ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
    ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS failed_login_count INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ;

-- 3. Courses -----------------------------------------------------------------
-- Instructors create a course with only a title (I2), so the remaining details
-- become optional until publish time.
ALTER TABLE courses
    ALTER COLUMN code DROP NOT NULL,
    ALTER COLUMN category DROP NOT NULL,
    ALTER COLUMN start_date DROP NOT NULL,
    ALTER COLUMN end_date DROP NOT NULL,
    ALTER COLUMN capacity SET DEFAULT 30;

ALTER TABLE courses
    ADD COLUMN IF NOT EXISTS syllabus TEXT,
    ADD COLUMN IF NOT EXISTS schedule TEXT,
    ADD COLUMN IF NOT EXISTS cover_url TEXT,
    ADD COLUMN IF NOT EXISTS late_penalty_pct NUMERIC(5, 2) NOT NULL DEFAULT 10,
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 4. Modules -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS modules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    course_id UUID NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    order_index INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_modules_course ON modules (course_id, order_index);

-- 5. Lessons = course materials (video · reading · file · link) --------------
ALTER TABLE lessons
    ADD COLUMN IF NOT EXISTS module_id UUID REFERENCES modules (id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS type VARCHAR(10) NOT NULL DEFAULT 'file',
    ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$ BEGIN
  ALTER TABLE lessons ADD CONSTRAINT lessons_type_check
    CHECK (type IN ('video', 'reading', 'file', 'link'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_lessons_module ON lessons (module_id, order_index);

-- Backfill: put legacy lessons that have no module into a "Module 1" per course.
INSERT INTO modules (course_id, title, order_index)
SELECT DISTINCT l.course_id, 'Module 1', 1
FROM lessons l
WHERE l.module_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM modules m WHERE m.course_id = l.course_id);

UPDATE lessons l
SET module_id = (
    SELECT m.id FROM modules m
    WHERE m.course_id = l.course_id
    ORDER BY m.order_index, m.created_at
    LIMIT 1
)
WHERE l.module_id IS NULL;

-- Video resume position + "last opened" per student/material
CREATE TABLE IF NOT EXISTS material_activity (
    student_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    lesson_id UUID NOT NULL REFERENCES lessons (id) ON DELETE CASCADE,
    position_seconds INT NOT NULL DEFAULT 0 CHECK (position_seconds >= 0),
    opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (student_id, lesson_id)
);

-- Learning activity log (weekly activity charts, "inactive for N days", at-risk)
CREATE TABLE IF NOT EXISTS activity_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    course_id UUID REFERENCES courses (id) ON DELETE CASCADE,
    type VARCHAR(40) NOT NULL,
    minutes INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_activity_user_time ON activity_events (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_course_time ON activity_events (course_id, created_at);

-- 6. Assignments -------------------------------------------------------------
ALTER TABLE assignments
    ADD COLUMN IF NOT EXISTS module_id UUID REFERENCES modules (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS available_from TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS allowed_file_types TEXT[] NOT NULL DEFAULT ARRAY['PDF', 'DOCX', 'PPTX', 'ZIP'],
    ADD COLUMN IF NOT EXISTS max_file_size_mb INT NOT NULL DEFAULT 25,
    ADD COLUMN IF NOT EXISTS max_attempts INT NOT NULL DEFAULT 2,
    ADD COLUMN IF NOT EXISTS rubric JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS weight NUMERIC(6, 2) NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS order_index INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 7. Quizzes -----------------------------------------------------------------
ALTER TABLE quizzes
    ADD COLUMN IF NOT EXISTS module_id UUID REFERENCES modules (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS available_from TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS max_attempts INT NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS weight NUMERIC(6, 2) NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS order_index INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Questions: multiple choice · true/false · short answer (manually graded)
ALTER TABLE quiz_questions
    ADD COLUMN IF NOT EXISTS type VARCHAR(20) NOT NULL DEFAULT 'mcq',
    ALTER COLUMN correct_option_index DROP NOT NULL;

DO $$ BEGIN
  ALTER TABLE quiz_questions ADD CONSTRAINT quiz_questions_type_check
    CHECK (type IN ('mcq', 'true_false', 'short_answer'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Attempts: allow up to max_attempts per student and in-progress (timed) attempts
ALTER TABLE quiz_attempts DROP CONSTRAINT IF EXISTS quiz_attempts_quiz_id_student_id_key;

ALTER TABLE quiz_attempts
    ADD COLUMN IF NOT EXISTS attempt_number INT NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'graded',
    ADD COLUMN IF NOT EXISTS flagged JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS question_scores JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS feedback TEXT,
    ADD COLUMN IF NOT EXISTS graded_by UUID REFERENCES users (id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS graded_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS is_released BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE quiz_attempts
    ALTER COLUMN answers SET DEFAULT '{}'::jsonb,
    ALTER COLUMN submitted_at DROP NOT NULL,
    ALTER COLUMN submitted_at DROP DEFAULT;

DO $$ BEGIN
  ALTER TABLE quiz_attempts ADD CONSTRAINT quiz_attempts_status_check
    CHECK (status IN ('in_progress', 'submitted', 'graded'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_attempt_number ON quiz_attempts (quiz_id, student_id, attempt_number);

-- 8. Assignment submissions --------------------------------------------------
ALTER TABLE assignment_submissions
    ADD COLUMN IF NOT EXISTS comment TEXT,
    ADD COLUMN IF NOT EXISTS attempt_count INT NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS is_late BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS confirm_own_work BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS rubric_scores JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS score_override_reason TEXT,
    ADD COLUMN IF NOT EXISTS grade_attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS is_released BOOLEAN NOT NULL DEFAULT TRUE;

-- Deleting a user anonymizes their work instead of deleting it (AD3),
-- so course statistics stay correct.
ALTER TABLE assignment_submissions ALTER COLUMN student_id DROP NOT NULL;
ALTER TABLE assignment_submissions DROP CONSTRAINT IF EXISTS assignment_submissions_student_id_fkey;
ALTER TABLE assignment_submissions ADD CONSTRAINT assignment_submissions_student_id_fkey
    FOREIGN KEY (student_id) REFERENCES users (id) ON DELETE SET NULL;

ALTER TABLE quiz_attempts ALTER COLUMN student_id DROP NOT NULL;
ALTER TABLE quiz_attempts DROP CONSTRAINT IF EXISTS quiz_attempts_student_id_fkey;
ALTER TABLE quiz_attempts ADD CONSTRAINT quiz_attempts_student_id_fkey
    FOREIGN KEY (student_id) REFERENCES users (id) ON DELETE SET NULL;

-- 9. Uploads (POST /api/uploads) and the files attached to a submission ------
CREATE TABLE IF NOT EXISTS uploads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    owner_id UUID REFERENCES users (id) ON DELETE SET NULL,
    file_name VARCHAR(255) NOT NULL,
    file_type VARCHAR(10) NOT NULL,
    mime_type VARCHAR(150),
    file_size_bytes INT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 26214400),
    storage_name TEXT NOT NULL,
    url TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS submission_files (
    submission_id UUID NOT NULL REFERENCES assignment_submissions (id) ON DELETE CASCADE,
    upload_id UUID NOT NULL REFERENCES uploads (id) ON DELETE CASCADE,
    PRIMARY KEY (submission_id, upload_id)
);

-- 10. Notifications & audit log ---------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    type VARCHAR(50) NOT NULL,
    title VARCHAR(255) NOT NULL,
    body TEXT,
    link TEXT,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    actor_id UUID REFERENCES users (id) ON DELETE SET NULL,
    actor_name VARCHAR(120),
    action VARCHAR(60) NOT NULL,
    target_type VARCHAR(40),
    target_id UUID,
    target_label VARCHAR(255),
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_log (created_at DESC);

-- 11. Unified views ----------------------------------------------------------
-- "Assessment" in the design = assignment OR quiz. Both keep their own tables
-- (UUIDs never collide), this view lets list screens query them together.
DROP VIEW IF EXISTS assessment_results_v;
DROP VIEW IF EXISTS assessments_v;

CREATE VIEW assessments_v AS
SELECT
    a.id, 'assignment'::TEXT AS type, a.course_id, a.module_id, a.title, a.description,
    a.available_from, a.due_date, a.max_score, a.is_published, a.max_attempts, a.weight,
    NULL::INT AS time_limit_minutes, a.order_index, a.created_at
FROM assignments a
UNION ALL
SELECT
    q.id, 'quiz'::TEXT, q.course_id, q.module_id, q.title, q.description,
    q.available_from, q.due_date, q.max_score, q.is_published, q.max_attempts, q.weight,
    q.time_limit_minutes, q.order_index, q.created_at
FROM quizzes q;

-- One row per (assessment, student): the assignment submission, or the best
-- finished quiz attempt.
CREATE VIEW assessment_results_v AS
SELECT
    s.assignment_id AS assessment_id, 'assignment'::TEXT AS type, s.student_id, s.id AS result_id,
    s.status::TEXT AS status, s.score, s.is_released, s.submitted_at, s.graded_at, s.is_late, s.feedback
FROM assignment_submissions s
UNION ALL
SELECT * FROM (
    SELECT DISTINCT ON (qa.quiz_id, qa.student_id)
        qa.quiz_id, 'quiz'::TEXT, qa.student_id, qa.id,
        qa.status, qa.score, qa.is_released, qa.submitted_at, qa.graded_at,
        (qa.submitted_at > q.due_date) AS is_late, qa.feedback
    FROM quiz_attempts qa
    JOIN quizzes q ON q.id = qa.quiz_id
    WHERE qa.status <> 'in_progress'
    ORDER BY qa.quiz_id, qa.student_id, (qa.status = 'graded') DESC, qa.score DESC, qa.submitted_at DESC
) best_attempts;
