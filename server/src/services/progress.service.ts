// Progress, assessment status and grade calculations (rules from the S1, S5, S8, I7 specs)
import { query } from '../config/db';
import { letterGrade } from '../utils/http';

export type StudentAssessmentStatus =
    | 'not_started'
    | 'in_progress'
    | 'due_soon'
    | 'submitted'
    | 'late'
    | 'missing'
    | 'graded';

export interface StudentAssessmentRow {
    id: string;
    type: 'assignment' | 'quiz';
    courseId: string;
    courseCode: string | null;
    courseTitle: string;
    title: string;
    dueDate: string;
    availableFrom: string | null;
    maxScore: number;
    weight: number;
    maxAttempts: number;
    timeLimitMinutes: number | null;
    resultId: string | null;
    score: number | null; // only when released
    isReleased: boolean | null;
    submittedAt: string | null;
    gradedAt: string | null;
    isLate: boolean | null;
    feedback: string | null;
    status: StudentAssessmentStatus;
}

/** All published assessments in the student's active courses, with their status. */
export async function listStudentAssessments(
    studentId: string,
    opts: { courseId?: string } = {}
): Promise<StudentAssessmentRow[]> {
    const params: unknown[] = [studentId];
    let courseFilter = '';
    if (opts.courseId) {
        params.push(opts.courseId);
        courseFilter = `AND c.id = $${params.length}`;
    }
    const res = await query<StudentAssessmentRow>(
        `WITH items AS (
       SELECT a.id, a.type, a.course_id, c.code AS course_code, c.title AS course_title, a.title,
              a.due_date, a.available_from, a.max_score, a.weight, a.max_attempts, a.time_limit_minutes,
              r.result_id, r.status AS result_status, r.score, r.is_released, r.submitted_at,
              r.graded_at, r.is_late, r.feedback,
              EXISTS (SELECT 1 FROM quiz_attempts qa
                      WHERE qa.quiz_id = a.id AND qa.student_id = $1 AND qa.status = 'in_progress') AS has_in_progress
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id AND c.status = 'active'
       JOIN assessments_v a ON a.course_id = c.id AND a.is_published
       LEFT JOIN assessment_results_v r ON r.assessment_id = a.id AND r.student_id = $1
       WHERE e.student_id = $1 ${courseFilter}
     )
     SELECT id, type, course_id AS "courseId", course_code AS "courseCode", course_title AS "courseTitle",
            title, due_date AS "dueDate", available_from AS "availableFrom", max_score::FLOAT AS "maxScore",
            weight::FLOAT AS weight, max_attempts AS "maxAttempts", time_limit_minutes AS "timeLimitMinutes",
            result_id AS "resultId",
            CASE WHEN result_status = 'graded' AND is_released THEN score::FLOAT END AS score,
            is_released AS "isReleased", submitted_at AS "submittedAt",
            CASE WHEN is_released THEN graded_at END AS "gradedAt",
            is_late AS "isLate",
            CASE WHEN result_status = 'graded' AND is_released THEN feedback END AS feedback,
            CASE
              WHEN result_status = 'graded' AND is_released THEN 'graded'
              WHEN result_id IS NOT NULL AND is_late THEN 'late'
              WHEN result_id IS NOT NULL THEN 'submitted'
              WHEN due_date < NOW() THEN 'missing'
              WHEN has_in_progress THEN 'in_progress'
              WHEN due_date <= NOW() + INTERVAL '3 days' THEN 'due_soon'
              ELSE 'not_started'
            END AS status
     FROM items`,
        params
    );
    return res.rows;
}

export interface CourseGrade {
    gradePct: number | null;
    letter: string | null;
    gradedWeight: number;
    totalWeight: number;
}

/** Course grade = Σ(score/total × weight) over graded items ÷ Σ weights of graded items. */
export function computeCourseGrade(items: StudentAssessmentRow[]): CourseGrade {
    let weighted = 0;
    let gradedWeight = 0;
    let totalWeight = 0;
    for (const it of items) {
        totalWeight += it.weight;
        if (it.status === 'graded' && it.score !== null && it.maxScore > 0) {
            weighted += (it.score / it.maxScore) * it.weight;
            gradedWeight += it.weight;
        }
    }
    const gradePct = gradedWeight > 0 ? Math.round((weighted / gradedWeight) * 1000) / 10 : null;
    return { gradePct, letter: letterGrade(gradePct), gradedWeight, totalWeight };
}

export interface CourseProgress {
    courseId: string;
    totalMaterials: number;
    completedMaterials: number;
    progressPct: number;
}

/** Completed published materials ÷ total published materials, per course. */
export async function studentCourseProgress(studentId: string, courseIds: string[]): Promise<Map<string, CourseProgress>> {
    const map = new Map<string, CourseProgress>();
    if (courseIds.length === 0) return map;
    const res = await query<CourseProgress>(
        `SELECT c.id AS "courseId",
            COUNT(l.id)::INT AS "totalMaterials",
            COUNT(lp.id)::INT AS "completedMaterials"
     FROM courses c
     LEFT JOIN lessons l ON l.course_id = c.id AND l.is_published
     LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.student_id = $1
     WHERE c.id = ANY($2::uuid[])
     GROUP BY c.id`,
        [studentId, courseIds]
    );
    for (const r of res.rows) {
        r.progressPct = r.totalMaterials > 0 ? Math.round((r.completedMaterials / r.totalMaterials) * 100) : 0;
        map.set(r.courseId, r);
    }
    return map;
}

/** Share of the course schedule that has elapsed (0..1). Null if dates are missing. */
export function scheduleElapsed(startDate: string | Date | null, endDate: string | Date | null): number | null {
    if (!startDate || !endDate) return null;
    const s = new Date(startDate).getTime();
    const e = new Date(endDate).getTime();
    if (!(e > s)) return null;
    return Math.min(1, Math.max(0, (Date.now() - s) / (e - s)));
}

export type EngagementStatus = 'on_track' | 'watch' | 'at_risk' | 'inactive';

/** I7 status rules. */
export function engagementStatus(input: {
    progressPct: number;
    gradePct: number | null;
    daysInactive: number | null; // null = never active
    elapsed: number | null;
}): EngagementStatus {
    const { progressPct, gradePct, daysInactive, elapsed } = input;
    const inactiveDays = daysInactive ?? Infinity;
    if (inactiveDays >= 7) return 'inactive';
    if ((progressPct < 35 && (elapsed ?? 0) > 0.4) || (gradePct !== null && gradePct < 60)) return 'at_risk';
    if ((progressPct >= 35 && progressPct <= 50) || inactiveDays >= 3) return 'watch';
    const expected = elapsed !== null ? elapsed * 100 : 0;
    if (progressPct < expected) return 'watch';
    return 'on_track';
}
