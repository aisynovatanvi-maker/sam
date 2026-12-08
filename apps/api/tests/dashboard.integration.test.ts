import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool, closePool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("dashboard overview integration", () => {
  const app = createApp();
  const adminAgent = request.agent(app);
  const limitedAgent = request.agent(app);
  const password = "DashboardPass123!";
  const stamp = Date.now();
  const adminEmail = `dash-admin-${stamp}@example.com`;
  const limitedEmail = `dash-limited-${stamp}@example.com`;
  const recoveryEmail = `dash-recovery-${stamp}@example.com`;
  const roleKey = `dash-readonly-${stamp}`;
  let adminUserId: number;
  let limitedUserId: number;
  let recoveryUserId: number;
  let roleId: number;
  let recoveryRequestId: number;
  let expiredRecoveryRequestId: number;

  beforeAll(async () => {
    const pool = getPool();
    const hash = await hashPassword(password);

    const [admin] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [adminEmail, hash]);
    adminUserId = (admin as { insertId: number }).insertId;
    const [limited] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [limitedEmail, hash]);
    limitedUserId = (limited as { insertId: number }).insertId;
    const [recovery] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [recoveryEmail, hash]);
    recoveryUserId = (recovery as { insertId: number }).insertId;

    const [adminRole] = await pool.execute("SELECT id FROM roles WHERE role_key = 'sam_administrator' LIMIT 1");
    const adminRoleId = (adminRole as Array<{ id: number }>)[0]?.id;
    if (!adminRoleId) throw new Error("sam_administrator role is required for dashboard tests.");
    await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [adminUserId, adminRoleId]);

    await pool.execute("INSERT IGNORE INTO permissions (permission_key, description) VALUES ('clients.read', 'Dashboard test permission')");
    const [permission] = await pool.execute("SELECT id FROM permissions WHERE permission_key = 'clients.read' LIMIT 1");
    const permissionId = (permission as Array<{ id: number }>)[0]?.id;
    const [role] = await pool.execute("INSERT INTO roles (role_key, display_name, description) VALUES (?, ?, ?)", [roleKey, `Dashboard ${stamp}`, "Dashboard permission-scoping test"]);
    roleId = (role as { insertId: number }).insertId;
    if (permissionId) await pool.execute("INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)", [roleId, permissionId]);
    await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [limitedUserId, roleId]);

    const tokenHash = randomBytes(32).toString("hex");
    const [requestRow] = await pool.execute(
      "INSERT INTO password_reset_tokens (user_id, token_hash, request_status, expires_at) VALUES (?, ?, 'pending', DATE_ADD(NOW(), INTERVAL 1 HOUR))",
      [recoveryUserId, tokenHash]
    );
    recoveryRequestId = (requestRow as { insertId: number }).insertId;

    const [expiredRequestRow] = await pool.execute(
      "INSERT INTO password_reset_tokens (user_id, token_hash, request_status, expires_at) VALUES (?, ?, 'pending', DATE_SUB(NOW(), INTERVAL 1 HOUR))",
      [recoveryUserId, randomBytes(32).toString("hex")]
    );
    expiredRecoveryRequestId = (expiredRequestRow as { insertId: number }).insertId;

    const adminLogin = await adminAgent.post("/api/auth/login").send({ email: adminEmail, password });
    const csrfSetupForadminAgent = await adminAgent.get("/api/auth/csrf-token");
    adminAgent.set("X-CSRF-Token", csrfSetupForadminAgent.body.csrfToken);
    const limitedLogin = await limitedAgent.post("/api/auth/login").send({ email: limitedEmail, password });
    const csrfSetupForlimitedAgent = await limitedAgent.get("/api/auth/csrf-token");
    limitedAgent.set("X-CSRF-Token", csrfSetupForlimitedAgent.body.csrfToken);
    expect(adminLogin.status).toBe(200);
    expect(limitedLogin.status).toBe(200);
  });

  afterAll(async () => {
    const pool = getPool();
    await pool.execute("DELETE FROM password_reset_tokens WHERE user_id IN (SELECT id FROM users WHERE email IN (?, ?, ?))", [adminEmail, limitedEmail, recoveryEmail]);
    await pool.execute("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email IN (?, ?, ?))", [adminEmail, limitedEmail, recoveryEmail]);
    await pool.execute("DELETE FROM user_roles WHERE user_id IN (SELECT id FROM users WHERE email IN (?, ?, ?))", [adminEmail, limitedEmail, recoveryEmail]);
    await pool.execute("DELETE FROM role_permissions WHERE role_id = ?", [roleId]);
    await pool.execute("DELETE FROM roles WHERE id = ?", [roleId]);
    await pool.execute("DELETE FROM audit_events WHERE actor_user_id IN (SELECT id FROM users WHERE email IN (?, ?, ?))", [adminEmail, limitedEmail, recoveryEmail]);
    await pool.execute("DELETE FROM users WHERE email IN (?, ?, ?)", [adminEmail, limitedEmail, recoveryEmail]);
    await closePool();
  });

  it("requires authentication", async () => {
    const res = await request(app).get("/api/dashboard/overview");
    expect(res.status).toBe(401);
  });

  it("returns consolidated admin data with six KPIs and six operational metrics", async () => {
    const pool = getPool();
    const [canonicalReportRows] = await pool.execute("SELECT COUNT(*) AS total FROM (SELECT inspection_id FROM reports GROUP BY inspection_id) report_inspections");
    const [rawReportRows] = await pool.execute("SELECT COUNT(*) AS total FROM reports");
    const canonicalReportTotal = Number((canonicalReportRows as Array<{ total: number }>)[0]?.total ?? 0);
    const rawReportTotal = Number((rawReportRows as Array<{ total: number }>)[0]?.total ?? 0);

    const res = await adminAgent.get("/api/dashboard/overview");
    expect(res.status).toBe(200);
    expect(res.body.kpis.totalInspectionReports).toBe(canonicalReportTotal);
    expect(res.body.kpis.totalInspectionReports).toBeLessThanOrEqual(rawReportTotal);
    expect(Object.keys(res.body.kpis)).toHaveLength(6);
    expect(Object.keys(res.body.operational)).toHaveLength(6);
    expect(Object.values(res.body.kpis).every((value) => typeof value === "number")).toBe(true);
    expect(Object.values(res.body.operational).every((value) => typeof value === "number")).toBe(true);
    expect(res.body.recentActivity.length).toBeLessThanOrEqual(12);
    expect(res.body.activity.items.length).toBeLessThanOrEqual(12);
    expect(res.body.recentActivity.every((item: { type: string }) => item.type !== "recovery")).toBe(true);
    expect(res.body.activity.items.every((item: { type: string }) => item.type !== "recovery")).toBe(true);
    expect(typeof res.body.activity.hasMore).toBe("boolean");
    expect(res.body.analytics.period.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(res.body.analytics.period.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Object.keys(res.body.definitions).length).toBeGreaterThanOrEqual(10);
    expect(res.body.systemHealth.database).toBe("ok");
    expect(res.body.recovery.counts.pending).toBeGreaterThanOrEqual(1);
    expect(res.body.recovery.pendingRequests.some((row: { id: number }) => row.id === recoveryRequestId)).toBe(true);
  });

  it("scopes data by permission", async () => {
    const res = await limitedAgent.get("/api/dashboard/overview");
    expect(res.status).toBe(200);
    expect(res.body.kpis.totalClients).toBeGreaterThanOrEqual(0);
    expect(res.body.kpis.totalSiteVisits).toBe(0);
    expect(res.body.operational.completedInspections).toBe(0);
    expect(res.body.recovery).toBeNull();
    expect(res.body.systemHealth.database).toBe("ok");
    expect(res.body.activity.items.every((item: { type: string }) => item.type === "client")).toBe(true);
  });

  it("filters and paginates activity", async () => {
    const res = await adminAgent.get("/api/dashboard/overview?activityType=inspection&activityLimit=2&activityOffset=0");
    expect(res.status).toBe(200);
    expect(res.body.activity.type).toBe("inspection");
    expect(res.body.activity.items.length).toBeLessThanOrEqual(2);
    expect(res.body.activity.items.every((item: { type: string }) => item.type === "inspection")).toBe(true);

    const all = await adminAgent.get("/api/dashboard/overview?activityType=all");
    expect(all.status).toBe(200);
    expect(all.body.activity.items.every((item: { type: string }) => item.type !== "recovery")).toBe(true);

    const recovery = await adminAgent.get("/api/dashboard/overview?activityType=recovery");
    expect(recovery.status).toBe(200);
    expect(recovery.body.activity.items.every((item: { type: string }) => item.type !== "recovery")).toBe(true);
  });

  it("validates reporting period input", async () => {
    const invalid = await adminAgent.get("/api/dashboard/overview?from=not-a-date&to=2026-11-26");
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe("VALIDATION_ERROR");

    const tooLong = await adminAgent.get("/api/dashboard/overview?from=2024-01-01&to=2026-11-26");
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.message).toMatch(/24 months/);
  });

  it("marks a recovery request approved when a reset link is generated", async () => {
    const before = await adminAgent.get("/api/dashboard/overview");
    const pendingBefore = before.body.recovery.counts.pending as number;

    const generate = await adminAgent.post(`/api/account/recovery-requests/${recoveryRequestId}/generate-reset-link`);
    expect(generate.status).toBe(200);

    const after = await adminAgent.get("/api/dashboard/overview");
    expect(after.body.recovery.counts.pending).toBe(pendingBefore - 1);
    expect(after.body.recovery.pendingRequests.some((row: { id: number }) => row.id === recoveryRequestId)).toBe(false);
    expect(after.body.recovery.recentDecisions.some((row: { id: number; requestStatus: string }) => row.id === recoveryRequestId && row.requestStatus === "approved")).toBe(true);

    const revoke = await adminAgent.post(`/api/account/recovery-requests/${recoveryRequestId}/revoke`);
    expect(revoke.status).toBe(400);
  });

  it("excludes expired recovery requests and refuses to revoke them", async () => {
    const overview = await adminAgent.get("/api/dashboard/overview");
    expect(overview.status).toBe(200);
    expect(overview.body.recovery.pendingRequests.some((row: { id: number }) => row.id === expiredRecoveryRequestId)).toBe(false);

    const revoke = await adminAgent.post(`/api/account/recovery-requests/${expiredRecoveryRequestId}/revoke`);
    expect(revoke.status).toBe(400);
  });
});
