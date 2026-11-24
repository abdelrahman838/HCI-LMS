// Notifications, audit log and learning-activity tracking
import { query } from '../config/db';
import { AuthUser } from '../middlewares/auth';

type Db = { query: typeof query };

export async function notify(
    userIds: string | string[],
    n: { type: string; title: string; body?: string; link?: string },
    db: Db = { query }
) {
    const ids = Array.isArray(userIds) ? userIds : [userIds];
    if (ids.length === 0) return;
    await db.query(
        `INSERT INTO notifications (user_id, type, title, body, link)
     SELECT uid, $2, $3, $4, $5 FROM UNNEST($1::uuid[]) AS uid`,
        [ids, n.type, n.title, n.body ?? null, n.link ?? null]
    );
}

export async function audit(
    actor: AuthUser | null,
    action: string,
    target: { type?: string; id?: string | null; label?: string | null } = {},
    details: Record<string, unknown> = {},
    db: Db = { query }
) {
    await db.query(
        `INSERT INTO audit_log (actor_id, actor_name, action, target_type, target_id, target_label, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
        [
            actor?.id ?? null,
            actor?.fullName ?? 'System',
            action,
            target.type ?? null,
            target.id ?? null,
            target.label ?? null,
            JSON.stringify(details),
        ]
    );
}

export async function logActivity(
    userId: string,
    courseId: string | null,
    type: string,
    minutes = 0,
    db: Db = { query }
) {
    await db.query(
        `INSERT INTO activity_events (user_id, course_id, type, minutes) VALUES ($1, $2, $3, $4)`,
        [userId, courseId, type, Math.max(0, Math.round(minutes))]
    );
}

/** Dev stand-in for an email service: prints the message to the server console. */
export function sendEmail(to: string, subject: string, body: string) {
    console.log(`\n📧 [email] To: ${to}\n   Subject: ${subject}\n   ${body.replace(/\n/g, '\n   ')}\n`);
}
