// S1, S2, S5, S8 · Student dashboard, my courses, assessments list, progress & grades
import { Request, Response } from 'express';
import { query } from '../config/db';
import { assertCourseRead } from '../services/access.service';
import {
    StudentAssessmentRow,
    computeCourseGrade,
    listStudentAssessments,
    studentCourseProgress,
} from '../services/progress.service';
import { getPagination, oneOf, str } from '../utils/http';

interface EnrolledCourse {
    id: string;
    code: string | null;
    title: string;
    description: string | null;
    category: string | null;
    coverTheme: string | null;
    coverUrl: string | null;
    instructorName: string | null;
    enrollmentId: string;
    lastOpenedAt: string;
    lessonCount: number;
    totalDurationMinutes: number;
}

/** Enrolled courses that students can see (published = 'active'; drafts & archived hidden). */
async function enrolledCourses(studentId: string): Promise<EnrolledCourse[]> {
    const res = await query<EnrolledCourse>(
        `SELECT c.id, c.code, c.title, c.description, c.category, c.cover_theme AS "coverTheme",
            c.cover_url AS "coverUrl", u.full_name AS "instructorName", e.id AS "enrollmentId",
            e.last_opened_at AS "lastOpenedAt",
            COALESCE(ls.cnt, 0)::INT AS "lessonCount", COALESCE(ls.dur, 0)::INT AS "totalDurationMinutes"
     FROM enrollments e
     JOIN courses c ON c.id = e.course_id AND c.status = 'active'
     LEFT JOIN users u ON u.id = c.instructor_id
     LEFT JOIN (SELECT course_id, COUNT(*) cnt, SUM(duration_minutes) dur
                FROM lessons WHERE is_published GROUP BY course_id) ls ON ls.course_id = c.id
     WHERE e.student_id = $1`,
        [studentId]
    );
    return res.rows;
}

function publicAssessment(a: StudentAssessmentRow) {
    return {
        id: a.id,
        type: a.type,
        title: a.title,
        courseId: a.courseId,
        courseCode: a.courseCode,
        courseTitle: a.courseTitle,
        dueDate: a.dueDate,
        availableFrom: a.availableFrom,
        status: a.status,
        score: a.score,
        maxScore: a.maxScore,
        percentage: a.score !== null && a.maxScore > 0 ? Math.round((a.score / a.maxScore) * 1000) / 10 : null,
        submittedAt: a.submittedAt,
        gradedAt: a.gradedAt,
        timeLimitMinutes: a.timeLimitMinutes,
    };
}

/** GET /api/student/dashboard */
export async function dashboard(req: Request, res: Response) {
    const studentId = req.user!.id;
    const courses = await enrolledCourses(studentId);
    const progress = await studentCourseProgress(studentId, courses.map((c) => c.id));
    const assessments = await listStudentAssessments(studentId);

    let total = 0;
    let completed = 0;
    for (const p of progress.values()) {
        total += p.totalMaterials;
        completed += p.completedMaterials;
    }

    // Last opened material per course, for "Continue learning"
    const lastOpened = await query<{ courseId: string; materialId: string; title: string; type: string }>(
        `SELECT DISTINCT ON (l.course_id) l.course_id AS "courseId", l.id AS "materialId", l.title, l.type
     FROM material_activity ma JOIN lessons l ON l.id = ma.lesson_id
     WHERE ma.student_id = $1 AND l.is_published
     ORDER BY l.course_id, ma.opened_at DESC`,
        [studentId]
    );
    const lastByCourse = new Map(lastOpened.rows.map((r) => [r.courseId, r]));

    const continueLearning = courses
        .map((c) => ({ c, p: progress.get(c.id)! }))
        .filter(({ p }) => p.progressPct < 100)
        .sort((a, b) => new Date(b.c.lastOpenedAt).getTime() - new Date(a.c.lastOpenedAt).getTime())
        .slice(0, 3)
        .map(({ c, p }) => ({
            courseId: c.id,
            code: c.code,
            title: c.title,
            coverTheme: c.coverTheme,
            coverUrl: c.coverUrl,
            instructorName: c.instructorName,
            progressPct: p.progressPct,
            lastMaterial: lastByCourse.get(c.id) ?? null,
        }));

    const now = Date.now();
    const in14 = now + 14 * 86400000;
    const deadlines = assessments
        .filter((a) => ['not_started', 'in_progress', 'due_soon', 'missing'].includes(a.status))
        .filter((a) => new Date(a.dueDate).getTime() <= in14 && new Date(a.dueDate).getTime() >= now - 14 * 86400000)
        .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
        .map((a) => ({
            ...publicAssessment(a),
            urgency: a.status === 'missing' ? 'overdue' : a.status === 'due_soon' ? 'due_soon' : 'upcoming',
        }));

    const graded = assessments.filter((a) => a.status === 'graded');
    const recentGrades = graded
        .sort((a, b) => new Date(b.gradedAt ?? 0).getTime() - new Date(a.gradedAt ?? 0).getTime())
        .slice(0, 4)
        .map(publicAssessment);

    const overall = computeCourseGrade(assessments);
    res.json({
        semesterProgress: {
            completedMaterials: completed,
            totalMaterials: total,
            percentage: total > 0 ? Math.round((completed / total) * 100) : 0,
        },
        stats: {
            enrolledCourses: courses.length,
            dueThisWeek: assessments.filter(
                (a) =>
                    ['not_started', 'in_progress', 'due_soon'].includes(a.status) &&
                    new Date(a.dueDate).getTime() <= now + 7 * 86400000
            ).length,
            averageGrade: overall.gradePct,
            averageLetter: overall.letter,
            completedMaterials: completed,
        },
        continueLearning,
        deadlines,
        recentGrades,
    });
}

/** GET /api/student/courses?status=all|in_progress|completed&q=&sort=last_opened|title|progress */
export async function myCourses(req: Request, res: Response) {
    const status = oneOf(req.query.status, ['all', 'in_progress', 'completed'] as const, 'status') ?? 'all';
    const sort = oneOf(req.query.sort, ['last_opened', 'title', 'progress'] as const, 'sort') ?? 'last_opened';
    const q = str(req.query.q)?.toLowerCase();

    const courses = await enrolledCourses(req.user!.id);
    const progress = await studentCourseProgress(req.user!.id, courses.map((c) => c.id));

    let cards = courses.map((c) => {
        const p = progress.get(c.id)!;
        return {
            id: c.id,
            code: c.code,
            title: c.title,
            category: c.category,
            coverTheme: c.coverTheme,
            coverUrl: c.coverUrl,
            instructorName: c.instructorName,
            lessonCount: c.lessonCount,
            totalDurationMinutes: c.totalDurationMinutes,
            completedMaterials: p.completedMaterials,
            progressPct: p.progressPct,
            isCompleted: p.totalMaterials > 0 && p.progressPct === 100,
            lastOpenedAt: c.lastOpenedAt,
            enrollmentId: c.enrollmentId,
        };
    });

    if (q) cards = cards.filter((c) => c.title.toLowerCase().includes(q) || (c.code ?? '').toLowerCase().includes(q));
    const counts = {
        all: cards.length,
        inProgress: cards.filter((c) => !c.isCompleted).length,
        completed: cards.filter((c) => c.isCompleted).length,
    };
    if (status === 'in_progress') cards = cards.filter((c) => !c.isCompleted);
    if (status === 'completed') cards = cards.filter((c) => c.isCompleted);

    cards.sort((a, b) => {
        if (sort === 'title') return a.title.localeCompare(b.title);
        if (sort === 'progress') return b.progressPct - a.progressPct;
        return new Date(b.lastOpenedAt).getTime() - new Date(a.lastOpenedAt).getTime();
    });

    res.json({ counts, courses: cards });
}

const STATUS_GROUPS: Record<string, string[]> = {
    to_do: ['not_started', 'in_progress', 'due_soon'],
    not_started: ['not_started', 'in_progress'],
    due_soon: ['due_soon'],
    submitted: ['submitted'],
    late: ['late', 'missing'],
    missing: ['missing'],
    graded: ['graded'],
};

/** GET /api/student/assessments?status=&courseId=&type=&q=&page=&limit=10 */
export async function myAssessments(req: Request, res: Response) {
    const status = oneOf(req.query.status, Object.keys(STATUS_GROUPS), 'status');
    const type = oneOf(req.query.type, ['assignment', 'quiz'] as const, 'type');
    const courseId = str(req.query.courseId);
    const q = str(req.query.q)?.toLowerCase();
    const { page, limit, offset } = getPagination(req.query, 10);

    let items = await listStudentAssessments(req.user!.id, { courseId });
    if (type) items = items.filter((a) => a.type === type);
    if (q) items = items.filter((a) => a.title.toLowerCase().includes(q) || (a.courseCode ?? '').toLowerCase().includes(q));

    const counts = Object.fromEntries(
        Object.entries(STATUS_GROUPS).map(([k, sts]) => [k, items.filter((a) => sts.includes(a.status)).length])
    );
    if (status) items = items.filter((a) => STATUS_GROUPS[status].includes(a.status));

    // Due date ascending; graded items last, most recent first
    items.sort((a, b) => {
        const ga = a.status === 'graded' ? 1 : 0;
        const gb = b.status === 'graded' ? 1 : 0;
        if (ga !== gb) return ga - gb;
        const d = new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
        return ga ? -d : d;
    });

    res.json({
        items: items.slice(offset, offset + limit).map(publicAssessment),
        total: items.length,
        page,
        limit,
        counts: { all: items.length, ...counts },
    });
}

/** GET /api/student/progress?courseId= (courseId filters the weekly activity chart) */
export async function myProgress(req: Request, res: Response) {
    const studentId = req.user!.id;
    const courses = await enrolledCourses(studentId);
    const progress = await studentCourseProgress(studentId, courses.map((c) => c.id));
    const assessments = await listStudentAssessments(studentId);
    const chartCourseId = str(req.query.courseId);

    const courseRows = courses.map((c) => {
        const p = progress.get(c.id)!;
        const items = assessments.filter((a) => a.courseId === c.id);
        const grade = computeCourseGrade(items);
        const allGraded = items.every((a) => a.status === 'graded');
        const status =
            p.totalMaterials > 0 && p.completedMaterials === p.totalMaterials && allGraded
                ? 'completed'
                : p.completedMaterials > 0 || items.some((a) => a.resultId)
                    ? 'in_progress'
                    : 'not_started';
        return {
            courseId: c.id,
            code: c.code,
            title: c.title,
            instructorName: c.instructorName,
            progressPct: p.progressPct,
            completedMaterials: p.completedMaterials,
            totalMaterials: p.totalMaterials,
            gradePct: grade.gradePct,
            letter: grade.letter,
            status,
        };
    });

    const params: unknown[] = [studentId];
    let courseFilter = '';
    if (chartCourseId) {
        params.push(chartCourseId);
        courseFilter = 'AND ae.course_id = $2';
    }
    const weekly = await query<{ weekStart: string; minutes: number }>(
        `WITH weeks AS (
       SELECT generate_series(date_trunc('week', NOW()) - INTERVAL '9 weeks', date_trunc('week', NOW()), INTERVAL '1 week') AS ws
     )
     SELECT w.ws AS "weekStart", COALESCE(SUM(ae.minutes), 0)::INT AS minutes
     FROM weeks w
     LEFT JOIN activity_events ae
       ON ae.user_id = $1 AND ae.created_at >= w.ws AND ae.created_at < w.ws + INTERVAL '1 week' ${courseFilter}
     GROUP BY w.ws ORDER BY w.ws`,
        params
    );

    const overall = computeCourseGrade(assessments);
    const totalMinutes = await query<{ m: number }>(
        `SELECT COALESCE(SUM(minutes), 0)::INT AS m FROM activity_events WHERE user_id = $1`,
        [studentId]
    );

    res.json({
        stats: {
            averageGrade: overall.gradePct,
            averageLetter: overall.letter,
            completedCourses: courseRows.filter((c) => c.status === 'completed').length,
            inProgressCourses: courseRows.filter((c) => c.status === 'in_progress').length,
            completedMaterials: courseRows.reduce((s, c) => s + c.completedMaterials, 0),
            submittedAssessments: assessments.filter((a) => a.resultId).length,
            totalLearningMinutes: totalMinutes.rows[0].m,
        },
        weeklyActivity: weekly.rows.map((w, i) => ({
            label: `W${i + 1}`,
            weekStart: w.weekStart,
            minutes: w.minutes,
        })),
        courses: courseRows,
    });
}

/** GET /api/student/courses/:id/grades */
export async function courseGrades(req: Request, res: Response) {
    const { course } = await assertCourseRead(req.user!, req.params.id);
    const items = await listStudentAssessments(req.user!.id, { courseId: course.id });
    const grade = computeCourseGrade(items);

    // Rubric breakdown for released assignment grades
    const rubric = await query<{ assessmentId: string; rubric: unknown; rubricScores: unknown }>(
        `SELECT a.id AS "assessmentId", a.rubric, s.rubric_scores AS "rubricScores"
     FROM assignments a JOIN assignment_submissions s ON s.assignment_id = a.id
     WHERE a.course_id = $1 AND s.student_id = $2 AND s.status = 'graded' AND s.is_released`,
        [course.id, req.user!.id]
    );
    const rubricById = new Map(rubric.rows.map((r) => [r.assessmentId, r]));

    res.json({
        courseId: course.id,
        code: course.code,
        title: course.title,
        ...grade,
        items: items
            .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
            .map((a) => ({
                ...publicAssessment(a),
                weight: a.weight,
                feedback: a.feedback,
                rubric: rubricById.get(a.id)?.rubric ?? null,
                rubricScores: rubricById.get(a.id)?.rubricScores ?? null,
            })),
    });
}
