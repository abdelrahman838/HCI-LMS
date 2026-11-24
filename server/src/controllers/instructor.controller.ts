// I1, I2, I5, I6, I7 · Instructor dashboard, courses, grading queue, grading, progress monitoring
import fs from 'fs';
import path from 'path';
import archiver from 'archiver';
import { Request, Response } from 'express';
import { query } from '../config/db';
import { config } from '../config/env';
import { AuthUser } from '../middlewares/auth';
import { CourseRow, assertCourseRead } from '../services/access.service';
import { COURSE_COLS } from '../services/course.service';
import { audit, notify } from '../services/events.service';
import {
    EngagementStatus,
    computeCourseGrade,
    engagementStatus,
    listStudentAssessments,
    scheduleElapsed,
} from '../services/progress.service';
import {
    badRequest,
    forbidden,
    getPagination,
    letterGrade,
    notFound,
    oneOf,
    optionalNumber,
    str,
    toCsv,
    uuidArray,
} from '../utils/http';

// ─── Per-course student statistics (I7, also used by I1) ───────────────────

interface StudentStatRow {
    studentId: string;
    fullName: string;
    email: string;
    enrolledAt: string;
    progressPct: number;
    completedMaterials: number;
    totalMaterials: number;
    gradePct: number | null;
    letter: string | null;
    submittedCount: number;
    missingCount: number;
    lastActiveAt: string | null;
    daysInactive: number | null;
    status: EngagementStatus;
}

async function courseStudentStats(course: { id: string; startDate: string | null; endDate: string | null }) {
    const rows = await query<{
        studentId: string;
        fullName: string;
        email: string;
        enrolledAt: string;
        total: number;
        done: number;
        lastActiveAt: string | null;
    }>(
        `SELECT u.id AS "studentId", u.full_name AS "fullName", u.email, e.enrolled_at AS "enrolledAt",
            (SELECT COUNT(*)::INT FROM lessons l WHERE l.course_id = e.course_id AND l.is_published) AS total,
            (SELECT COUNT(*)::INT FROM lesson_progress lp JOIN lessons l ON l.id = lp.lesson_id
              WHERE l.course_id = e.course_id AND l.is_published AND lp.student_id = u.id) AS done,
            (SELECT MAX(ae.created_at) FROM activity_events ae WHERE ae.user_id = u.id AND ae.course_id = e.course_id) AS "lastActiveAt"
     FROM enrollments e JOIN users u ON u.id = e.student_id
     WHERE e.course_id = $1`,
        [course.id]
    );
    const elapsed = scheduleElapsed(course.startDate, course.endDate);

    return Promise.all(
        rows.rows.map(async (r): Promise<StudentStatRow> => {
            const items = await listStudentAssessments(r.studentId, { courseId: course.id });
            const grade = computeCourseGrade(items);
            const progressPct = r.total > 0 ? Math.round((r.done / r.total) * 100) : 0;
            const daysInactive = r.lastActiveAt
                ? Math.floor((Date.now() - new Date(r.lastActiveAt).getTime()) / 86400000)
                : null;
            return {
                studentId: r.studentId,
                fullName: r.fullName,
                email: r.email,
                enrolledAt: r.enrolledAt,
                progressPct,
                completedMaterials: r.done,
                totalMaterials: r.total,
                gradePct: grade.gradePct,
                letter: grade.letter,
                submittedCount: items.filter((i) => i.resultId).length,
                missingCount: items.filter((i) => i.status === 'missing').length,
                lastActiveAt: r.lastActiveAt,
                daysInactive,
                status: engagementStatus({ progressPct, gradePct: grade.gradePct, daysInactive, elapsed }),
            };
        })
    );
}

// ─── I1 · Dashboard ─────────────────────────────────────────────────────────

/** GET /api/instructor/dashboard */
export async function dashboard(req: Request, res: Response) {
    const user = req.user!;
    const courses = await query<CourseRow & { code: string; title: string; enrolledCount: number; status: string }>(
        `SELECT ${COURSE_COLS} FROM courses c LEFT JOIN users u ON u.id = c.instructor_id
     WHERE c.instructor_id = $1 ORDER BY c.status, c.title`,
        [user.id]
    );
    const active = courses.rows.filter((c) => c.status === 'active');

    const perCourse = await Promise.all(active.map(async (c) => ({ course: c, students: await courseStudentStats(c) })));

    const pending = await query<{ courseId: string; n: number }>(
        `SELECT course_id AS "courseId", COUNT(*)::INT AS n FROM (
       SELECT a.course_id FROM assignment_submissions s JOIN assignments a ON a.id = s.assignment_id WHERE s.status = 'submitted'
       UNION ALL
       SELECT q.course_id FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id WHERE qa.status = 'submitted'
     ) x GROUP BY course_id`
    );
    const pendingBy = new Map(pending.rows.map((p) => [p.courseId, p.n]));

    const toGrade = await submissionQueue(user, { status: 'needs_grading', limit: 5, offset: 0 });

    const weekly = await query<{ weekStart: string; activeStudents: number }>(
        `WITH weeks AS (SELECT generate_series(date_trunc('week', NOW()) - INTERVAL '7 weeks', date_trunc('week', NOW()), INTERVAL '1 week') ws)
     SELECT w.ws AS "weekStart", COUNT(DISTINCT ae.user_id)::INT AS "activeStudents"
     FROM weeks w
     LEFT JOIN activity_events ae ON ae.created_at >= w.ws AND ae.created_at < w.ws + INTERVAL '1 week'
          AND ae.course_id IN (SELECT id FROM courses WHERE instructor_id = $1)
          AND ae.type IN ('material_opened', 'material_completed', 'assignment_submitted', 'quiz_submitted')
     GROUP BY w.ws ORDER BY w.ws`,
        [user.id]
    );

    const deadlines = await query(
        `SELECT a.id, a.type, a.title, a.due_date AS "dueDate", c.id AS "courseId", c.code AS "courseCode",
            (SELECT COUNT(*)::INT FROM assessment_results_v r WHERE r.assessment_id = a.id) AS "submittedCount",
            (SELECT COUNT(*)::INT FROM enrollments e WHERE e.course_id = c.id) AS "enrolledCount"
     FROM assessments_v a JOIN courses c ON c.id = a.course_id
     WHERE c.instructor_id = $1 AND c.status = 'active' AND a.is_published AND a.due_date >= NOW()
     ORDER BY a.due_date LIMIT 3`,
        [user.id]
    );

    const allStudents = perCourse.flatMap(({ course, students }) =>
        students.map((s) => ({ ...s, courseId: course.id, courseCode: course.code, courseTitle: course.title }))
    );
    const atRisk = allStudents
        .filter((s) => s.status === 'at_risk' || s.status === 'inactive')
        .sort((a, b) => a.progressPct - b.progressPct)
        .slice(0, 3);
    const distinctStudents = new Set(allStudents.map((s) => s.studentId));
    const avgCompletion = allStudents.length
        ? Math.round(allStudents.reduce((s, x) => s + x.progressPct, 0) / allStudents.length)
        : 0;

    res.json({
        stats: {
            activeCourses: active.length,
            totalStudents: distinctStudents.size,
            toGradeCount: toGrade.total,
            avgCompletion,
            atRiskCount: allStudents.filter((s) => s.status === 'at_risk').length,
        },
        weeklyActive: weekly.rows,
        toGrade: toGrade.items,
        courses: courses.rows.map((c) => {
            const stats = perCourse.find((p) => p.course.id === c.id)?.students ?? [];
            return {
                ...c,
                pendingCount: pendingBy.get(c.id) ?? 0,
                avgProgress: stats.length ? Math.round(stats.reduce((s, x) => s + x.progressPct, 0) / stats.length) : 0,
            };
        }),
        atRisk,
        deadlines: deadlines.rows,
    });
}

// ─── I2 · My courses ────────────────────────────────────────────────────────

/** GET /api/instructor/courses?status=&q=&page= */
export async function myCourses(req: Request, res: Response) {
    const user = req.user!;
    const status = oneOf(req.query.status, ['draft', 'active', 'published', 'archived'] as const, 'status');
    const q = str(req.query.q);
    const { page, limit, offset } = getPagination(req.query, 12);

    const params: unknown[] = [user.id];
    const where = ['c.instructor_id = $1'];
    if (q) {
        params.push(`%${q}%`);
        where.push(`(c.title ILIKE $${params.length} OR c.code ILIKE $${params.length})`);
    }
    const countsRes = await query<{ status: string; n: number }>(
        `SELECT c.status, COUNT(*)::INT AS n FROM courses c WHERE ${where.join(' AND ')} GROUP BY c.status`,
        params
    );
    if (status) {
        params.push(status === 'published' ? 'active' : status);
        where.push(`c.status = $${params.length}`);
    }
    const total = await query<{ n: number }>(`SELECT COUNT(*)::INT AS n FROM courses c WHERE ${where.join(' AND ')}`, params);
    params.push(limit, offset);
    const rows = await query(
        `SELECT ${COURSE_COLS},
            (SELECT COUNT(*)::INT FROM assessments_v a WHERE a.course_id = c.id) AS "assessmentCount"
     FROM courses c LEFT JOIN users u ON u.id = c.instructor_id
     WHERE ${where.join(' AND ')}
     ORDER BY c.updated_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params
    );
    const counts = Object.fromEntries(countsRes.rows.map((r) => [r.status, r.n]));
    res.json({
        items: rows.rows,
        total: total.rows[0].n,
        page,
        limit,
        counts: {
            all: countsRes.rows.reduce((s, r) => s + r.n, 0),
            draft: counts.draft ?? 0,
            published: counts.active ?? 0,
            archived: counts.archived ?? 0,
        },
    });
}

// ─── I5 · Submissions queue ─────────────────────────────────────────────────

interface QueueFilters {
    status?: 'needs_grading' | 'graded' | 'all';
    courseId?: string;
    assessmentId?: string;
    q?: string;
    limit: number;
    offset: number;
}

const QUEUE_SQL = `
  SELECT s.id, 'assignment'::TEXT AS type, a.id AS "assessmentId", a.title AS "assessmentTitle",
         c.id AS "courseId", c.code AS "courseCode", c.title AS "courseTitle", c.instructor_id,
         s.student_id AS "studentId", COALESCE(u.full_name, 'Deleted user') AS "studentName", u.email AS "studentEmail",
         s.submitted_at AS "submittedAt", s.is_late AS "isLate",
         CASE WHEN s.status = 'graded' THEN 'graded' ELSE 'needs_grading' END AS status,
         s.score::FLOAT AS score, a.max_score::FLOAT AS "maxScore", s.is_released AS "isReleased",
         s.attempt_count AS attempt, s.graded_at AS "gradedAt"
  FROM assignment_submissions s
  JOIN assignments a ON a.id = s.assignment_id
  JOIN courses c ON c.id = a.course_id
  LEFT JOIN users u ON u.id = s.student_id
  UNION ALL
  SELECT qa.id, 'quiz', q.id, q.title, c.id, c.code, c.title, c.instructor_id,
         qa.student_id, COALESCE(u.full_name, 'Deleted user'), u.email,
         qa.submitted_at, qa.submitted_at > q.due_date,
         CASE WHEN qa.status = 'graded' THEN 'graded' ELSE 'needs_grading' END,
         qa.score::FLOAT, q.max_score::FLOAT, qa.is_released, qa.attempt_number, qa.graded_at
  FROM quiz_attempts qa
  JOIN quizzes q ON q.id = qa.quiz_id
  JOIN courses c ON c.id = q.course_id
  LEFT JOIN users u ON u.id = qa.student_id
  WHERE qa.status <> 'in_progress'
`;

async function submissionQueue(user: AuthUser, f: QueueFilters) {
    const params: unknown[] = [user.role === 'admin' ? null : user.id];
    // $1 is always bound: NULL for admins (all courses), else the instructor's id
    const where = ['($1::uuid IS NULL OR x.instructor_id = $1)'];
    if (f.courseId) {
        params.push(f.courseId);
        where.push(`x."courseId" = $${params.length}`);
    }
    if (f.assessmentId) {
        params.push(f.assessmentId);
        where.push(`x."assessmentId" = $${params.length}`);
    }
    if (f.q) {
        params.push(`%${f.q}%`);
        where.push(`(x."studentName" ILIKE $${params.length} OR x."studentEmail" ILIKE $${params.length} OR x."assessmentTitle" ILIKE $${params.length})`);
    }
    const filterParams = [...params];
    const countWhere = [...where];
    if (f.status && f.status !== 'all') {
        params.push(f.status);
        where.push(`x.status = $${params.length}`);
    }
    const order = f.status === 'graded' ? `x."gradedAt" DESC NULLS LAST` : `x."submittedAt" ASC`;
    params.push(f.limit, f.offset);
    const rows = await query(
        `SELECT x.* FROM (${QUEUE_SQL}) x WHERE ${where.join(' AND ')}
     ORDER BY ${order} LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params
    );
    const counts = await query<{ status: string; n: number }>(
        `SELECT x.status, COUNT(*)::INT AS n FROM (${QUEUE_SQL}) x WHERE ${countWhere.join(' AND ')} GROUP BY x.status`,
        filterParams
    );
    const c = Object.fromEntries(counts.rows.map((r) => [r.status, r.n]));
    const items = rows.rows.map(({ instructor_id: _i, ...r }) => r);
    const total = f.status && f.status !== 'all' ? c[f.status] ?? 0 : (c.needs_grading ?? 0) + (c.graded ?? 0);
    return { items, total, counts: { needsGrading: c.needs_grading ?? 0, graded: c.graded ?? 0, all: (c.needs_grading ?? 0) + (c.graded ?? 0) } };
}

/** GET /api/instructor/submissions?status=needs_grading|graded|all&courseId=&assessmentId=&q=&page= */
export async function submissions(req: Request, res: Response) {
    const status = oneOf(req.query.status, ['needs_grading', 'graded', 'all'] as const, 'status') ?? 'needs_grading';
    const { page, limit, offset } = getPagination(req.query, 20);
    const result = await submissionQueue(req.user!, {
        status,
        courseId: str(req.query.courseId),
        assessmentId: str(req.query.assessmentId),
        q: str(req.query.q),
        limit,
        offset,
    });
    res.json({ ...result, page, limit });
}

async function ownedSubmissionIds(user: AuthUser, ids: string[]) {
    const r = await query<{ id: string; type: 'assignment' | 'quiz'; studentId: string | null; assessmentTitle: string; assessmentId: string }>(
        `SELECT x.id, x.type, x."studentId", x."assessmentTitle", x."assessmentId" FROM (${QUEUE_SQL}) x
     WHERE x.id = ANY($1::uuid[]) AND ($2::uuid IS NULL OR x.instructor_id = $2)`,
        [ids, user.role === 'admin' ? null : user.id]
    );
    if (r.rows.length !== ids.length) throw forbidden('Some submissions were not found in your courses');
    return r.rows;
}

/** POST /api/instructor/submissions/release { submissionIds[] } — bulk "Release grades" */
export async function releaseGrades(req: Request, res: Response) {
    const ids = uuidArray(req.body.submissionIds, 'submissionIds');
    const subs = await ownedSubmissionIds(req.user!, ids);
    const a = await query<{ id: string; studentId: string }>(
        `UPDATE assignment_submissions SET is_released = TRUE
     WHERE id = ANY($1::uuid[]) AND status = 'graded' AND NOT is_released RETURNING id, student_id AS "studentId"`,
        [ids]
    );
    const q = await query<{ id: string; studentId: string }>(
        `UPDATE quiz_attempts SET is_released = TRUE
     WHERE id = ANY($1::uuid[]) AND status = 'graded' AND NOT is_released RETURNING id, student_id AS "studentId"`,
        [ids]
    );
    for (const r of [...a.rows, ...q.rows]) {
        const s = subs.find((x) => x.id === r.id)!;
        if (r.studentId) {
            await notify(r.studentId, {
                type: 'grade_released',
                title: `${s.assessmentTitle} graded`,
                body: 'Your grade and feedback are now available.',
                link: `/student/assessments/${s.assessmentId}`,
            });
        }
    }
    res.json({ released: a.rowCount! + q.rowCount!, skippedNotGraded: ids.length - a.rowCount! - q.rowCount! });
}

/** GET /api/instructor/submissions/download?ids=a,b,c — "Download all files (.zip)" */
export async function downloadZip(req: Request, res: Response) {
    const ids = uuidArray(String(req.query.ids ?? '').split(',').filter(Boolean), 'ids');
    if (ids.length === 0) throw badRequest('Select at least one submission');
    await ownedSubmissionIds(req.user!, ids);
    const files = await query<{ storageName: string; fileName: string; studentName: string; title: string }>(
        `SELECT up.storage_name AS "storageName", up.file_name AS "fileName",
            COALESCE(u.full_name, 'Deleted user') AS "studentName", a.title
     FROM assignment_submissions s
     JOIN assignments a ON a.id = s.assignment_id
     JOIN submission_files sf ON sf.submission_id = s.id
     JOIN uploads up ON up.id = sf.upload_id
     LEFT JOIN users u ON u.id = s.student_id
     WHERE s.id = ANY($1::uuid[])`,
        [ids]
    );
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="submissions-${Date.now()}.zip"`);
    const zip = archiver('zip', { zlib: { level: 6 } });
    zip.on('error', (err: Error) => res.destroy(err));
    zip.pipe(res);
    const safe = (s: string) => s.replace(/[\\/:*?"<>|]/g, '_');
    for (const f of files.rows) {
        const p = path.join(config.uploadDir, f.storageName);
        if (fs.existsSync(p)) zip.file(p, { name: `${safe(f.title)}/${safe(f.studentName)}/${safe(f.fileName)}` });
    }
    await zip.finalize();
}

// ─── I6 · Grade a submission ────────────────────────────────────────────────

function previewType(fileType: string | null) {
    if (fileType === 'PDF') return 'pdf';
    if (fileType === 'PNG' || fileType === 'JPG') return 'image';
    if (fileType === 'ZIP') return 'archive';
    return 'download';
}

async function loadSubmissionAccess(user: AuthUser, id: string) {
    const r = await query<{ id: string; type: 'assignment' | 'quiz'; courseId: string; instructorId: string | null }>(
        `SELECT x.id, x.type, x."courseId", x.instructor_id AS "instructorId" FROM (${QUEUE_SQL}) x WHERE x.id = $1`,
        [id]
    );
    const s = r.rows[0];
    if (!s) throw notFound('Submission');
    if (user.role !== 'admin' && s.instructorId !== user.id) throw forbidden();
    return s;
}

async function nextInQueue(user: AuthUser, currentId: string, courseId?: string, assessmentId?: string) {
    const q = await submissionQueue(user, { status: 'needs_grading', courseId, assessmentId, limit: 2, offset: 0 });
    return (q.items.find((i) => (i as { id: string }).id !== currentId) as { id: string } | undefined)?.id ?? null;
}

/** GET /api/submissions/:id → files[], comment, attempt, submittedAt, isLate, rubric[], previousGrade? */
export async function getSubmission(req: Request, res: Response) {
    const user = req.user!;
    const s = await loadSubmissionAccess(user, req.params.id);
    const nextSubmissionId = await nextInQueue(user, s.id, str(req.query.courseId), str(req.query.assessmentId));

    if (s.type === 'assignment') {
        const r = await query(
            `SELECT s.id, 'assignment' AS type, s.comment, s.attempt_count AS attempt, s.submitted_at AS "submittedAt",
              s.is_late AS "isLate", s.status, s.score::FLOAT AS score, s.feedback, s.rubric_scores AS "rubricScores",
              s.score_override_reason AS "overrideReason", s.is_released AS "isReleased", s.graded_at AS "gradedAt",
              s.grade_attachments AS "gradeAttachments",
              CASE WHEN s.status = 'submitted' AND s.score IS NOT NULL THEN json_build_object('score', s.score::FLOAT, 'gradedAt', s.graded_at) END AS "previousGrade",
              json_build_object('id', a.id, 'title', a.title, 'maxScore', a.max_score::FLOAT, 'dueDate', a.due_date,
                                'rubric', a.rubric, 'maxAttempts', a.max_attempts) AS assessment,
              json_build_object('id', c.id, 'code', c.code, 'title', c.title, 'latePenaltyPct', c.late_penalty_pct::FLOAT) AS course,
              CASE WHEN u.id IS NULL THEN json_build_object('id', NULL, 'fullName', 'Deleted user', 'email', NULL)
                   ELSE json_build_object('id', u.id, 'fullName', u.full_name, 'email', u.email, 'avatarUrl', u.avatar_url) END AS student,
              COALESCE((
                SELECT json_agg(json_build_object('fileId', up.id, 'fileName', up.file_name, 'fileType', up.file_type,
                                                  'fileSizeBytes', up.file_size_bytes, 'url', up.url) ORDER BY up.created_at)
                FROM submission_files sf JOIN uploads up ON up.id = sf.upload_id WHERE sf.submission_id = s.id
              ), json_build_array(json_build_object('fileName', s.file_name, 'fileType', s.file_type,
                                                    'fileSizeBytes', s.file_size_bytes, 'url', s.file_url))) AS files
       FROM assignment_submissions s
       JOIN assignments a ON a.id = s.assignment_id
       JOIN courses c ON c.id = a.course_id
       LEFT JOIN users u ON u.id = s.student_id
       WHERE s.id = $1`,
            [s.id]
        );
        const sub = r.rows[0];
        sub.files = (sub.files as { fileType: string }[]).map((f) => ({ ...f, previewType: previewType(f.fileType) }));
        if (sub.status === 'submitted') sub.status = 'needs_grading';
        res.json({ ...sub, nextSubmissionId });
        return;
    }

    const r = await query(
        `SELECT qa.id, 'quiz' AS type, qa.attempt_number AS attempt, qa.submitted_at AS "submittedAt",
            qa.submitted_at > q.due_date AS "isLate", CASE WHEN qa.status = 'graded' THEN 'graded' ELSE 'needs_grading' END AS status,
            qa.score::FLOAT AS score, qa.feedback, qa.is_released AS "isReleased", qa.graded_at AS "gradedAt",
            qa.answers, qa.question_scores AS "questionScores",
            json_build_object('id', q.id, 'title', q.title, 'maxScore', q.max_score::FLOAT, 'dueDate', q.due_date) AS assessment,
            json_build_object('id', c.id, 'code', c.code, 'title', c.title) AS course,
            CASE WHEN u.id IS NULL THEN json_build_object('id', NULL, 'fullName', 'Deleted user', 'email', NULL)
                 ELSE json_build_object('id', u.id, 'fullName', u.full_name, 'email', u.email) END AS student
     FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id JOIN courses c ON c.id = q.course_id
     LEFT JOIN users u ON u.id = qa.student_id WHERE qa.id = $1`,
        [s.id]
    );
    const at = r.rows[0];
    const questions = await query<{ id: string; type: string; questionText: string; options: string[]; correctOptionIndex: number | null; points: number }>(
        `SELECT id, type, question_text AS "questionText", options, correct_option_index AS "correctOptionIndex", points::FLOAT AS points
     FROM quiz_questions WHERE quiz_id = $1 ORDER BY order_index`,
        [at.assessment.id]
    );
    const { answers, questionScores, ...rest } = at;
    res.json({
        ...rest,
        questions: questions.rows.map((q) => ({
            ...q,
            answer: answers?.[q.id] ?? null,
            awardedPoints: questionScores?.[q.id] ?? null,
            needsGrading: q.type === 'short_answer' && questionScores?.[q.id] === null,
        })),
        nextSubmissionId,
    });
}

/** PUT /api/submissions/:id/grade { rubricScores[], score, overrideReason, feedback, attachments[], release } */
export async function gradeSubmission(req: Request, res: Response) {
    const user = req.user!;
    const s = await loadSubmissionAccess(user, req.params.id);
    const feedback = str(req.body.feedback) ?? null;
    const release = req.body.release === true;
    const attachments = Array.isArray(req.body.attachments) ? req.body.attachments : [];
    let finalScore: number;
    let maxScore: number;
    let studentId: string | null;
    let assessmentId: string;
    let title: string;
    let latePenaltyApplied = 0;

    if (s.type === 'assignment') {
        const ctx = await query<{
            rubric: { id: string; criterion: string; points: number }[];
            maxScore: number;
            isLate: boolean;
            latePenaltyPct: number;
            studentId: string | null;
            assessmentId: string;
            title: string;
        }>(
            `SELECT a.rubric, a.max_score::FLOAT AS "maxScore", s.is_late AS "isLate", c.late_penalty_pct::FLOAT AS "latePenaltyPct",
              s.student_id AS "studentId", a.id AS "assessmentId", a.title
       FROM assignment_submissions s JOIN assignments a ON a.id = s.assignment_id JOIN courses c ON c.id = a.course_id
       WHERE s.id = $1`,
            [s.id]
        );
        const c = ctx.rows[0];
        ({ maxScore, studentId, assessmentId, title } = c);

        let rubricScores: { criterionId: string; points: number }[] = [];
        let raw: number;
        if (c.rubric.length > 0) {
            if (!Array.isArray(req.body.rubricScores)) throw badRequest('Score every rubric criterion', 'RUBRIC_REQUIRED');
            rubricScores = c.rubric.map((crit) => {
                const given = (req.body.rubricScores as { criterionId: string; points: unknown }[]).find((r) => r.criterionId === crit.id);
                const pts = optionalNumber(given?.points, `Points for "${crit.criterion}"`, { min: 0, max: crit.points });
                if (pts === undefined) throw badRequest(`Points for "${crit.criterion}" are required`, 'RUBRIC_REQUIRED');
                return { criterionId: crit.id, points: pts };
            });
            raw = rubricScores.reduce((sum, r) => sum + r.points, 0);
        } else {
            const sc = optionalNumber(req.body.score, 'Score', { min: 0, max: c.maxScore });
            if (sc === undefined) throw badRequest('Score is required');
            raw = sc;
        }

        // Optional override of the rubric total — needs a reason
        let overrideReason: string | null = null;
        const override = optionalNumber(req.body.score, 'Score', { min: 0, max: c.maxScore });
        if (c.rubric.length > 0 && override !== undefined && override !== raw) {
            overrideReason = str(req.body.overrideReason) ?? null;
            if (!overrideReason) throw badRequest('Give a reason when overriding the rubric total', 'OVERRIDE_REASON_REQUIRED');
            raw = override;
        }

        finalScore = raw;
        if (c.isLate && c.latePenaltyPct > 0) {
            latePenaltyApplied = c.latePenaltyPct;
            finalScore = Math.round(raw * (1 - c.latePenaltyPct / 100) * 100) / 100;
        }
        await query(
            `UPDATE assignment_submissions
       SET score = $2, feedback = $3, rubric_scores = $4::jsonb, score_override_reason = $5, grade_attachments = $6::jsonb,
           is_released = $7, status = 'graded', graded_by = $8, graded_at = NOW()
       WHERE id = $1`,
            [s.id, finalScore, feedback, JSON.stringify(rubricScores), overrideReason, JSON.stringify(attachments), release, user.id]
        );
    } else {
        const ctx = await query<{ questionScores: Record<string, number | null>; studentId: string | null; assessmentId: string; title: string; maxScore: number }>(
            `SELECT qa.question_scores AS "questionScores", qa.student_id AS "studentId", q.id AS "assessmentId", q.title, q.max_score::FLOAT AS "maxScore"
       FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id WHERE qa.id = $1`,
            [s.id]
        );
        const c = ctx.rows[0];
        ({ maxScore, studentId, assessmentId, title } = c);
        const qs = await query<{ id: string; points: number }>(
            `SELECT id, points::FLOAT AS points FROM quiz_questions WHERE quiz_id = $1`,
            [assessmentId]
        );
        const given = (req.body.questionScores ?? {}) as Record<string, unknown>;
        const scores: Record<string, number> = {};
        for (const q of qs.rows) {
            const v = given[q.id] !== undefined ? optionalNumber(given[q.id], 'Question points', { min: 0, max: q.points }) : undefined;
            const current = c.questionScores?.[q.id];
            if (v === undefined && (current === null || current === undefined)) {
                throw badRequest('Grade every short-answer question', 'QUESTION_SCORES_REQUIRED');
            }
            scores[q.id] = v ?? (current as number);
        }
        finalScore = Object.values(scores).reduce((a, b) => a + b, 0);
        await query(
            `UPDATE quiz_attempts SET question_scores = $2::jsonb, score = $3, feedback = $4, status = 'graded',
              graded_by = $5, graded_at = NOW(), is_released = $6
       WHERE id = $1`,
            [s.id, JSON.stringify(scores), finalScore, feedback, user.id, release]
        );
    }

    if (release && studentId) {
        await notify(studentId, {
            type: 'grade_released',
            title: `${title} graded`,
            body: `You scored ${finalScore}/${maxScore}.`,
            link: `/student/assessments/${assessmentId}`,
        });
    }
    await audit(user, 'submission.graded', { type: 'submission', id: s.id, label: title }, { score: finalScore, release });

    const pct = maxScore > 0 ? (finalScore / maxScore) * 100 : 0;
    res.json({
        id: s.id,
        score: finalScore,
        maxScore,
        percentage: Math.round(pct * 10) / 10,
        latePenaltyApplied,
        isReleased: release,
        feedbackRecommended: pct < 60 && !feedback,
        nextSubmissionId: await nextInQueue(user, s.id, str(req.query.courseId), str(req.query.assessmentId)),
        message: 'Grade saved',
    });
}

// ─── I7 · Monitor student progress & engagement ───────────────────────────

/** GET /api/instructor/courses/:id/progress?segment=all|at_risk|inactive&sort=&q=&page=&format=csv */
export async function courseProgress(req: Request, res: Response) {
    const { course } = await assertCourseRead(req.user!, req.params.id);
    const segment = oneOf(req.query.segment, ['all', 'on_track', 'watch', 'at_risk', 'inactive'] as const, 'segment') ?? 'all';
    const sort = oneOf(req.query.sort, ['name', 'progress', 'grade', 'last_active', 'status'] as const, 'sort') ?? 'name';
    const q = str(req.query.q)?.toLowerCase();
    const { page, limit, offset } = getPagination(req.query, 20);

    const all = await courseStudentStats(course);
    let students = all;
    if (q) students = students.filter((s) => s.fullName.toLowerCase().includes(q) || s.email.toLowerCase().includes(q));
    if (segment !== 'all') students = students.filter((s) => s.status === segment);
    const order: Record<string, (a: StudentStatRow, b: StudentStatRow) => number> = {
        name: (a, b) => a.fullName.localeCompare(b.fullName),
        progress: (a, b) => a.progressPct - b.progressPct,
        grade: (a, b) => (a.gradePct ?? -1) - (b.gradePct ?? -1),
        last_active: (a, b) => new Date(b.lastActiveAt ?? 0).getTime() - new Date(a.lastActiveAt ?? 0).getTime(),
        status: (a, b) => ['inactive', 'at_risk', 'watch', 'on_track'].indexOf(a.status) - ['inactive', 'at_risk', 'watch', 'on_track'].indexOf(b.status),
    };
    students.sort(order[sort]);

    if (req.query.format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${course.code ?? 'course'}-progress.csv"`);
        res.send(
            toCsv(
                students.map((s) => ({
                    name: s.fullName,
                    email: s.email,
                    progress_pct: s.progressPct,
                    grade_pct: s.gradePct,
                    letter: s.letter,
                    submitted: s.submittedCount,
                    missing: s.missingCount,
                    last_active: s.lastActiveAt,
                    status: s.status,
                }))
            )
        );
        return;
    }

    const modules = await query<{ id: string; title: string; total: number; done: number }>(
        `SELECT m.id, m.title,
            COUNT(DISTINCT l.id)::INT AS total,
            COUNT(lp.id)::INT AS done
     FROM modules m
     LEFT JOIN lessons l ON l.module_id = m.id AND l.is_published
     LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id
          AND lp.student_id IN (SELECT student_id FROM enrollments WHERE course_id = $1)
     WHERE m.course_id = $1
     GROUP BY m.id ORDER BY m.order_index`,
        [course.id]
    );
    const n = all.length || 1;
    const graded = all.filter((s) => s.gradePct !== null);
    const buckets = ['A', 'B+', 'B', 'C+', 'C', 'D', 'F'];

    res.json({
        course: { id: course.id, code: course.code, title: course.title },
        stats: {
            enrolled: all.length,
            avgProgress: all.length ? Math.round(all.reduce((s, x) => s + x.progressPct, 0) / all.length) : 0,
            avgGrade: graded.length ? Math.round((graded.reduce((s, x) => s + x.gradePct!, 0) / graded.length) * 10) / 10 : null,
            onTrack: all.filter((s) => s.status === 'on_track').length,
            watch: all.filter((s) => s.status === 'watch').length,
            atRisk: all.filter((s) => s.status === 'at_risk').length,
            inactive: all.filter((s) => s.status === 'inactive').length,
        },
        moduleCompletion: modules.rows.map((m) => ({
            moduleId: m.id,
            title: m.title,
            completionPct: m.total > 0 ? Math.round((m.done / (m.total * n)) * 100) : 0,
        })),
        gradeDistribution: buckets.map((b) => ({ letter: b, count: graded.filter((s) => letterGrade(s.gradePct) === b).length })),
        students: students.slice(offset, offset + limit),
        total: students.length,
        page,
        limit,
    });
}

/** GET /api/instructor/courses/:id/students/:studentId — row → student detail drawer */
export async function studentDetail(req: Request, res: Response) {
    const { course } = await assertCourseRead(req.user!, req.params.id);
    const { studentId } = req.params;
    const enrolled = await query(
        `SELECT u.id, u.full_name AS "fullName", u.email, u.avatar_url AS "avatarUrl", e.enrolled_at AS "enrolledAt"
     FROM enrollments e JOIN users u ON u.id = e.student_id WHERE e.course_id = $1 AND e.student_id = $2`,
        [course.id, studentId]
    );
    if (!enrolled.rows[0]) throw notFound('Student in this course');

    const modules = await query(
        `SELECT m.id, m.title, COUNT(l.id)::INT AS "totalMaterials", COUNT(lp.id)::INT AS "completedMaterials"
     FROM modules m
     LEFT JOIN lessons l ON l.module_id = m.id AND l.is_published
     LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.student_id = $2
     WHERE m.course_id = $1 GROUP BY m.id ORDER BY m.order_index`,
        [course.id, studentId]
    );
    // Instructors see unreleased grades too
    const submissionsRes = await query(
        `SELECT a.id AS "assessmentId", a.type, a.title, a.due_date AS "dueDate", a.max_score::FLOAT AS "maxScore",
            r.result_id AS "submissionId", r.status, r.score::FLOAT AS score, r.is_released AS "isReleased",
            r.submitted_at AS "submittedAt", r.is_late AS "isLate"
     FROM assessments_v a
     LEFT JOIN assessment_results_v r ON r.assessment_id = a.id AND r.student_id = $2
     WHERE a.course_id = $1 AND a.is_published ORDER BY a.due_date`,
        [course.id, studentId]
    );
    const timeline = await query(
        `SELECT ae.type, ae.minutes, ae.created_at AS "createdAt" FROM activity_events ae
     WHERE ae.user_id = $2 AND ae.course_id = $1 ORDER BY ae.created_at DESC LIMIT 30`,
        [course.id, studentId]
    );
    const stats = (await courseStudentStats(course)).find((s) => s.studentId === studentId);

    res.json({
        student: enrolled.rows[0],
        summary: stats,
        modules: modules.rows.map((m) => ({
            ...m,
            progressPct: m.totalMaterials > 0 ? Math.round((m.completedMaterials / m.totalMaterials) * 100) : 0,
        })),
        submissions: submissionsRes.rows,
        activity: timeline.rows,
    });
}
