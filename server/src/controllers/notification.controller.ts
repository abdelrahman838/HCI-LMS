// In-app notifications (grade released, assessment published, account approved, …)
import { Request, Response } from 'express';
import { query } from '../config/db';
import { getPagination, notFound } from '../utils/http';

/** GET /api/notifications?unread=true&page=&limit= */
export async function list(req: Request, res: Response) {
    const { page, limit, offset } = getPagination(req.query, 20);
    const unreadOnly = req.query.unread === 'true';
    const rows = await query(
        `SELECT id, type, title, body, link, read_at AS "readAt", created_at AS "createdAt"
     FROM notifications WHERE user_id = $1 ${unreadOnly ? 'AND read_at IS NULL' : ''}
     ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
        [req.user!.id, limit, offset]
    );
    const unread = await query<{ n: number }>(
        `SELECT COUNT(*)::INT AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`,
        [req.user!.id]
    );
    res.json({ items: rows.rows, unreadCount: unread.rows[0].n, page, limit });
}

/** PATCH /api/notifications/:id/read */
export async function markRead(req: Request, res: Response) {
    const r = await query(
        `UPDATE notifications SET read_at = COALESCE(read_at, NOW()) WHERE id = $1 AND user_id = $2 RETURNING id`,
        [req.params.id, req.user!.id]
    );
    if (!r.rows[0]) throw notFound('Notification');
    res.status(204).end();
}

/** POST /api/notifications/read-all */
export async function markAllRead(req: Request, res: Response) {
    await query(`UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL`, [req.user!.id]);
    res.status(204).end();
}
