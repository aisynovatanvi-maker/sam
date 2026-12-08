import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("employee account integration", () => {
  const app = createApp();
  const agent = request.agent(app);
  const hrEmail = `hr-acct-${Date.now()}@example.com`;
  const empEmail = `emp-acct-${Date.now()}@example.com`;
  const password = "IntegrationPass123!";
  const initialPassword = "InitialPass123!";
  let hrUserId: number;

  beforeAll(async () => {
    const pool = getPool();
    const hash = await hashPassword(password);
    const [result] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [hrEmail, hash]);
    hrUserId = (result as { insertId: number }).insertId;
    const [roleRows] = await pool.execute("SELECT id FROM roles WHERE role_key = 'hr' LIMIT 1");
    const roleId = (roleRows as Array<{ id: number }>)[0]?.id;
    if (roleId) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [hrUserId, roleId]);
    await agent.post("/api/auth/login").send({ email: hrEmail, password });
    const csrfSetupForagent = await agent.get("/api/auth/csrf-token");
    agent.set("X-CSRF-Token", csrfSetupForagent.body.csrfToken);
  });

  afterAll(async () => {
    const pool = getPool();
    await pool.execute("DELETE FROM employees WHERE work_email = ?", [empEmail]);
    await pool.execute("DELETE FROM users WHERE email = ?", [empEmail]);
    await pool.execute("DELETE FROM sessions WHERE user_id = ?", [hrUserId]);
    await pool.execute("DELETE FROM user_roles WHERE user_id = ?", [hrUserId]);
    await pool.execute("DELETE FROM audit_events WHERE actor_user_id = ?", [hrUserId]);
    await pool.execute("DELETE FROM users WHERE id = ?", [hrUserId]);
    await pool.end();
  });

  it("creates employee with initial password", async () => {
    const res = await agent.post("/api/employees").send({
      employeeCode: `ACCT-${Date.now()}`,
      fullName: "Account Test",
      workEmail: empEmail,
      initialPassword,
      accountRole: "auditor"
    });
    expect(res.status).toBe(201);
    expect(res.body.employee.userId).not.toBeNull();
  });

  it("rejects privileged role", async () => {
    const res = await agent.post("/api/employees").send({
      employeeCode: `ACCT2-${Date.now()}`,
      fullName: "Account Test 2",
      workEmail: `acct2-${Date.now()}@example.com`,
      initialPassword,
      accountRole: "sam_administrator"
    });
    expect(res.status).toBe(400);
  });

  it("rejects short password", async () => {
    const res = await agent.post("/api/employees").send({
      employeeCode: `ACCT3-${Date.now()}`,
      fullName: "Account Test 3",
      workEmail: `acct3-${Date.now()}@example.com`,
      initialPassword: "short"
    });
    expect(res.status).toBe(400);
  });

  it("rejects duplicate email", async () => {
    const res = await agent.post("/api/employees").send({
      employeeCode: `ACCT4-${Date.now()}`,
      fullName: "Account Test 4",
      workEmail: empEmail,
      initialPassword
    });
    expect(res.status).toBe(409);
  });

  it("employee can log in with initial password", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: empEmail, password: initialPassword });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(empEmail);
  });

  it("login fails with wrong password", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: empEmail, password: "WrongPass123!" });
    expect(res.status).toBe(401);
  });
});
