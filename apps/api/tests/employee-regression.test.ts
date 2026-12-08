import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("employee empty userId regression", () => {
  const app = createApp();
  const agent = request.agent(app);
  const email = `reg-${Date.now()}@example.com`;
  const password = "IntegrationPass123!";
  let userId: number;

  beforeAll(async () => {
    const pool = getPool();
    const hash = await hashPassword(password);
    const [result] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [email, hash]);
    userId = (result as { insertId: number }).insertId;
    const [roleRows] = await pool.execute("SELECT id FROM roles WHERE role_key = 'hr' LIMIT 1");
    const roleId = (roleRows as Array<{ id: number }>)[0]?.id;
    if (roleId) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [userId, roleId]);
    await agent.post("/api/auth/login").send({ email, password });
    const csrfSetupForagent = await agent.get("/api/auth/csrf-token");
    agent.set("X-CSRF-Token", csrfSetupForagent.body.csrfToken);
  });

  afterAll(async () => {
    const pool = getPool();
    await pool.execute("DELETE FROM employees WHERE work_email = ?", [email]);
    await pool.execute("DELETE FROM sessions WHERE user_id = ?", [userId]);
    await pool.execute("DELETE FROM user_roles WHERE user_id = ?", [userId]);
    await pool.execute("DELETE FROM audit_events WHERE actor_user_id = ?", [userId]);
    await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    await pool.end();
  });

  it("creates employee without userId", async () => {
    const res = await agent.post("/api/employees").send({
      employeeCode: `REG-${Date.now()}`,
      fullName: "Regression User",
      workEmail: email,
      auditorEligible: false
    });
    expect(res.status).toBe(201);
    expect(res.body.employee.userId).toBeNull();
  });

  it("rejects invalid userId", async () => {
    const res = await agent.post("/api/employees").send({
      employeeCode: `REG2-${Date.now()}`,
      fullName: "Regression User 2",
      workEmail: `reg2-${Date.now()}@example.com`,
      userId: 0
    });
    expect(res.status).toBe(400);
  });
});
