//Transactional seat-capacity enrollment queries
import { getClient, query } from '../config/db';

export interface EnrolledStudentDTO {
    enrollmentId: string;
    studentId: string;
    fullName: string;
    email: string;
    enrolledAt: string;
    lastOpenedAt: string;
}

export class DomainError extends Error {
    constructor(
        public code: string,
        message: string,
        public statusCode: number = 400
    ) {
        super(message);
    }
}

export async function getEnrolledStudents(
    courseId: string
): Promise<EnrolledStudentDTO[]> {
    const res = await query<EnrolledStudentDTO>(
        `SELECT
       e.id AS "enrollmentId",
       u.id AS "studentId",
       u.full_name AS "fullName",
       u.email,
       e.enrolled_at AS "enrolledAt",
       e.last_opened_at AS "lastOpenedAt"
     FROM enrollments e
     JOIN users u ON u.id = e.student_id
     WHERE e.course_id = $1
     ORDER BY u.full_name ASC`,
        [courseId]
    );
    return res.rows;
}

export async function enrollStudentsSafe(
    courseId: string,
    studentIds: string[],
    adminId: string
): Promise<{ enrolledCount: number; remainingSeats: number; enrolledIds: string[] }> {
    const uniqueIds = Array.from(new Set(studentIds));
    if (uniqueIds.length === 0) {
        throw new DomainError('NO_STUDENTS', 'Select at least one student to enroll', 400);
    }

    const client = await getClient();

    try {
        await client.query('BEGIN');

        // Lock the course row to prevent concurrent over-enrollment
        const courseRes = await client.query<{ capacity: number; status: string }>(
            `SELECT capacity, status FROM courses WHERE id = $1 FOR UPDATE`,
            [courseId]
        );

        if (courseRes.rowCount === 0) {
            throw new DomainError('COURSE_NOT_FOUND', 'Course not found', 404);
        }
        if (courseRes.rows[0].status === 'archived') {
            throw new DomainError(
                'COURSE_ARCHIVED',
                'Cannot enroll students in an archived course',
                400
            );
        }

        const existingRes = await client.query<{ student_id: string }>(
            `SELECT student_id FROM enrollments WHERE course_id = $1`,
            [courseId]
        );

        const alreadyEnrolled = new Set(existingRes.rows.map((r) => r.student_id));
        const newStudentIds = uniqueIds.filter((id) => !alreadyEnrolled.has(id));
        const remainingSeats = courseRes.rows[0].capacity - alreadyEnrolled.size;

        if (newStudentIds.length > remainingSeats) {
            throw new DomainError(
                'COURSE_FULL',
                `Only ${Math.max(remainingSeats, 0)} seats left in this course`,
                409
            );
        }

        if (newStudentIds.length > 0) {
            await client.query(
                `INSERT INTO enrollments (student_id, course_id, enrolled_by)
         SELECT student_id, $1, $3
         FROM UNNEST($2::uuid[]) AS student_id
         ON CONFLICT (student_id, course_id) DO NOTHING`,
                [courseId, newStudentIds, adminId]
            );
        }

        await client.query('COMMIT');

        return {
            enrolledCount: newStudentIds.length,
            remainingSeats: remainingSeats - newStudentIds.length,
            enrolledIds: newStudentIds,
        };
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

export async function unenrollStudent(
    courseId: string,
    studentId: string
): Promise<boolean> {
    const res = await query(
        `DELETE FROM enrollments WHERE course_id = $1 AND student_id = $2`,
        [courseId, studentId]
    );
    return (res.rowCount ?? 0) > 0;
}