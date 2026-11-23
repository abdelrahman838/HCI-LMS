// JWT authentication & role guards
import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config/env';
import { query } from '../config/db';
import { DomainError } from '../models/enrollment.model';

export type Role = 'student' | 'instructor' | 'admin';

export interface AuthUser {
    id: string;
    role: Role;
    status: 'pending' | 'active' | 'deactivated' | 'rejected';
    fullName: string;
    email: string;
}

declare global {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace Express {
        interface Request {
            user?: AuthUser;
        }
    }
}

export function signToken(user: { id: string; role: Role }, rememberMe = false): string {
    return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, {
        expiresIn: rememberMe ? '30d' : '1d',
    });
}

/** Requires a valid `Authorization: Bearer <token>` header. Loads the user fresh from the DB
 *  so deactivations take effect immediately. Pending/rejected users are allowed through here
 *  (they need /api/auth/me); use `requireRole` for everything else. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
    try {
        const header = req.headers.authorization ?? '';
        const token = header.startsWith('Bearer ') ? header.slice(7) : undefined;
        if (!token) throw new DomainError('UNAUTHENTICATED', 'Please log in to continue', 401);

        let payload: jwt.JwtPayload;
        try {
            payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
        } catch {
            throw new DomainError('INVALID_TOKEN', 'Your session has expired — please log in again', 401);
        }

        const res = await query<AuthUser>(
            `SELECT id, role, status, full_name AS "fullName", email FROM users WHERE id = $1`,
            [payload.sub]
        );
        const user = res.rows[0];
        if (!user) throw new DomainError('INVALID_TOKEN', 'Your session has expired — please log in again', 401);
        if (user.status === 'deactivated') {
            throw new DomainError(
                'ACCOUNT_DEACTIVATED',
                'Your account has been deactivated. Contact the administrator.',
                403
            );
        }

        req.user = user;
        // Track activity (at most every 5 minutes) — fire and forget
        query(
            `UPDATE users SET last_active_at = NOW()
       WHERE id = $1 AND (last_active_at IS NULL OR last_active_at < NOW() - INTERVAL '5 minutes')`,
            [user.id]
        ).catch(() => undefined);
        next();
    } catch (err) {
        next(err);
    }
}

/** Only active accounts with one of the given roles. */
export function requireRole(...roles: Role[]) {
    return (req: Request, _res: Response, next: NextFunction) => {
        const user = req.user;
        if (!user) return next(new DomainError('UNAUTHENTICATED', 'Please log in to continue', 401));
        if (user.status !== 'active') {
            return next(
                new DomainError('ACCOUNT_NOT_ACTIVE', 'Your account is waiting for administrator approval', 403)
            );
        }
        if (roles.length > 0 && !roles.includes(user.role)) {
            return next(new DomainError('FORBIDDEN', "You don't have permission to do that", 403));
        }
        next();
    };
}
