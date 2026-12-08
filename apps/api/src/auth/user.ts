import { getPool } from "../db/pool.js";
import { hashPassword, verifyPassword } from "./password.js";
import { revokeAllUserSessions } from "./session.js";

export interface UserRecord {
  id: number;
  email: string;
  passwordHash: string;
  accountStatus: "active" | "locked" | "disabled" | "pending_activation";
  failedLoginCount: number;
  lockedUntil: Date | null;
  mustChangePassword: boolean;
}

export interface UserProfile {
  id: number;
  email: string;
  roles: string[];
  permissions: string[];
  mustChangePassword: boolean;
}

export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  const pool = getPool();
  const normalizedEmail = email.trim().toLowerCase();
  const [rows] = await pool.execute(
    `SELECT id, email, password_hash, account_status, failed_login_count, locked_until, must_change_password
     FROM users
     WHERE email = ?
     LIMIT 1`,
    [normalizedEmail]
  );

  const row = (rows as Array<{
    id: number;
    email: string;
    password_hash: string;
    account_status: "active" | "locked" | "disabled" | "pending_activation";
    failed_login_count: number;
    locked_until: Date | null;
    must_change_password: number;
  }>)[0];

  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    accountStatus: row.account_status,
    failedLoginCount: row.failed_login_count,
    lockedUntil: row.locked_until,
    mustChangePassword: Boolean(row.must_change_password)
  };
}

export async function findUserById(id: number): Promise<UserRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT id, email, password_hash, account_status, failed_login_count, locked_until, must_change_password
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [id]
  );

  const row = (rows as Array<{
    id: number;
    email: string;
    password_hash: string;
    account_status: "active" | "locked" | "disabled" | "pending_activation";
    failed_login_count: number;
    locked_until: Date | null;
    must_change_password: number;
  }>)[0];

  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    accountStatus: row.account_status,
    failedLoginCount: row.failed_login_count,
    lockedUntil: row.locked_until,
    mustChangePassword: Boolean(row.must_change_password)
  };
}

export async function getUserRolesAndPermissions(userId: number): Promise<{ roles: string[]; permissions: string[] }> {
  const pool = getPool();
  const [roleRows] = await pool.execute(
    `SELECT r.role_key
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = ? AND r.is_active = 1`,
    [userId]
  );

  const [permissionRows] = await pool.execute(
    `SELECT DISTINCT p.permission_key
     FROM user_roles ur
     JOIN role_permissions rp ON rp.role_id = ur.role_id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE ur.user_id = ?`,
    [userId]
  );

  return {
    roles: (roleRows as Array<{ role_key: string }>).map((r) => r.role_key),
    permissions: (permissionRows as Array<{ permission_key: string }>).map((p) => p.permission_key)
  };
}

export async function recordFailedLogin(userId: number): Promise<void> {
  const pool = getPool();
  // Failed-login lockout applies to all accounts, including the configured permanent administrator.
  await pool.execute(
    `UPDATE users
     SET failed_login_count = failed_login_count + 1,
         locked_until = CASE WHEN failed_login_count + 1 >= 5 THEN DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 15 MINUTE) ELSE locked_until END
     WHERE id = ?`,
    [userId]
  );
}

export async function resetFailedLogin(userId: number): Promise<void> {
  const pool = getPool();
  await pool.execute("UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = ?", [userId]);
}

export async function updateLastLogin(userId: number): Promise<void> {
  const pool = getPool();
  await pool.execute("UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?", [userId]);
}

export async function buildUserProfile(userId: number, email: string): Promise<UserProfile> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT must_change_password FROM users WHERE id = ? LIMIT 1", [userId]);
  const mustChange = Boolean((rows as Array<{ must_change_password: number }>)[0]?.must_change_password);
  const { roles, permissions } = await getUserRolesAndPermissions(userId);
  return { id: userId, email, roles, permissions, mustChangePassword: mustChange };
}

export async function changeUserPassword(userId: number, currentPassword: string, newPassword: string): Promise<void> {
  const user = await findUserById(userId);
  if (!user) throw new Error("USER_NOT_FOUND");
  const valid = await verifyPassword(currentPassword, user.passwordHash);
  if (!valid) throw new Error("INVALID_CURRENT_PASSWORD");
  if (newPassword.length < 8) throw new Error("WEAK_PASSWORD");
  const newHash = await hashPassword(newPassword);
  const pool = getPool();
  await pool.execute("UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?", [newHash, userId]);
  await revokeAllUserSessions(userId);
}
