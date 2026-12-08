import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("client portal integration", () => {
  const app = createApp();
  const adminAgent = request.agent(app);
  const clientAgent = request.agent(app);
  const adminEmail = `admin-portal-${Date.now()}@example.com`;
  const clientEmail = `client-portal-${Date.now()}@example.com`;
  const password = "IntegrationPass123!";
  let adminUserId: number;
  let clientUserId: number;
  let clientId: number;
  let siteId: number;
  let reportId: number;
  let revisionId: number;

  type TestAgent = ReturnType<typeof request.agent>;

  async function postJson(agent: TestAgent, path: string, body: Record<string, unknown> = {}) {
    const csrf = await agent.get("/api/auth/csrf-token");
    return agent.post(path).set("X-CSRF-Token", String(csrf.body.csrfToken)).send(body);
  }

  beforeAll(async () => {

    const pool = getPool();
    const hash = await hashPassword(password);

    // admin user
    const [a] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [adminEmail, hash]);
    adminUserId = (a as { insertId: number }).insertId;
    const [ar] = await pool.execute("SELECT id FROM roles WHERE role_key = 'sam_administrator' LIMIT 1");
    const arid = (ar as Array<{ id: number }>)[0]?.id;
    if (arid) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [adminUserId, arid]);
    await adminAgent.post("/api/auth/login").send({ email: adminEmail, password });
    const csrfSetupForadminAgent = await adminAgent.get("/api/auth/csrf-token");
    adminAgent.set("X-CSRF-Token", csrfSetupForadminAgent.body.csrfToken);

    // client record
    const [c] = await pool.execute("INSERT INTO clients (client_code, name, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?)", [`CP-${Date.now()}`, "Portal Client", adminUserId, adminUserId]);
    clientId = (c as { insertId: number }).insertId;
    const [s] = await pool.execute("INSERT INTO sites (site_code, name, client_id, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?, ?)", [`SP-${Date.now()}`, "Portal Site", clientId, adminUserId, adminUserId]);
    siteId = (s as { insertId: number }).insertId;

    // provision client account via API
    const prov = await adminAgent.post("/api/client-accounts").send({ email: clientEmail, password, clientId });
    clientUserId = prov.body.userId;
    await clientAgent.post("/api/auth/login").send({ email: clientEmail, password });
    const csrfSetupForclientAgent = await clientAgent.get("/api/auth/csrf-token");
    clientAgent.set("X-CSRF-Token", csrfSetupForclientAgent.body.csrfToken);

    // create an issued report for this client
    // need inspection; create minimal via direct DB
    const [emp] = await pool.execute("INSERT INTO employees (employee_code, full_name, work_email, user_id, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?, ?, ?)", [`PEMP-${Date.now()}`, "Portal Auditor", adminEmail, adminUserId, adminUserId, adminUserId]);
    const employeeId = (emp as { insertId: number }).insertId;
    const [visit] = await pool.execute("INSERT INTO site_visits (site_id, employee_id, planned_start, planned_end, status, created_by_user_id, updated_by_user_id) VALUES (?, ?, '2026-12-15 09:00:00', '2026-12-15 11:00:00', 'completed', ?, ?)", [siteId, employeeId, adminUserId, adminUserId]);
    const visitId = (visit as { insertId: number }).insertId;
    const [insp] = await pool.execute("INSERT INTO inspections (visit_id, site_id, employee_id, status, inspection_date, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, 'submitted', '2026-12-15 10:00:00', ?, ?)", [visitId, siteId, employeeId, adminUserId, adminUserId]);
    const inspectionId = (insp as { insertId: number }).insertId;

    const createRes = await postJson(adminAgent, "/api/reports", { inspectionId });
    reportId = createRes.body.report.id;
    revisionId = createRes.body.revision.id;
    await postJson(adminAgent, `/api/reports/revisions/${revisionId}/submit`);
    await postJson(adminAgent, `/api/reports/revisions/${revisionId}/approve`);
    await postJson(adminAgent, `/api/reports/revisions/${revisionId}/issue`);

  });

  afterAll(async () => {
    const pool = getPool();
    await pool.execute("DELETE FROM report_shares WHERE report_id = ?", [reportId]);
    await pool.execute("DELETE FROM report_review_comments WHERE revision_id IN (SELECT id FROM report_revisions WHERE report_id = ?)", [reportId]);

    await pool.execute("DELETE FROM report_revisions WHERE report_id = ?", [reportId]);
    await pool.execute("DELETE FROM reports WHERE id = ?", [reportId]);
    await pool.execute("DELETE FROM inspections WHERE site_id = ?", [siteId]);
    await pool.execute("DELETE FROM site_visits WHERE site_id = ?", [siteId]);
    await pool.execute("DELETE FROM employees WHERE work_email = ?", [adminEmail]);
    await pool.execute("DELETE FROM sites WHERE id = ?", [siteId]);
    await pool.execute("DELETE FROM clients WHERE id = ?", [clientId]);
    for (const id of [adminUserId, clientUserId]) {
      await pool.execute("DELETE FROM sessions WHERE user_id = ?", [id]);
      await pool.execute("DELETE FROM user_roles WHERE user_id = ?", [id]);
      await pool.execute("DELETE FROM audit_events WHERE actor_user_id = ?", [id]);
      await pool.execute("DELETE FROM users WHERE id = ?", [id]);
    }
    await pool.end();
  });

  it("client can view own profile", async () => {
    const res = await clientAgent.get("/api/portal/profile");
    expect(res.status).toBe(200);
    expect(res.body.client.id).toBe(clientId);
  });

  it("client can list own sites", async () => {
    const res = await clientAgent.get("/api/portal/sites");
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThan(0);
  });

  it("client can list issued reports", async () => {
    const res = await clientAgent.get("/api/portal/reports");
    expect(res.status).toBe(200);
    expect(res.body.items.some((r: { id: number }) => r.id === reportId)).toBe(true);
  });

  it("client can download issued report", async () => {
    const res = await clientAgent.get(`/api/portal/reports/${reportId}/revisions/${revisionId}/download/pdf`);
    expect(res.status).toBe(200);
  });

  it("client cannot access another report", async () => {
    const res = await clientAgent.get("/api/portal/reports/999999");
    expect(res.status).toBe(404);
  });
});
