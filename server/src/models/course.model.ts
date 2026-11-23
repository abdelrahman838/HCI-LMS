//Course catalog, lessons, and progress queries
import { query } from '../config/db';
import {
    AllowedFileType,
    CourseDTO,
    LessonDTO,
    StudentCourseCardDTO,
} from '../../../shared/models';

export async function getStudentCourses(
    studentId: string
): Promise<StudentCourseCardDTO[]> {
    const res = await query<StudentCourseCardDTO>(
        `WITH lesson_stats AS (
       SELECT
         course_id,
         COUNT(*)::INT AS lesson_count,
         COALESCE(SUM(duration_minutes), 0)::INT AS total_duration_minutes
       FROM lessons
       GROUP BY course_id
     ),
     completed_stats AS (
       SELECT
         l.course_id,
         COUNT(*)::INT AS completed_count
       FROM lesson_progress lp
       JOIN lessons l ON l.id = lp.lesson_id
       WHERE lp.student_id = $1
       GROUP BY l.course_id
     )
     SELECT
       c.id,
       c.code,
       c.title,
       c.description,
       c.category,
       c.status,
       c.cover_theme AS "coverTheme",
       u.full_name AS "instructorName",
       COALESCE(ls.lesson_count, 0) AS "lessonCount",
       COALESCE(ls.total_duration_minutes, 0) AS "totalDurationMinutes",
       COALESCE(
         ROUND(
           (COALESCE(cs.completed_count, 0)::NUMERIC / NULLIF(ls.lesson_count, 0)) * 100
         ),
         0
       )::INT AS "progressPercentage",
       e.last_opened_at AS "lastOpenedAt"
     FROM enrollments e
     JOIN courses c ON c.id = e.course_id
     LEFT JOIN users u ON u.id = c.instructor_id
     LEFT JOIN lesson_stats ls ON ls.course_id = c.id
     LEFT JOIN completed_stats cs ON cs.course_id = c.id
     WHERE e.student_id = $1
     ORDER BY e.last_opened_at DESC`,
        [studentId]
    );
    return res.rows;
}

export async function getAllCourses(filters?: {
    instructorId?: string;
    includeArchived?: boolean;
}): Promise<CourseDTO[]> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters?.instructorId) {
        params.push(filters.instructorId);
        conditions.push(`c.instructor_id = $${params.length}`);
    }
    if (!filters?.includeArchived) {
        conditions.push(`c.status = 'active'`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const res = await query<CourseDTO>(
        `SELECT
       c.id,
       c.code,
       c.title,
       c.description,
       c.category,
       c.instructor_id AS "instructorId",
       u.full_name AS "instructorName",
       c.capacity,
       COUNT(e.id)::INT AS "enrolledCount",
       c.start_date AS "startDate",
       c.end_date AS "endDate",
       c.status,
       c.cover_theme AS "coverTheme"
     FROM courses c
     LEFT JOIN users u ON u.id = c.instructor_id
     LEFT JOIN enrollments e ON e.course_id = c.id
     ${whereClause}
     GROUP BY c.id, u.full_name
     ORDER BY c.created_at DESC`,
        params
    );
    return res.rows;
}

export async function createCourse(input: {
    code: string;
    title: string;
    description?: string;
    category: string;
    instructorId?: string | null;
    capacity: number;
    startDate: string;
    endDate: string;
    coverTheme?: string;
}): Promise<CourseDTO> {
    const res = await query<CourseDTO>(
        `INSERT INTO courses (
       code, title, description, category, instructor_id, capacity, start_date, end_date, cover_theme
     )
     VALUES (UPPER($1), $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING
       id,
       code,
       title,
       description,
       category,
       instructor_id AS "instructorId",
       NULL::TEXT AS "instructorName",
       capacity,
       0::INT AS "enrolledCount",
       start_date AS "startDate",
       end_date AS "endDate",
       status,
       cover_theme AS "coverTheme"`,
        [
            input.code,
            input.title,
            input.description ?? null,
            input.category,
            input.instructorId ?? null,
            input.capacity,
            input.startDate,
            input.endDate,
            input.coverTheme ?? null,
        ]
    );
    return res.rows[0];
}

export async function archiveCourse(courseId: string): Promise<boolean> {
    const res = await query(
        `UPDATE courses SET status = 'archived' WHERE id = $1`,
        [courseId]
    );
    return (res.rowCount ?? 0) > 0;
}

export async function getCourseLessons(
    courseId: string,
    studentId?: string
): Promise<LessonDTO[]> {
    if (studentId) {
        const res = await query<LessonDTO>(
            `SELECT
         l.id,
         l.course_id AS "courseId",
         l.title,
         l.content,
         l.material_url AS "materialUrl",
         l.file_type AS "fileType",
         l.file_size_bytes AS "fileSizeBytes",
         l.duration_minutes AS "durationMinutes",
         l.order_index AS "orderIndex",
         (lp.id IS NOT NULL) AS "isCompleted"
       FROM lessons l
       LEFT JOIN lesson_progress lp
         ON lp.lesson_id = l.id AND lp.student_id = $2
       WHERE l.course_id = $1
       ORDER BY l.order_index ASC`,
            [courseId, studentId]
        );
        return res.rows;
    }

    const res = await query<LessonDTO>(
        `SELECT
       id,
       course_id AS "courseId",
       title,
       content,
       material_url AS "materialUrl",
       file_type AS "fileType",
       file_size_bytes AS "fileSizeBytes",
       duration_minutes AS "durationMinutes",
       order_index AS "orderIndex"
     FROM lessons
     WHERE course_id = $1
     ORDER BY order_index ASC`,
        [courseId]
    );
    return res.rows;
}

export async function addLesson(input: {
    courseId: string;
    title: string;
    content?: string;
    materialUrl?: string;
    fileType?: AllowedFileType;
    fileSizeBytes?: number;
    durationMinutes: number;
    orderIndex: number;
}): Promise<LessonDTO> {
    const res = await query<LessonDTO>(
        `INSERT INTO lessons (
       course_id, title, content, material_url, file_type, file_size_bytes, duration_minutes, order_index
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING
       id,
       course_id AS "courseId",
       title,
       content,
       material_url AS "materialUrl",
       file_type AS "fileType",
       file_size_bytes AS "fileSizeBytes",
       duration_minutes AS "durationMinutes",
       order_index AS "orderIndex"`,
        [
            input.courseId,
            input.title,
            input.content ?? null,
            input.materialUrl ?? null,
            input.fileType ?? null,
            input.fileSizeBytes ?? null,
            input.durationMinutes,
            input.orderIndex,
        ]
    );
    return res.rows[0];
}

export async function markLessonCompleted(
    studentId: string,
    lessonId: string
): Promise<void> {
    await query(
        `INSERT INTO lesson_progress (student_id, lesson_id)
     VALUES ($1, $2)
     ON CONFLICT (student_id, lesson_id) DO NOTHING`,
        [studentId, lessonId]
    );
}

export async function touchCourseLastOpened(
    studentId: string,
    courseId: string
): Promise<void> {
    await query(
        `UPDATE enrollments
     SET last_opened_at = NOW()
     WHERE student_id = $1 AND course_id = $2`,
        [studentId, courseId]
    );
}