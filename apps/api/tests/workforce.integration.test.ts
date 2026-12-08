import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("workforce management integration", () => {
  const app = createApp();
  const hrAgent = request.agent(app);
  const adminAgent = request.agent(app);
  const auditorAgent = request.agent(app);
  const password = "IntegrationPass123!";
  const suffix = Date.now();
  const employeeEmail = `wm-employee-${suffix}@example.com`;
  const hrEmail = `wm-hr-${suffix}@example.com`;
  const adminEmail = `wm-admin-${suffix}@example.com`;
  const auditorEmail = `wm-auditor-${suffix}@example.com`;
  const employeeCode = `WM-${suffix}`;
  let hrUserId = 0;
  let adminUserId = 0;
  let auditorUserId = 0;
  let employeeId = 0;
  let clientId = 0;
  let siteId = 0;

  async function csrfToken(agent: ReturnType<typeof request.agent>): Promise<string> {
    const res = await agent.get("/api/auth/csrf-token");
    return String(res.body.csrfToken);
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

  beforeAll(async () => {
    hrUserId = await createUser(hrEmail, "hr");
    adminUserId = await createUser(adminEmail, "sam_administrator");
    auditorUserId = await createUser(auditorEmail, "auditor");
    await hrAgent.post("/api/auth/login").send({ email: hrEmail, password });
    const csrfSetupForhrAgent = await hrAgent.get("/api/auth/csrf-token");
    hrAgent.set("X-CSRF-Token", csrfSetupForhrAgent.body.csrfToken);
    await adminAgent.post("/api/auth/login").send({ email: adminEmail, password });
    const csrfSetupForadminAgent = await adminAgent.get("/api/auth/csrf-token");
    adminAgent.set("X-CSRF-Token", csrfSetupForadminAgent.body.csrfToken);
    await auditorAgent.post("/api/auth/login").send({ email: auditorEmail, password });
    const csrfSetupForauditorAgent = await auditorAgent.get("/api/auth/csrf-token");
    auditorAgent.set("X-CSRF-Token", csrfSetupForauditorAgent.body.csrfToken);

    const created = await hrAgent.post("/api/employees").send({
      employeeCode,
      firstName: "Ada",
      lastName: "Lovelace",
      workEmail: employeeEmail,
      phone: "9876543210",
      address: "1 Analytical Engine Way",
      designation: "Auditor",
      department: "Quality Assurance",
      joiningDate: "2026-02-02",
      employmentStatus: "active",
      roleKey: "auditor",
      auditorEligible: true,
      userId: auditorUserId
    });
    employeeId = created.body.employee.id;

    const pool = getPool();
    const [client] = await pool.execute("INSERT INTO clients (client_code, name, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?)", [`WMC-${suffix}`, "Workforce Client", adminUserId, adminUserId]);
    clientId = (client as { insertId: number }).insertId;
    const [site] = await pool.execute("INSERT INTO sites (site_code, name, client_id, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?, ?)", [`WMS-${suffix}`, "Workforce Site", clientId, adminUserId, adminUserId]);
    siteId = (site as { insertId: number }).insertId;
  });

  afterAll(async () => {
    const pool = getPool();
    if (employeeId) await pool.execute("DELETE FROM site_assignments WHERE employee_id = ?", [employeeId]);
    if (employeeId) await pool.execute("DELETE FROM employees WHERE id = ?", [employeeId]);
    const users = [hrUserId, adminUserId, auditorUserId].filter(Boolean);
    for (const id of users) {
      await pool.execute("DELETE FROM sessions WHERE user_id = ?", [id]);
      await pool.execute("DELETE FROM user_roles WHERE user_id = ?", [id]);
      await pool.execute("DELETE FROM audit_events WHERE actor_user_id = ?", [id]);
      await pool.execute("DELETE FROM users WHERE id = ?", [id]);
    }
    if (siteId) await pool.execute("DELETE FROM sites WHERE id = ?", [siteId]);
    if (clientId) await pool.execute("DELETE FROM clients WHERE id = ?", [clientId]);
    await pool.end();
  });

  it("returns live KPIs, filter options and explicit employee field names", async () => {
    const res = await hrAgent.get("/api/workforce/overview").query({ q: employeeCode });
    expect(res.status).toBe(200);
    expect(res.body.kpis).toEqual(expect.objectContaining({ totalEmployees: expect.any(Number), activeEmployees: expect.any(Number) }));
    expect(res.body.definitions).toHaveLength(4);
    expect(res.body.filters.departments).toContain("Quality Assurance");
    expect(res.body.filters.designations).toContain("Auditor");
    expect(res.body.filters.roles).toContain("auditor");
    const row = res.body.items.find((item: { id: number }) => item.id === employeeId);
    expect(row).toEqual(expect.objectContaining({
      employeeCode,
      fullName: "Ada Lovelace",
      firstName: "Ada",
      lastName: "Lovelace",
      designation: "Auditor",
      department: "Quality Assurance",
      phone: "9876543210",
      address: "1 Analytical Engine Way",
      joiningDate: "2026-02-02",
      effectiveStatus: "active",
      roleKeys: ["auditor"]
    }));
  });

  it("applies filters and exports only safe employee columns", async () => {
    const filtered = await hrAgent.get("/api/workforce/overview").query({ department: "Quality Assurance", role: "auditor", status: "active" });
    expect(filtered.status).toBe(200);
    expect(filtered.body.items.some((item: { id: number }) => item.id === employeeId)).toBe(true);

    const csv = await hrAgent.get("/api/workforce/employees/export.csv").query({ q: employeeCode });
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.text).toContain('"Employee Name","Employee ID","Email","Phone","Designation","Department","Role","Employment Status"');
    expect(csv.text).toContain("Ada Lovelace");
    expect(csv.text).not.toMatch(/password|session|token/i);
  });

  it("builds a profile with live history and supports assignment management", async () => {
    const noCsrfAdminAgent = request.agent(app);
    await noCsrfAdminAgent.post("/api/auth/login").send({ email: adminEmail, password });
    const denied = await noCsrfAdminAgent.post(`/api/workforce/employees/${employeeId}/assignments`).send({ siteId });
    expect(denied.status).toBe(403);

    const assignmentToken = await csrfToken(adminAgent);
    const assigned = await adminAgent.post(`/api/workforce/employees/${employeeId}/assignments`)
      .set("X-CSRF-Token", assignmentToken)
      .send({ siteId });
    expect(assigned.status).toBe(201);
    const assignmentId = assigned.body.assignment.id;

    const profile = await hrAgent.get(`/api/workforce/employees/${employeeId}/profile`);
    expect(profile.status).toBe(200);
    expect(profile.body.profile.employee.id).toBe(employeeId);
    expect(profile.body.profile.personalInformation.address).toBe("1 Analytical Engine Way");
    expect(profile.body.profile.employmentDetails.designation).toBe("Auditor");
    expect(profile.body.profile.personalInformation.workEmail).toBe(employeeEmail);
    expect(profile.body.profile.accountInformation.loginEmail).toBe(auditorEmail);
    expect(profile.body.profile.capabilities).toEqual(expect.objectContaining({
      assignments: true, visits: true, inspections: true, activity: true, manageAssignments: false
    }));
    expect(profile.body.profile.kpis).toEqual(expect.objectContaining({
      clients: expect.any(Number), sites: expect.any(Number), upcomingVisits: expect.any(Number), inspections: expect.any(Number)
    }));
    expect(profile.body.profile.siteAssignments.some((row: { assignmentId: number }) => row.assignmentId === assignmentId)).toBe(true);
    expect(profile.body.profile.recentActivity).toEqual(expect.arrayContaining([
      expect.objectContaining({ eventType: "assignment.created", title: expect.any(String), occurredAt: expect.any(String) })
    ]));
    expect(profile.body.profile.auditor.assignedSites).toBeGreaterThanOrEqual(1);

    const changeToken = await csrfToken(adminAgent);
    const changed = await adminAgent.patch(`/api/workforce/assignments/${assignmentId}`)
      .set("X-CSRF-Token", changeToken)
      .send({ status: "inactive" });
    expect(changed.status).toBe(200);
    expect(changed.body.assignment.status).toBe("inactive");
  });

  it("denies workforce overview to employees without employees.read", async () => {
    const res = await auditorAgent.get("/api/workforce/overview");
    expect(res.status).toBe(403);
  });
});
