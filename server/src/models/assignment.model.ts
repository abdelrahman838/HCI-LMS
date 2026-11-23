//Assignments & grading queue queries
import { query } from '../config/db';
import {
    AllowedFileType,
    AssignmentDTO,
    SubmissionDTO,
} from '../../../shared/models';
import { DomainError } from './enrollment.model';

export interface GradingQueueItemDTO extends SubmissionDTO {
    assignmentTitle: string;
    maxScore: number;
    courseCode: string;
    courseTitle: string;
}

export interface GradeDistributionDTO {
    totalSubmissions: number;
    gradedCount: number;
    averagePercentage: number;
    buckets: {
        a: number; // >= 90%
        b: number; // 80 - 89%
        c: number; // 70 - 79%
        d: number; // 60 - 69%
        f: number; // < 60%
    };
}

export async function createAssignment(input: {
    courseId: string;
    title: string;
    description?: string;
    dueDate: string;
    maxScore: number;
}): Promise<AssignmentDTO> {
    const res = await query<AssignmentDTO>(
        `INSERT INTO assignments (course_id, title, description, due_date, max_score)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING
       id,
       course_id AS "courseId",
       title,
       description,
       due_date AS "dueDate",
       max_score::FLOAT AS "maxScore"`,
        [
            input.courseId,
            input.title,
            input.description ?? null,
            input.dueDate,
            input.maxScore,
        ]
    );
    return res.rows[0];
}

export async function getCourseAssignments(
    courseId: string
): Promise<AssignmentDTO[]> {
    const res = await query<AssignmentDTO>(
        `SELECT
       a.id,
       a.course_id AS "courseId",
       c.code AS "courseCode",
       a.title,
       a.description,
       a.due_date AS "dueDate",
       a.max_score::FLOAT AS "maxScore"
     FROM assignments a
     JOIN courses c ON c.id = a.course_id
     WHERE a.course_id = $1
     ORDER BY a.due_date ASC`,
        [courseId]
    );
    return res.rows;
}

export async function submitAssignment(input: {
    assignmentId: string;
    studentId: string;
    fileUrl: string;
    fileName: string;
    fileType: AllowedFileType;
    fileSizeBytes: number;
}): Promise<SubmissionDTO> {
    const res = await query<SubmissionDTO>(
        `INSERT INTO assignment_submissions (
       assignment_id, student_id, file_url, file_name, file_type, file_size_bytes
     )
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (assignment_id, student_id) DO UPDATE
       SET file_url = EXCLUDED.file_url,
           file_name = EXCLUDED.file_name,
           file_type = EXCLUDED.file_type,
           file_size_bytes = EXCLUDED.file_size_bytes,
           submitted_at = NOW()
       WHERE assignment_submissions.status = 'submitted'
     RETURNING
       id,
       assignment_id AS "assignmentId",
       student_id AS "studentId",
       file_url AS "fileUrl",
       file_name AS "fileName",
       file_type AS "fileType",
       file_size_bytes AS "fileSizeBytes",
       status,
       score::FLOAT AS "score",
       feedback,
       graded_by AS "gradedBy",
       submitted_at AS "submittedAt",
       graded_at AS "gradedAt"`,
        [
            input.assignmentId,
            input.studentId,
            input.fileUrl,
            input.fileName,
            input.fileType,
            input.fileSizeBytes,
        ]
    );

    if (res.rowCount === 0) {
        throw new DomainError(
            'ALREADY_GRADED',
            'Cannot resubmit an assignment that has already been graded',
            409
        );
    }

    return res.rows[0];
}

export async function getGradingQueue(
    instructorId: string
): Promise<GradingQueueItemDTO[]> {
    const res = await query<GradingQueueItemDTO>(
        `SELECT
       s.id,
       s.assignment_id AS "assignmentId",
       s.student_id AS "studentId",
       u.full_name AS "studentName",
       u.email AS "studentEmail",
       s.file_url AS "fileUrl",
       s.file_name AS "fileName",
       s.file_type AS "fileType",
       s.file_size_bytes AS "fileSizeBytes",
       s.status,
       s.score::FLOAT AS "score",
       s.feedback,
       s.graded_by AS "gradedBy",
       s.submitted_at AS "submittedAt",
       s.graded_at AS "gradedAt",
       a.title AS "assignmentTitle",
       a.max_score::FLOAT AS "maxScore",
       c.code AS "courseCode",
       c.title AS "courseTitle"
     FROM assignment_submissions s
     JOIN assignments a ON a.id = s.assignment_id
     JOIN courses c ON c.id = a.course_id
     JOIN users u ON u.id = s.student_id
     WHERE c.instructor_id = $1 AND s.status = 'submitted'
     ORDER BY s.submitted_at ASC`,
        [instructorId]
    );
    return res.rows;
}

export async function gradeSubmission(input: {
    submissionId: string;
    instructorId: string;
    score: number;
    feedback?: string;
}): Promise<SubmissionDTO> {
    const maxCheck = await query<{ maxScore: number }>(
        `SELECT a.max_score::FLOAT AS "maxScore"
     FROM assignment_submissions s
     JOIN assignments a ON a.id = s.assignment_id
     WHERE s.id = $1`,
        [input.submissionId]
    );

    if (maxCheck.rowCount === 0) {
        throw new DomainError('SUBMISSION_NOT_FOUND', 'Submission not found', 404);
    }
    if (input.score < 0 || input.score > maxCheck.rows[0].maxScore) {
        throw new DomainError(
            'INVALID_SCORE',
            `Score must be between 0 and ${maxCheck.rows[0].maxScore}`,
            400
        );
    }

    const res = await query<SubmissionDTO>(
        `UPDATE assignment_submissions
     SET score = $2,
         feedback = $3,
         status = 'graded',
         graded_by = $4,
         graded_at = NOW()
     WHERE id = $1
     RETURNING
       id,
       assignment_id AS "assignmentId",
       student_id AS "studentId",
       file_url AS "fileUrl",
       file_name AS "fileName",
       file_type AS "fileType",
       file_size_bytes AS "fileSizeBytes",
       status,
       score::FLOAT AS "score",
       feedback,
       graded_by AS "gradedBy",
       submitted_at AS "submittedAt",
       graded_at AS "gradedAt"`,
        [input.submissionId, input.score, input.feedback ?? null, input.instructorId]
    );
    return res.rows[0];
}

export async function getCourseGradeStats(
    courseId: string
): Promise<GradeDistributionDTO> {
    const res = await query<{
        totalSubmissions: number;
        gradedCount: number;
        averagePercentage: number;
        a: number;
        b: number;
        c: number;
        d: number;
        f: number;
    }>(
        `WITH pct AS (
       SELECT
         s.status,
         CASE
           WHEN s.status = 'graded' AND a.max_score > 0
           THEN (s.score / a.max_score) * 100
           ELSE NULL
         END AS score_pct
       FROM assignment_submissions s
       JOIN assignments a ON a.id = s.assignment_id
       WHERE a.course_id = $1
     )
     SELECT
       COUNT(*)::INT AS "totalSubmissions",
       COUNT(score_pct)::INT AS "gradedCount",
       COALESCE(ROUND(AVG(score_pct)), 0)::INT AS "averagePercentage",
       COUNT(*) FILTER (WHERE score_pct >= 90)::INT AS a,
       COUNT(*) FILTER (WHERE score_pct >= 80 AND score_pct < 90)::INT AS b,
       COUNT(*) FILTER (WHERE score_pct >= 70 AND score_pct < 80)::INT AS c,
       COUNT(*) FILTER (WHERE score_pct >= 60 AND score_pct < 70)::INT AS d,
       COUNT(*) FILTER (WHERE score_pct < 60)::INT AS f
     FROM pct`,
        [courseId]
    );

    const row = res.rows[0];
    return {
        totalSubmissions: row.totalSubmissions,
        gradedCount: row.gradedCount,
        averagePercentage: row.averagePercentage,
        buckets: { a: row.a, b: row.b, c: row.c, d: row.d, f: row.f },
    };
}