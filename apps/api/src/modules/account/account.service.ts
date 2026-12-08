import { randomBytes, createHash } from "node:crypto";
import { getPool } from "../../db/pool.js";
import { hashPassword } from "../../auth/password.js";
import { recordAuditEvent } from "../../audit/audit.js";
import { createNotification } from "../notifications/notifications.service.js";

export async function provisionEmployeeAccount(employeeId: number, roleKey: string, actorUserId: number): Promise<{ userId: number; activationToken: string | null }> {
  const pool = getPool();

  const [empRows] = await pool.execute("SELECT id, user_id, employment_status FROM employees WHERE id = ? LIMIT 1", [employeeId]);
  const emp = (empRows as Array<{ id: number; user_id: number | null; employment_status: string }>)[0];
  if (!emp) throw new Error("EMPLOYEE_NOT_FOUND");
  if (emp.employment_status !== "active") throw new Error("EMPLOYEE_INACTIVE");

  let userId = emp.user_id;
  if (!userId) {
    const placeholder = await hashPassword(randomBytes(32).toString("hex"));
    const [emailRows] = await pool.execute("SELECT work_email FROM employees WHERE id = ? LIMIT 1", [employeeId]);
    const emailRow = (emailRows as Array<{ work_email: string }>)[0];
    if (!emailRow) throw new Error("EMPLOYEE_NOT_FOUND");
    const email = emailRow.work_email;
    const [existing] = await pool.execute("SELECT id FROM users WHERE email = ? LIMIT 1", [email]);
    if ((existing as Array<{ id: number }>).length > 0) throw new Error("DUPLICATE_EMAIL");
    const [result] = await pool.execute(
      "INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'pending_activation')",
      [email, placeholder]
    );
    userId = (result as { insertId: number }).insertId;
    await pool.execute("UPDATE employees SET user_id = ?, updated_by_user_id = ? WHERE id = ?", [userId, actorUserId, employeeId]);
  }

  const allowedRoles = new Set(["auditor", "hr", "site_coordinator", "audit_manager"]);
  if (!allowedRoles.has(roleKey)) throw new Error("INVALID_ROLE");
  const [roleRows] = await pool.execute("SELECT id FROM roles WHERE role_key = ? LIMIT 1", [roleKey]);
  const roleId = (roleRows as Array<{ id: number }>)[0]?.id;
  if (!roleId) throw new Error("ROLE_NOT_FOUND");
  await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [userId, roleId]);

  // Generate activation token
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await pool.execute(
    "INSERT INTO account_activation_tokens (user_id, token_hash, expires_at, created_by_user_id) VALUES (?, ?, ?, ?)",
    [userId, tokenHash, expiresAt, actorUserId]
  );

  await recordAuditEvent({ actorUserId, eventType: "account.provisioned", targetType: "user", targetId: userId, metadata: { employeeId, roleKey } });

  const isDev = process.env.NODE_ENV !== "production";
  return { userId, activationToken: isDev ? token : null };
}

export async function activateAccount(token: string, password: string): Promise<void> {
  if (password.length < 8) throw new Error("WEAK_PASSWORD");
  const pool = getPool();
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const [rows] = await pool.execute(
    "SELECT id, user_id, expires_at, consumed_at FROM account_activation_tokens WHERE token_hash = ? LIMIT 1",
    [tokenHash]
  );
  const record = (rows as Array<{ id: number; user_id: number; expires_at: Date; consumed_at: Date | null }>)[0];
  if (!record || record.consumed_at) throw new Error("INVALID_TOKEN");
  if (new Date(record.expires_at).getTime() <= Date.now()) throw new Error("EXPIRED_TOKEN");

  const passwordHash = await hashPassword(password);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("UPDATE users SET password_hash = ?, account_status = 'active' WHERE id = ?", [passwordHash, record.user_id]);
    await connection.execute("UPDATE account_activation_tokens SET consumed_at = CURRENT_TIMESTAMP WHERE id = ?", [record.id]);
    await connection.execute("DELETE FROM sessions WHERE user_id = ?", [record.user_id]);
    await connection.execute(
      "INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata) VALUES (?, 'account.activated', 'user', ?, ?)",
      [record.user_id, record.user_id, JSON.stringify({ tokenId: record.id })]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function forgotPassword(email: string): Promise<{ devToken: string | null }> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT id FROM users WHERE email = ? AND account_status IN ('active', 'pending_activation') LIMIT 1", [email.trim().toLowerCase()]);
  const user = (rows as Array<{ id: number }>)[0];
  if (!user) {
    // Generic: no token, no indication
    return { devToken: null };
  }

  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const [result] = await pool.execute(
    "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, request_status) VALUES (?, ?, ?, 'pending')",
    [user.id, tokenHash, expiresAt]
  );
  const recoveryRequestId = (result as { insertId: number }).insertId;

  const [adminRows] = await pool.execute(
    `SELECT DISTINCT u.id FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN roles r ON r.id = ur.role_id AND r.is_active = 1
     JOIN role_permissions rp ON rp.role_id = r.id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE p.permission_key = 'recovery.requests.read' AND u.account_status = 'active'`
  );
  for (const admin of adminRows as Array<{ id: number }>) {
    await createNotification({
      userId: admin.id,
      title: "Recovery request requires action",
      message: `${email} requested password recovery and is awaiting administrator review.`,
      notificationType: "recovery_request",
      relatedType: "recovery_request",
      relatedId: recoveryRequestId,
      dedupeKey: `recovery-request:${recoveryRequestId}:user:${admin.id}`
    });
  }

  await recordAuditEvent({ actorUserId: null, eventType: "auth.password_reset_requested", targetType: "user", targetId: user.id, metadata: { email } });

  const isDev = process.env.NODE_ENV !== "production";
  return { devToken: isDev ? token : null };
}

export async function resetPassword(token: string, password: string): Promise<void> {
  if (password.length < 8) throw new Error("WEAK_PASSWORD");
  const pool = getPool();
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const [rows] = await pool.execute(
    "SELECT id, user_id, expires_at, consumed_at, request_status FROM password_reset_tokens WHERE token_hash = ? LIMIT 1",
    [tokenHash]
  );
  const record = (rows as Array<{ id: number; user_id: number; expires_at: Date; consumed_at: Date | null; request_status: string }>)[0];
  if (!record || record.consumed_at || record.request_status !== "pending") throw new Error("INVALID_TOKEN");
  if (new Date(record.expires_at).getTime() <= Date.now()) throw new Error("EXPIRED_TOKEN");

  const passwordHash = await hashPassword(password);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("UPDATE users SET password_hash = ?, account_status = 'active' WHERE id = ?", [passwordHash, record.user_id]);
    await connection.execute("UPDATE password_reset_tokens SET consumed_at = CURRENT_TIMESTAMP, request_status = 'completed' WHERE id = ?", [record.id]);
    await connection.execute("DELETE FROM sessions WHERE user_id = ?", [record.user_id]);
    await connection.execute(
      "INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata) VALUES (?, 'auth.password_reset_completed', 'user', ?, ?)",
      [record.user_id, record.user_id, JSON.stringify({ tokenId: record.id })]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export interface RecoveryRequestSummary {
  id: number;
  userId: number;
  email: string;
  requestStatus: string;
  outcome: string | null;
  actionable: boolean;
  createdAt: string;
  expiresAt: string;
  processedAt: string | null;
}

export async function listRecoveryRequests(): Promise<RecoveryRequestSummary[]> {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT prt.id, prt.user_id, u.email, prt.request_status, prt.outcome, prt.created_at, prt.expires_at, prt.processed_at,
      CASE WHEN prt.request_status = 'pending' AND prt.consumed_at IS NULL AND prt.expires_at > NOW() AND prt.outcome IS NULL THEN 1 ELSE 0 END AS actionable
     FROM password_reset_tokens prt
     JOIN users u ON u.id = prt.user_id
     ORDER BY prt.created_at DESC`
  );
  return (rows as Array<Record<string, unknown>>).map((r) => ({
    id: r.id as number,
    userId: r.user_id as number,
    email: r.email as string,
    requestStatus: r.request_status as string,
    outcome: r.outcome == null ? null : String(r.outcome),
    actionable: Number(r.actionable ?? 0) === 1,
    createdAt: String(r.created_at),
    expiresAt: String(r.expires_at),
    processedAt: r.processed_at == null ? null : String(r.processed_at)
  }));
}

export async function revokeRecoveryRequest(id: number, actorUserId: number): Promise<void> {
  const pool = getPool();
  const [result] = await pool.execute(
    "UPDATE password_reset_tokens SET request_status = 'rejected', processed_by_user_id = ?, processed_at = CURRENT_TIMESTAMP WHERE id = ? AND request_status = 'pending' AND consumed_at IS NULL AND expires_at > NOW() AND outcome IS NULL",
    [actorUserId, id]
  );
  if ((result as { affectedRows: number }).affectedRows === 0) throw new Error("INVALID_REQUEST");
  await recordAuditEvent({ actorUserId, eventType: "auth.password_reset_rejected", targetType: "password_reset_token", targetId: id, metadata: {} });
}

export async function generateRecoveryResetLink(id: number, actorUserId: number): Promise<{ devToken: string | null; expiresAt: string }> {
  const pool = getPool();
  const [rows] = await pool.execute(
    "SELECT id, request_status, consumed_at, expires_at, outcome FROM password_reset_tokens WHERE id = ? LIMIT 1",
    [id]
  );
  const record = (rows as Array<{ id: number; request_status: string; consumed_at: Date | null; expires_at: Date; outcome: string | null }>)[0];
  if (!record || record.request_status !== "pending" || record.consumed_at || record.outcome || new Date(record.expires_at).getTime() <= Date.now()) {
    throw new Error("INVALID_REQUEST");
  }

  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

  const [result] = await pool.execute(
    `UPDATE password_reset_tokens
     SET token_hash = ?, expires_at = ?, request_status = 'approved', processed_by_user_id = ?, processed_at = CURRENT_TIMESTAMP, outcome = 'reset_link_generated'
     WHERE id = ? AND request_status = 'pending' AND consumed_at IS NULL AND outcome IS NULL`,
    [tokenHash, expiresAt, actorUserId, id]
  );
  if ((result as { affectedRows: number }).affectedRows === 0) throw new Error("INVALID_REQUEST");

  await recordAuditEvent({ actorUserId, eventType: "auth.password_reset_link_generated", targetType: "password_reset_token", targetId: id, metadata: {} });

  const isDev = process.env.NODE_ENV !== "production";
  return { devToken: isDev ? token : null, expiresAt: expiresAt.toISOString() };
}
