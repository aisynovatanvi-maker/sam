import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("leave workspace integration", () => {
  const app = createApp();
  const adminAgent = request.agent(app);
  const auditorAgent = request.agent(app);
  const password = "IntegrationPass123!";
  const suffix = Date.now();
  const adminEmail = `lw-admin-${suffix}@example.com`;
  const auditorEmail = `lw-auditor-${suffix}@example.com`;
  const otherEmail = `lw-other-${suffix}@example.com`;
  let adminUserId = 0;
  let auditorUserId = 0;
  let employeeId = 0;
  let otherEmployeeId = 0;
  let clientId = 0;
  let siteId = 0;
  let assignmentId = 0;
  let leaveId = 0;

  type TestAgent = ReturnType<typeof request.agent>;

  async function csrfToken(agent: TestAgent): Promise<string> {
    const res = await agent.get("/api/auth/csrf-token");
    expect(res.status).toBe(200);
    return String(res.body.csrfToken);
  }

  async function mutate(agent: TestAgent, method: "post" | "put", path: string, body: Record<string, unknown> = {}) {
    const token = await csrfToken(agent);
    return method === "post"
      ? agent.post(path).set("X-CSRF-Token", token).send(body)
      : agent.put(path).set("X-CSRF-Token", token).send(body);
  }

  async function createUser(email: string, roleKey: string): Promise<number> {
    const pool = getPool();
    const hash = await hashPassword(password);
    const [result] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [email, hash]);
    const id = (result as { insertId: number }).insertId;
    const [roles] = await pool.execute("SELECT id FROM roles WHERE role_key = ? LIMIT 1", [roleKey]);
    const roleId = (roles as Array<{ id: number }>)[0]?.id;
    if (roleId) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [id, roleId]);
    return id;
  }

  async function createVisit(start: string, end: string) {
    return mutate(adminAgent, "post", "/api/visits", {
      siteId,
      employeeId,
      assignmentId,
      plannedStart: start,
      plannedEnd: end,
      purpose: "Leave integration"
    });
  }

  beforeAll(async () => {
    const pool = getPool();
    adminUserId = await createUser(adminEmail, "sam_administrator");
    auditorUserId = await createUser(auditorEmail, "auditor");
    await createUser(otherEmail, "auditor");
    await adminAgent.post("/api/auth/login").send({ email: adminEmail, password });
    const csrfSetupForadminAgent = await adminAgent.get("/api/auth/csrf-token");
    adminAgent.set("X-CSRF-Token", csrfSetupForadminAgent.body.csrfToken);
    await auditorAgent.post("/api/auth/login").send({ email: auditorEmail, password });
    const csrfSetupForauditorAgent = await auditorAgent.get("/api/auth/csrf-token");
    auditorAgent.set("X-CSRF-Token", csrfSetupForauditorAgent.body.csrfToken);

    const [emp] = await pool.execute(
      "INSERT INTO employees (employee_code, full_name, work_email, auditor_eligible, user_id, created_by_user_id) VALUES (?, ?, ?, 1, ?, ?)",
      [`LWE-${suffix}`, "Leave Auditor", auditorEmail, auditorUserId, adminUserId]
    );
    employeeId = (emp as { insertId: number }).insertId;
    const [other] = await pool.execute(
      "INSERT INTO employees (employee_code, full_name, work_email, auditor_eligible, created_by_user_id) VALUES (?, ?, ?, 1, ?)",
      [`LWO-${suffix}`, "Other Auditor", otherEmail, adminUserId]
    );
    otherEmployeeId = (other as { insertId: number }).insertId;
    await pool.execute(
      "INSERT INTO leave_requests (employee_id, leave_type, start_date, end_date, reason, status) VALUES (?, 'sick', '2027-02-01', '2027-02-02', 'Other leave', 'approved')",
      [otherEmployeeId]
    );

    const [client] = await pool.execute("INSERT INTO clients (client_code, name) VALUES (?, ?)", [`LWC-${suffix}`, "Leave Client"]);
    clientId = (client as { insertId: number }).insertId;
    const [site] = await pool.execute("INSERT INTO sites (site_code, name, client_id, is_active, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, 1, ?, ?)", [`LWS-${suffix}`, "Leave Site", clientId, adminUserId, adminUserId]);
    siteId = (site as { insertId: number }).insertId;
    const [assignment] = await pool.execute("INSERT INTO site_assignments (employee_id, site_id, status, created_by_user_id, updated_by_user_id) VALUES (?, ?, 'active', ?, ?)", [employeeId, siteId, adminUserId, adminUserId]);
    assignmentId = (assignment as { insertId: number }).insertId;
  });

  afterAll(async () => {
    const pool = getPool();
    await pool.execute("DELETE FROM notifications WHERE user_id IN (?, ?)", [adminUserId, auditorUserId]);
    await pool.execute("DELETE FROM site_visits WHERE site_id = ?", [siteId]);
    await pool.execute("DELETE FROM site_assignments WHERE id = ?", [assignmentId]);
    await pool.execute("DELETE FROM leave_requests WHERE employee_id IN (?, ?)", [employeeId, otherEmployeeId]);
    await pool.execute("DELETE FROM employee_availability WHERE employee_id IN (?, ?)", [employeeId, otherEmployeeId]);
    await pool.execute("DELETE FROM employees WHERE id IN (?, ?)", [employeeId, otherEmployeeId]);
    await pool.execute("DELETE FROM sites WHERE id = ?", [siteId]);
    await pool.execute("DELETE FROM clients WHERE id = ?", [clientId]);
    for (const id of [adminUserId, auditorUserId]) {
      await pool.execute("DELETE FROM sessions WHERE user_id = ?", [id]);
      await pool.execute("DELETE FROM user_roles WHERE user_id = ?", [id]);
      await pool.execute("DELETE FROM audit_events WHERE actor_user_id = ?", [id]);
      await pool.execute("DELETE FROM users WHERE id = ?", [id]);
    }
    await pool.end();
  });

  it("returns database KPIs and scopes auditor results to their own records", async () => {
    const admin = await adminAgent.get("/api/leave-workspace/overview");
    expect(admin.status).toBe(200);
    expect(admin.body.kpis.totalRequests).toBeGreaterThanOrEqual(1);
    expect(admin.body.items.some((item: { employeeName: string }) => item.employeeName === "Other Auditor")).toBe(true);

    const auditor = await auditorAgent.get("/api/leave-workspace/overview");
    expect(auditor.status).toBe(200);
    expect(auditor.body.items.every((item: { employeeId: number }) => item.employeeId === employeeId)).toBe(true);
    expect(auditor.body.kpis.totalRequests).toBe(0);
  });

  it("exports CSV with formula-safe values", async () => {
    const pool = getPool();
    await pool.execute(
      "INSERT INTO leave_requests (employee_id, leave_type, start_date, end_date, reason, status) VALUES (?, 'annual', '2027-03-01', '2027-03-02', '=SUM(1,2)', 'pending')",
      [employeeId]
    );
    const res = await adminAgent.get("/api/leave-workspace/export?leaveType=annual&q=SUM");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.text).toContain("'=SUM(1,2)");
    await pool.execute("DELETE FROM leave_requests WHERE employee_id = ? AND reason = '=SUM(1,2)'", [employeeId]);
  });

  it("allows pending leave but blocks approved leave and restores availability after cancellation", async () => {
    const submitted = await mutate(auditorAgent, "post", "/api/leave-workspace/requests", {
      leaveType: "annual",
      startDate: "2027-01-10",
      endDate: "2027-01-12",
      reason: "Planned leave"
    });
    expect(submitted.status).toBe(201);
    leaveId = submitted.body.request.id;

    const pendingVisit = await createVisit("2027-01-10T09:00:00", "2027-01-10T11:00:00");
    expect(pendingVisit.status).toBe(201);

    const approved = await mutate(adminAgent, "post", `/api/leave-workspace/requests/${leaveId}/decide`, { decision: "approved", note: "Approved" });
    expect(approved.status).toBe(200);
    expect(approved.body.request.status).toBe("approved");

    const conflict = await auditorAgent.get(`/api/leave-workspace/conflict?employeeId=${employeeId}&startDate=2027-01-11&endDate=2027-01-11`);
    expect(conflict.status).toBe(200);
    expect(conflict.body.hasApprovedLeaveConflict).toBe(true);

    const blockedVisit = await createVisit("2027-01-11T09:00:00", "2027-01-11T11:00:00");
    expect(blockedVisit.status).toBe(409);

    const rescheduled = await mutate(adminAgent, "put", `/api/visits/${pendingVisit.body.visit.id}`, { plannedStart: "2027-01-11T09:00:00", plannedEnd: "2027-01-11T11:00:00" });
    expect(rescheduled.status).toBe(409);

    const cancelled = await mutate(adminAgent, "post", `/api/leave-workspace/requests/${leaveId}/cancel`, { note: "Plans changed" });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.request.status).toBe("withdrawn");

    const restored = await createVisit("2027-01-11T09:00:00", "2027-01-11T11:00:00");
    expect(restored.status).toBe(201);
  });

  it("notifies the requester when a leave decision is made", async () => {
    const notifications = await auditorAgent.get("/api/notifications");
    expect(notifications.status).toBe(200);
    expect(notifications.body.items.some((item: { title: string; relatedType: string; relatedId: number }) => (
      item.relatedType === "leave_request" && item.relatedId === leaveId && item.title === "Leave request approved"
    ))).toBe(true);
  });
});
