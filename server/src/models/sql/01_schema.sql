CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. ENUM Types
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('student', 'instructor', 'admin');

EXCEPTION WHEN duplicate_object THEN NULL;

END $$;

DO $$ BEGIN
  CREATE TYPE account_status AS ENUM ('pending', 'active', 'deactivated');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE course_status AS ENUM ('active', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE submission_status AS ENUM ('submitted', 'graded');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Users & Auth
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role user_role NOT NULL,
    status account_status NOT NULL DEFAULT 'pending',
    avatar_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash TEXT UNIQUE NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ
);

-- 3. Courses, Enrollments & Lessons
CREATE TABLE IF NOT EXISTS courses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    code VARCHAR(20) UNIQUE NOT NULL CHECK (code ~ '^[A-Z0-9]+$'),
    title VARCHAR(200) NOT NULL,
    description TEXT,
    category VARCHAR(100) NOT NULL,
    instructor_id UUID REFERENCES users (id) ON DELETE SET NULL,
    capacity INT NOT NULL CHECK (capacity > 0),
    start_date DATE NOT NULL,
    end_date DATE NOT NULL CHECK (end_date > start_date),
    status course_status NOT NULL DEFAULT 'active',
    cover_theme VARCHAR(50),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS enrollments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    student_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    course_id UUID NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
    enrolled_by UUID REFERENCES users (id) ON DELETE SET NULL,
    last_opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (student_id, course_id)
);

CREATE TABLE IF NOT EXISTS lessons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    course_id UUID NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    content TEXT,
    material_url TEXT,
    file_type VARCHAR(10) CHECK (
        file_type IN ('PDF', 'DOCX', 'PPTX', 'ZIP')
    ),
    file_size_bytes INT CHECK (
        file_size_bytes > 0
        AND file_size_bytes <= 26214400
    ),
    duration_minutes INT NOT NULL DEFAULT 0 CHECK (duration_minutes >= 0),
    order_index INT NOT NULL
);

CREATE TABLE IF NOT EXISTS lesson_progress (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    student_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    lesson_id UUID NOT NULL REFERENCES lessons (id) ON DELETE CASCADE,
    completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (student_id, lesson_id)
);

-- 4. Assignments & Submissions
CREATE TABLE IF NOT EXISTS assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    course_id UUID NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    description TEXT,
    due_date TIMESTAMPTZ NOT NULL,
    max_score NUMERIC(6, 2) NOT NULL DEFAULT 100 CHECK (max_score > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assignment_submissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    assignment_id UUID NOT NULL REFERENCES assignments (id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    file_url TEXT NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    file_type VARCHAR(10) NOT NULL CHECK (
        file_type IN ('PDF', 'DOCX', 'PPTX', 'ZIP')
    ),
    file_size_bytes INT NOT NULL CHECK (
        file_size_bytes > 0
        AND file_size_bytes <= 26214400
    ),
    status submission_status NOT NULL DEFAULT 'submitted',
    score NUMERIC(6, 2) CHECK (score >= 0),
    feedback TEXT,
    graded_by UUID REFERENCES users (id) ON DELETE SET NULL,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    graded_at TIMESTAMPTZ,
    UNIQUE (assignment_id, student_id)
);

-- 5. Quizzes & Attempts
CREATE TABLE IF NOT EXISTS quizzes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    course_id UUID NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    due_date TIMESTAMPTZ NOT NULL,
    time_limit_minutes INT NOT NULL CHECK (time_limit_minutes > 0),
    max_score NUMERIC(6, 2) NOT NULL DEFAULT 100 CHECK (max_score > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS quiz_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    quiz_id UUID NOT NULL REFERENCES quizzes (id) ON DELETE CASCADE,
    question_text TEXT NOT NULL,
    options JSONB NOT NULL,
    correct_option_index INT NOT NULL CHECK (correct_option_index >= 0),
    points NUMERIC(6, 2) NOT NULL DEFAULT 1,
    order_index INT NOT NULL
);

CREATE TABLE IF NOT EXISTS quiz_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    quiz_id UUID NOT NULL REFERENCES quizzes (id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    answers JSONB NOT NULL,
    score NUMERIC(6, 2) NOT NULL DEFAULT 0,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (quiz_id, student_id)
);

-- 6. Performance Indexes for Dashboards & Queues
CREATE INDEX IF NOT EXISTS idx_users_status_role ON users (status, role);

CREATE INDEX IF NOT EXISTS idx_courses_instructor ON courses (instructor_id);

CREATE INDEX IF NOT EXISTS idx_enrollments_student ON enrollments (student_id);

CREATE INDEX IF NOT EXISTS idx_enrollments_course ON enrollments (course_id);

CREATE INDEX IF NOT EXISTS idx_lessons_course ON lessons (course_id, order_index);

CREATE INDEX IF NOT EXISTS idx_submissions_queue ON assignment_submissions (assignment_id, status);