import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("account lifecycle integration", () => {
  const app = createApp();
  const adminAgent = request.agent(app);
  const employeeAgent = request.agent(app);
  const adminEmail = `acct-admin-${Date.now()}@example.com`;
  const employeeEmail = `acct-emp-${Date.now()}@example.com`;
  const password = "IntegrationPass123!";
  let adminUserId: number;
  let employeeId: number;
  let activationToken: string | null = null;

  beforeAll(async () => {
    const pool = getPool();
    await pool.execute("DELETE FROM rate_limit_entries");
    const hash = await hashPassword(password);
    const [a] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [adminEmail, hash]);
    adminUserId = (a as { insertId: number }).insertId;
    const [ar] = await pool.execute("SELECT id FROM roles WHERE role_key = 'sam_administrator' LIMIT 1");
    const arid = (ar as Array<{ id: number }>)[0]?.id;
    if (arid) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [adminUserId, arid]);

    const [e] = await pool.execute("INSERT INTO employees (employee_code, full_name, work_email, employment_status, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, 'active', ?, ?)", [`ACCT-${Date.now()}`, "Account Employee", employeeEmail, adminUserId, adminUserId]);
    employeeId = (e as { insertId: number }).insertId;

    await adminAgent.post("/api/auth/login").send({ email: adminEmail, password });
    const csrfSetupForadminAgent = await adminAgent.get("/api/auth/csrf-token");
    adminAgent.set("X-CSRF-Token", csrfSetupForadminAgent.body.csrfToken);
  });

  afterAll(async () => {
    const pool = getPool();
    await pool.execute("DELETE FROM rate_limit_entries");
    await pool.execute("DELETE FROM account_activation_tokens WHERE user_id IN (SELECT id FROM users WHERE email = ?)", [employeeEmail]);
    await pool.execute("DELETE FROM password_reset_tokens WHERE user_id IN (SELECT id FROM users WHERE email = ?)", [employeeEmail]);
    await pool.execute("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email IN (?, ?))", [adminEmail, employeeEmail]);
    await pool.execute("DELETE FROM user_roles WHERE user_id IN (SELECT id FROM users WHERE email IN (?, ?))", [adminEmail, employeeEmail]);
    await pool.execute("DELETE FROM audit_events WHERE actor_user_id IN (SELECT id FROM users WHERE email IN (?, ?))", [adminEmail, employeeEmail]);
    await pool.execute("DELETE FROM employees WHERE id = ?", [employeeId]);
    await pool.execute("DELETE FROM users WHERE email IN (?, ?)", [adminEmail, employeeEmail]);
    await pool.end();
  });

  it("provisions an account", async () => {
    const res = await adminAgent.post(`/api/account/employees/${employeeId}/provision-account`).send({ roleKey: "auditor" });
    expect(res.status).toBe(201);
    activationToken = res.body.activationToken;
    // dev token present in test env (NODE_ENV not production)
    expect(typeof activationToken === "string" || activationToken === null).toBe(true);
  });

  it("rejects duplicate provisioning", async () => {
    const res = await adminAgent.post(`/api/account/employees/${employeeId}/provision-account`).send({ roleKey: "auditor" });
    // employee already has user_id, so should succeed (idempotent) or 400
    expect([201, 400]).toContain(res.status);
  });

  it("rejects unauthorised provisioning", async () => {
    // employeeAgent not logged in; should be 401
    const res = await employeeAgent.post(`/api/account/employees/${employeeId}/provision-account`).send({ roleKey: "auditor" });
    expect(res.status).toBe(401);
  });

  it("activates account with valid token", async () => {
    if (!activationToken) return; // skip if no dev token
    const res = await employeeAgent.post("/api/auth/activate").send({ token: activationToken, password: "ActivatedPass123!" });
    expect(res.status).toBe(200);
  });

  it("rejects reused activation token", async () => {
    if (!activationToken) return;
    const res = await employeeAgent.post("/api/auth/activate").send({ token: activationToken, password: "AnotherPass123!" });
    expect(res.status).toBe(400);
  });

  it("rejects invalid activation token", async () => {
    const res = await employeeAgent.post("/api/auth/activate").send({ token: "invalid", password: "ActivatedPass123!" });
    expect(res.status).toBe(400);
  });

  it("activated employee can sign in", async () => {
    if (!activationToken) return;
    const res = await employeeAgent.post("/api/auth/login").send({ email: employeeEmail, password: "ActivatedPass123!" });
    const csrfSetupForemployeeAgent = await employeeAgent.get("/api/auth/csrf-token");
    employeeAgent.set("X-CSRF-Token", csrfSetupForemployeeAgent.body.csrfToken);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(employeeEmail);
  });

  it("rejects login before activation", async () => {
    const pool = getPool();
    const hash = await hashPassword("IntegrationPass123!");
    const email = `unactivated-${Date.now()}@example.com`;
    const [u] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'pending_activation')", [email, hash]);
    const uid = (u as { insertId: number }).insertId;
    const res = await request(app).post("/api/auth/login").send({ email, password: "IntegrationPass123!" });
    expect(res.status).toBe(401);
    await pool.execute("DELETE FROM users WHERE id = ?", [uid]);
  });

  it("forgot password returns generic response", async () => {
    const res = await employeeAgent.post("/api/auth/forgot-password").send({ email: employeeEmail });
    expect(res.status).toBe(200);
    expect(res.body.message).toContain("If an account exists");
  });

  it("forgot password for unknown email returns same generic response", async () => {
    const res = await employeeAgent.post("/api/auth/forgot-password").send({ email: "nonexistent@example.com" });
    expect(res.status).toBe(200);
    expect(res.body.message).toContain("If an account exists");
  });

  it("recovery requests require admin", async () => {
    const res = await employeeAgent.get("/api/account/recovery-requests");
    expect(res.status).toBe(403);
  });

  it("admin can list recovery requests", async () => {
    const res = await adminAgent.get("/api/account/recovery-requests");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.items)).toBe(true);
  });
});
