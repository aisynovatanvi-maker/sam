import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("employee and leave integration", () => {
  const app = createApp();
  const hrAgent = request.agent(app);
  const auditorAgent = request.agent(app);
  const hrEmail = `hr-${Date.now()}@example.com`;
  const auditorEmail = `auditor-${Date.now()}@example.com`;
  const password = "IntegrationPass123!";
  let hrUserId: number;
  let auditorUserId: number;
  let auditorEmployeeId: number;

  beforeAll(async () => {
    const pool = getPool();
    const hash = await hashPassword(password);

    const [hrResult] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [hrEmail, hash]);
    hrUserId = (hrResult as { insertId: number }).insertId;
    const [hrRole] = await pool.execute("SELECT id FROM roles WHERE role_key = 'hr' LIMIT 1");
    const hrRoleId = (hrRole as Array<{ id: number }>)[0]?.id;
    if (hrRoleId) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [hrUserId, hrRoleId]);

    const [audResult] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [auditorEmail, hash]);
    auditorUserId = (audResult as { insertId: number }).insertId;
    const [audRole] = await pool.execute("SELECT id FROM roles WHERE role_key = 'auditor' LIMIT 1");
    const auditorRoleId = (audRole as Array<{ id: number }>)[0]?.id;
    if (auditorRoleId) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [auditorUserId, auditorRoleId]);

    await hrAgent.post("/api/auth/login").send({ email: hrEmail, password });
    const csrfSetupForhrAgent = await hrAgent.get("/api/auth/csrf-token");
    hrAgent.set("X-CSRF-Token", csrfSetupForhrAgent.body.csrfToken);
    await auditorAgent.post("/api/auth/login").send({ email: auditorEmail, password });
    const csrfSetupForauditorAgent = await auditorAgent.get("/api/auth/csrf-token");
    auditorAgent.set("X-CSRF-Token", csrfSetupForauditorAgent.body.csrfToken);

    // create employee profile for auditor via HR
    const res = await hrAgent.post("/api/employees").send({
      employeeCode: `EMP-${Date.now()}`,
      fullName: "Test Auditor",
      workEmail: auditorEmail,
      auditorEligible: true,
      userId: auditorUserId
    });
    auditorEmployeeId = res.body.employee.id;
  });

  afterAll(async () => {
    const pool = getPool();
    await pool.execute("DELETE FROM leave_requests WHERE employee_id = ?", [auditorEmployeeId]);
    await pool.execute("DELETE FROM employee_availability WHERE employee_id = ?", [auditorEmployeeId]);
    await pool.execute("DELETE FROM employees WHERE id = ?", [auditorEmployeeId]);
    for (const id of [hrUserId, auditorUserId]) {
      await pool.execute("DELETE FROM sessions WHERE user_id = ?", [id]);
      await pool.execute("DELETE FROM user_roles WHERE user_id = ?", [id]);
      await pool.execute("DELETE FROM audit_events WHERE actor_user_id = ?", [id]);
      await pool.execute("DELETE FROM users WHERE id = ?", [id]);
    }
    await pool.end();
  });

  it("HR can list employees", async () => {
    const res = await hrAgent.get("/api/employees");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.items)).toBe(true);
  });

  it("auditor can view own profile", async () => {
    const res = await auditorAgent.get("/api/employees/me");
    expect(res.status).toBe(200);
    expect(res.body.employee.userId).toBe(auditorUserId);
  });

  it("auditor cannot create employees", async () => {
    const res = await auditorAgent.post("/api/employees").send({
      employeeCode: "NOPE",
      fullName: "Nope",
      workEmail: "nope@example.com"
    });
    expect(res.status).toBe(403);
  });

  it("auditor submits leave request", async () => {
    const res = await auditorAgent.post("/api/leave").send({
      leaveType: "annual",
      startDate: "2026-12-01",
      endDate: "2026-12-03",
      reason: "Vacation"
    });
    expect(res.status).toBe(201);
    expect(res.body.request.status).toBe("pending");
  });

  it("prevents overlapping leave", async () => {
    const res = await auditorAgent.post("/api/leave").send({
      leaveType: "annual",
      startDate: "2026-12-02",
      endDate: "2026-12-04",
      reason: "Overlap"
    });
    expect(res.status).toBe(409);
  });

  it("HR can approve leave", async () => {
    const list = await hrAgent.get("/api/leave?status=pending");
    const id = list.body.items[0].id;
    const res = await hrAgent.post(`/api/leave/${id}/decide`).send({ decision: "approved", note: "OK" });
    expect(res.status).toBe(200);
    expect(res.body.request.status).toBe("approved");
  });

  it("prevents self-approval", async () => {
    // create a second request then attempt self-decide as auditor? auditor lacks leave.decide, so 403
    const submit = await auditorAgent.post("/api/leave").send({
      leaveType: "annual",
      startDate: "2026-12-10",
      endDate: "2026-12-11",
      reason: "Self"
    });
    const id = submit.body.request.id;
    const res = await auditorAgent.post(`/api/leave/${id}/decide`).send({ decision: "approved" });
    expect(res.status).toBe(403);
  });
});
