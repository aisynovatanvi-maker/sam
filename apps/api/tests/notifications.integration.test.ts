import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool, closePool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("notifications integration", () => {
  const app = createApp();
  const adminAgent = request.agent(app);
  const otherAgent = request.agent(app);
  const password = "NotificationPass123!";
  const stamp = Date.now();
  const adminEmail = `notify-admin-${stamp}@example.com`;
  const otherEmail = `notify-other-${stamp}@example.com`;
  const recoveryEmail = `notify-recovery-${stamp}@example.com`;
  let adminUserId: number;
  let otherUserId: number;
  let recoveryUserId: number;
  let adminReadId: number;
  let adminUnreadId: number;
  let otherUnreadId: number;

  async function summaryFor(userId: number): Promise<{ total: number; unread: number }> {
    const pool = getPool();
    const [rows] = await pool.execute(
      "SELECT COUNT(*) AS total, SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) AS unread FROM notifications WHERE user_id = ?",
      [userId]
    );
    const row = (rows as Array<{ total: number; unread: number | null }>)[0];
    return { total: Number(row?.total ?? 0), unread: Number(row?.unread ?? 0) };
  }

  beforeAll(async () => {
    const pool = getPool();
    const hash = await hashPassword(password);
    const [admin] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [adminEmail, hash]);
    adminUserId = (admin as { insertId: number }).insertId;
    const [other] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [otherEmail, hash]);
    otherUserId = (other as { insertId: number }).insertId;
    const [recovery] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [recoveryEmail, hash]);
    recoveryUserId = (recovery as { insertId: number }).insertId;

    const [roleRows] = await pool.execute("SELECT id FROM roles WHERE role_key = 'sam_administrator' LIMIT 1");
    const adminRoleId = (roleRows as Array<{ id: number }>)[0]?.id;
    if (!adminRoleId) throw new Error("sam_administrator role is required for notification tests.");
    await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [adminUserId, adminRoleId]);
    await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [otherUserId, adminRoleId]);

    const [adminRead] = await pool.execute(
      `INSERT INTO notifications (user_id, title, message, notification_type, related_type, related_id, is_read, read_at, dedupe_key)
       VALUES (?, ?, ?, ?, ?, ?, 1, NOW(), ?)`,
      [adminUserId, "Read notification", "Already reviewed.", "info", "inspection", 10, `notify-read-${stamp}`]
    );
    adminReadId = (adminRead as { insertId: number }).insertId;

    const [adminUnread] = await pool.execute(
      `INSERT INTO notifications (user_id, title, message, notification_type, related_type, related_id, dedupe_key)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [adminUserId, "Inspection submitted", "Inspection #151 was submitted.", "inspection_submitted_admin", "inspection", 151, `notify-unread-${stamp}`]
    );
    adminUnreadId = (adminUnread as { insertId: number }).insertId;

    const [otherUnread] = await pool.execute(
      `INSERT INTO notifications (user_id, title, message, notification_type, related_type, related_id, dedupe_key)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [otherUserId, "Private notification", "Only the other administrator can see this.", "message", "conversation", 77, `notify-other-${stamp}`]
    );
    otherUnreadId = (otherUnread as { insertId: number }).insertId;

    for (let index = 0; index < 55; index += 1) {
      await pool.execute(
        `INSERT INTO notifications (user_id, title, message, notification_type, dedupe_key)
         VALUES (?, ?, ?, ?, ?)`,
        [adminUserId, `Bulk notification ${index}`, "Unread history record.", "info", `notify-bulk-${stamp}-${index}`]
      );
    }

    expect((await adminAgent.post("/api/auth/login").send({ email: adminEmail, password })).status).toBe(200);
    const csrfSetupForadminAgent = await adminAgent.get("/api/auth/csrf-token");
    adminAgent.set("X-CSRF-Token", csrfSetupForadminAgent.body.csrfToken);
    expect((await otherAgent.post("/api/auth/login").send({ email: otherEmail, password })).status).toBe(200);
    const csrfSetupForotherAgent = await otherAgent.get("/api/auth/csrf-token");
    otherAgent.set("X-CSRF-Token", csrfSetupForotherAgent.body.csrfToken);
  });

  afterAll(async () => {
    const pool = getPool();
    await pool.execute("DELETE FROM notifications WHERE user_id IN (?, ?, ?)", [adminUserId, otherUserId, recoveryUserId]);
    await pool.execute("DELETE FROM password_reset_tokens WHERE user_id IN (?, ?, ?)", [adminUserId, otherUserId, recoveryUserId]);
    await pool.execute("DELETE FROM sessions WHERE user_id IN (?, ?, ?)", [adminUserId, otherUserId, recoveryUserId]);
    await pool.execute("DELETE FROM user_roles WHERE user_id IN (?, ?, ?)", [adminUserId, otherUserId, recoveryUserId]);
    await pool.execute("DELETE FROM users WHERE id IN (?, ?, ?)", [adminUserId, otherUserId, recoveryUserId]);
    await closePool();
  });

  it("requires authentication", async () => {
    const res = await request(app).get("/api/notifications");
    expect(res.status).toBe(401);
  });

  it("returns only the current user's notifications with authoritative counts", async () => {
    const expected = await summaryFor(adminUserId);
    const res = await adminAgent.get("/api/notifications");
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(expected.total);
    expect(res.body.total).toBe(expected.total);
    expect(res.body.unreadCount).toBe(expected.unread);
    expect(res.body.unreadCount).toBeGreaterThan(50);
    expect(res.body.items.some((item: { id: number }) => item.id === otherUnreadId)).toBe(false);

    const other = await otherAgent.get("/api/notifications");
    expect(other.status).toBe(200);
    expect(other.body.items.every((item: { userId: number }) => item.userId === otherUserId)).toBe(true);
    expect(other.body.items.some((item: { id: number }) => item.id === adminUnreadId)).toBe(false);
  });

  it("filters unread notifications", async () => {
    const res = await adminAgent.get("/api/notifications?unread=true");
    expect(res.status).toBe(200);
    expect(res.body.items.every((item: { isRead: boolean }) => !item.isRead)).toBe(true);
    expect(res.body.items.some((item: { id: number }) => item.id === adminReadId)).toBe(false);
    expect(res.body.items.some((item: { id: number }) => item.id === adminUnreadId)).toBe(true);
  });

  it("marks an individual notification read idempotently and blocks cross-user access", async () => {
    const before = await summaryFor(adminUserId);
    const first = await adminAgent.post(`/api/notifications/${adminUnreadId}/read`);
    expect(first.status).toBe(200);
    expect(first.body.unreadCount).toBe(before.unread - 1);

    const second = await adminAgent.post(`/api/notifications/${adminUnreadId}/read`);
    expect(second.status).toBe(200);
    expect(second.body.unreadCount).toBe(before.unread - 1);

    const crossUser = await adminAgent.post(`/api/notifications/${otherUnreadId}/read`);
    expect(crossUser.status).toBe(404);
  });

  it("marks all notifications read and keeps notification history", async () => {
    const before = await summaryFor(adminUserId);
    expect(before.unread).toBeGreaterThan(0);
    const res = await adminAgent.post("/api/notifications/read-all");
    expect(res.status).toBe(200);
    expect(res.body.unreadCount).toBe(0);

    const after = await adminAgent.get("/api/notifications");
    expect(after.body.unreadCount).toBe(0);
    expect(after.body.items).toHaveLength(before.total);
    expect(after.body.items.some((item: { id: number }) => item.id === adminReadId)).toBe(true);
  });

  it("creates a real recovery request notification for administrators", async () => {
    const forgot = await request(app).post("/api/auth/forgot-password").send({ email: recoveryEmail });
    expect(forgot.status).toBe(200);

    const res = await adminAgent.get("/api/notifications");
    expect(res.status).toBe(200);
    expect(res.body.items.some((item: {
      notificationType: string;
      relatedType: string;
      message: string;
    }) => item.notificationType === "recovery_request" && item.relatedType === "recovery_request" && item.message.includes(recoveryEmail))).toBe(true);
  });
});
