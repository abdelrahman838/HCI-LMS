// Small request helpers shared by all controllers
import { NextFunction, Request, RequestHandler, Response } from 'express';
import { DomainError } from '../models/enrollment.model';

export { DomainError };

/** Express 4 doesn't catch rejected promises — wrap async handlers with this. */
export const asyncHandler =
    (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
    (req, res, next) => {
        fn(req, res, next).catch(next);
    };

export const badRequest = (message: string, code = 'VALIDATION_ERROR', details?: unknown) =>
    Object.assign(new DomainError(code, message, 400), details ? { details } : {});
export const notFound = (what = 'Resource') =>
    new DomainError('NOT_FOUND', `${what} not found`, 404);
export const forbidden = (message = "You don't have access to this resource") =>
    new DomainError('FORBIDDEN', message, 403);
export const conflict = (message: string, code = 'CONFLICT') => new DomainError(code, message, 409);

export function getPagination(q: Request['query'], defaultLimit = 10, maxLimit = 100) {
    const page = Math.max(1, parseInt(String(q.page ?? '1'), 10) || 1);
    const limit = Math.min(maxLimit, Math.max(1, parseInt(String(q.limit ?? defaultLimit), 10) || defaultLimit));
    return { page, limit, offset: (page - 1) * limit };
}

export function str(v: unknown): string | undefined {
    if (v === undefined || v === null) return undefined;
    const s = String(v).trim();
    return s === '' ? undefined : s;
}

export function oneOf<T extends string>(v: unknown, allowed: readonly T[], field: string): T | undefined {
    const s = str(v);
    if (s === undefined) return undefined;
    if (!allowed.includes(s as T)) {
        throw badRequest(`${field} must be one of: ${allowed.join(', ')}`);
    }
    return s as T;
}

export function requireString(
    v: unknown,
    field: string,
    opts: { min?: number; max?: number } = {}
): string {
    const s = str(v);
    if (!s) throw badRequest(`${field} is required`);
    if (opts.min !== undefined && s.length < opts.min) throw badRequest(`${field} must be at least ${opts.min} characters`);
    if (opts.max !== undefined && s.length > opts.max) throw badRequest(`${field} must be at most ${opts.max} characters`);
    return s;
}

export function optionalNumber(v: unknown, field: string, opts: { min?: number; max?: number; integer?: boolean } = {}) {
    if (v === undefined || v === null || v === '') return undefined;
    const n = Number(v);
    if (!Number.isFinite(n)) throw badRequest(`${field} must be a number`);
    if (opts.integer && !Number.isInteger(n)) throw badRequest(`${field} must be a whole number`);
    if (opts.min !== undefined && n < opts.min) throw badRequest(`${field} must be ≥ ${opts.min}`);
    if (opts.max !== undefined && n > opts.max) throw badRequest(`${field} must be ≤ ${opts.max}`);
    return n;
}

export function optionalDate(v: unknown, field: string): string | undefined | null {
    if (v === null) return null;
    const s = str(v);
    if (s === undefined) return undefined;
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) throw badRequest(`${field} must be a valid date`);
    return s;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(v: unknown): v is string {
    return typeof v === 'string' && UUID_RE.test(v);
}
export function uuidArray(v: unknown, field: string): string[] {
    if (!Array.isArray(v) || !v.every(isUuid)) throw badRequest(`${field} must be an array of ids`);
    return Array.from(new Set(v as string[]));
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Letter scale from the design (S8). */
export function letterGrade(pct: number | null): string | null {
    if (pct === null || pct === undefined) return null;
    if (pct >= 90) return 'A';
    if (pct >= 85) return 'B+';
    if (pct >= 80) return 'B';
    if (pct >= 75) return 'C+';
    if (pct >= 65) return 'C';
    if (pct >= 50) return 'D';
    return 'F';
}

export function toCsv(rows: Record<string, unknown>[]): string {
    if (rows.length === 0) return '';
    const headers = Object.keys(rows[0]);
    const esc = (v: unknown) => {
        const s = v === null || v === undefined ? '' : String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [headers.join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
}
