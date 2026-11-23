// S3, S4 (read) and I2, I3 (manage) · Courses, modules, materials and student progress
import { Request, Response } from 'express';
import { getClient, query } from '../config/db';
import {
    assertCourseManage,
    assertCourseRead,
    getMaterialCourseId,
    getModuleCourseId,
} from '../services/access.service';
import {
    assertDateOrder,
    duplicateCourse,
    getCourseDetails,
    parseCourseInput,
    publishChecklist,
    updateCourse,
} from '../services/course.service';
import { audit, logActivity } from '../services/events.service';
import { listStudentAssessments, studentCourseProgress } from '../services/progress.service';
import {
    DomainError,
    badRequest,
    forbidden,
    notFound,
    oneOf,
    optionalNumber,
    requireString,
    str,
    uuidArray,
} from '../utils/http';

const MATERIAL_TYPES = ['video', 'reading', 'file', 'link'] as const;
type MaterialType = (typeof MATERIAL_TYPES)[number];

const MATERIAL_COLS = `
  l.id, l.course_id AS "courseId", l.module_id AS "moduleId", l.type, l.title, l.content, l.material_url AS "materialUrl",
  l.file_type AS "fileType", l.file_size_bytes AS "fileSizeBytes", l.duration_minutes AS "durationMin",
  l.order_index AS "orderIndex", l.is_published AS "isPublished", l.attachments
`;

interface MaterialRow {
    id: string;
    courseId: string;
    moduleId: string | null;
    type: MaterialType;
    title: string;
    content: string | null;
    materialUrl: string | null;
    fileType: string | null;
    fileSizeBytes: number | null;
    durationMin: number;
    orderIndex: number;
    isPublished: boolean;
    attachments: unknown[];
}

/** Shape from the S4 spec: { type, title, body | url | fileUrl, durationMin, attachments[] } */
function materialOut(m: MaterialRow) {
    return {
        id: m.id,
        courseId: m.courseId,
        moduleId: m.moduleId,
        type: m.type,
        title: m.title,
        body: m.type === 'reading' ? m.content : null,
        url: m.type === 'video' || m.type === 'link' ? m.materialUrl : null,
        fileUrl: m.type === 'file' ? m.materialUrl : null,
        fileType: m.fileType,
        fileSizeBytes: m.fileSizeBytes,
        durationMin: m.durationMin,
        orderIndex: m.orderIndex,
        isPublished: m.isPublished,
        attachments: m.attachments ?? [],
    };
}

// ─── Read (students, owners, admins) ────────────────────────────────────────

/** GET /api/courses/:id — header, instructor, dates (+ the student's progress & enrollment id) */
export async function getCourse(req: Request, res: Response) {
    const user = req.user!;
    const { enrollmentId } = await assertCourseRead(user, req.params.id);
    const course = await getCourseDetails(req.params.id);

    const instructor = course.instructorId
        ? (
            await query(
                `SELECT id, full_name AS "fullName", email, department, avatar_url AS "avatarUrl" FROM users WHERE id = $1`,
                [course.instructorId]
            )
        ).rows[0] ?? null
        : null;

    let studentView = {};
    if (user.role === 'student') {
        await query(`UPDATE enrollments SET last_opened_at = NOW() WHERE id = $1`, [enrollmentId]);
        const progress = (await studentCourseProgress(user.id, [course.id])).get(course.id);
        const current = await query<{ id: string }>(
            `SELECT l.id FROM material_activity ma JOIN lessons l ON l.id = ma.lesson_id
       WHERE ma.student_id = $1 AND l.course_id = $2 AND l.is_published
       ORDER BY ma.opened_at DESC LIMIT 1`,
            [user.id, course.id]
        );
        studentView = { enrollmentId, progress, currentMaterialId: current.rows[0]?.id ?? null };
    }

    res.json({ ...course, instructor, ...studentView });
}

/** GET /api/courses/:id/modules?include=materials,assessments */
export async function getModules(req: Request, res: Response) {
    const user = req.user!;
    await assertCourseRead(user, req.params.id);
    const courseId = req.params.id;
    const include = (str(req.query.include) ?? 'materials,assessments').split(',').map((s) => s.trim());
    const isStudent = user.role === 'student';

    const modules = (
        await query<{ id: string; title: string; orderIndex: number }>(
            `SELECT id, title, order_index AS "orderIndex" FROM modules WHERE course_id = $1 ORDER BY order_index, created_at`,
            [courseId]
        )
    ).rows;

    let materials: (ReturnType<typeof materialOut> & { isCompleted?: boolean })[] = [];
    if (include.includes('materials')) {
        const rows = await query<MaterialRow & { isCompleted: boolean }>(
            `SELECT ${MATERIAL_COLS}, (lp.id IS NOT NULL) AS "isCompleted"
       FROM lessons l
       LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.student_id = $2
       WHERE l.course_id = $1 ${isStudent ? 'AND l.is_published' : ''}
       ORDER BY l.order_index, l.created_at`,
            [courseId, user.id]
        );
        materials = rows.rows.map((r) => ({ ...materialOut(r), isCompleted: r.isCompleted }));
    }

    let assessments: Record<string, unknown>[] = [];
    if (include.includes('assessments')) {
        if (isStudent) {
            const items = await listStudentAssessments(user.id, { courseId });
            const moduleOf = await query<{ id: string; moduleId: string | null; orderIndex: number }>(
                `SELECT id, module_id AS "moduleId", order_index AS "orderIndex" FROM assessments_v WHERE course_id = $1`,
                [courseId]
            );
            const mod = new Map(moduleOf.rows.map((r) => [r.id, r]));
            assessments = items.map((a) => ({
                id: a.id,
                type: a.type,
                title: a.title,
                moduleId: mod.get(a.id)?.moduleId ?? null,
                orderIndex: mod.get(a.id)?.orderIndex ?? 0,
                dueDate: a.dueDate,
                status: a.status,
                score: a.score,
                maxScore: a.maxScore,
                timeLimitMinutes: a.timeLimitMinutes,
            }));
        } else {
            const rows = await query(
                `SELECT a.id, a.type, a.title, a.module_id AS "moduleId", a.order_index AS "orderIndex",
                a.due_date AS "dueDate", a.available_from AS "availableFrom", a.is_published AS "isPublished",
                a.max_score::FLOAT AS "maxScore", a.weight::FLOAT AS weight, a.time_limit_minutes AS "timeLimitMinutes",
                (SELECT COUNT(*)::INT FROM assessment_results_v r WHERE r.assessment_id = a.id) AS "submissionCount"
         FROM assessments_v a WHERE a.course_id = $1 ORDER BY a.order_index, a.due_date`,
                [courseId]
            );
            assessments = rows.rows;
        }
    }

    const result = modules.map((m) => {
        const mm = materials.filter((x) => x.moduleId === m.id);
        const ma = assessments.filter((x) => x.moduleId === m.id);
        return {
            ...m,
            materials: mm,
            assessments: ma,
            materialCount: mm.length,
            completedCount: mm.filter((x) => x.isCompleted).length,
            durationMin: mm.reduce((s, x) => s + (x.durationMin ?? 0), 0),
        };
    });
    // Assessments not attached to any module
    const unassigned = assessments.filter((x) => !x.moduleId || !modules.some((m) => m.id === x.moduleId));

    res.json({ courseId, modules: result, unassignedAssessments: unassigned });
}

/** GET /api/materials/:id → { type, title, body | url | fileUrl, durationMin, attachments[], moduleId, prev, next } */
export async function getMaterial(req: Request, res: Response) {
    const user = req.user!;
    const courseId = await getMaterialCourseId(req.params.id);
    const { enrollmentId } = await assertCourseRead(user, courseId);
    const isStudent = user.role === 'student';

    const ordered = await query<MaterialRow>(
        `SELECT ${MATERIAL_COLS}
     FROM lessons l LEFT JOIN modules m ON m.id = l.module_id
     WHERE l.course_id = $1 ${isStudent ? 'AND l.is_published' : ''}
     ORDER BY m.order_index NULLS LAST, m.created_at, l.order_index, l.created_at`,
        [courseId]
    );
    const idx = ordered.rows.findIndex((r) => r.id === req.params.id);
    if (idx === -1) throw notFound('Material'); // unpublished, seen by a student
    const m = ordered.rows[idx];
    const brief = (r?: MaterialRow) => (r ? { id: r.id, title: r.title, type: r.type, moduleId: r.moduleId } : null);

    let studentState = {};
    if (isStudent) {
        const st = await query<{ positionSeconds: number }>(
            `INSERT INTO material_activity (student_id, lesson_id) VALUES ($1, $2)
       ON CONFLICT (student_id, lesson_id) DO UPDATE SET opened_at = NOW()
       RETURNING position_seconds AS "positionSeconds"`,
            [user.id, m.id]
        );
        await query(`UPDATE enrollments SET last_opened_at = NOW() WHERE id = $1`, [enrollmentId]);
        await logActivity(user.id, courseId, 'material_opened');
        const done = await query(`SELECT 1 FROM lesson_progress WHERE student_id = $1 AND lesson_id = $2`, [user.id, m.id]);
        studentState = {
            enrollmentId,
            isCompleted: (done.rowCount ?? 0) > 0,
            positionSeconds: st.rows[0].positionSeconds,
        };
    }

    const unavailable = (m.type !== 'reading' && !m.materialUrl) || (m.type === 'reading' && !m.content);
    res.json({
        ...materialOut(m),
        isAvailable: !unavailable,
        prev: brief(ordered.rows[idx - 1]),
        next: brief(ordered.rows[idx + 1]),
        ...studentState,
    });
}

/** PATCH /api/enrollments/:id/progress { materialId, completed?, positionSeconds? } */
export async function updateProgress(req: Request, res: Response) {
    const user = req.user!;
    const enr = await query<{ studentId: string; courseId: string }>(
        `SELECT student_id AS "studentId", course_id AS "courseId" FROM enrollments WHERE id = $1`,
        [req.params.id]
    );
    if (!enr.rows[0]) throw notFound('Enrollment');
    if (enr.rows[0].studentId !== user.id) throw forbidden();
    const { courseId } = enr.rows[0];
    await assertCourseRead(user, courseId);

    const materialId = requireString(req.body.materialId, 'materialId');
    const mat = await query<{ durationMin: number }>(
        `SELECT duration_minutes AS "durationMin" FROM lessons WHERE id = $1 AND course_id = $2 AND is_published`,
        [materialId, courseId]
    );
    if (!mat.rows[0]) throw notFound('Material');

    const position = optionalNumber(req.body.positionSeconds, 'positionSeconds', { min: 0, integer: true });
    if (position !== undefined) {
        await query(
            `INSERT INTO material_activity (student_id, lesson_id, position_seconds) VALUES ($1, $2, $3)
       ON CONFLICT (student_id, lesson_id) DO UPDATE SET position_seconds = EXCLUDED.position_seconds, opened_at = NOW()`,
            [user.id, materialId, position]
        );
    }

    if (req.body.completed === true) {
        const ins = await query(
            `INSERT INTO lesson_progress (student_id, lesson_id) VALUES ($1, $2) ON CONFLICT (student_id, lesson_id) DO NOTHING`,
            [user.id, materialId]
        );
        if ((ins.rowCount ?? 0) > 0) await logActivity(user.id, courseId, 'material_completed', mat.rows[0].durationMin);
    } else if (req.body.completed === false) {
        await query(`DELETE FROM lesson_progress WHERE student_id = $1 AND lesson_id = $2`, [user.id, materialId]);
    }

    const progress = (await studentCourseProgress(user.id, [courseId])).get(courseId)!;
    const completed = await query(`SELECT 1 FROM lesson_progress WHERE student_id = $1 AND lesson_id = $2`, [user.id, materialId]);
    res.json({
        materialId,
        completed: (completed.rowCount ?? 0) > 0,
        positionSeconds: position,
        ...progress,
    });
}

// ─── Manage (course owner or admin) ─────────────────────────────────────────

/** POST /api/courses { title } → Draft owned by the instructor */
export async function createCourse(req: Request, res: Response) {
    const user = req.user!;
    const title = requireString(req.body.title, 'Title', { max: 80 });
    const created = await query<{ id: string }>(
        `INSERT INTO courses (title, instructor_id, status, created_by) VALUES ($1, $2, 'draft', $2) RETURNING id`,
        [title, user.role === 'instructor' ? user.id : null]
    );
    await audit(user, 'course.created', { type: 'course', id: created.rows[0].id, label: title });
    res.status(201).json(await getCourseDetails(created.rows[0].id));
}

/** PATCH /api/courses/:id — Details & Settings steps of the builder */
export async function updateCourseDetails(req: Request, res: Response) {
    const user = req.user!;
    const course = await assertCourseManage(user, req.params.id);
    const input = await parseCourseInput(req.body, user.role === 'admin');
    assertDateOrder(input.startDate ?? course.startDate, input.endDate ?? course.endDate);
    await updateCourse(course.id, input);
    res.json(await getCourseDetails(course.id));
}

/** POST /api/courses/:id/publish — 422 lists missing checklist items */
export async function publishCourse(req: Request, res: Response) {
    const user = req.user!;
    const course = await assertCourseManage(user, req.params.id);
    const missing = await publishChecklist(course.id);
    if (missing.length > 0) {
        throw Object.assign(
            new DomainError('PUBLISH_CHECKLIST_FAILED', 'The course is not ready to publish', 422),
            { details: { missing } }
        );
    }
    await updateCourse(course.id, { status: 'active' });
    await audit(user, 'course.published', { type: 'course', id: course.id, label: course.code ?? course.title });
    res.json(await getCourseDetails(course.id));
}

/** POST /api/courses/:id/unpublish { confirm } — asks for confirmation when students are enrolled */
export async function unpublishCourse(req: Request, res: Response) {
    const user = req.user!;
    const course = await assertCourseManage(user, req.params.id);
    if (course.status !== 'active') throw new DomainError('NOT_PUBLISHED', 'Only published courses can be unpublished', 409);
    const enrolled = await query<{ n: number }>(`SELECT COUNT(*)::INT AS n FROM enrollments WHERE course_id = $1`, [course.id]);
    if (enrolled.rows[0].n > 0 && req.body?.confirm !== true) {
        throw Object.assign(
            new DomainError(
                'CONFIRMATION_REQUIRED',
                `${enrolled.rows[0].n} enrolled students will lose access until you publish again`,
                409
            ),
            { details: { enrolledCount: enrolled.rows[0].n } }
        );
    }
    await updateCourse(course.id, { status: 'draft' });
    await audit(user, 'course.unpublished', { type: 'course', id: course.id, label: course.code ?? course.title });
    res.json(await getCourseDetails(course.id));
}

/** POST /api/courses/:id/duplicate */
export async function duplicate(req: Request, res: Response) {
    const user = req.user!;
    const course = await assertCourseManage(user, req.params.id, { allowArchived: true });
    const newId = await duplicateCourse(course.id, user.id);
    await audit(user, 'course.duplicated', { type: 'course', id: newId, label: course.title });
    res.status(201).json(await getCourseDetails(newId));
}

/** POST /api/courses/:id/modules { title } */
export async function createModule(req: Request, res: Response) {
    const course = await assertCourseManage(req.user!, req.params.id);
    const title = requireString(req.body.title, 'Title', { max: 200 });
    const created = await query(
        `INSERT INTO modules (course_id, title, order_index)
     VALUES ($1, $2, (SELECT COALESCE(MAX(order_index), 0) + 1 FROM modules WHERE course_id = $1))
     RETURNING id, course_id AS "courseId", title, order_index AS "orderIndex", created_at AS "createdAt"`,
        [course.id, title]
    );
    await touchCourse(course.id);
    res.status(201).json(created.rows[0]);
}

/** PATCH /api/modules/:id { title } */
export async function updateModule(req: Request, res: Response) {
    const courseId = await getModuleCourseId(req.params.id);
    await assertCourseManage(req.user!, courseId);
    const title = requireString(req.body.title, 'Title', { max: 200 });
    const r = await query(
        `UPDATE modules SET title = $2 WHERE id = $1 RETURNING id, course_id AS "courseId", title, order_index AS "orderIndex"`,
        [req.params.id, title]
    );
    await touchCourse(courseId);
    res.json(r.rows[0]);
}

/** DELETE /api/modules/:id — blocked if it holds an assessment with submissions */
export async function deleteModule(req: Request, res: Response) {
    const courseId = await getModuleCourseId(req.params.id);
    await assertCourseManage(req.user!, courseId);
    const used = await query(
        `SELECT 1 FROM assessments_v a JOIN assessment_results_v r ON r.assessment_id = a.id WHERE a.module_id = $1 LIMIT 1`,
        [req.params.id]
    );
    if ((used.rowCount ?? 0) > 0) {
        throw new DomainError(
            'MODULE_HAS_SUBMISSIONS',
            'This module contains an assessment with submissions and cannot be deleted',
            409
        );
    }
    const client = await getClient();
    try {
        await client.query('BEGIN');
        await client.query(`DELETE FROM assignments WHERE module_id = $1`, [req.params.id]);
        await client.query(`DELETE FROM quizzes WHERE module_id = $1`, [req.params.id]);
        await client.query(`DELETE FROM modules WHERE id = $1`, [req.params.id]); // materials cascade
        await client.query('COMMIT');
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
    await touchCourse(courseId);
    res.status(204).end();
}

/** PATCH /api/modules/reorder { courseId, moduleIds[] } */
export async function reorderModules(req: Request, res: Response) {
    const courseId = requireString(req.body.courseId, 'courseId');
    await assertCourseManage(req.user!, courseId);
    const ids = uuidArray(req.body.moduleIds, 'moduleIds');
    const check = await query<{ n: number }>(
        `SELECT COUNT(*)::INT AS n FROM modules WHERE course_id = $1 AND id = ANY($2::uuid[])`,
        [courseId, ids]
    );
    if (check.rows[0].n !== ids.length) throw badRequest('All modules must belong to the course');
    await query(
        `UPDATE modules m SET order_index = o.idx
     FROM UNNEST($1::uuid[]) WITH ORDINALITY AS o(id, idx) WHERE m.id = o.id`,
        [ids]
    );
    await touchCourse(courseId);
    res.json({ courseId, moduleIds: ids });
}

/** PATCH /api/materials/reorder { moduleId, materialIds[] } — also moves materials into moduleId */
export async function reorderMaterials(req: Request, res: Response) {
    const moduleId = requireString(req.body.moduleId, 'moduleId');
    const courseId = await getModuleCourseId(moduleId);
    await assertCourseManage(req.user!, courseId);
    const ids = uuidArray(req.body.materialIds, 'materialIds');
    const check = await query<{ n: number }>(
        `SELECT COUNT(*)::INT AS n FROM lessons WHERE course_id = $1 AND id = ANY($2::uuid[])`,
        [courseId, ids]
    );
    if (check.rows[0].n !== ids.length) throw badRequest('All materials must belong to the same course');
    await query(
        `UPDATE lessons l SET order_index = o.idx, module_id = $2
     FROM UNNEST($1::uuid[]) WITH ORDINALITY AS o(id, idx) WHERE l.id = o.id`,
        [ids, moduleId]
    );
    await touchCourse(courseId);
    res.json({ moduleId, materialIds: ids });
}

async function parseMaterialInput(body: Record<string, unknown>, partial: boolean, currentType?: MaterialType) {
    const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
    const out: Record<string, unknown> = {};
    const type = (oneOf(body.type, MATERIAL_TYPES, 'type') ?? currentType) as MaterialType | undefined;
    if (!type) throw badRequest('type is required (video, reading, file or link)');
    if (has('type')) out.type = type;
    if (!partial || has('title')) out.title = requireString(body.title, 'Title', { max: 200 });
    if (has('durationMin') || !partial) {
        out.duration_minutes = optionalNumber(body.durationMin, 'durationMin', { min: 0, integer: true }) ?? 0;
    }
    if (has('isPublished')) out.is_published = body.isPublished === true;
    if (has('attachments')) {
        if (!Array.isArray(body.attachments)) throw badRequest('attachments must be an array');
        out.attachments = JSON.stringify(body.attachments);
    }

    if (type === 'reading' && (has('body') || !partial)) {
        out.content = requireString(body.body, 'Body');
        out.material_url = null;
        out.file_type = null;
        out.file_size_bytes = null;
    }
    if ((type === 'video' || type === 'link') && (has('url') || !partial)) {
        const url = requireString(body.url, 'URL');
        if (!/^https?:\/\//i.test(url) && !url.startsWith('/uploads/')) throw badRequest('URL must start with http(s)://');
        out.material_url = url;
        out.file_type = null;
        out.file_size_bytes = null;
    }
    if (type === 'file' && (has('fileId') || !partial)) {
        const fileId = requireString(body.fileId, 'fileId');
        const up = await query<{ url: string; fileType: string; size: number }>(
            `SELECT url, file_type AS "fileType", file_size_bytes AS size FROM uploads WHERE id = $1`,
            [fileId]
        );
        if (!up.rows[0]) throw badRequest('Uploaded file not found');
        if (!['PDF', 'DOCX', 'PPTX', 'ZIP'].includes(up.rows[0].fileType)) {
            throw badRequest('Only PDF, DOCX, PPTX or ZIP files', 'INVALID_FILE_TYPE');
        }
        out.material_url = up.rows[0].url;
        out.file_type = up.rows[0].fileType;
        out.file_size_bytes = up.rows[0].size;
    }
    return out;
}

/** POST /api/modules/:id/materials { type, title, url | body | fileId, durationMin, isPublished } */
export async function createMaterial(req: Request, res: Response) {
    const moduleId = req.params.id;
    const courseId = await getModuleCourseId(moduleId);
    await assertCourseManage(req.user!, courseId);
    const input = await parseMaterialInput(req.body, false);
    const isPublished = req.body.isPublished === undefined ? false : req.body.isPublished === true;

    const created = await query<MaterialRow>(
        `INSERT INTO lessons (course_id, module_id, type, title, content, material_url, file_type, file_size_bytes,
                          duration_minutes, is_published, attachments, order_index)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, COALESCE($11::jsonb, '[]'::jsonb),
             (SELECT COALESCE(MAX(order_index), 0) + 1 FROM lessons WHERE module_id = $2))
     RETURNING id`,
        [
            courseId,
            moduleId,
            input.type ?? req.body.type,
            input.title,
            input.content ?? null,
            input.material_url ?? null,
            input.file_type ?? null,
            input.file_size_bytes ?? null,
            input.duration_minutes,
            isPublished,
            input.attachments ?? null,
        ]
    );
    await touchCourse(courseId);
    res.status(201).json(await materialById(created.rows[0].id));
}

/** PATCH /api/materials/:id — any subset of the create fields (autosave) */
export async function updateMaterial(req: Request, res: Response) {
    const courseId = await getMaterialCourseId(req.params.id);
    await assertCourseManage(req.user!, courseId);
    const current = await materialById(req.params.id);
    const input = await parseMaterialInput(req.body, true, current.type);
    const entries = Object.entries(input);
    if (entries.length > 0) {
        const sets = entries.map(([k], i) => `${k} = $${i + 2}${k === 'attachments' ? '::jsonb' : ''}`);
        await query(`UPDATE lessons SET ${sets.join(', ')} WHERE id = $1`, [req.params.id, ...entries.map(([, v]) => v)]);
    }
    await touchCourse(courseId);
    res.json(await materialById(req.params.id));
}

/** DELETE /api/materials/:id */
export async function deleteMaterial(req: Request, res: Response) {
    const courseId = await getMaterialCourseId(req.params.id);
    await assertCourseManage(req.user!, courseId);
    await query(`DELETE FROM lessons WHERE id = $1`, [req.params.id]);
    await touchCourse(courseId);
    res.status(204).end();
}

async function materialById(id: string) {
    const r = await query<MaterialRow>(`SELECT ${MATERIAL_COLS} FROM lessons l WHERE l.id = $1`, [id]);
    if (!r.rows[0]) throw notFound('Material');
    return materialOut(r.rows[0]);
}

/** "Last saved" timestamp for the builder */
async function touchCourse(courseId: string) {
    await query(`UPDATE courses SET updated_at = NOW() WHERE id = $1`, [courseId]);
}
