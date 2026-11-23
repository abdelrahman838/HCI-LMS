// Course create/update/duplicate/publish rules shared by instructor (I2/I3) and admin (AD4/AD5) endpoints
import { PoolClient } from 'pg';
import { getClient, query } from '../config/db';
import { badRequest, optionalDate, optionalNumber, str } from '../utils/http';

export const COURSE_COLS = `
  c.id, c.code, c.title, c.description, c.category, c.syllabus, c.schedule,
  c.instructor_id AS "instructorId", u.full_name AS "instructorName",
  c.capacity, c.start_date AS "startDate", c.end_date AS "endDate", c.status,
  c.cover_theme AS "coverTheme", c.cover_url AS "coverUrl",
  c.late_penalty_pct::FLOAT AS "latePenaltyPct", c.published_at AS "publishedAt",
  c.created_at AS "createdAt", c.updated_at AS "updatedAt",
  (SELECT COUNT(*)::INT FROM enrollments e WHERE e.course_id = c.id) AS "enrolledCount",
  (SELECT COUNT(*)::INT FROM modules m WHERE m.course_id = c.id) AS "moduleCount",
  (SELECT COUNT(*)::INT FROM lessons l WHERE l.course_id = c.id) AS "materialCount"
`;

export async function getCourseDetails(courseId: string) {
    const res = await query(
        `SELECT ${COURSE_COLS} FROM courses c LEFT JOIN users u ON u.id = c.instructor_id WHERE c.id = $1`,
        [courseId]
    );
    return res.rows[0];
}

/** Normalises status input: the design says "Published", the DB enum says 'active'. */
export function parseCourseStatus(v: unknown): 'draft' | 'active' | 'archived' | undefined {
    const s = str(v)?.toLowerCase();
    if (s === undefined) return undefined;
    if (s === 'published' || s === 'active') return 'active';
    if (s === 'draft' || s === 'archived') return s;
    throw badRequest('status must be draft, published or archived');
}

export interface CourseInput {
    title?: string;
    code?: string | null;
    category?: string | null;
    description?: string | null;
    syllabus?: string | null;
    schedule?: string | null;
    coverUrl?: string | null;
    coverTheme?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    latePenaltyPct?: number;
    capacity?: number;
    instructorId?: string | null;
    status?: 'draft' | 'active' | 'archived';
}

/** Validates the AD5 / I3-details field rules. `admin` enables capacity, instructor and status. */
export async function parseCourseInput(body: Record<string, unknown>, admin: boolean): Promise<CourseInput> {
    const out: CourseInput = {};
    const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);

    if (has('title')) {
        const t = str(body.title);
        if (!t) throw badRequest('Title is required');
        if (t.length > 80) throw badRequest('Title must be at most 80 characters');
        out.title = t;
    }
    if (has('code')) {
        const c = str(body.code)?.toUpperCase() ?? null;
        if (c !== null && !/^[A-Z0-9]{2,20}$/.test(c)) {
            throw badRequest('Code must be letters and numbers only, e.g. CS201', 'INVALID_COURSE_CODE');
        }
        out.code = c;
    }
    if (has('category')) out.category = str(body.category) ?? null;
    if (has('description')) {
        const d = str(body.description) ?? null;
        if (d && d.length > 1000) throw badRequest('Description must be at most 1000 characters');
        out.description = d;
    }
    if (has('syllabus')) out.syllabus = str(body.syllabus) ?? null;
    if (has('schedule')) out.schedule = str(body.schedule) ?? null;
    if (has('coverTheme')) out.coverTheme = str(body.coverTheme) ?? null;
    if (has('coverUrl')) out.coverUrl = str(body.coverUrl) ?? null;
    if (has('coverFileId')) {
        const id = str(body.coverFileId);
        if (id) {
            const up = await query<{ url: string; fileType: string; size: number }>(
                `SELECT url, file_type AS "fileType", file_size_bytes AS size FROM uploads WHERE id = $1`,
                [id]
            );
            if (!up.rows[0]) throw badRequest('Cover file not found');
            if (!['JPG', 'JPEG', 'PNG'].includes(up.rows[0].fileType)) throw badRequest('Cover must be a JPG or PNG image');
            if (up.rows[0].size > 5 * 1024 * 1024) throw badRequest('Cover image must be 5 MB or smaller');
            out.coverUrl = up.rows[0].url;
        } else out.coverUrl = null;
    }
    if (has('startDate')) out.startDate = optionalDate(body.startDate, 'Start date') ?? null;
    if (has('endDate')) out.endDate = optionalDate(body.endDate, 'End date') ?? null;
    if (has('latePenaltyPct')) out.latePenaltyPct = optionalNumber(body.latePenaltyPct, 'Late penalty', { min: 0, max: 100 });

    if (admin) {
        if (has('capacity')) out.capacity = optionalNumber(body.capacity, 'Capacity', { min: 1, max: 1000, integer: true });
        if (has('instructorId')) {
            const id = str(body.instructorId) ?? null;
            if (id) {
                const ins = await query(`SELECT 1 FROM users WHERE id = $1 AND role = 'instructor' AND status = 'active'`, [id]);
                if (ins.rowCount === 0) throw badRequest('Instructor must be an active instructor account');
            }
            out.instructorId = id;
        }
        if (has('status')) out.status = parseCourseStatus(body.status);
    }
    return out;
}

const COLUMN: Record<keyof CourseInput, string> = {
    title: 'title',
    code: 'code',
    category: 'category',
    description: 'description',
    syllabus: 'syllabus',
    schedule: 'schedule',
    coverUrl: 'cover_url',
    coverTheme: 'cover_theme',
    startDate: 'start_date',
    endDate: 'end_date',
    latePenaltyPct: 'late_penalty_pct',
    capacity: 'capacity',
    instructorId: 'instructor_id',
    status: 'status',
};

type Queryable = { query: (text: string, params?: unknown[]) => Promise<unknown> };

export async function updateCourse(courseId: string, input: CourseInput, db: Queryable | PoolClient = { query }) {
    const sets: string[] = [];
    const params: unknown[] = [courseId];
    for (const [k, v] of Object.entries(input)) {
        if (v === undefined) continue;
        params.push(v);
        sets.push(`${COLUMN[k as keyof CourseInput]} = $${params.length}`);
    }
    if (input.status === 'active') sets.push('published_at = COALESCE(published_at, NOW())');
    if (sets.length === 0) return;
    sets.push('updated_at = NOW()');
    await db.query(`UPDATE courses SET ${sets.join(', ')} WHERE id = $1`, params);
}

/** I2 publish rule (+ AD5 "instructor required to publish"). Returns the list of missing items. */
export async function publishChecklist(courseId: string): Promise<string[]> {
    const res = await query<{
        title: string | null;
        description: string | null;
        instructorId: string | null;
        modulesWithPublished: number;
        endBeforeStart: boolean;
    }>(
        `SELECT c.title, c.description, c.instructor_id AS "instructorId",
            (SELECT COUNT(DISTINCT m.id)::INT FROM modules m JOIN lessons l ON l.module_id = m.id AND l.is_published
             WHERE m.course_id = c.id) AS "modulesWithPublished",
            (c.start_date IS NOT NULL AND c.end_date IS NOT NULL AND c.end_date <= c.start_date) AS "endBeforeStart"
     FROM courses c WHERE c.id = $1`,
        [courseId]
    );
    const c = res.rows[0];
    const missing: string[] = [];
    if (!c.title) missing.push('title');
    if (!c.description) missing.push('description');
    if (!c.instructorId) missing.push('instructor');
    if (c.modulesWithPublished < 1) missing.push('module_with_published_material');
    if (c.endBeforeStart) missing.push('valid_dates');
    return missing;
}

/** Copies a course with its modules, materials, assessments and questions as a new Draft. */
export async function duplicateCourse(courseId: string, createdBy: string): Promise<string> {
    const client = await getClient();
    try {
        await client.query('BEGIN');
        const copy = await client.query<{ id: string }>(
            `INSERT INTO courses (code, title, description, category, syllabus, schedule, instructor_id, capacity,
                            start_date, end_date, status, cover_theme, cover_url, late_penalty_pct, created_by)
       SELECT NULL, LEFT(title || ' (copy)', 200), description, category, syllabus, schedule, instructor_id, capacity,
              start_date, end_date, 'draft', cover_theme, cover_url, late_penalty_pct, $2
       FROM courses WHERE id = $1
       RETURNING id`,
            [courseId, createdBy]
        );
        const newId = copy.rows[0].id;

        const mods = await client.query<{ id: string }>(`SELECT id FROM modules WHERE course_id = $1`, [courseId]);
        const moduleMap = new Map<string, string>();
        for (const m of mods.rows) {
            const nm = await client.query<{ id: string }>(
                `INSERT INTO modules (course_id, title, order_index) SELECT $2, title, order_index FROM modules WHERE id = $1 RETURNING id`,
                [m.id, newId]
            );
            moduleMap.set(m.id, nm.rows[0].id);
        }
        const mapJson = JSON.stringify(Object.fromEntries(moduleMap));

        await client.query(
            `INSERT INTO lessons (course_id, module_id, type, title, content, material_url, file_type, file_size_bytes,
                            duration_minutes, order_index, is_published, attachments)
       SELECT $2, ($3::jsonb ->> module_id::TEXT)::uuid, type, title, content, material_url, file_type, file_size_bytes,
              duration_minutes, order_index, is_published, attachments
       FROM lessons WHERE course_id = $1`,
            [courseId, newId, mapJson]
        );
        await client.query(
            `INSERT INTO assignments (course_id, module_id, title, description, available_from, due_date, max_score,
                                is_published, allowed_file_types, max_file_size_mb, max_attempts, rubric, attachments, weight, order_index)
       SELECT $2, ($3::jsonb ->> module_id::TEXT)::uuid, title, description, available_from, due_date, max_score,
              FALSE, allowed_file_types, max_file_size_mb, max_attempts, rubric, attachments, weight, order_index
       FROM assignments WHERE course_id = $1`,
            [courseId, newId, mapJson]
        );
        const quizzes = await client.query<{ id: string }>(`SELECT id FROM quizzes WHERE course_id = $1`, [courseId]);
        for (const q of quizzes.rows) {
            const nq = await client.query<{ id: string }>(
                `INSERT INTO quizzes (course_id, module_id, title, description, available_from, due_date, time_limit_minutes,
                              max_score, is_published, max_attempts, weight, order_index)
         SELECT $2, ($3::jsonb ->> module_id::TEXT)::uuid, title, description, available_from, due_date, time_limit_minutes,
                max_score, FALSE, max_attempts, weight, order_index
         FROM quizzes WHERE id = $1 RETURNING id`,
                [q.id, newId, mapJson]
            );
            await client.query(
                `INSERT INTO quiz_questions (quiz_id, type, question_text, options, correct_option_index, points, order_index)
         SELECT $2, type, question_text, options, correct_option_index, points, order_index FROM quiz_questions WHERE quiz_id = $1`,
                [q.id, nq.rows[0].id]
            );
        }
        await client.query('COMMIT');
        return newId;
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

/** Validates date order once both are known (DB CHECK also enforces it). */
export function assertDateOrder(start?: string | null, end?: string | null) {
    if (start && end && new Date(end) <= new Date(start)) {
        throw badRequest('End date must be after the start date', 'INVALID_DATES');
    }
}
