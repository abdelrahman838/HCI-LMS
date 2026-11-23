//Parameterized SQL queries for users & auth\
import { query } from '../config/db';
import { AccountStatus, UserDTO, UserRole } from '../../../shared/models';

export interface AuthUserRecord extends UserDTO {
    passwordHash: string;
}

const USER_PUBLIC_COLS = `
  id,
  full_name AS "fullName",
  email,
  role,
  status,
  avatar_url AS "avatarUrl",
  created_at AS "createdAt",
  updated_at AS "updatedAt"
`;

export async function findUserByEmailForAuth(
    email: string
): Promise<AuthUserRecord | null> {
    const res = await query<AuthUserRecord>(
        `SELECT ${USER_PUBLIC_COLS}, password_hash AS "passwordHash"
     FROM users
     WHERE LOWER(email) = LOWER($1)`,
        [email]
    );
    return res.rows[0] ?? null;
}

export async function findUserById(id: string): Promise<UserDTO | null> {
    const res = await query<UserDTO>(
        `SELECT ${USER_PUBLIC_COLS} FROM users WHERE id = $1`,
        [id]
    );
    return res.rows[0] ?? null;
}

export async function createUser(input: {
    fullName: string;
    email: string;
    passwordHash: string;
    role: Extract<UserRole, 'student' | 'instructor'>;
}): Promise<UserDTO> {
    const res = await query<UserDTO>(
        `INSERT INTO users (full_name, email, password_hash, role, status)
     VALUES ($1, LOWER($2), $3, $4, 'pending')
     RETURNING ${USER_PUBLIC_COLS}`,
        [input.fullName, input.email, input.passwordHash, input.role]
    );
    return res.rows[0];
}

export async function listUsers(filters?: {
    role?: UserRole;
    status?: AccountStatus;
    search?: string;
}): Promise<UserDTO[]> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters?.role) {
        params.push(filters.role);
        conditions.push(`role = $${params.length}`);
    }
    if (filters?.status) {
        params.push(filters.status);
        conditions.push(`status = $${params.length}`);
    }
    if (filters?.search) {
        params.push(`%${filters.search}%`);
        conditions.push(
            `(full_name ILIKE $${params.length} OR email ILIKE $${params.length})`
        );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const res = await query<UserDTO>(
        `SELECT ${USER_PUBLIC_COLS}
     FROM users
     ${whereClause}
     ORDER BY created_at DESC`,
        params
    );
    return res.rows;
}

export async function approveUsers(userIds: string[]): Promise<UserDTO[]> {
    const res = await query<UserDTO>(
        `UPDATE users
     SET status = 'active', updated_at = NOW()
     WHERE id = ANY($1::uuid[]) AND status = 'pending'
     RETURNING ${USER_PUBLIC_COLS}`,
        [userIds]
    );
    return res.rows;
}

export async function updateUserStatus(
    userId: string,
    status: AccountStatus
): Promise<UserDTO | null> {
    const res = await query<UserDTO>(
        `UPDATE users
     SET status = $2, updated_at = NOW()
     WHERE id = $1
     RETURNING ${USER_PUBLIC_COLS}`,
        [userId, status]
    );
    return res.rows[0] ?? null;
}

export async function deleteUserPermanently(userId: string): Promise<boolean> {
    const res = await query(`DELETE FROM users WHERE id = $1`, [userId]);
    return (res.rowCount ?? 0) > 0;
}

export async function createPasswordResetToken(
    userId: string,
    tokenHash: string,
    expiresAt: Date
): Promise<void> {
    await query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
        [userId, tokenHash, expiresAt]
    );
}

export async function consumePasswordResetToken(
    tokenHash: string
): Promise<{ userId: string } | null> {
    const res = await query<{ userId: string }>(
        `UPDATE password_reset_tokens
     SET used_at = NOW()
     WHERE token_hash = $1
       AND used_at IS NULL
       AND expires_at > NOW()
     RETURNING user_id AS "userId"`,
        [tokenHash]
    );
    return res.rows[0] ?? null;
}

export async function updatePasswordHash(
    userId: string,
    passwordHash: string
): Promise<void> {
    await query(
        `UPDATE users
     SET password_hash = $2, updated_at = NOW()
     WHERE id = $1`,
        [userId, passwordHash]
    );
}