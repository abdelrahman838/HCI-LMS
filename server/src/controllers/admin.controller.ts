// AD1–AD6 · Admin dashboard, users, courses, enrollments
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Request, Response } from 'express';
import { getClient, query } from '../config/db';
import { config } from '../config/env';
import { AuthUser } from '../middlewares/auth';
import { enrollStudentsSafe, getEnrolledStudents } from '../models/enrollment.model';
import { createPasswordResetToken } from '../models/user.model';
import { getCourseRow } from '../services/access.service';
import {
    COURSE_COLS,
    assertDateOrder,
    duplicateCourse,
    getCourseDetails,
    parseCourseInput,
    publishChecklist,
    updateCourse,
} from '../services/course.service';
import { audit, notify, sendEmail } from '../services/events.service';
import {
    DomainError,
    EMAIL_RE,
    badRequest,
    conflict,
    getPagination,
    notFound,
    oneOf,
    requireString,
    str,
    uuidArray,
} from '../utils/http';

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

const USER_COLS = `
  u.id, u.full_name AS "fullName", u.email, u.role, u.status, u.department, u.avatar_url AS "avatarUrl",
  u.rejection_reason AS "rejectionReason", u.last_active_at AS "lastActiveAt",
  u.created_at AS "createdAt", u.updated_at AS "updatedAt",
  (SELECT COUNT(*)::INT FROM enrollments e WHERE e.student_id = u.id) AS "enrollmentCount",
  (SELECT COUNT(*)::INT FROM courses c WHERE c.instructor_id = u.id) AS "courseCount"
`;

interface AdminUserRow {
    id: string;
    fullName: string;
    email: string;
    role: 'student' | 'instructor' | 'admin';
    status: 'pending' | 'active' | 'deactivated' | 'rejected';
    [key: string]: unknown;
}

async function userById(id: string): Promise<AdminUserRow> {
    const r = await query<AdminUserRow>(`SELECT ${USER_COLS} FROM users u WHERE u.id = $1`, [id]);
    if (!r.rows[0]) throw notFound('User');
    return r.rows[0];
}

async function issueResetLink(user: { id: string; email: string }, subject: string, intro: string) {
    const token = crypto.randomBytes(32).toString('hex');
    await createPasswordResetToken(user.id, sha256(token), new Date(Date.now() + 72 * 3600 * 1000));
    sendEmail(user.email, subject, `${intro}\n${config.clientUrl}/reset-password?token=${token}`);
}

// ─── AD1 · Dashboard ────────────────────────────────────────────────────────

/** GET /api/admin/dashboard */
export async function dashboard(_req: Request, res: Response) {
    const stats = await query(
        `SELECT
       (SELECT COUNT(*)::INT FROM users WHERE status::TEXT <> 'rejected') AS "totalUsers",
       (SELECT COUNT(*)::INT FROM users WHERE status::TEXT <> 'rejected' AND created_at > NOW() - INTERVAL '30 days') AS "newUsers",
       (SELECT COUNT(*)::INT FROM enrollments WHERE enrolled_at > NOW() - INTERVAL '30 days') AS "newEnrollments",
       (SELECT COUNT(*)::INT FROM users WHERE status = 'active') AS "activeUsers",
       (SELECT COUNT(*)::INT FROM users WHERE status = 'pending') AS "pendingApprovals",
       (SELECT COUNT(*)::INT FROM courses WHERE status = 'active') AS "activeCourses",
       (SELECT COUNT(*)::INT FROM courses WHERE status::TEXT = 'draft') AS "draftCourses",
       (SELECT COUNT(*)::INT FROM enrollments) AS "totalEnrollments",
       (SELECT COUNT(*)::INT FROM users WHERE last_active_at > NOW() - INTERVAL '7 days') AS "activeThisWeek"`
    );
    const pendingUsers = await query(
        `SELECT ${USER_COLS} FROM users u WHERE u.status = 'pending' ORDER BY u.created_at ASC LIMIT 4`
    );
    const byRole = await query<{ role: string; n: number }>(`SELECT role, COUNT(*)::INT AS n FROM users WHERE status::TEXT <> 'rejected' GROUP BY role`);
    const recent = await query(
        `SELECT id, actor_id AS "actorId", actor_name AS "actorName", action, target_type AS "targetType",
            target_id AS "targetId", target_label AS "targetLabel", details, created_at AS "createdAt"
     FROM audit_log ORDER BY created_at DESC LIMIT 4`
    );
    // Courses needing attention: no instructor · ≥ 90% full · draft past its start date · published but empty
    const attention = await query(
        `SELECT * FROM (
       SELECT ${COURSE_COLS},
              CASE
                WHEN c.instructor_id IS NULL AND c.status <> 'archived' THEN 'no_instructor'
                WHEN c.status = 'active' AND (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id) >= c.capacity * 0.9 THEN 'near_capacity'
                WHEN c.status::TEXT = 'draft' AND c.start_date IS NOT NULL AND c.start_date <= CURRENT_DATE + 7 THEN 'starts_soon_unpublished'
                WHEN c.status = 'active' AND NOT EXISTS (SELECT 1 FROM lessons l WHERE l.course_id = c.id AND l.is_published) THEN 'no_content'
              END AS issue
       FROM courses c LEFT JOIN users u ON u.id = c.instructor_id
     ) x WHERE x.issue IS NOT NULL ORDER BY x."createdAt" DESC LIMIT 10`
    );
    const roles = Object.fromEntries(byRole.rows.map((r) => [r.role, r.n]));
    res.json({
        stats: stats.rows[0],
        pendingUsers: pendingUsers.rows,
        usersByRole: { student: roles.student ?? 0, instructor: roles.instructor ?? 0, admin: roles.admin ?? 0 },
        recentActivity: recent.rows,
        coursesNeedingAttention: attention.rows,
    });
}

// ─── AD2 · Users ────────────────────────────────────────────────────────────

const JOINED: Record<string, string> = { '7d': '7 days', '30d': '30 days', '90d': '90 days', '365d': '365 days' };

/** GET /api/admin/users?role=&status=&q=&joined=&page=&limit=10&notEnrolledIn= */
export async function listUsers(req: Request, res: Response) {
    const role = oneOf(req.query.role, ['student', 'instructor', 'admin'] as const, 'role');
    const status = oneOf(req.query.status, ['pending', 'active', 'deactivated', 'rejected'] as const, 'status');
    const joined = oneOf(req.query.joined, Object.keys(JOINED), 'joined');
    const q = str(req.query.q);
    const notEnrolledIn = str(req.query.notEnrolledIn);
    const { page, limit, offset } = getPagination(req.query, 10);

    const params: unknown[] = [];
    const where: string[] = [];
    const add = (sql: string, v: unknown) => {
        params.push(v);
        where.push(sql.split('?').join(`$${params.length}`));
    };
    if (role) add('u.role = ?', role);
    if (q) add('(u.full_name ILIKE ? OR u.email ILIKE ? OR u.id::TEXT ILIKE ?)', `%${q}%`);
    if (joined) add(`u.created_at >= NOW() - ?::INTERVAL`, JOINED[joined]);
    if (notEnrolledIn) add('NOT EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = u.id AND e.course_id = ?)', notEnrolledIn);

    // Tab counts cover all users, whatever the current filters
    const counts = await query<{ role: string; status: string; n: number }>(
        `SELECT role, status, COUNT(*)::INT AS n FROM users GROUP BY role, status`
    );
    if (status) add('u.status::TEXT = ?', status);
    else where.push(`u.status::TEXT <> 'rejected'`);
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = await query<{ n: number }>(`SELECT COUNT(*)::INT AS n FROM users u ${whereSql}`, params);
    params.push(limit, offset);
    const rows = await query(
        `SELECT ${USER_COLS} FROM users u ${whereSql}
     ORDER BY CASE WHEN u.status = 'pending' THEN 0 ELSE 1 END, u.created_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params
    );
    const count = (match: (r: { role: string; status: string }) => boolean) =>
        counts.rows.filter(match).reduce((s, r) => s + r.n, 0);
    res.json({
        items: rows.rows,
        total: total.rows[0].n,
        page,
        limit,
        counts: {
            all: count((r) => r.status !== 'rejected'),
            student: count((r) => r.role === 'student' && r.status !== 'rejected'),
            instructor: count((r) => r.role === 'instructor' && r.status !== 'rejected'),
            admin: count((r) => r.role === 'admin' && r.status !== 'rejected'),
            pending: count((r) => r.status === 'pending'),
            active: count((r) => r.status === 'active'),
            deactivated: count((r) => r.status === 'deactivated'),
            rejected: count((r) => r.status === 'rejected'),
        },
    });
}

/** GET /api/admin/users/:id — profile drawer (details, enrollments, activity) */
export async function getUser(req: Request, res: Response) {
    const user = await userById(req.params.id);
    const enrollments = await query(
        `SELECT c.id AS "courseId", c.code, c.title, c.status, e.enrolled_at AS "enrolledAt", e.last_opened_at AS "lastOpenedAt"
     FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = $1 ORDER BY e.enrolled_at DESC`,
        [user.id]
    );
    const teaching = await query(
        `SELECT c.id AS "courseId", c.code, c.title, c.status FROM courses c WHERE c.instructor_id = $1 ORDER BY c.title`,
        [user.id]
    );
    const activity = await query(
        `SELECT action, target_type AS "targetType", target_label AS "targetLabel", created_at AS "createdAt"
     FROM audit_log WHERE actor_id = $1 OR target_id = $1 ORDER BY created_at DESC LIMIT 20`,
        [user.id]
    );
    res.json({ ...user, enrollments: enrollments.rows, teaching: teaching.rows, activity: activity.rows });
}

/** Rules: admins can't deactivate/delete/demote themselves; the last active admin can't be removed. */
async function assertCanRemoveAdmin(actor: AuthUser, target: { id: string; role: string; status: string }, verb: string) {
    if (target.id === actor.id) throw conflict(`You can't ${verb} your own account`, 'SELF_ACTION_FORBIDDEN');
    if (target.role === 'admin' && target.status === 'active') {
        const n = await query<{ n: number }>(`SELECT COUNT(*)::INT AS n FROM users WHERE role = 'admin' AND status = 'active'`);
        if (n.rows[0].n <= 1) throw conflict("The last active admin can't be removed", 'LAST_ADMIN');
    }
}

type StatusAction = 'active' | 'rejected' | 'deactivated';

async function applyStatus(actor: AuthUser, targetId: string, status: StatusAction, reason: string | null) {
    const target = await userById(targetId);
    if (status === 'deactivated') await assertCanRemoveAdmin(actor, target, 'deactivate');
    if (status === 'rejected' && target.status !== 'pending') {
        throw conflict('Only pending registrations can be rejected', 'NOT_PENDING');
    }
    if (target.status === status) return target;

    await query(
        `UPDATE users SET status = $2::account_status, updated_at = NOW(),
            rejection_reason = CASE WHEN $2 = 'rejected' THEN $3 ELSE NULL END,
            rejected_at = CASE WHEN $2 = 'rejected' THEN NOW() ELSE NULL END
     WHERE id = $1`,
        [targetId, status, reason]
    );

    const action =
        status === 'active' ? (target.status === 'pending' ? 'user.approved' : 'user.reactivated') : status === 'rejected' ? 'user.rejected' : 'user.deactivated';
    await audit(actor, action, { type: 'user', id: target.id, label: target.fullName }, reason ? { reason } : {});

    if (action === 'user.approved') {
        sendEmail(target.email, 'Your account has been approved', `Hi ${target.fullName}, you can now log in at ${config.clientUrl}/login`);
        await notify(target.id, { type: 'account_approved', title: 'Your account has been approved' });
    } else if (action === 'user.rejected') {
        sendEmail(target.email, 'Your registration was declined', reason ? `Reason: ${reason}` : 'Contact the administrator for details.');
    }
    return userById(targetId);
}

/** POST /api/admin/users { fullName, email, role, department?, password? } — active immediately + invite email */
export async function createUser(req: Request, res: Response) {
    const fullName = requireString(req.body.fullName, 'Full name', { min: 3, max: 60 });
    const email = requireString(req.body.email, 'Email').toLowerCase();
    if (!EMAIL_RE.test(email)) throw badRequest('Enter a valid email address', 'INVALID_EMAIL');
    const role = oneOf(req.body.role, ['student', 'instructor', 'admin'] as const, 'role');
    if (!role) throw badRequest('Role is required');
    const password: string = str(req.body.password) ?? crypto.randomBytes(24).toString('hex');
    if (password.length < 8 || !/\d/.test(password)) {
        throw badRequest('Password must be at least 8 characters and include a number', 'WEAK_PASSWORD');
    }
    const r = await query<{ id: string; email: string }>(
        `INSERT INTO users (full_name, email, password_hash, role, status, department)
     VALUES ($1, $2, $3, $4, 'active', $5) RETURNING id, email`,
        [fullName, email, await bcrypt.hash(password, 10), role, str(req.body.department) ?? null]
    );
    await issueResetLink(r.rows[0], "You've been invited", `Hi ${fullName}, an account was created for you. Set your password here:`);
    await audit(req.user!, 'user.created', { type: 'user', id: r.rows[0].id, label: fullName }, { role });
    res.status(201).json(await userById(r.rows[0].id));
}

/** PATCH /api/admin/users/:id { status?, rejectionReason?, fullName?, email?, role?, department? } */
export async function updateUser(req: Request, res: Response) {
    const actor = req.user!;
    const target = await userById(req.params.id);
    const status = oneOf(req.body.status, ['active', 'rejected', 'deactivated'] as const, 'status');
    const has = (k: string) => Object.prototype.hasOwnProperty.call(req.body, k);

    const sets: string[] = [];
    const params: unknown[] = [target.id];
    if (has('fullName')) {
        params.push(requireString(req.body.fullName, 'Full name', { min: 3, max: 60 }));
        sets.push(`full_name = $${params.length}`);
    }
    if (has('email')) {
        const email = requireString(req.body.email, 'Email').toLowerCase();
        if (!EMAIL_RE.test(email)) throw badRequest('Enter a valid email address', 'INVALID_EMAIL');
        params.push(email);
        sets.push(`email = $${params.length}`);
    }
    if (has('department')) {
        params.push(str(req.body.department) ?? null);
        sets.push(`department = $${params.length}`);
    }
    if (has('role')) {
        const role = oneOf(req.body.role, ['student', 'instructor', 'admin'] as const, 'role')!;
        if (role !== target.role && target.role === 'admin') await assertCanRemoveAdmin(actor, target, 'change the role of');
        params.push(role);
        sets.push(`role = $${params.length}`);
    }
    if (sets.length > 0) {
        await query(`UPDATE users SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, params);
        await audit(actor, 'user.updated', { type: 'user', id: target.id, label: target.fullName });
    }
    if (status) await applyStatus(actor, target.id, status, str(req.body.rejectionReason ?? req.body.reason) ?? null);

    const updated = await userById(target.id);
    const message =
        status === 'active' && target.status === 'pending'
            ? 'Account approved — user notified by email'
            : status === 'rejected'
                ? 'Registration rejected'
                : status === 'deactivated'
                    ? 'Account deactivated'
                    : status === 'active'
                        ? 'Account reactivated'
                        : 'User updated';
    res.json({ user: updated, message });
}

/** POST /api/admin/users/:id/reset-password — sends a reset email */
export async function sendPasswordReset(req: Request, res: Response) {
    const target = await userById(req.params.id);
    await issueResetLink(target, 'Reset your password', 'An administrator requested a password reset for your account:');
    await audit(req.user!, 'user.password_reset_sent', { type: 'user', id: target.id, label: target.fullName });
    res.json({ message: `Reset email sent to ${target.email}` });
}

async function deleteUserInternal(actor: AuthUser, targetId: string) {
    const target = await userById(targetId);
    await assertCanRemoveAdmin(actor, target, 'delete');
    // Submissions & attempts are kept with student_id = NULL ("Deleted user") — see 02_lms_extensions.sql
    await query(`DELETE FROM users WHERE id = $1`, [target.id]);
    await audit(actor, 'user.deleted', { type: 'user', id: null, label: `${target.fullName} <${target.email}>` });
    return target;
}

/** DELETE /api/admin/users/:id { confirmEmail } (or ?confirmEmail=) — type-to-confirm */
export async function deleteUser(req: Request, res: Response) {
    const target = await userById(req.params.id);
    const typed = str(req.body?.confirmEmail ?? req.query.confirmEmail)?.toLowerCase();
    if (typed !== String(target.email).toLowerCase()) {
        throw badRequest('Type the user’s email exactly to confirm deletion', 'CONFIRMATION_MISMATCH');
    }
    await deleteUserInternal(req.user!, target.id);
    res.json({ message: 'User deleted' });
}

/** POST /api/admin/users/bulk { action: approve|reject|deactivate|reactivate|delete, userIds[], reason? } */
export async function bulkUsers(req: Request, res: Response) {
    const action = oneOf(req.body.action, ['approve', 'reject', 'deactivate', 'reactivate', 'delete'] as const, 'action');
    if (!action) throw badRequest('action is required');
    const ids = uuidArray(req.body.userIds, 'userIds');
    const reason = str(req.body.reason) ?? null;
    const results: { id: string; ok: boolean; error?: string }[] = [];
    for (const id of ids) {
        try {
            if (action === 'delete') await deleteUserInternal(req.user!, id);
            else {
                const status: StatusAction = action === 'reject' ? 'rejected' : action === 'deactivate' ? 'deactivated' : 'active';
                const u = await userById(id);
                if (action === 'approve' && u.status !== 'pending') throw conflict('Not pending', 'NOT_PENDING');
                if (action === 'reactivate' && u.status !== 'deactivated') throw conflict('Not deactivated', 'NOT_DEACTIVATED');
                await applyStatus(req.user!, id, status, reason);
            }
            results.push({ id, ok: true });
        } catch (err) {
            results.push({ id, ok: false, error: err instanceof DomainError ? err.message : 'Failed' });
        }
    }
    res.json({ action, succeeded: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results });
}

// ─── AD4 / AD5 · Courses ────────────────────────────────────────────────────

/** GET /api/admin/courses?status=&q=&category=&instructorId=&page= */
export async function listCourses(req: Request, res: Response) {
    const status = oneOf(req.query.status, ['draft', 'active', 'published', 'archived'] as const, 'status');
    const q = str(req.query.q);
    const category = str(req.query.category);
    const instructorId = str(req.query.instructorId);
    const { page, limit, offset } = getPagination(req.query, 10);

    const params: unknown[] = [];
    const where: string[] = [];
    const add = (sql: string, v: unknown) => {
        params.push(v);
        where.push(sql.split('?').join(`$${params.length}`));
    };
    if (q) add('(c.title ILIKE ? OR c.code ILIKE ? OR u.full_name ILIKE ?)', `%${q}%`);
    if (category) add('c.category = ?', category);
    if (instructorId) add('c.instructor_id = ?', instructorId);
    // Tab / stat-card counts cover all courses, whatever the current filters
    const counts = await query<{ status: string; n: number }>(
        `SELECT status, COUNT(*)::INT AS n FROM courses GROUP BY status`
    );
    if (status) add('c.status::TEXT = ?', status === 'published' ? 'active' : status);
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = await query<{ n: number }>(`SELECT COUNT(*)::INT AS n FROM courses c LEFT JOIN users u ON u.id = c.instructor_id ${whereSql}`, params);
    params.push(limit, offset);
    const rows = await query(
        `SELECT ${COURSE_COLS},
            EXISTS (SELECT 1 FROM assessments_v a WHERE a.course_id = c.id AND a.is_published
                    AND (a.available_from IS NULL OR a.available_from <= NOW()) AND a.due_date >= NOW()) AS "hasOpenAssessment"
     FROM courses c LEFT JOIN users u ON u.id = c.instructor_id ${whereSql}
     ORDER BY c.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params
    );
    const categories = await query<{ category: string }>(
        `SELECT DISTINCT category FROM courses WHERE category IS NOT NULL ORDER BY category`
    );
    const c = Object.fromEntries(counts.rows.map((r) => [r.status, r.n]));
    res.json({
        items: rows.rows,
        total: total.rows[0].n,
        page,
        limit,
        counts: {
            all: counts.rows.reduce((s, r) => s + r.n, 0),
            draft: c.draft ?? 0,
            published: c.active ?? 0,
            archived: c.archived ?? 0,
        },
        categories: categories.rows.map((r) => r.category),
    });
}

/** GET /api/admin/courses/:id — data for the AD5 drawer */
export async function getCourse(req: Request, res: Response) {
    const course = await getCourseDetails(req.params.id);
    if (!course) throw notFound('Course');
    res.json(course);
}

function publishError(missing: string[]) {
    const message = missing.includes('instructor') ? 'Assign an instructor before publishing' : 'The course is not ready to publish';
    return Object.assign(new DomainError('PUBLISH_CHECKLIST_FAILED', message, 422), { details: { missing } });
}

async function validatePublishable(courseId: string) {
    const missing = (await publishChecklist(courseId)).filter((m) => m !== 'module_with_published_material');
    if (missing.length > 0) throw publishError(missing);
}

/** POST /api/admin/courses — AD5 "New course" */
export async function createCourse(req: Request, res: Response) {
    const input = await parseCourseInput(req.body, true);
    if (!input.title) throw badRequest('Title is required');
    if (!input.code) throw badRequest('Code is required');
    if (!input.category) throw badRequest('Category is required');
    if (!input.description) throw badRequest('Description is required');
    assertDateOrder(input.startDate, input.endDate);
    const status = input.status ?? 'draft';
    if (status === 'archived') throw badRequest('A new course cannot be archived');
    // Checked before the insert so a refused publish doesn't leave a draft behind
    if (status === 'active' && !input.instructorId) throw publishError(['instructor']);

    const client = await getClient();
    let id: string;
    try {
        await client.query('BEGIN');
        const r = await client.query<{ id: string }>(
            `INSERT INTO courses (title, code, status, capacity, created_by) VALUES ($1, $2, 'draft', $3, $4) RETURNING id`,
            [input.title, input.code, input.capacity ?? 30, req.user!.id]
        );
        id = r.rows[0].id;
        await updateCourse(id, { ...input, status }, client);
        await client.query('COMMIT');
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
    await audit(req.user!, 'course.created', { type: 'course', id, label: input.code });
    res.status(201).json(await getCourseDetails(id));
}

/** PUT /api/admin/courses/:id — AD5 save */
export async function updateCourseAdmin(req: Request, res: Response) {
    const current = await getCourseRow(req.params.id);
    const input = await parseCourseInput(req.body, true);
    if (Object.prototype.hasOwnProperty.call(req.body, 'code') && !input.code) throw badRequest('Code is required');
    assertDateOrder(input.startDate !== undefined ? input.startDate : current.startDate, input.endDate !== undefined ? input.endDate : current.endDate);

    if (input.capacity !== undefined) {
        const n = await query<{ n: number }>(`SELECT COUNT(*)::INT AS n FROM enrollments WHERE course_id = $1`, [current.id]);
        if (input.capacity < n.rows[0].n) throw badRequest(`Capacity can't be below the ${n.rows[0].n} enrolled students`);
    }
    // Check the status change first so a refused change doesn't save half of the form
    const newStatus = input.status;
    delete input.status;
    const statusChanged = newStatus !== undefined && newStatus !== current.status;
    if (statusChanged && newStatus === 'archived') await assertNoOpenAssessment(current.id);
    if (statusChanged && newStatus === 'active') {
        const after = { ...(await getCourseDetails(current.id)), ...input };
        const missing: string[] = [];
        if (!after.title) missing.push('title');
        if (!after.description) missing.push('description');
        if (!after.instructorId) missing.push('instructor');
        if (missing.length > 0) throw publishError(missing);
    }
    await updateCourse(current.id, { ...input, status: newStatus === 'archived' ? undefined : newStatus });
    if (statusChanged && newStatus === 'archived') await archiveInternal(req.user!, current.id);
    await audit(req.user!, 'course.updated', { type: 'course', id: current.id, label: current.code ?? current.title });
    res.json({ course: await getCourseDetails(current.id), message: 'Course updated' });
}

async function assertNoOpenAssessment(courseId: string) {
    const open = await query<{ title: string }>(
        `SELECT title FROM assessments_v
     WHERE course_id = $1 AND is_published AND (available_from IS NULL OR available_from <= NOW()) AND due_date >= NOW()
     LIMIT 1`,
        [courseId]
    );
    if (open.rows[0]) {
        throw conflict(`Can't archive while "${open.rows[0].title}" is open`, 'ASSESSMENT_OPEN');
    }
}

async function archiveInternal(actor: AuthUser, courseId: string) {
    await assertNoOpenAssessment(courseId);
    await updateCourse(courseId, { status: 'archived' });
    const c = await getCourseRow(courseId);
    await audit(actor, 'course.archived', { type: 'course', id: courseId, label: c.code ?? c.title });
}

/** POST /api/admin/courses/:id/archive — students lose access, data kept, read-only */
export async function archiveCourse(req: Request, res: Response) {
    await getCourseRow(req.params.id);
    await archiveInternal(req.user!, req.params.id);
    res.json({ course: await getCourseDetails(req.params.id), message: 'Course archived' });
}

/** POST /api/admin/courses/:id/restore — archived → draft (or published with { status: 'published' }) */
export async function restoreCourse(req: Request, res: Response) {
    const c = await getCourseRow(req.params.id);
    if (c.status !== 'archived') throw conflict('Only archived courses can be restored', 'NOT_ARCHIVED');
    const target = req.body?.status === 'published' || req.body?.status === 'active' ? 'active' : 'draft';
    if (target === 'active') await validatePublishable(c.id);
    await updateCourse(c.id, { status: target });
    await audit(req.user!, 'course.restored', { type: 'course', id: c.id, label: c.code ?? c.title });
    res.json({ course: await getCourseDetails(c.id), message: 'Course restored' });
}

/** POST /api/admin/courses/:id/duplicate */
export async function duplicate(req: Request, res: Response) {
    const c = await getCourseRow(req.params.id);
    const newId = await duplicateCourse(c.id, req.user!.id);
    await audit(req.user!, 'course.duplicated', { type: 'course', id: newId, label: c.title });
    res.status(201).json(await getCourseDetails(newId));
}

/** DELETE /api/admin/courses/:id — only if no enrollments */
export async function deleteCourse(req: Request, res: Response) {
    const c = await getCourseRow(req.params.id);
    const n = await query<{ n: number }>(`SELECT COUNT(*)::INT AS n FROM enrollments WHERE course_id = $1`, [c.id]);
    if (n.rows[0].n > 0) throw conflict('Courses with enrolled students cannot be deleted — archive it instead', 'COURSE_HAS_ENROLLMENTS');
    await query(`DELETE FROM courses WHERE id = $1`, [c.id]);
    await audit(req.user!, 'course.deleted', { type: 'course', id: null, label: c.code ?? c.title });
    res.json({ message: 'Course deleted' });
}

// ─── AD6 · Enrollments ──────────────────────────────────────────────────────

async function seatInfo(courseId: string) {
    const c = await getCourseRow(courseId);
    const n = await query<{ n: number }>(`SELECT COUNT(*)::INT AS n FROM enrollments WHERE course_id = $1`, [courseId]);
    return { id: c.id, code: c.code, title: c.title, status: c.status, capacity: c.capacity, enrolledCount: n.rows[0].n, seatsLeft: Math.max(0, c.capacity - n.rows[0].n) };
}

/** GET /api/admin/courses/:id/enrollments?q= */
export async function listEnrollments(req: Request, res: Response) {
    const course = await seatInfo(req.params.id);
    const q = str(req.query.q)?.toLowerCase();
    let students = await getEnrolledStudents(req.params.id);
    if (q) students = students.filter((s) => s.fullName.toLowerCase().includes(q) || s.email.toLowerCase().includes(q));
    res.json({ course, students });
}

/** POST /api/admin/courses/:id/enrollments { studentIds[] } */
export async function enroll(req: Request, res: Response) {
    const ids = uuidArray(req.body.studentIds, 'studentIds');
    const ok = await query<{ id: string }>(
        `SELECT id FROM users WHERE id = ANY($1::uuid[]) AND role = 'student' AND status = 'active'`,
        [ids]
    );
    if (ok.rows.length !== ids.length) {
        throw badRequest('Only active student accounts can be enrolled', 'INVALID_STUDENTS');
    }
    const { enrolledIds, ...result } = await enrollStudentsSafe(req.params.id, ids, req.user!.id); // locks the course row; 409 COURSE_FULL
    const course = await seatInfo(req.params.id);
    if (result.enrolledCount > 0) {
        if (course.status === 'active') {
            await notify(enrolledIds, { type: 'enrolled', title: `You were enrolled in ${course.code ?? course.title}`, link: `/student/courses/${course.id}` });
        }
        await audit(req.user!, 'enrollment.created', { type: 'course', id: course.id, label: course.code ?? course.title }, { count: result.enrolledCount });
    }
    res.status(201).json({ ...result, course, message: `${result.enrolledCount} students enrolled` });
}

/** DELETE /api/admin/courses/:id/enrollments/:studentId — progress is kept if re-enrolled */
export async function unenroll(req: Request, res: Response) {
    const r = await query(`DELETE FROM enrollments WHERE course_id = $1 AND student_id = $2`, [req.params.id, req.params.studentId]);
    if ((r.rowCount ?? 0) === 0) throw notFound('Enrollment');
    const course = await seatInfo(req.params.id);
    await audit(req.user!, 'enrollment.removed', { type: 'course', id: course.id, label: course.code ?? course.title }, { studentId: req.params.studentId });
    res.json({ course, message: 'Student removed from course' });
}

/** POST /api/admin/courses/:id/enrollments/import { csv } — preview matched / not found rows (columns: email or studentId) */
export async function importPreview(req: Request, res: Response) {
    const course = await seatInfo(req.params.id);
    const csv = requireString(req.body.csv, 'csv');
    const lines = csv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const header = lines[0].toLowerCase().split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
    let col = header.findIndex((h) => h === 'email' || h === 'studentid' || h === 'student_id');
    const hasHeader = col !== -1;
    if (!hasHeader) col = 0;
    const values = (hasHeader ? lines.slice(1) : lines).map((l) => l.split(',')[col]?.trim().replace(/^"|"$/g, '')).filter(Boolean);

    const found = await query<{ id: string; email: string; fullName: string; status: string; role: string; enrolled: boolean }>(
        `SELECT u.id, u.email, u.full_name AS "fullName", u.status, u.role,
            EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = u.id AND e.course_id = $2) AS enrolled
     FROM users u WHERE LOWER(u.email) = ANY($1::text[]) OR u.id::TEXT = ANY($1::text[])`,
        [values.map((v) => v.toLowerCase()), course.id]
    );
    const rows = values.map((v) => {
        const u = found.rows.find((f) => f.email.toLowerCase() === v.toLowerCase() || f.id === v);
        if (!u) return { value: v, result: 'not_found' as const };
        if (u.role !== 'student' || u.status !== 'active') return { value: v, result: 'not_eligible' as const, user: u };
        if (u.enrolled) return { value: v, result: 'already_enrolled' as const, user: u };
        return { value: v, result: 'matched' as const, user: u };
    });
    const matched = rows.filter((r) => r.result === 'matched');
    res.json({
        course,
        rows,
        matchedStudentIds: Array.from(new Set(matched.map((r) => r.user!.id))),
        summary: {
            matched: matched.length,
            notFound: rows.filter((r) => r.result === 'not_found').length,
            notEligible: rows.filter((r) => r.result === 'not_eligible').length,
            alreadyEnrolled: rows.filter((r) => r.result === 'already_enrolled').length,
            exceedsCapacity: matched.length > course.seatsLeft,
        },
    });
}

/** Rejected registrations are removed after 30 days (AD1). Runs on start-up and daily. */
export async function purgeRejectedUsers() {
    const r = await query(`DELETE FROM users WHERE status::TEXT = 'rejected' AND rejected_at < NOW() - INTERVAL '30 days'`);
    if ((r.rowCount ?? 0) > 0) console.log(`Purged ${r.rowCount} rejected registrations older than 30 days`);
}
