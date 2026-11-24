//Quizzes, questions, and attempts queries
import { getClient, query } from '../config/db';
import {
    QuizAttemptDTO,
    QuizDTO,
    QuizQuestionDTO,
} from '../../../shared/models';
import { DomainError } from './enrollment.model';

export async function getCourseQuizzes(courseId: string): Promise<QuizDTO[]> {
    const res = await query<QuizDTO>(
        `SELECT
       id,
       course_id AS "courseId",
       title,
       due_date AS "dueDate",
       time_limit_minutes AS "timeLimitMinutes",
       max_score::FLOAT AS "maxScore"
     FROM quizzes
     WHERE course_id = $1
     ORDER BY due_date ASC`,
        [courseId]
    );
    return res.rows;
}

export async function getQuizForStudent(quizId: string): Promise<{
    quiz: QuizDTO;
    questions: QuizQuestionDTO[];
} | null> {
    const quizRes = await query<QuizDTO>(
        `SELECT
       id,
       course_id AS "courseId",
       title,
       due_date AS "dueDate",
       time_limit_minutes AS "timeLimitMinutes",
       max_score::FLOAT AS "maxScore"
     FROM quizzes
     WHERE id = $1`,
        [quizId]
    );

    if (quizRes.rowCount === 0) return null;

    // Omit correct_option_index when serving questions to a student
    const questionsRes = await query<QuizQuestionDTO>(
        `SELECT
       id,
       quiz_id AS "quizId",
       question_text AS "questionText",
       options,
       points::FLOAT AS "points",
       order_index AS "orderIndex"
     FROM quiz_questions
     WHERE quiz_id = $1
     ORDER BY order_index ASC`,
        [quizId]
    );

    return {
        quiz: quizRes.rows[0],
        questions: questionsRes.rows,
    };
}

export async function submitQuizAttempt(
    quizId: string,
    studentId: string,
    answers: Record<string, number>
): Promise<QuizAttemptDTO> {
    const client = await getClient();

    try {
        await client.query('BEGIN');

        const questionsRes = await client.query<{
            id: string;
            correctOptionIndex: number;
            points: number;
        }>(
            `SELECT
         id,
         correct_option_index AS "correctOptionIndex",
         points::FLOAT AS "points"
       FROM quiz_questions
       WHERE quiz_id = $1`,
            [quizId]
        );

        if (questionsRes.rowCount === 0) {
            throw new DomainError('QUIZ_NOT_FOUND', 'Quiz not found or has no questions', 404);
        }

        let score = 0;
        for (const q of questionsRes.rows) {
            if (answers[q.id] === q.correctOptionIndex) {
                score += q.points;
            }
        }

        const attemptRes = await client.query<QuizAttemptDTO>(
            `INSERT INTO quiz_attempts (quiz_id, student_id, answers, score)
       VALUES ($1, $2, $3::jsonb, $4)
       RETURNING
         id,
         quiz_id AS "quizId",
         student_id AS "studentId",
         answers,
         score::FLOAT AS "score",
         submitted_at AS "submittedAt"`,
            [quizId, studentId, JSON.stringify(answers), score]
        );

        await client.query('COMMIT');
        return attemptRes.rows[0];
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

export async function getStudentQuizAttempts(
    studentId: string
): Promise<QuizAttemptDTO[]> {
    const res = await query<QuizAttemptDTO>(
        `SELECT
       id,
       quiz_id AS "quizId",
       student_id AS "studentId",
       answers,
       score::FLOAT AS "score",
       submitted_at AS "submittedAt"
     FROM quiz_attempts
     WHERE student_id = $1
     ORDER BY submitted_at DESC`,
        [studentId]
    );
    return res.rows;
}