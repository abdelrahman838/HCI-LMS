// A1–A4 · Login, register, pending status, password reset
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Request, Response } from 'express';
import { query } from '../config/db';
import { config } from '../config/env';
import { signToken } from '../middlewares/auth';
import { createPasswordResetToken, consumePasswordResetToken, findUserByEmailForAuth, updatePasswordHash } from '../models/user.model';
import { sendEmail } from '../services/events.service';
import { DomainError, EMAIL_RE, badRequest, oneOf, requireString, str } from '../utils/http';

const DASHBOARD: Record<string, string> = { student: '/student', instructor: '/instructor', admin: '/admin' };
const MAX_FAILED = 5;
const LOCK_SECONDS = 60;

function validatePassword(pw: unknown): string {
    if (typeof pw !== 'string' || pw.length < 8 || !/\d/.test(pw)) {
        throw badRequest('Password must be at least 8 characters and include a number', 'WEAK_PASSWORD');
    }
    return pw;
}

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

async function publicUser(id: string) {
    const res = await query(
        `SELECT id, full_name AS "fullName", email, role, status, department, avatar_url AS "avatarUrl",
            rejection_reason AS "rejectionReason", created_at AS "createdAt"
     FROM users WHERE id = $1`,
        [id]
    );
    return res.rows[0];
}

/** POST /api/auth/login { email, password, rememberMe } */
export async function login(req: Request, res: Response) {
    const email = requireString(req.body.email, 'Email');
    const password = requireString(req.body.password, 'Password');
    const rememberMe = req.body.rememberMe === true;

    const user = await findUserByEmailForAuth(email);
    const invalid = new DomainError('INVALID_CREDENTIALS', 'Email or password is incorrect', 401);
    if (!user) throw invalid;

    const lock = await query<{ lockedUntil: Date | null; failed: number }>(
        `SELECT locked_until AS "lockedUntil", failed_login_count AS failed FROM users WHERE id = $1`,
        [user.id]
    );
    const lockedUntil = lock.rows[0].lockedUntil;
    if (lockedUntil && lockedUntil.getTime() > Date.now()) {
        const retryAfter = Math.ceil((lockedUntil.getTime() - Date.now()) / 1000);
        res.setHeader('Retry-After', String(retryAfter));
        throw Object.assign(
            new DomainError('LOGIN_LOCKED', `Too many failed attempts. Try again in ${retryAfter} s.`, 429),
            { details: { retryAfter } }
        );
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
        await query(
            `UPDATE users
       SET failed_login_count = CASE WHEN failed_login_count + 1 >= $2 THEN 0 ELSE failed_login_count + 1 END,
           locked_until = CASE WHEN failed_login_count + 1 >= $2 THEN NOW() + ($3 || ' seconds')::INTERVAL ELSE locked_until END
       WHERE id = $1`,
            [user.id, MAX_FAILED, LOCK_SECONDS]
        );
        throw invalid;
    }

    if (user.status === 'deactivated') {
        throw new DomainError('ACCOUNT_DEACTIVATED', 'Your account has been deactivated. Contact the administrator.', 403);
    }

    await query(
        `UPDATE users SET failed_login_count = 0, locked_until = NULL, last_active_at = NOW() WHERE id = $1`,
        [user.id]
    );

    const status = user.status as string;
    res.json({
        token: signToken(user, rememberMe),
        expiresIn: rememberMe ? '30d' : '1d',
        user: await publicUser(user.id),
        // Pending or rejected accounts go to the pending page (A3)
        redirectTo: status === 'active' ? DASHBOARD[user.role] : '/pending',
    });
}

/** POST /api/auth/register { role, fullName, email, password, confirmPassword?, department?, acceptTerms } */
export async function register(req: Request, res: Response) {
    const role = oneOf(req.body.role ?? 'student', ['student', 'instructor'] as const, 'Role') ?? 'student';
    const fullName = requireString(req.body.fullName, 'Full name', { min: 3, max: 60 });
    const email = requireString(req.body.email, 'Email', { max: 255 }).toLowerCase();
    if (!EMAIL_RE.test(email)) throw badRequest('Enter a valid email address', 'INVALID_EMAIL');
    const password = validatePassword(req.body.password);
    if (req.body.confirmPassword !== undefined && req.body.confirmPassword !== password) {
        throw badRequest('Passwords do not match', 'PASSWORD_MISMATCH');
    }
    if (req.body.acceptTerms === false) throw badRequest('You must accept the terms', 'TERMS_REQUIRED');
    const department = role === 'instructor' ? str(req.body.department) ?? null : null;

    const hash = await bcrypt.hash(password, 10);
    // 23505 on users_email_key → 409 "An account with this email already exists" (errorHandler)
    const created = await query<{ id: string; role: 'student' | 'instructor' }>(
        `INSERT INTO users (full_name, email, password_hash, role, status, department)
     VALUES ($1, $2, $3, $4, 'pending', $5)
     RETURNING id, role`,
        [fullName, email, hash, role, department]
    );
    const user = created.rows[0];

    res.status(201).json({
        token: signToken(user),
        user: await publicUser(user.id),
        redirectTo: '/pending',
    });
}

/** GET /api/auth/me */
export async function me(req: Request, res: Response) {
    const user = await publicUser(req.user!.id);
    res.json({ ...user, redirectTo: user.status === 'active' ? DASHBOARD[user.role] : '/pending' });
}

/** POST /api/auth/forgot-password { email } — always 200 (never reveals if the email exists). */
export async function forgotPassword(req: Request, res: Response) {
    const email = requireString(req.body.email, 'Email');
    const generic = {
        message: 'If an account exists for this email, a reset link has been sent.',
        resendAfterSeconds: 60,
    };

    const user = await findUserByEmailForAuth(email);
    if (user && user.status !== 'deactivated') {
        // Rate limit: one link per 60 s
        const recent = await query(
            `SELECT 1 FROM password_reset_tokens
       WHERE user_id = $1 AND expires_at > NOW() + INTERVAL '59 minutes'`,
            [user.id]
        );
        if (recent.rowCount === 0) {
            const token = crypto.randomBytes(32).toString('hex');
            await createPasswordResetToken(user.id, sha256(token), new Date(Date.now() + 60 * 60 * 1000));
            sendEmail(
                user.email,
                'Reset your password',
                `Open this link within 1 hour:\n${config.clientUrl}/reset-password?token=${token}`
            );
        }
    }
    res.json(generic);
}

/** POST /api/auth/reset-password { token, password, confirmPassword? } */
export async function resetPassword(req: Request, res: Response) {
    const token = requireString(req.body.token, 'Token');
    const password = validatePassword(req.body.password);
    if (req.body.confirmPassword !== undefined && req.body.confirmPassword !== password) {
        throw badRequest('Passwords do not match', 'PASSWORD_MISMATCH');
    }
    const consumed = await consumePasswordResetToken(sha256(token));
    if (!consumed) throw new DomainError('INVALID_RESET_TOKEN', 'This reset link is invalid or has expired', 400);
    await updatePasswordHash(consumed.userId, await bcrypt.hash(password, 10));
    await query(`UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = $1`, [consumed.userId]);
    res.json({ message: 'Your password has been reset. You can now log in.' });
}

/** POST /api/auth/logout — tokens are stateless; the client just discards it. */
export async function logout(_req: Request, res: Response) {
    res.status(204).end();
}
