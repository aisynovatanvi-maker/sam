import { createHash, randomBytes } from "node:crypto";
import { getPool } from "../db/pool.js";

export const SESSION_COOKIE_NAME = "sam_session";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface SessionRecord {
  id: number;
  userId: number;
  expiresAt: Date;
  revokedAt: Date | null;
}

export function generateSessionToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export async function createSession(userId: number, metadata: { ipAddress?: string; userAgent?: string }): Promise<string> {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const pool = getPool();

  await pool.execute(
    `INSERT INTO sessions (user_id, session_token_hash, expires_at, ip_address, user_agent)
     VALUES (?, ?, ?, ?, ?)`,
    [userId, tokenHash, expiresAt, metadata.ipAddress ?? null, metadata.userAgent ?? null]
  );

  return token;
}

export async function findActiveSession(token: string): Promise<{ sessionId: number; userId: number; expiresAt: Date } | null> {
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  const pool = getPool();

  const [rows] = await pool.execute(
    `SELECT id, user_id, expires_at, revoked_at
     FROM sessions
     WHERE session_token_hash = ?
     LIMIT 1`,
    [tokenHash]
  );

  const row = (rows as Array<{ id: number; user_id: number; expires_at: Date; revoked_at: Date | null }>)[0];
  if (!row) return null;
  if (row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;

  return { sessionId: row.id, userId: row.user_id, expiresAt: new Date(row.expires_at) };
}

export async function touchSession(sessionId: number): Promise<void> {
  const pool = getPool();
  await pool.execute("UPDATE sessions SET last_seen_at = CURRENT_TIMESTAMP WHERE id = ?", [sessionId]);
}

export async function revokeSession(sessionId: number): Promise<void> {
  const pool = getPool();
  await pool.execute("UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND revoked_at IS NULL", [sessionId]);
}

export async function revokeAllUserSessions(userId: number): Promise<void> {
  const pool = getPool();
  await pool.execute("UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL", [userId]);
}
