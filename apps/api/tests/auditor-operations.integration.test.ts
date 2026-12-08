import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("auditor operations integration", () => {
  const app = createApp();
  const adminAgent = request.agent(app);
  const auditorAgent = request.agent(app);
  const password = "OpsPass123!";
  const stamp = Date.now();
  const adminEmail = `ops-admin-${stamp}@example.com`;
  const auditorEmail = `ops-auditor-${stamp}@example.com`;
  const pendingEmail = `ops-pending-${stamp}@example.com`;
  const month = new Date().toISOString().slice(0, 7);
  const year = Number(month.split("-")[0] ?? new Date().getUTCFullYear());
  const monthPart = Number(month.split("-")[1] ?? new Date().getUTCMonth() + 1);
  const previousMonth = new Date(Date.UTC(year, monthPart - 2, 1)).toISOString().slice(0, 7);

  let adminUserId: number;
  let auditorUserId: number;
  let pendingUserId: number;
  let auditorEmployeeId: number;
  let pendingEmployeeId: number;
  let clientId: number;
  let siteId: number;
  let assignmentId: number;
  let visitId: number;
  let previousVisitId: number;

  type TestAgent = ReturnType<typeof request.agent>;

  async function mutate(agent: TestAgent, path: string, body: Record<string, unknown>) {
    const csrf = await agent.get("/api/auth/csrf-token");
    return agent.post(path).set("X-CSRF-Token", String(csrf.body.csrfToken)).send(body);
  }

  async function roleId(roleKey: string): Promise<number | null> {
    const pool = getPool();
    const [rows] = await pool.execute("SELECT id FROM roles WHERE role_key = ? LIMIT 1", [roleKey]);
    return (rows as Array<{ id: number }>)[0]?.id ?? null;
  }

  beforeAll(async () => {
    const pool = getPool();
    const hash = await hashPassword(password);
    const coordinatorRole = await roleId("site_coordinator");
    const auditorRole = await roleId("auditor");

    const [admin] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [adminEmail, hash]);
    adminUserId = (admin as { insertId: number }).insertId;
    if (coordinatorRole) await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [adminUserId, coordinatorRole]);

    const [auditor] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [auditorEmail, hash]);
    auditorUserId = (auditor as { insertId: number }).insertId;
    if (auditorRole) await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [auditorUserId, auditorRole]);

    const [pending] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'pending_activation')", [pendingEmail, hash]);
    pendingUserId = (pending as { insertId: number }).insertId;
    if (auditorRole) await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [pendingUserId, auditorRole]);

    const [client] = await pool.execute("INSERT INTO clients (client_code, name, is_active) VALUES (?, ?, 1)", [`OPS-C-${stamp}`, "Ops Client"]);
    clientId = (client as { insertId: number }).insertId;
    const [site] = await pool.execute("INSERT INTO sites (site_code, name, client_id, is_active) VALUES (?, ?, ?, 1)", [`OPS-S-${stamp}`, "Ops Site", clientId]);
    siteId = (site as { insertId: number }).insertId;

    const [auditorEmployee] = await pool.execute(
      "INSERT INTO employees (employee_code, full_name, work_email, auditor_eligible, employment_status, user_id) VALUES (?, ?, ?, 1, 'active', ?)",
      [`OPS-E-${stamp}`, "Ops Active Auditor", auditorEmail, auditorUserId]
    );
    auditorEmployeeId = (auditorEmployee as { insertId: number }).insertId;
    const [pendingEmployee] = await pool.execute(
      "INSERT INTO employees (employee_code, full_name, work_email, auditor_eligible, employment_status, user_id) VALUES (?, ?, ?, 1, 'active', ?)",
      [`OPS-P-${stamp}`, "Ops Pending Auditor", pendingEmail, pendingUserId]
    );
    pendingEmployeeId = (pendingEmployee as { insertId: number }).insertId;

    const [assignment] = await pool.execute("INSERT INTO site_assignments (site_id, employee_id, status) VALUES (?, ?, 'active')", [siteId, auditorEmployeeId]);
    assignmentId = (assignment as { insertId: number }).insertId;
    await pool.execute("INSERT INTO site_assignments (site_id, employee_id, status) VALUES (?, ?, 'active')", [siteId, pendingEmployeeId]);

    await adminAgent.post("/api/auth/login").send({ email: adminEmail, password });
    const csrfSetupForadminAgent = await adminAgent.get("/api/auth/csrf-token");
    adminAgent.set("X-CSRF-Token", csrfSetupForadminAgent.body.csrfToken);
  });

  afterAll(async () => {
    const pool = getPool();
    const visitIds = [visitId, previousVisitId].filter(Boolean);
    if (visitIds.length) {
      const placeholders = visitIds.map(() => "?").join(",");
      await pool.execute(`DELETE FROM checkin_events WHERE visit_id IN (${placeholders})`, visitIds);
      await pool.execute(`DELETE FROM inspections WHERE visit_id IN (${placeholders})`, visitIds);
      await pool.execute(`DELETE FROM site_visits WHERE id IN (${placeholders})`, visitIds);
    }
    const employeeIds = [auditorEmployeeId, pendingEmployeeId].filter(Boolean);
    if (employeeIds.length) {
      const placeholders = employeeIds.map(() => "?").join(",");
      await pool.execute(`DELETE FROM checkin_events WHERE visit_id IN (SELECT id FROM (SELECT id FROM site_visits WHERE employee_id IN (${placeholders})) AS test_visits)`, employeeIds);
      await pool.execute(`DELETE FROM inspections WHERE visit_id IN (SELECT id FROM (SELECT id FROM site_visits WHERE employee_id IN (${placeholders})) AS test_visits)`, employeeIds);
      await pool.execute(`DELETE FROM site_visits WHERE employee_id IN (${placeholders})`, employeeIds);
      await pool.execute(`DELETE FROM site_assignments WHERE employee_id IN (${placeholders})`, employeeIds);
      await pool.execute(`DELETE FROM employees WHERE id IN (${placeholders})`, employeeIds);
    }
    const userIds = [adminUserId, auditorUserId, pendingUserId].filter(Boolean);
    if (userIds.length) {
      const placeholders = userIds.map(() => "?").join(",");
      await pool.execute(`DELETE FROM user_roles WHERE user_id IN (${placeholders})`, userIds);
      await pool.execute(`DELETE FROM users WHERE id IN (${placeholders})`, userIds);
    }
    if (siteId) await pool.execute("DELETE FROM sites WHERE id = ?", [siteId]);
    if (clientId) await pool.execute("DELETE FROM clients WHERE id = ?", [clientId]);
  });

  it("separates active and pending-activation auditors", async () => {
    const response = await adminAgent.get(`/api/auditor/operations/directory?month=${month}&status=Pending%20Activation`);
    expect(response.status).toBe(200);
    expect(response.body.items.some((item: { id: number; status: string }) => item.id === pendingEmployeeId && item.status === "Pending Activation")).toBe(true);
    expect(response.body.items.every((item: { status: string }) => item.status !== "Active")).toBe(true);

    const overview = await adminAgent.get(`/api/auditor/operations/overview?month=${month}`);
    expect(overview.status).toBe(200);
    expect(overview.body.kpis.totalAuditors).toBeGreaterThanOrEqual(2);
    expect(overview.body.kpis.activeAuditors).toBeGreaterThanOrEqual(1);
  });

  it("does not expose pending activation auditors as assignable", async () => {
    const response = await adminAgent.get("/api/auditor/operations/options");
    expect(response.status).toBe(200);
    expect(response.body.auditors.some((item: { id: number }) => item.id === pendingEmployeeId)).toBe(false);
    expect(response.body.auditors.some((item: { id: number }) => item.id === auditorEmployeeId)).toBe(true);
  });

  it("rejects scheduling a pending activation auditor and accepts an active eligible auditor", async () => {
    const pending = await mutate(adminAgent, "/api/visits", {
      siteId,
      clientId,
      employeeId: pendingEmployeeId,
      plannedStart: `${month}-06T10:00:00.000Z`,
      plannedEnd: `${month}-06T11:00:00.000Z`
    });
    expect(pending.status).toBe(409);
    expect(pending.body.error.message).toContain("pending activation");

    const active = await mutate(adminAgent, "/api/visits", {
      siteId,
      clientId,
      employeeId: auditorEmployeeId,
      plannedStart: `${month}-06T10:00:00.000Z`,
      plannedEnd: `${month}-06T11:00:00.000Z`
    });
    expect(active.status).toBe(201);
    expect(active.body.visit.clientId).toBe(clientId);
  });

  it("keeps visit state separate from inspection submission and filters attendance by month", async () => {
    const pool = getPool();
    const [visit] = await pool.execute(
      "INSERT INTO site_visits (site_id, employee_id, assignment_id, planned_start, planned_end, status, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?, ?, 'scheduled', ?, ?)",
      [siteId, auditorEmployeeId, assignmentId, `${month}-05T10:00:00.000Z`, `${month}-05T11:00:00.000Z`, adminUserId, adminUserId]
    );
    visitId = (visit as { insertId: number }).insertId;
    await pool.execute(
      "INSERT INTO checkin_events (visit_id, employee_id, event_type, server_recorded_at, created_by_user_id) VALUES (?, ?, 'check_in', ?, ?)",
      [visitId, auditorEmployeeId, `${month}-05T10:05:00.000Z`, adminUserId]
    );
    await pool.execute(
      "INSERT INTO inspections (visit_id, site_id, employee_id, status, inspection_date, submitted_at, submitted_by_user_id, created_by_user_id) VALUES (?, ?, ?, 'submitted', ?, ?, ?, ?)",
      [visitId, siteId, auditorEmployeeId, `${month}-05T10:30:00.000Z`, `${month}-05T10:30:00.000Z`, adminUserId, adminUserId]
    );

    const [previousVisit] = await pool.execute(
      "INSERT INTO site_visits (site_id, employee_id, assignment_id, planned_start, planned_end, status, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?, ?, 'scheduled', ?, ?)",
      [siteId, auditorEmployeeId, assignmentId, `${previousMonth}-05T10:00:00.000Z`, `${previousMonth}-05T11:00:00.000Z`, adminUserId, adminUserId]
    );
    previousVisitId = (previousVisit as { insertId: number }).insertId;
    await pool.execute(
      "INSERT INTO checkin_events (visit_id, employee_id, event_type, server_recorded_at, created_by_user_id) VALUES (?, ?, 'check_in', ?, ?)",
      [previousVisitId, auditorEmployeeId, `${previousMonth}-05T10:05:00.000Z`, adminUserId]
    );

    const visits = await adminAgent.get(`/api/auditor/operations/visits?month=${month}`);
    expect(visits.status).toBe(200);
    const targetVisit = visits.body.items.find((item: { id: number }) => item.id === visitId);
    expect(targetVisit.displayStatus).toBe("In Progress");
    expect(targetVisit.inspectionStatus).toBe("submitted");
    expect(targetVisit.dataIssue).toContain("Inspection submitted without a recorded check-out.");

    const attendance = await adminAgent.get(`/api/auditor/operations/attendance?month=${month}`);
    expect(attendance.status).toBe(200);
    expect(attendance.body.items.some((item: { visitId: number }) => item.visitId === visitId)).toBe(true);
    expect(attendance.body.items.some((item: { visitId: number }) => item.visitId === previousVisitId)).toBe(false);
    expect(attendance.body.summary.currentlyCheckedIn).toBeGreaterThanOrEqual(1);

    const analytics = await adminAgent.get(`/api/auditor/operations/analytics?month=${month}&employeeId=${auditorEmployeeId}`);
    expect(analytics.status).toBe(200);
    expect(analytics.body.inspection.assigned).toBeGreaterThanOrEqual(1);
    expect(analytics.body.attendance.scheduled).toBeGreaterThanOrEqual(1);
    expect(analytics.body.auditors.some((item: { employeeId: number }) => item.employeeId === auditorEmployeeId)).toBe(true);
  });

  it("restricts auditor profiles to the caller's scope", async () => {
    await auditorAgent.post("/api/auth/login").send({ email: auditorEmail, password });
    const csrfSetupForauditorAgent = await auditorAgent.get("/api/auth/csrf-token");
    auditorAgent.set("X-CSRF-Token", csrfSetupForauditorAgent.body.csrfToken);
    const self = await auditorAgent.get(`/api/auditor/operations/auditors/${auditorEmployeeId}/profile`);
    expect(self.status).toBe(200);
    expect(self.body.auditor.id).toBe(auditorEmployeeId);

    const other = await auditorAgent.get(`/api/auditor/operations/auditors/${pendingEmployeeId}/profile`);
    expect(other.status).toBe(403);
  });
});
