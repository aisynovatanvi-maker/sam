import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("client relationships integration", () => {
  const app = createApp();
  const adminAgent = request.agent(app);
  const auditorAgent = request.agent(app);
  const clientAgent = request.agent(app);
  const password = "IntegrationPass123!";
  const suffix = Date.now();
  const adminEmail = `cr-admin-${suffix}@example.com`;
  const auditorEmail = `cr-auditor-${suffix}@example.com`;
  const clientUserEmail = `cr-client-${suffix}@example.com`;
  const clientRoleKey = `cr_client_${suffix}`;
  const clientCode = `CRC-${suffix}`;
  const otherClientCode = `CRO-${suffix}`;
  const numericClientCode = String(suffix + 1);
  const siteCode = `CRS-${suffix}`;
  const otherSiteCode = `CRO-S-${suffix}`;
  const duplicateNameSiteCode = `CRD-${suffix}`;
  const attachSiteCode = `CRA-${suffix}`;
  let adminUserId = 0;
  let auditorUserId = 0;
  let clientUserId = 0;
  let clientRoleId = 0;
  let clientId = 0;
  let siteId = 0;
  let otherClientId = 0;
  let otherSiteId = 0;
  let numericClientId = 0;
  let duplicateNameSiteId = 0;
  let attachSiteId = 0;
  let employeeId = 0;
  let scheduledVisitId = 0;
  let completedVisitId = 0;
  let inspectionId = 0;
  let findingId = 0;
  let correctiveActionId = 0;

  type TestAgent = ReturnType<typeof request.agent>;

  async function csrfToken(agent: TestAgent): Promise<string> {
    const res = await agent.get("/api/auth/csrf-token");
    expect(res.status).toBe(200);
    return String(res.body.csrfToken);
  }

  async function mutate(agent: TestAgent, method: "post" | "put" | "patch", path: string, body: Record<string, unknown> = {}) {
    const token = await csrfToken(agent);
    if (method === "post") return agent.post(path).set("X-CSRF-Token", token).send(body);
    if (method === "put") return agent.put(path).set("X-CSRF-Token", token).send(body);
    return agent.patch(path).set("X-CSRF-Token", token).send(body);
  }

  async function createUser(email: string, roleKey: string, linkedClientId?: number): Promise<number> {
    const pool = getPool();
    const hash = await hashPassword(password);
    const [result] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [email, hash]);
    const id = (result as { insertId: number }).insertId;
    const [roles] = await pool.execute("SELECT id FROM roles WHERE role_key = ? LIMIT 1", [roleKey]);
    const roleId = (roles as Array<{ id: number }>)[0]?.id;
    if (roleId) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [id, roleId]);
    if (linkedClientId) await pool.execute("UPDATE users SET client_id = ? WHERE id = ?", [linkedClientId, id]);
    return id;
  }

  beforeAll(async () => {
    const pool = getPool();
    adminUserId = await createUser(adminEmail, "sam_administrator");
    auditorUserId = await createUser(auditorEmail, "auditor");
    await adminAgent.post("/api/auth/login").send({ email: adminEmail, password });
    const csrfSetupForadminAgent = await adminAgent.get("/api/auth/csrf-token");
    adminAgent.set("X-CSRF-Token", csrfSetupForadminAgent.body.csrfToken);
    await auditorAgent.post("/api/auth/login").send({ email: auditorEmail, password });
    const csrfSetupForauditorAgent = await auditorAgent.get("/api/auth/csrf-token");
    auditorAgent.set("X-CSRF-Token", csrfSetupForauditorAgent.body.csrfToken);

    const client = await mutate(adminAgent, "post", "/api/client-relationships/clients", {
      clientCode,
      name: "Relationship Client",
      contactPerson: "Grace Hopper",
      industry: "Manufacturing",
      website: "https://relationship.example.com",
      email: `contact-${suffix}@example.com`,
      phone: "9876543210",
      address: "1 Relationship Way",
      notes: "Relationship notes"
    });
    clientId = client.body.client.id;

    const site = await mutate(adminAgent, "post", `/api/client-relationships/clients/${clientId}/sites`, {
      siteCode,
      name: "North Plant",
      city: "Pune"
    });
    siteId = site.body.site.id;

    const other = await mutate(adminAgent, "post", "/api/client-relationships/clients", { clientCode: otherClientCode, name: "Other Client" });
    otherClientId = other.body.client.id;
    const otherSite = await mutate(adminAgent, "post", `/api/client-relationships/clients/${otherClientId}/sites`, { siteCode: otherSiteCode, name: "South Plant" });
    otherSiteId = otherSite.body.site.id;

    const numeric = await mutate(adminAgent, "post", "/api/client-relationships/clients", { clientCode: numericClientCode, name: "Numeric Client" });
    numericClientId = numeric.body.client.id;

    const duplicateNameSite = await mutate(adminAgent, "post", `/api/client-relationships/clients/${otherClientId}/sites`, { siteCode: duplicateNameSiteCode, name: "North Plant" });
    duplicateNameSiteId = duplicateNameSite.body.site.id;
    const attachSite = await mutate(adminAgent, "post", `/api/client-relationships/clients/${otherClientId}/sites`, { siteCode: attachSiteCode, name: "Attachable Plant", city: "Chennai" });
    attachSiteId = attachSite.body.site.id;

    await pool.execute("INSERT INTO roles (role_key, display_name, is_active) VALUES (?, ?, 1)", [clientRoleKey, "CR Client"]);
    const [roleRows] = await pool.execute("SELECT id FROM roles WHERE role_key = ? LIMIT 1", [clientRoleKey]);
    clientRoleId = (roleRows as Array<{ id: number }>)[0]?.id ?? 0;
    for (const permissionKey of ["clients.read_own", "site_visits.read_self", "reports.read_own"]) {
      const [permissionRows] = await pool.execute("SELECT id FROM permissions WHERE permission_key = ? LIMIT 1", [permissionKey]);
      const permissionId = (permissionRows as Array<{ id: number }>)[0]?.id;
      if (permissionId) await pool.execute("INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)", [clientRoleId, permissionId]);
    }
    clientUserId = await createUser(clientUserEmail, clientRoleKey, clientId);
    await clientAgent.post("/api/auth/login").send({ email: clientUserEmail, password });
    const csrfSetupForclientAgent = await clientAgent.get("/api/auth/csrf-token");
    clientAgent.set("X-CSRF-Token", csrfSetupForclientAgent.body.csrfToken);

    const [employee] = await pool.execute(
      "INSERT INTO employees (employee_code, full_name, work_email, auditor_eligible, created_by_user_id) VALUES (?, ?, ?, 1, ?)",
      [`CREMP-${suffix}`, "CR Auditor", `cr-emp-${suffix}@example.com`, adminUserId]
    );
    employeeId = (employee as { insertId: number }).insertId;
    const [scheduled] = await pool.execute(
      "INSERT INTO site_visits (site_id, employee_id, planned_start, planned_end, status, purpose, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?, 'scheduled', 'Scheduled audit', ?, ?)",
      [siteId, employeeId, "2026-12-15 09:00:00", "2026-12-15 11:00:00", adminUserId, adminUserId]
    );
    scheduledVisitId = (scheduled as { insertId: number }).insertId;
    const [completed] = await pool.execute(
      "INSERT INTO site_visits (site_id, employee_id, planned_start, planned_end, status, purpose, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?, 'completed', 'Completed audit', ?, ?)",
      [siteId, employeeId, "2026-11-15 09:00:00", "2026-11-15 11:00:00", adminUserId, adminUserId]
    );
    completedVisitId = (completed as { insertId: number }).insertId;
    const [inspection] = await pool.execute(
      "INSERT INTO inspections (visit_id, site_id, employee_id, status, inspection_date, summary, created_by_user_id) VALUES (?, ?, ?, 'submitted', ?, 'CR inspection', ?)",
      [completedVisitId, siteId, employeeId, "2026-11-15 10:00:00", adminUserId]
    );
    inspectionId = (inspection as { insertId: number }).insertId;
    const [finding] = await pool.execute(
      "INSERT INTO findings (inspection_id, title, description, severity, status, created_by_user_id) VALUES (?, ?, ?, 'high', 'open', ?)",
      [inspectionId, "CR Finding", "Corrective action evidence", adminUserId]
    );
    findingId = (finding as { insertId: number }).insertId;
    const [action] = await pool.execute(
      "INSERT INTO corrective_actions (finding_id, action_text, target_date, status, created_by_user_id) VALUES (?, ?, '2020-01-01', 'open', ?)",
      [findingId, "Close the finding", adminUserId]
    );
    correctiveActionId = (action as { insertId: number }).insertId;
    await pool.execute(
      "INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata) VALUES (?, 'visit.created', 'site_visit', ?, ?)",
      [adminUserId, scheduledVisitId, JSON.stringify({ siteId })]
    );
    await pool.execute(
      "INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata) VALUES (?, 'finding.created', 'finding', ?, ?)",
      [adminUserId, findingId, JSON.stringify({ inspectionId })]
    );
    await pool.execute(
      "INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata) VALUES (?, 'corrective_action.created', 'corrective_action', ?, ?)",
      [adminUserId, correctiveActionId, JSON.stringify({ findingId })]
    );
  });

  afterAll(async () => {
    const pool = getPool();
    if (correctiveActionId) await pool.execute("DELETE FROM corrective_actions WHERE id = ?", [correctiveActionId]);
    if (findingId) await pool.execute("DELETE FROM findings WHERE id = ?", [findingId]);
    if (inspectionId) await pool.execute("DELETE FROM inspections WHERE id = ?", [inspectionId]);
    const visitIds = [scheduledVisitId, completedVisitId].filter(Boolean);
    if (visitIds.length) await pool.execute(`DELETE FROM site_visits WHERE id IN (${visitIds.map(() => "?").join(", ")})`, visitIds);
    if (employeeId) await pool.execute("DELETE FROM employees WHERE id = ?", [employeeId]);
    const siteIds = [siteId, otherSiteId, duplicateNameSiteId, attachSiteId].filter(Boolean);
    if (siteIds.length) await pool.execute(`DELETE FROM audit_events WHERE target_type = 'site' AND target_id IN (${siteIds.map(() => "?").join(", ")})`, siteIds);
    if (siteIds.length) await pool.execute(`DELETE FROM sites WHERE id IN (${siteIds.map(() => "?").join(", ")})`, siteIds);
    const clientIds = [clientId, otherClientId, numericClientId].filter(Boolean);
    if (clientIds.length) await pool.execute(`DELETE FROM audit_events WHERE target_type = 'client' AND target_id IN (${clientIds.map(() => "?").join(", ")})`, clientIds);
    if (clientIds.length) await pool.execute(`DELETE FROM clients WHERE id IN (${clientIds.map(() => "?").join(", ")})`, clientIds);
    const users = [adminUserId, auditorUserId, clientUserId].filter(Boolean);
    for (const id of users) {
      await pool.execute("DELETE FROM sessions WHERE user_id = ?", [id]);
      await pool.execute("DELETE FROM user_roles WHERE user_id = ?", [id]);
      await pool.execute("DELETE FROM audit_events WHERE actor_user_id = ?", [id]);
      await pool.execute("DELETE FROM users WHERE id = ?", [id]);
    }
    if (clientRoleId) {
      await pool.execute("DELETE FROM role_permissions WHERE role_id = ?", [clientRoleId]);
      await pool.execute("DELETE FROM roles WHERE id = ?", [clientRoleId]);
    }
    await pool.end();
  });

  it("returns explicit client fields, notes, live KPIs and real site counts", async () => {
    const res = await adminAgent.get("/api/client-relationships/overview").query({ clientRef: clientCode });
    expect(res.status).toBe(200);
    expect(res.body.kpis).toEqual(expect.objectContaining({ totalClients: expect.any(Number), totalSites: expect.any(Number) }));
    expect(res.body.definitions).toHaveLength(4);
    const row = res.body.items.find((item: { id: number }) => item.id === clientId);
    expect(row).toEqual(expect.objectContaining({
      clientCode,
      name: "Relationship Client",
      contactPerson: "Grace Hopper",
      industry: "Manufacturing",
      website: "https://relationship.example.com",
      email: `contact-${suffix}@example.com`,
      phone: "9876543210",
      address: "1 Relationship Way",
      notes: "Relationship notes",
      siteCount: 1,
      status: "active"
    }));
  });

  it("matches a numeric clientRef to client_code rather than the internal id", async () => {
    const res = await adminAgent.get("/api/client-relationships/overview").query({ clientRef: numericClientCode });
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toEqual(expect.objectContaining({ id: numericClientId, clientCode: numericClientCode }));
    expect(numericClientId).not.toBe(Number(numericClientCode));
  });

  it("scopes read_own KPIs, listings and export to the linked client", async () => {
    const overview = await clientAgent.get("/api/client-relationships/overview");
    expect(overview.status).toBe(200);
    expect(overview.body.definitions).toHaveLength(4);
    expect(overview.body.kpis).toEqual({ totalClients: 1, activeClients: 1, inactiveClients: 0, totalSites: 1 });
    expect(overview.body.items.map((item: { id: number }) => item.id)).toEqual([clientId]);

    const csv = await clientAgent.get("/api/client-relationships/export");
    expect(csv.status).toBe(200);
    expect(csv.text).toContain(clientCode);
    expect(csv.text).not.toContain(otherClientCode);
    expect(csv.text).not.toContain(numericClientCode);
  });

  it("builds a profile with distinct scheduled visits, corrective actions and scoped activity", async () => {
    const res = await adminAgent.get(`/api/client-relationships/clients/${clientId}/profile`);
    expect(res.status).toBe(200);
    const profile = res.body.profile;
    expect(profile.client.id).toBe(clientId);
    expect(profile.businessInformation.industry).toBe("Manufacturing");
    expect(profile.businessInformation.notes).toBe("Relationship notes");
    expect(profile.contactInformation.contactPerson).toBe("Grace Hopper");
    expect(profile.associatedSites).toHaveLength(1);
    expect(profile.associatedSites[0].siteId).toBe(siteId);
    expect(profile.associatedSites.some((row: { siteId: number }) => row.siteId === otherSiteId)).toBe(false);
    expect(profile.visitHistory).toHaveLength(2);
    expect(profile.scheduledVisits).toHaveLength(1);
    expect(profile.scheduledVisits.every((row: { status: string }) => row.status === "scheduled")).toBe(true);
    expect(profile.visitHistory.some((row: { visitId: number }) => row.visitId === scheduledVisitId)).toBe(true);
    expect(profile.correctiveActions).toHaveLength(1);
    expect(profile.correctiveActions[0]).toEqual(expect.objectContaining({
      findingId,
      correctiveActionId,
      inspectionId,
      siteId,
      title: "CR Finding",
      status: "open"
    }));
    expect(String(profile.correctiveActions[0].dueDate)).toContain("2020-01-01");
    expect(profile.auditSummary).toEqual(expect.objectContaining({
      totalSites: 1,
      scheduledVisits: 1,
      correctiveActions: 1,
      openCorrectiveActions: 1,
      overdueCorrectiveActions: 1
    }));
    const eventTypes = profile.activityHistory.map((row: { eventType: string }) => row.eventType);
    expect(eventTypes).toEqual(expect.arrayContaining(["visit.created", "finding.created", "corrective_action.created"]));
  });

  it("returns paginated record lists scoped to the client", async () => {
    const visits = await adminAgent.get(`/api/client-relationships/clients/${clientId}/visits`).query({ q: "North Plant" });
    expect(visits.status).toBe(200);
    expect(visits.body.total).toBe(2);
    const inspections = await adminAgent.get(`/api/client-relationships/clients/${clientId}/inspections`);
    expect(inspections.status).toBe(200);
    expect(inspections.body.total).toBe(1);
    const findings = await adminAgent.get(`/api/client-relationships/clients/${clientId}/findings`);
    expect(findings.status).toBe(200);
    expect(findings.body.total).toBe(1);
    const actions = await adminAgent.get(`/api/client-relationships/clients/${clientId}/corrective-actions`);
    expect(actions.status).toBe(200);
    expect(actions.body.total).toBe(1);
    const reports = await adminAgent.get(`/api/client-relationships/clients/${clientId}/reports`);
    expect(reports.status).toBe(200);
    expect(reports.body).toEqual({ items: [], total: 0 });
    const activity = await adminAgent.get(`/api/client-relationships/clients/${clientId}/activity`);
    expect(activity.status).toBe(200);
    expect(activity.body.total).toBeGreaterThanOrEqual(3);
  });

  it("denies sensitive tabs and blanks profile arrays without permission", async () => {
    const denied = await auditorAgent.get(`/api/client-relationships/clients/${clientId}/inspections`);
    expect(denied.status).toBe(403);
    const profile = await auditorAgent.get(`/api/client-relationships/clients/${clientId}/profile`);
    expect(profile.status).toBe(200);
    expect(profile.body.profile.inspectionHistory).toEqual([]);
    expect(profile.body.profile.clientUsers).toEqual([]);
    expect(profile.body.profile.findings).toHaveLength(1);
  });

  it("filters clients and exports only safe filtered columns", async () => {
    const filtered = await adminAgent.get("/api/client-relationships/overview").query({ contactPerson: "Grace", status: "active", minSites: 1 });
    expect(filtered.status).toBe(200);
    expect(filtered.body.items.some((item: { id: number }) => item.id === clientId)).toBe(true);
    expect(filtered.body.items.some((item: { id: number }) => item.id === otherClientId)).toBe(false);

    const csv = await adminAgent.get("/api/client-relationships/export").query({ clientRef: clientCode });
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.text).toContain('"Client ID","Client Name","Contact Person","Industry","Email","Phone","Associated Sites","Status"');
    expect(csv.text).toContain("Grace Hopper");
    expect(csv.text).not.toContain(otherClientCode);
    expect(csv.text).not.toMatch(/password|session|token/i);
  });

  it("prevents duplicate client-site relationships", async () => {
    const res = await mutate(adminAgent, "post", `/api/client-relationships/clients/${clientId}/sites`, { siteCode: `${siteCode}-DUP`, name: "North Plant" });
    expect(res.status).toBe(409);
  });

  it("lists available sites and attaches an existing cross-client site safely", async () => {
    const available = await adminAgent.get(`/api/client-relationships/clients/${clientId}/available-sites`);
    expect(available.status).toBe(200);
    const ids = available.body.items.map((item: { id: number }) => item.id);
    expect(ids).toEqual(expect.arrayContaining([otherSiteId, duplicateNameSiteId, attachSiteId]));
    expect(ids).not.toContain(siteId);
    expect(available.body.items.find((item: { id: number }) => item.id === attachSiteId)).toEqual(expect.objectContaining({
      id: attachSiteId,
      siteCode: attachSiteCode,
      name: "Attachable Plant",
      clientId: otherClientId,
      clientName: "Other Client",
      isActive: true
    }));
    const searched = await adminAgent.get(`/api/client-relationships/clients/${clientId}/available-sites`).query({ q: "North Plant" });
    expect(searched.status).toBe(200);
    expect(searched.body.items.map((item: { id: number }) => item.id)).toEqual([duplicateNameSiteId]);

    const alreadyAssigned = await mutate(adminAgent, "post", `/api/client-relationships/clients/${clientId}/sites/${siteId}/attach`);
    expect(alreadyAssigned.status).toBe(409);
    const duplicateName = await mutate(adminAgent, "post", `/api/client-relationships/clients/${clientId}/sites/${duplicateNameSiteId}/attach`);
    expect(duplicateName.status).toBe(409);

    const attached = await mutate(adminAgent, "post", `/api/client-relationships/clients/${clientId}/sites/${attachSiteId}/attach`);
    expect(attached.status).toBe(200);
    expect(attached.body.site).toEqual(expect.objectContaining({ id: attachSiteId, clientId }));
    const afterAttach = await adminAgent.get(`/api/client-relationships/clients/${clientId}/available-sites`).query({ q: "Attachable Plant" });
    expect(afterAttach.body.items.map((item: { id: number }) => item.id)).not.toContain(attachSiteId);
    const pool = getPool();
    const [events] = await pool.execute(
      "SELECT metadata FROM audit_events WHERE target_type = 'site' AND target_id = ? AND event_type = 'site.attached' LIMIT 1",
      [attachSiteId]
    );
    const metadata = JSON.parse(String((events as Array<{ metadata: string }>)[0]?.metadata ?? "{}"));
    expect(metadata).toEqual(expect.objectContaining({ fromClientId: otherClientId, toClientId: clientId }));
  });

  it("round-trips client notes through an update", async () => {
    const res = await mutate(adminAgent, "put", `/api/client-relationships/clients/${clientId}`, { notes: "Updated relationship notes" });
    expect(res.status).toBe(200);
    expect(res.body.client.notes).toBe("Updated relationship notes");
    const overview = await adminAgent.get("/api/client-relationships/overview").query({ clientRef: clientCode });
    expect(overview.body.items.find((item: { id: number }) => item.id === clientId).notes).toBe("Updated relationship notes");
  });

  it("deactivates a client without deleting its history", async () => {
    const res = await mutate(adminAgent, "patch", `/api/client-relationships/clients/${clientId}/status`, { isActive: false });
    expect(res.status).toBe(200);
    expect(res.body.client.status).toBe("inactive");
    const profile = await adminAgent.get(`/api/client-relationships/clients/${clientId}/profile`);
    expect(profile.status).toBe(200);
    expect(profile.body.profile.associatedSites).toHaveLength(2);
  });

  it("denies client creation to users without clients.manage", async () => {
    const res = await mutate(auditorAgent, "post", "/api/client-relationships/clients", { clientCode: `DENIED-${suffix}`, name: "Denied Client" });
    expect(res.status).toBe(403);
  });
});
