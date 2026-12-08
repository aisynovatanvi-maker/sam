import { getPool } from "../db/pool.js";
import { hashPassword } from "../auth/password.js";
import { recordAuditEvent } from "../audit/audit.js";
import { env } from "../config/env.js";

export interface AdminBootstrapResult {
  userId: number | null;
  created: boolean;
  updated: boolean;
  message: string;
}

export async function ensurePermanentAdmin(): Promise<AdminBootstrapResult> {
  const pool = getPool();
  const email = (env.SAM_ADMIN_EMAIL ?? "admin@sam.local").trim().toLowerCase();
  const password = env.SAM_ADMIN_PASSWORD ?? "";
  const resetPasswordRequested = env.SAM_ADMIN_RESET_PASSWORD === "true";

  const [roleRows] = await pool.execute("SELECT id FROM roles WHERE role_key = 'sam_administrator' LIMIT 1");
  const roleId = (roleRows as Array<{ id: number }>)[0]?.id;
  if (!roleId) {
    const message = "SAM administrator role is not seeded; run migrations before bootstrapping the admin account.";
    console.warn(message);
    return { userId: null, created: false, updated: false, message };
  }

  const [existingRows] = await pool.execute("SELECT id FROM users WHERE email = ? LIMIT 1", [email]);
  const existingId = (existingRows as Array<{ id: number }>)[0]?.id;

  let userId: number | null = existingId ?? null;
  let created = false;
  let updated = false;

  if (!userId) {
    if (!password || password.length < 12) {
      const message = "SAM admin bootstrap skipped: SAM_ADMIN_PASSWORD must be at least 12 characters to create the administrator.";
      console.warn(message);
      return { userId: null, created: false, updated: false, message };
    }
    const passwordHash = await hashPassword(password);
    const [result] = await pool.execute(
      "INSERT INTO users (email, password_hash, account_status, failed_login_count, locked_until, must_change_password) VALUES (?, ?, 'active', 0, NULL, 0)",
      [email, passwordHash]
    );
    userId = (result as { insertId: number }).insertId;
    created = true;
    updated = true;
    await recordAuditEvent({
      actorUserId: null,
      eventType: "admin.bootstrap.created",
      targetType: "user",
      targetId: userId,
      metadata: { email }
    });
  } else {
    if (resetPasswordRequested && password && password.length >= 8) {
      const passwordHash = await hashPassword(password);
      await pool.execute(
        "UPDATE users SET password_hash = ?, account_status = 'active', failed_login_count = 0, locked_until = NULL, must_change_password = 0 WHERE id = ?",
        [passwordHash, userId]
      );
      await pool.execute("DELETE FROM sessions WHERE user_id = ?", [userId]);
      updated = true;
      await recordAuditEvent({
        actorUserId: null,
        eventType: "admin.bootstrap.password_reset",
        targetType: "user",
        targetId: userId,
        metadata: { email }
      });
    } else {
      const [result] = await pool.execute(
        "UPDATE users SET account_status = 'active', failed_login_count = 0, locked_until = NULL WHERE id = ?",
        [userId]
      );
      updated = (result as { affectedRows: number }).affectedRows > 0;
    }
  }

  await pool.execute("DELETE FROM user_roles WHERE user_id = ? AND role_id <> ?", [userId, roleId]);
  await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [userId, roleId]);

  await pool.execute("UPDATE users SET account_status = 'active', failed_login_count = 0, locked_until = NULL WHERE id = ?", [userId]);

  await recordAuditEvent({
    actorUserId: null,
    eventType: "admin.bootstrap.ensured",
    targetType: "user",
    targetId: userId,
    metadata: { email, created, updated }
  });

  const message = created
    ? `Permanent administrator created: ${email}`
    : `Permanent administrator ensured: ${email}`;
  console.log(message);
  return { userId, created, updated, message };
}
