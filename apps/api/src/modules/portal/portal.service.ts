import { getPool } from "../../db/pool.js";
import { hashPassword } from "../../auth/password.js";
import { recordAuditEvent } from "../../audit/audit.js";

export async function getClientIdForUser(userId: number): Promise<number | null> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT client_id FROM users WHERE id = ? LIMIT 1", [userId]);
  const row = (rows as Array<{ client_id: number | null }>)[0];
  return row?.client_id ?? null;
}

export async function provisionClientAccount(input: { email: string; password: string; clientId: number }, actorUserId: number): Promise<{ userId: number }> {
  const pool = getPool();
  const email = input.email.trim().toLowerCase();
  const [existing] = await pool.execute("SELECT id FROM users WHERE email = ? LIMIT 1", [email]);
  if ((existing as Array<{ id: number }>).length > 0) throw new Error("DUPLICATE_EMAIL");

  const [clientRows] = await pool.execute("SELECT id FROM clients WHERE id = ? LIMIT 1", [input.clientId]);
  if ((clientRows as Array<{ id: number }>).length === 0) throw new Error("INVALID_CLIENT");

  const passwordHash = await hashPassword(input.password);
  const [result] = await pool.execute(
    "INSERT INTO users (email, password_hash, account_status, client_id) VALUES (?, ?, 'active', ?)",
    [email, passwordHash, input.clientId]
  );
  const userId = (result as { insertId: number }).insertId;

  const [roleRows] = await pool.execute("SELECT id FROM roles WHERE role_key = 'client' LIMIT 1");
  const roleId = (roleRows as Array<{ id: number }>)[0]?.id;
  if (roleId) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [userId, roleId]);

  await recordAuditEvent({ actorUserId, eventType: "client_account.provisioned", targetType: "user", targetId: userId, metadata: { clientId: input.clientId } });
  return { userId };
}
