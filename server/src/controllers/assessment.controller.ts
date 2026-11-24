// S6, S7 (student) and I4 (instructor) · Assessments = assignments + quizzes
import { PoolClient } from 'pg';
import { Request, Response } from 'express';
import { getClient, query } from '../config/db';
import {
    AssessmentRow,
    assertAssessmentManage,
    assertAssessmentRead,
    assertCourseManage,
    countAssessmentSubmissions,
    getModuleCourseId,
} from '../services/access.service';
import { audit, logActivity, notify } from '../services/events.service';
import {
    DomainError,
    badRequest,
    conflict,
    forbidden,
    notFound,
    oneOf,
    optionalDate,
    optionalNumber,
    requireString,
    str,
    uuidArray,
} from '../utils/http';

const FILE_TYPES = ['PDF', 'DOCX', 'PPTX', 'ZIP'];
const QUESTION_TYPES = ['mcq', 'true_false', 'short_answer'] as const;
type QuestionType = (typeof QUESTION_TYPES)[number];
const ANSWER_GRACE_MS = 30_000; // network grace after the timer hits 0

// ─── Shared detail loaders ──────────────────────────────────────────────────

async function assignmentExtras(id: string) {
    const r = await query(
        `SELECT a.allowed_file_types AS "allowedFileTypes", a.max_file_size_mb AS "maxFileSizeMb",
            a.rubric, a.attachments, c.late_penalty_pct::FLOAT AS "latePenaltyPct"
     FROM assignments a JOIN courses c ON c.id = a.course_id WHERE a.id = $1`,
        [id]
    );
    return r.rows[0];
}

interface QuestionRow {
    id: string;
    type: QuestionType;
    questionText: string;
    options: string[];
    correctOptionIndex: number | null;
    points: number;
    orderIndex: number;
}

async function quizQuestions(quizId: string, withAnswers: boolean): Promise<QuestionRow[]> {
    const r = await query<QuestionRow>(
        `SELECT id, type, question_text AS "questionText", options,
            ${withAnswers ? 'correct_option_index' : 'NULL::INT'} AS "correctOptionIndex",
            points::FLOAT AS points, order_index AS "orderIndex"
     FROM quiz_questions WHERE quiz_id = $1 ORDER BY order_index, id`,
        [quizId]
    );
    if (!withAnswers) r.rows.forEach((q) => delete (q as Partial<QuestionRow>).correctOptionIndex);
    return r.rows;
}

async function courseCode(courseId: string) {
    const r = await query<{ code: string | null; title: string }>(`SELECT code, title FROM courses WHERE id = $1`, [courseId]);
    return r.rows[0];
}

function isOpenForWork(a: AssessmentRow) {
    const now = Date.now();
    return !a.availableFrom || new Date(a.availableFrom).getTime() <= now;
}

// ─── GET /api/assessments/:id ───────────────────────────────────────────────

export async function getAssessment(req: Request, res: Response) {
    const user = req.user!;
    const { assessment: a } = await assertAssessmentRead(user, req.params.id);
    const c = await courseCode(a.courseId);
    const manage = user.role !== 'student';
    const base = { ...a, courseCode: c.code, courseTitle: c.title, isAvailable: isOpenForWork(a) };

    if (a.type === 'assignment') {
        const extras = await assignmentExtras(a.id);
        let studentState = {};
        if (!manage) {
            const s = await query<{ attemptCount: number; status: string }>(
                `SELECT attempt_count AS "attemptCount", status FROM assignment_submissions WHERE assignment_id = $1 AND student_id = $2`,
                [a.id, user.id]
            );
            const used = s.rows[0]?.attemptCount ?? 0;
            studentState = {
                attemptsUsed: used,
                attemptsLeft: Math.max(0, a.maxAttempts - used),
                willBeLate: Date.now() > new Date(a.dueDate).getTime(),
            };
        }
        const submissionCount = manage ? await countAssessmentSubmissions(a) : undefined;
        res.json({ ...base, ...extras, ...studentState, submissionCount });
        return;
    }

    const questions = await quizQuestions(a.id, manage);
    if (manage) {
        res.json({ ...base, questions, questionCount: questions.length, submissionCount: await countAssessmentSubmissions(a) });
        return;
    }
    const attempts = await query<{ status: string; id: string }>(
        `SELECT id, status FROM quiz_attempts WHERE quiz_id = $1 AND student_id = $2`,
        [a.id, user.id]
    );
    const inProgress = attempts.rows.find((x) => x.status === 'in_progress');
    const finished = attempts.rows.filter((x) => x.status !== 'in_progress').length;
    res.json({
        ...base,
        questionCount: questions.length,
        totalPoints: questions.reduce((s, q) => s + q.points, 0),
        attemptsUsed: finished,
        attemptsLeft: Math.max(0, a.maxAttempts - finished - (inProgress ? 1 : 0)),
        inProgressAttemptId: inProgress?.id ?? null,
        isClosed: Date.now() > new Date(a.dueDate).getTime(),
    });
}

// ─── I4 · Create / edit assessment ─────────────────────────────────────────

interface AssessmentInput {
    title?: string;
    description?: string | null;
    module_id?: string | null;
    available_from?: string | null;
    due_date?: string;
    weight?: number;
    max_attempts?: number;
    time_limit_minutes?: number;
    allowed_file_types?: string[];
    max_file_size_mb?: number;
    rubric?: string;
    attachments?: string;
    max_score?: number;
    order_index?: number;
}

async function parseAssessmentInput(
    body: Record<string, unknown>,
    type: 'assignment' | 'quiz',
    courseId: string,
    current?: AssessmentRow
): Promise<AssessmentInput> {
    const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
    const out: AssessmentInput = {};
    if (!current || has('title')) out.title = requireString(body.title, 'Title', { max: 200 });
    if (has('description')) out.description = str(body.description) ?? null;
    if (has('moduleId')) {
        const m = str(body.moduleId) ?? null;
        if (m && (await getModuleCourseId(m)) !== courseId) throw badRequest('Module must belong to this course');
        out.module_id = m;
    }
    if (has('availableFrom')) out.available_from = optionalDate(body.availableFrom, 'Available from') ?? null;
    if (has('dueDate')) {
        const d = optionalDate(body.dueDate, 'Due date');
        if (!d) throw badRequest('Due date is required');
        out.due_date = d;
    }
    const availableFrom = out.available_from !== undefined ? out.available_from : current?.availableFrom ?? null;
    const dueDate = out.due_date ?? current?.dueDate;
    if (availableFrom && dueDate && new Date(dueDate) <= new Date(availableFrom)) {
        throw badRequest('Due date must be after Available from', 'INVALID_DATES');
    }
    if (has('weight')) out.weight = optionalNumber(body.weight, 'Weight', { min: 0, max: 1000 });
    if (has('maxAttempts')) out.max_attempts = optionalNumber(body.maxAttempts, 'Attempts', { min: 1, max: 5, integer: true });
    if (has('orderIndex')) out.order_index = optionalNumber(body.orderIndex, 'orderIndex', { integer: true });
    if (has('attachments')) {
        if (!Array.isArray(body.attachments)) throw badRequest('attachments must be an array');
        out.attachments = JSON.stringify(body.attachments);
    }

    if (type === 'quiz') {
        if (has('timeLimitMinutes')) {
            out.time_limit_minutes = optionalNumber(body.timeLimitMinutes, 'Time limit', { min: 1, max: 300, integer: true });
        }
    } else {
        if (has('allowedFileTypes')) {
            const types = Array.isArray(body.allowedFileTypes) ? body.allowedFileTypes.map((t) => String(t).toUpperCase()) : null;
            if (!types || types.length === 0 || !types.every((t) => FILE_TYPES.includes(t))) {
                throw badRequest(`Allowed file types must be some of ${FILE_TYPES.join(', ')}`);
            }
            out.allowed_file_types = Array.from(new Set(types));
        }
        if (has('maxFileSizeMb')) out.max_file_size_mb = optionalNumber(body.maxFileSizeMb, 'Max file size', { min: 1, max: 25, integer: true });
        if (has('rubric')) {
            if (!Array.isArray(body.rubric)) throw badRequest('rubric must be an array of { criterion, points }');
            const rubric = body.rubric.map((r: Record<string, unknown>, i: number) => {
                const criterion = requireString(r?.criterion, `Rubric criterion ${i + 1}`, { max: 200 });
                const points = optionalNumber(r?.points, `Rubric points ${i + 1}`, { min: 0.5 });
                if (points === undefined) throw badRequest(`Rubric points ${i + 1} is required`);
                return { id: str(r?.id) ?? `c${i + 1}`, criterion, points, description: str(r?.description) ?? null };
            });
            out.rubric = JSON.stringify(rubric);
            if (rubric.length > 0) out.max_score = rubric.reduce((s, r) => s + r.points, 0);
        }
        if (has('maxScore') && out.max_score === undefined) {
            out.max_score = optionalNumber(body.maxScore, 'Max score', { min: 0.5 });
        }
    }
    return out;
}

async function writeAssessment(type: 'assignment' | 'quiz', id: string, input: AssessmentInput) {
    const entries = Object.entries(input).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return;
    const table = type === 'assignment' ? 'assignments' : 'quizzes';
    const cast = (k: string) => (k === 'rubric' || k === 'attachments' ? '::jsonb' : k === 'allowed_file_types' ? '::text[]' : '');
    const sets = entries.map(([k], i) => `${k} = $${i + 2}${cast(k)}`);
    await query(`UPDATE ${table} SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, [id, ...entries.map(([, v]) => v)]);
}

/** POST /api/courses/:id/assessments { type, title, ... } → draft (unpublished) */
export async function createAssessment(req: Request, res: Response) {
    const course = await assertCourseManage(req.user!, req.params.id);
    const type = oneOf(req.body.type, ['assignment', 'quiz'] as const, 'type');
    if (!type) throw badRequest('type is required (assignment or quiz)');
    const input = await parseAssessmentInput(req.body, type, course.id);
    const due = input.due_date ?? new Date(Date.now() + 7 * 86400000).toISOString();

    const table = type === 'assignment' ? 'assignments' : 'quizzes';
    const created = await query<{ id: string }>(
        type === 'assignment'
            ? `INSERT INTO assignments (course_id, title, due_date, is_published) VALUES ($1, $2, $3, FALSE) RETURNING id`
            : `INSERT INTO quizzes (course_id, title, due_date, time_limit_minutes, max_score, is_published)
         VALUES ($1, $2, $3, 30, 1, FALSE) RETURNING id`,
        [course.id, input.title, due]
    );
    const id = created.rows[0].id;
    delete input.due_date;
    await writeAssessment(type, id, input);
    await query(
        `UPDATE ${table} SET order_index = (SELECT COALESCE(MAX(order_index), 0) + 1 FROM assessments_v WHERE course_id = $2) WHERE id = $1 AND $3`,
        [id, course.id, input.order_index === undefined]
    );
    req.params.id = id;
    res.status(201);
    await getAssessment(req, res);
}

/** PUT /api/assessments/:id — autosave on every change */
export async function updateAssessment(req: Request, res: Response) {
    const { assessment: a } = await assertAssessmentManage(req.user!, req.params.id);
    if (req.body.type && req.body.type !== a.type) throw badRequest("An assessment's type can't be changed");
    const input = await parseAssessmentInput(req.body, a.type, a.courseId, a);
    await writeAssessment(a.type, a.id, input);
    await getAssessment(req, res);
}

/** DELETE /api/assessments/:id — blocked when it already has submissions */
export async function deleteAssessment(req: Request, res: Response) {
    const { assessment: a } = await assertAssessmentManage(req.user!, req.params.id);
    if ((await countAssessmentSubmissions(a)) > 0) {
        throw conflict('This assessment has submissions and cannot be deleted', 'ASSESSMENT_HAS_SUBMISSIONS');
    }
    await query(`DELETE FROM ${a.type === 'assignment' ? 'assignments' : 'quizzes'} WHERE id = $1`, [a.id]);
    res.status(204).end();
}

/** POST /api/assessments/:id/publish → notifies enrolled students */
export async function publishAssessment(req: Request, res: Response) {
    const { assessment: a, course } = await assertAssessmentManage(req.user!, req.params.id);
    const missing: string[] = [];
    if (!a.title) missing.push('title');
    if (a.type === 'quiz') {
        const n = await query<{ n: number }>(`SELECT COUNT(*)::INT AS n FROM quiz_questions WHERE quiz_id = $1`, [a.id]);
        if (n.rows[0].n < 1) missing.push('at_least_one_question');
    }
    if (missing.length > 0) {
        throw Object.assign(new DomainError('PUBLISH_CHECKLIST_FAILED', 'The assessment is not ready to publish', 422), {
            details: { missing },
        });
    }
    await query(`UPDATE ${a.type === 'assignment' ? 'assignments' : 'quizzes'} SET is_published = TRUE WHERE id = $1`, [a.id]);

    if (course.status === 'active') {
        const students = await query<{ id: string }>(`SELECT student_id AS id FROM enrollments WHERE course_id = $1`, [course.id]);
        await notify(
            students.rows.map((s) => s.id),
            {
                type: 'assessment_published',
                title: `New ${a.type}: ${a.title}`,
                body: `${course.code ?? course.title} · due ${new Date(a.dueDate).toLocaleDateString('en-GB')}`,
                link: a.type === 'quiz' ? `/student/assessments/${a.id}/attempt` : `/student/assessments/${a.id}`,
            }
        );
    }
    await audit(req.user!, 'assessment.published', { type: a.type, id: a.id, label: a.title });
    await getAssessment(req, res);
}

// ─── I4 · Questions ─────────────────────────────────────────────────────────

function parseQuestion(body: Record<string, unknown>, partial: boolean, currentType?: QuestionType) {
    const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
    const type = (oneOf(body.type, QUESTION_TYPES, 'type') ?? currentType ?? 'mcq') as QuestionType;
    const out: Record<string, unknown> = { type };
    if (!partial || has('questionText')) out.question_text = requireString(body.questionText, 'Question text', { max: 2000 });
    if (!partial || has('points')) {
        const p = optionalNumber(body.points, 'Points', { min: 0.5 });
        out.points = p ?? 1;
    }

    if (type === 'short_answer') {
        out.options = JSON.stringify([]);
        out.correct_option_index = null;
    } else if (!partial || has('options') || has('correctOptionIndex') || has('type')) {
        let options: string[] = type === 'true_false' ? ['True', 'False'] : (body.options as string[]);
        if (type === 'mcq') {
            if (!Array.isArray(options) || options.length < 2) throw badRequest('Multiple choice needs at least 2 options');
            options = options.map((o, i) => requireString(o, `Option ${i + 1}`, { max: 500 }));
        }
        const correct = optionalNumber(body.correctOptionIndex, 'correctOptionIndex', { min: 0, integer: true });
        if (correct === undefined || correct >= options.length) {
            throw badRequest('Mark exactly one correct option', 'CORRECT_OPTION_REQUIRED');
        }
        out.options = JSON.stringify(options);
        out.correct_option_index = correct;
    }
    return out;
}

async function recomputeQuizMax(quizId: string) {
    await query(
        `UPDATE quizzes SET max_score = GREATEST(COALESCE((SELECT SUM(points) FROM quiz_questions WHERE quiz_id = $1), 0), 0.5),
            updated_at = NOW() WHERE id = $1`,
        [quizId]
    );
}

async function questionById(id: string) {
    const r = await query(
        `SELECT id, quiz_id AS "quizId", type, question_text AS "questionText", options,
            correct_option_index AS "correctOptionIndex", points::FLOAT AS points, order_index AS "orderIndex"
     FROM quiz_questions WHERE id = $1`,
        [id]
    );
    if (!r.rows[0]) throw notFound('Question');
    return r.rows[0];
}

/** POST /api/assessments/:id/questions { type, questionText, options[], correctOptionIndex, points } */
export async function addQuestion(req: Request, res: Response) {
    const { assessment: a } = await assertAssessmentManage(req.user!, req.params.id);
    if (a.type !== 'quiz') throw badRequest('Questions can only be added to quizzes');
    const q = parseQuestion(req.body, false);
    const r = await query<{ id: string }>(
        `INSERT INTO quiz_questions (quiz_id, type, question_text, options, correct_option_index, points, order_index)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, (SELECT COALESCE(MAX(order_index), 0) + 1 FROM quiz_questions WHERE quiz_id = $1))
     RETURNING id`,
        [a.id, q.type, q.question_text, q.options, q.correct_option_index, q.points]
    );
    await recomputeQuizMax(a.id);
    res.status(201).json(await questionById(r.rows[0].id));
}

async function questionContext(req: Request) {
    const r = await query<{ quizId: string; type: QuestionType }>(
        `SELECT quiz_id AS "quizId", type FROM quiz_questions WHERE id = $1`,
        [req.params.questionId]
    );
    if (!r.rows[0]) throw notFound('Question');
    const { assessment } = await assertAssessmentManage(req.user!, r.rows[0].quizId);
    return { quiz: assessment, type: r.rows[0].type };
}

/** PATCH /api/questions/:questionId — after the first submission only the text can change */
export async function updateQuestion(req: Request, res: Response) {
    const { quiz, type } = await questionContext(req);
    const locked = (await countAssessmentSubmissions(quiz)) > 0;
    const q = parseQuestion(req.body, true, type);
    if (locked) {
        for (const k of Object.keys(q)) if (k !== 'question_text' && k !== 'type') delete q[k];
        if (req.body.type && req.body.type !== type) throw conflict('Students already submitted — only question text can be edited', 'QUIZ_LOCKED');
        delete q.type;
    }
    const entries = Object.entries(q);
    if (entries.length > 0) {
        const sets = entries.map(([k], i) => `${k} = $${i + 2}${k === 'options' ? '::jsonb' : ''}`);
        await query(`UPDATE quiz_questions SET ${sets.join(', ')} WHERE id = $1`, [req.params.questionId, ...entries.map(([, v]) => v)]);
    }
    await recomputeQuizMax(quiz.id);
    res.json({ ...(await questionById(req.params.questionId)), locked });
}

/** DELETE /api/questions/:questionId — not allowed after the first submission */
export async function deleteQuestion(req: Request, res: Response) {
    const { quiz } = await questionContext(req);
    if ((await countAssessmentSubmissions(quiz)) > 0) {
        throw conflict("Students already submitted this quiz — questions can't be removed (only edited)", 'QUIZ_LOCKED');
    }
    await query(`DELETE FROM quiz_questions WHERE id = $1`, [req.params.questionId]);
    await recomputeQuizMax(quiz.id);
    res.status(204).end();
}

/** PATCH /api/assessments/:id/questions/reorder { questionIds[] } */
export async function reorderQuestions(req: Request, res: Response) {
    const { assessment: a } = await assertAssessmentManage(req.user!, req.params.id);
    const ids = uuidArray(req.body.questionIds, 'questionIds');
    const check = await query<{ n: number }>(
        `SELECT COUNT(*)::INT AS n FROM quiz_questions WHERE quiz_id = $1 AND id = ANY($2::uuid[])`,
        [a.id, ids]
    );
    if (check.rows[0].n !== ids.length) throw badRequest('All questions must belong to this quiz');
    await query(
        `UPDATE quiz_questions q SET order_index = o.idx FROM UNNEST($1::uuid[]) WITH ORDINALITY AS o(id, idx) WHERE q.id = o.id`,
        [ids]
    );
    res.json({ assessmentId: a.id, questions: await quizQuestions(a.id, true) });
}

// ─── S6 · Assignment submission ─────────────────────────────────────────────

async function submissionView(assignmentId: string, studentId: string) {
    const s = await query(
        `SELECT s.id, s.status, s.attempt_count AS "attemptCount", s.is_late AS "isLate", s.comment,
            s.submitted_at AS "submittedAt", s.is_released AS "isReleased",
            CASE WHEN s.status = 'graded' AND s.is_released THEN s.score::FLOAT END AS score,
            CASE WHEN s.status = 'graded' AND s.is_released THEN s.feedback END AS feedback,
            CASE WHEN s.status = 'graded' AND s.is_released THEN s.rubric_scores END AS "rubricScores",
            CASE WHEN s.status = 'graded' AND s.is_released THEN s.graded_at END AS "gradedAt",
            CASE WHEN s.status = 'graded' AND s.is_released THEN s.grade_attachments END AS "gradeAttachments",
            COALESCE((
              SELECT json_agg(json_build_object('fileId', u.id, 'fileName', u.file_name, 'fileType', u.file_type,
                                                'fileSizeBytes', u.file_size_bytes, 'url', u.url) ORDER BY u.created_at)
              FROM submission_files sf JOIN uploads u ON u.id = sf.upload_id WHERE sf.submission_id = s.id
            ), json_build_array(json_build_object('fileName', s.file_name, 'fileType', s.file_type,
                                                  'fileSizeBytes', s.file_size_bytes, 'url', s.file_url))) AS files
     FROM assignment_submissions s WHERE s.assignment_id = $1 AND s.student_id = $2`,
        [assignmentId, studentId]
    );
    const row = s.rows[0] ?? null;
    if (row && row.status === 'graded' && !row.isReleased) row.status = 'submitted'; // hide unreleased grades
    return row;
}

/** GET /api/assessments/:id/submissions/me */
export async function mySubmission(req: Request, res: Response) {
    const user = req.user!;
    if (user.role !== 'student') throw forbidden('Only students have their own submissions');
    const { assessment: a, course } = await assertAssessmentRead(user, req.params.id);

    if (a.type === 'assignment') {
        const submission = await submissionView(a.id, user.id);
        const used = submission?.attemptCount ?? 0;
        const graded = submission?.status === 'graded';
        const attemptsLeft = Math.max(0, a.maxAttempts - used);
        res.json({
            type: 'assignment',
            submission,
            attemptsUsed: used,
            attemptsLeft,
            canSubmit: !graded && attemptsLeft > 0 && isOpenForWork(a),
            closedReason: graded ? 'graded' : attemptsLeft === 0 ? 'no_attempts_left' : !isOpenForWork(a) ? 'not_yet_available' : null,
            willBeLate: Date.now() > new Date(a.dueDate).getTime(),
            latePenaltyPct: course.latePenaltyPct,
        });
        return;
    }

    await finalizeExpiredAttempts(a.id, user.id);
    const attempts = await query(
        `SELECT id, attempt_number AS "attemptNumber", status, started_at AS "startedAt", ends_at AS "endsAt",
            submitted_at AS "submittedAt", submitted_at > $3 AS "isLate",
            CASE WHEN status = 'graded' AND is_released THEN score::FLOAT END AS score,
            CASE WHEN status = 'graded' AND is_released THEN feedback END AS feedback
     FROM quiz_attempts WHERE quiz_id = $1 AND student_id = $2 ORDER BY attempt_number`,
        [a.id, user.id, a.dueDate]
    );
    const inProgress = attempts.rows.find((x) => x.status === 'in_progress');
    const finished = attempts.rows.filter((x) => x.status !== 'in_progress').length;
    res.json({
        type: 'quiz',
        attempts: attempts.rows,
        maxScore: a.maxScore,
        attemptsUsed: finished,
        attemptsLeft: Math.max(0, a.maxAttempts - finished - (inProgress ? 1 : 0)),
        inProgressAttemptId: inProgress?.id ?? null,
    });
}

/** POST /api/assessments/:id/submissions { fileIds[], comment, confirmOwnWork } */
export async function submitAssignment(req: Request, res: Response) {
    const user = req.user!;
    if (user.role !== 'student') throw forbidden('Only students can submit');
    const { assessment: a, course } = await assertAssessmentRead(user, req.params.id);
    if (a.type !== 'assignment') throw badRequest('Quizzes are submitted through attempts');
    if (!isOpenForWork(a)) throw conflict('This assignment is not available yet', 'NOT_YET_AVAILABLE');
    if (req.body.confirmOwnWork !== true) {
        throw badRequest('Confirm that this is your own work', 'CONFIRM_OWN_WORK_REQUIRED');
    }
    const fileIds = uuidArray(req.body.fileIds ?? [], 'fileIds');
    if (fileIds.length === 0) throw badRequest('Attach at least 1 file', 'FILE_REQUIRED');
    const comment = str(req.body.comment) ?? null;

    const extras = await assignmentExtras(a.id);
    const files = await query<{ id: string; fileName: string; fileType: string; size: number; url: string; ownerId: string }>(
        `SELECT id, file_name AS "fileName", file_type AS "fileType", file_size_bytes AS size, url, owner_id AS "ownerId"
     FROM uploads WHERE id = ANY($1::uuid[])`,
        [fileIds]
    );
    if (files.rows.length !== fileIds.length || files.rows.some((f) => f.ownerId !== user.id)) {
        throw badRequest('One or more files were not found', 'FILE_NOT_FOUND');
    }
    for (const f of files.rows) {
        if (!extras.allowedFileTypes.includes(f.fileType)) {
            throw badRequest(`Only ${extras.allowedFileTypes.join(', ')} files are allowed`, 'INVALID_FILE_TYPE');
        }
        if (f.size > extras.maxFileSizeMb * 1024 * 1024) {
            throw badRequest(`Each file must be ${extras.maxFileSizeMb} MB or smaller`, 'FILE_TOO_LARGE');
        }
    }

    const isLate = Date.now() > new Date(a.dueDate).getTime();
    const first = files.rows[0];
    const client = await getClient();
    let submissionId: string;
    try {
        await client.query('BEGIN');
        const existing = await client.query<{ id: string; status: string; attemptCount: number }>(
            `SELECT id, status, attempt_count AS "attemptCount" FROM assignment_submissions
       WHERE assignment_id = $1 AND student_id = $2 FOR UPDATE`,
            [a.id, user.id]
        );
        const ex = existing.rows[0];
        if (ex?.status === 'graded') throw conflict('This assignment has already been graded', 'ALREADY_GRADED');
        if (ex && ex.attemptCount >= a.maxAttempts) throw conflict('You have no attempts left', 'NO_ATTEMPTS_LEFT');

        if (ex) {
            await client.query(
                `UPDATE assignment_submissions
         SET file_url = $2, file_name = $3, file_type = $4, file_size_bytes = $5, comment = $6,
             is_late = $7, attempt_count = attempt_count + 1, submitted_at = NOW(), status = 'submitted'
         WHERE id = $1`,
                [ex.id, first.url, first.fileName, first.fileType, first.size, comment, isLate]
            );
            submissionId = ex.id;
            await client.query(`DELETE FROM submission_files WHERE submission_id = $1`, [ex.id]);
        } else {
            const ins = await client.query<{ id: string }>(
                `INSERT INTO assignment_submissions (assignment_id, student_id, file_url, file_name, file_type, file_size_bytes,
                                             comment, is_late, confirm_own_work, is_released)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, FALSE) RETURNING id`,
                [a.id, user.id, first.url, first.fileName, first.fileType, first.size, comment, isLate]
            );
            submissionId = ins.rows[0].id;
        }
        await client.query(
            `INSERT INTO submission_files (submission_id, upload_id) SELECT $1, UNNEST($2::uuid[])`,
            [submissionId, fileIds]
        );
        await logActivity(user.id, a.courseId, 'assignment_submitted', 0, client as unknown as { query: typeof query });
        await client.query('COMMIT');
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }

    if (course.instructorId) {
        await notify(course.instructorId, {
            type: 'submission_received',
            title: `New submission: ${a.title}`,
            body: `${user.fullName}${isLate ? ' (late)' : ''}`,
            link: `/instructor/submissions/${submissionId}`,
        });
    }
    const submission = await submissionView(a.id, user.id);
    res.status(201).json({
        submission,
        attemptsLeft: Math.max(0, a.maxAttempts - submission.attemptCount),
        isLate,
        latePenaltyPct: isLate ? course.latePenaltyPct : 0,
    });
}

// ─── S7 · Quiz attempts ─────────────────────────────────────────────────────

type Answer = number | string;

/** Auto-grades MCQ / true-false. Short answers need the instructor → status 'submitted'. */
async function gradeAttempt(db: PoolClient, attemptId: string) {
    const at = await db.query<{ quizId: string; answers: Record<string, Answer>; studentId: string; startedAt: Date }>(
        `SELECT quiz_id AS "quizId", answers, student_id AS "studentId", started_at AS "startedAt"
     FROM quiz_attempts WHERE id = $1 FOR UPDATE`,
        [attemptId]
    );
    const { quizId, answers } = at.rows[0];
    const qs = await db.query<{ id: string; type: QuestionType; correct: number | null; points: number }>(
        `SELECT id, type, correct_option_index AS correct, points::FLOAT AS points FROM quiz_questions WHERE quiz_id = $1`,
        [quizId]
    );
    let score = 0;
    let needsManual = false;
    const scores: Record<string, number | null> = {};
    let unanswered = 0;
    for (const q of qs.rows) {
        const ans = answers?.[q.id];
        if (ans === undefined || ans === null || ans === '') unanswered++;
        if (q.type === 'short_answer') {
            if (typeof ans === 'string' && ans.trim() !== '') {
                needsManual = true;
                scores[q.id] = null;
            } else scores[q.id] = 0;
            continue;
        }
        const pts = Number(ans) === q.correct && ans !== '' && ans !== null ? q.points : 0;
        scores[q.id] = pts;
        score += pts;
    }
    const status = needsManual ? 'submitted' : 'graded';
    await db.query(
        `UPDATE quiz_attempts
     SET status = $2::TEXT, score = $3, question_scores = $4::jsonb, submitted_at = LEAST(NOW(), COALESCE(ends_at, NOW())),
         graded_at = CASE WHEN $2::TEXT = 'graded' THEN NOW() END,
         is_released = ($2::TEXT = 'graded')
     WHERE id = $1`,
        [attemptId, status, score, JSON.stringify(scores)]
    );
    const minutes = (Date.now() - new Date(at.rows[0].startedAt).getTime()) / 60000;
    return { status, score, unanswered, needsManual, minutes };
}

/** Auto-submits in-progress attempts whose timer ran out. */
async function finalizeExpiredAttempts(quizId: string, studentId: string) {
    const expired = await query<{ id: string }>(
        `SELECT id FROM quiz_attempts WHERE quiz_id = $1 AND student_id = $2 AND status = 'in_progress'
       AND ends_at IS NOT NULL AND ends_at + INTERVAL '30 seconds' < NOW()`,
        [quizId, studentId]
    );
    for (const e of expired.rows) {
        const client = await getClient();
        try {
            await client.query('BEGIN');
            await gradeAttempt(client, e.id);
            await client.query('COMMIT');
        } catch (err) {
            await client.query('ROLLBACK');
            throw err;
        } finally {
            client.release();
        }
    }
}

async function attemptPayload(attemptId: string) {
    const r = await query<{
        id: string;
        quizId: string;
        attemptNumber: number;
        status: string;
        startedAt: string;
        endsAt: string;
        answers: Record<string, Answer>;
        flagged: string[];
    }>(
        `SELECT id, quiz_id AS "quizId", attempt_number AS "attemptNumber", status, started_at AS "startedAt",
            ends_at AS "endsAt", answers, flagged
     FROM quiz_attempts WHERE id = $1`,
        [attemptId]
    );
    const at = r.rows[0];
    const questions = await quizQuestions(at.quizId, false);
    return { attemptId: at.id, ...at, serverTime: new Date().toISOString(), questions };
}

/** POST /api/assessments/:id/attempts → attemptId, questions (no correct answers), endsAt (server time).
 *  Resumes the same attempt after a refresh. */
export async function startAttempt(req: Request, res: Response) {
    const user = req.user!;
    if (user.role !== 'student') throw forbidden('Only students can take quizzes');
    const { assessment: a } = await assertAssessmentRead(user, req.params.id);
    if (a.type !== 'quiz') throw badRequest('Only quizzes have attempts');

    await finalizeExpiredAttempts(a.id, user.id);
    const existing = await query<{ id: string }>(
        `SELECT id FROM quiz_attempts WHERE quiz_id = $1 AND student_id = $2 AND status = 'in_progress' LIMIT 1`,
        [a.id, user.id]
    );
    if (existing.rows[0]) {
        res.json({ resumed: true, ...(await attemptPayload(existing.rows[0].id)) });
        return;
    }

    if (!isOpenForWork(a)) throw conflict('This quiz is not available yet', 'NOT_YET_AVAILABLE');
    if (Date.now() > new Date(a.dueDate).getTime()) throw conflict('This quiz is closed', 'QUIZ_CLOSED');
    const qCount = await query<{ n: number }>(`SELECT COUNT(*)::INT AS n FROM quiz_questions WHERE quiz_id = $1`, [a.id]);
    if (qCount.rows[0].n === 0) throw conflict('This quiz has no questions yet', 'QUIZ_EMPTY');

    const used = await query<{ n: number; maxNo: number }>(
        `SELECT COUNT(*)::INT AS n, COALESCE(MAX(attempt_number), 0)::INT AS "maxNo"
     FROM quiz_attempts WHERE quiz_id = $1 AND student_id = $2`,
        [a.id, user.id]
    );
    if (used.rows[0].n >= a.maxAttempts) throw conflict('You have no attempts left for this quiz', 'NO_ATTEMPTS_LEFT');

    const created = await query<{ id: string }>(
        `INSERT INTO quiz_attempts (quiz_id, student_id, attempt_number, status, answers, score, started_at, ends_at, is_released)
     VALUES ($1, $2, $3, 'in_progress', '{}'::jsonb, 0, NOW(), NOW() + ($4 || ' minutes')::INTERVAL, FALSE)
     RETURNING id`,
        [a.id, user.id, used.rows[0].maxNo + 1, a.timeLimitMinutes ?? 30]
    );
    res.status(201).json({ resumed: false, ...(await attemptPayload(created.rows[0].id)) });
}

async function ownAttempt(req: Request) {
    const r = await query<{ id: string; quizId: string; studentId: string; status: string; endsAt: Date | null }>(
        `SELECT id, quiz_id AS "quizId", student_id AS "studentId", status, ends_at AS "endsAt" FROM quiz_attempts WHERE id = $1`,
        [req.params.id]
    );
    const at = r.rows[0];
    if (!at) throw notFound('Attempt');
    if (at.studentId !== req.user!.id) throw forbidden();
    return at;
}

/** GET /api/attempts/:id — resume or show the result screen */
export async function getAttempt(req: Request, res: Response) {
    const at = await ownAttempt(req);
    await finalizeExpiredAttempts(at.quizId, req.user!.id);
    const payload = await attemptPayload(at.id);
    if (payload.status === 'in_progress') {
        res.json(payload);
        return;
    }
    const r = await query(
        `SELECT CASE WHEN status = 'graded' AND is_released THEN score::FLOAT END AS score,
            (SELECT max_score::FLOAT FROM quizzes WHERE id = quiz_id) AS "maxScore", submitted_at AS "submittedAt",
            CASE WHEN status = 'graded' AND is_released THEN feedback END AS feedback
     FROM quiz_attempts WHERE id = $1`,
        [at.id]
    );
    res.json({ ...payload, ...r.rows[0], questions: undefined });
}

/** PUT /api/attempts/:id/answers/:questionId { answer, flagged? } — auto-save on every change */
export async function saveAnswer(req: Request, res: Response) {
    const at = await ownAttempt(req);
    if (at.status !== 'in_progress') throw conflict('This attempt has already been submitted', 'ATTEMPT_SUBMITTED');
    if (at.endsAt && Date.now() > at.endsAt.getTime() + ANSWER_GRACE_MS) {
        await finalizeExpiredAttempts(at.quizId, req.user!.id);
        throw conflict('Time is up — your attempt was submitted automatically', 'ATTEMPT_EXPIRED');
    }

    const q = await query<{ type: QuestionType; options: string[] }>(
        `SELECT type, options FROM quiz_questions WHERE id = $1 AND quiz_id = $2`,
        [req.params.questionId, at.quizId]
    );
    if (!q.rows[0]) throw notFound('Question');

    let answer: Answer | null = null;
    if (req.body.answer !== undefined && req.body.answer !== null && req.body.answer !== '') {
        if (q.rows[0].type === 'short_answer') {
            answer = String(req.body.answer).slice(0, 5000);
        } else {
            const n = Number(req.body.answer);
            if (!Number.isInteger(n) || n < 0 || n >= q.rows[0].options.length) throw badRequest('Choose one of the options');
            answer = n;
        }
    }

    await query(
        `UPDATE quiz_attempts
     SET answers = CASE WHEN $3::jsonb = 'null'::jsonb THEN answers - $2 ELSE answers || jsonb_build_object($2::TEXT, $3::jsonb) END
     WHERE id = $1`,
        [at.id, req.params.questionId, JSON.stringify(answer)]
    );
    if (typeof req.body.flagged === 'boolean') {
        await query(
            `UPDATE quiz_attempts
       SET flagged = CASE WHEN $3 THEN (SELECT COALESCE(jsonb_agg(DISTINCT x), '[]'::jsonb)
                                         FROM jsonb_array_elements_text(flagged || to_jsonb($2::TEXT)) x)
                          ELSE flagged - $2 END
       WHERE id = $1`,
            [at.id, req.params.questionId, req.body.flagged]
        );
    }
    const saved = await query(`SELECT answers, flagged FROM quiz_attempts WHERE id = $1`, [at.id]);
    res.json({ attemptId: at.id, questionId: req.params.questionId, answer, savedAt: new Date().toISOString(), ...saved.rows[0] });
}

/** POST /api/attempts/:id/submit */
export async function submitAttempt(req: Request, res: Response) {
    const at = await ownAttempt(req);
    if (at.status !== 'in_progress') throw conflict('This attempt has already been submitted', 'ATTEMPT_SUBMITTED');
    const quiz = await query<{ maxScore: number; courseId: string; title: string; instructorId: string | null }>(
        `SELECT q.max_score::FLOAT AS "maxScore", q.course_id AS "courseId", q.title, c.instructor_id AS "instructorId"
     FROM quizzes q JOIN courses c ON c.id = q.course_id WHERE q.id = $1`,
        [at.quizId]
    );
    const client = await getClient();
    let result: Awaited<ReturnType<typeof gradeAttempt>>;
    try {
        await client.query('BEGIN');
        result = await gradeAttempt(client, at.id);
        await client.query('COMMIT');
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
    const q = quiz.rows[0];
    await logActivity(req.user!.id, q.courseId, 'quiz_submitted', result.minutes);
    if (result.needsManual && q.instructorId) {
        await notify(q.instructorId, {
            type: 'submission_received',
            title: `Quiz needs grading: ${q.title}`,
            body: req.user!.fullName,
            link: `/instructor/submissions/${at.id}`,
        });
    }
    res.json({
        attemptId: at.id,
        status: result.status,
        autoGraded: !result.needsManual,
        score: result.needsManual ? null : result.score,
        maxScore: q.maxScore,
        unanswered: result.unanswered,
        message: result.needsManual ? 'Submitted, awaiting grading' : `You scored ${result.score}/${q.maxScore}`,
    });
}
