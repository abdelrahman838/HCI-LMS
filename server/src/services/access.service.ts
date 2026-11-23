// Who can see / manage what. Every controller goes through these checks.
import { query } from '../config/db';
import { AuthUser } from '../middlewares/auth';
import { DomainError, forbidden, notFound } from '../utils/http';

export interface CourseRow {
    id: string;
    code: string | null;
    title: string;
    status: 'draft' | 'active' | 'archived';
    instructorId: string | null;
    capacity: number;
    startDate: string | null;
    endDate: string | null;
    latePenaltyPct: number;
}

export async function getCourseRow(courseId: string): Promise<CourseRow> {
    const res = await query<CourseRow>(
        `SELECT id, code, title, status, instructor_id AS "instructorId", capacity,
            start_date AS "startDate", end_date AS "endDate", late_penalty_pct::FLOAT AS "latePenaltyPct"
     FROM courses WHERE id = $1`,
        [courseId]
    );
    if (!res.rows[0]) throw notFound('Course');
    return res.rows[0];
}

/** Student must be enrolled in a published (active) course; instructors must own it; admins always. */
export async function assertCourseRead(
    user: AuthUser,
    courseId: string
): Promise<{ course: CourseRow; enrollmentId: string | null }> {
    const course = await getCourseRow(courseId);
    if (user.role === 'admin') return { course, enrollmentId: null };
    if (user.role === 'instructor') {
        if (course.instructorId !== user.id) throw forbidden("You don't have access to this course");
        return { course, enrollmentId: null };
    }
    const enr = await query<{ id: string }>(
        `SELECT id FROM enrollments WHERE course_id = $1 AND student_id = $2`,
        [courseId, user.id]
    );
    if (!enr.rows[0] || course.status !== 'active') {
        throw new DomainError('COURSE_ACCESS_DENIED', "You don't have access to this course", 403);
    }
    return { course, enrollmentId: enr.rows[0].id };
}

/** Course owner (instructor) or admin. Archived courses are read-only. */
export async function assertCourseManage(user: AuthUser, courseId: string, opts: { allowArchived?: boolean } = {}) {
    const course = await getCourseRow(courseId);
    if (user.role === 'student') throw forbidden();
    if (user.role === 'instructor' && course.instructorId !== user.id) {
        throw forbidden("You don't own this course");
    }
    if (course.status === 'archived' && !opts.allowArchived) {
        throw new DomainError('COURSE_ARCHIVED', 'Archived courses are read-only', 409);
    }
    return course;
}

export type AssessmentType = 'assignment' | 'quiz';

export interface AssessmentRow {
    id: string;
    type: AssessmentType;
    courseId: string;
    moduleId: string | null;
    title: string;
    description: string | null;
    availableFrom: string | null;
    dueDate: string;
    maxScore: number;
    isPublished: boolean;
    maxAttempts: number;
    weight: number;
    timeLimitMinutes: number | null;
}

export async function getAssessmentRow(id: string): Promise<AssessmentRow> {
    const res = await query<AssessmentRow>(
        `SELECT id, type, course_id AS "courseId", module_id AS "moduleId", title, description,
            available_from AS "availableFrom", due_date AS "dueDate", max_score::FLOAT AS "maxScore",
            is_published AS "isPublished", max_attempts AS "maxAttempts", weight::FLOAT AS weight,
            time_limit_minutes AS "timeLimitMinutes"
     FROM assessments_v WHERE id = $1`,
        [id]
    );
    if (!res.rows[0]) throw notFound('Assessment');
    return res.rows[0];
}

/** Students only see published assessments of courses they can read. */
export async function assertAssessmentRead(user: AuthUser, id: string) {
    const assessment = await getAssessmentRow(id);
    const { course, enrollmentId } = await assertCourseRead(user, assessment.courseId);
    if (user.role === 'student' && !assessment.isPublished) throw notFound('Assessment');
    return { assessment, course, enrollmentId };
}

export async function assertAssessmentManage(user: AuthUser, id: string) {
    const assessment = await getAssessmentRow(id);
    const course = await assertCourseManage(user, assessment.courseId);
    return { assessment, course };
}

export async function getModuleCourseId(moduleId: string): Promise<string> {
    const res = await query<{ courseId: string }>(`SELECT course_id AS "courseId" FROM modules WHERE id = $1`, [moduleId]);
    if (!res.rows[0]) throw notFound('Module');
    return res.rows[0].courseId;
}

export async function getMaterialCourseId(materialId: string): Promise<string> {
    const res = await query<{ courseId: string }>(`SELECT course_id AS "courseId" FROM lessons WHERE id = $1`, [materialId]);
    if (!res.rows[0]) throw notFound('Material');
    return res.rows[0].courseId;
}

/** Number of submissions (assignment) or finished attempts (quiz) for an assessment. */
export async function countAssessmentSubmissions(a: { id: string; type: AssessmentType }): Promise<number> {
    const res =
        a.type === 'assignment'
            ? await query<{ n: number }>(`SELECT COUNT(*)::INT AS n FROM assignment_submissions WHERE assignment_id = $1`, [a.id])
            : await query<{ n: number }>(`SELECT COUNT(*)::INT AS n FROM quiz_attempts WHERE quiz_id = $1`, [a.id]);
    return res.rows[0].n;
}
