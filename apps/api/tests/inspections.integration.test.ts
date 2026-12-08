import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";
import { removeStoredFile } from "../src/checkin/storage.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("inspection integration", () => {
  const app = createApp();
  const coordAgent = request.agent(app);
  const auditorAgent = request.agent(app);
  const adminAgent = request.agent(app);
  const hrAgent = request.agent(app);
  const clientAgent = request.agent(app);
  const coordEmail = `coord-insp-${Date.now()}@example.com`;
  const hrEmail = `hr-insp-${Date.now()}@example.com`;
  const auditorEmail = `aud-insp-${Date.now()}@example.com`;
  const adminEmail = `admin-insp-${Date.now()}@example.com`;
  const clientEmail = `client-insp-${Date.now()}@example.com`;
  const password = "IntegrationPass123!";
  const todayIst = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
  let coordUserId: number;
  let hrUserId: number;
  let auditorUserId: number;
  let adminUserId: number;
  let clientUserId: number;
  let auditorEmployeeId: number;
  let clientId: number;
  let siteId: number;
  let assignmentId: number;
  let visitId: number;
  let inspectionId: number;
  let findingId: number;
  let photographFindingId: number;
  let correctiveActionId: number;
  let adminInspectionId: number;
  let uploadedEvidenceFileId: number;
  let uploadedRegisterEntryId: number;

  type TestAgent = ReturnType<typeof request.agent>;
  async function mutateJson(agent: TestAgent, method: "post", path: string, body: Record<string, unknown>) {
    const csrf = await agent.get("/api/auth/csrf-token");
    return agent.post(path).set("X-CSRF-Token", String(csrf.body.csrfToken)).send(body);
  }

  type NotificationRow = {
    user_id: number;
    title: string;
    notification_type: string;
    related_type: string | null;
    related_id: number | null;
    dedupe_key: string | null;
  };
  async function notificationRows(prefix: string): Promise<NotificationRow[]> {
    const [rows] = await getPool().execute(
      `SELECT user_id, title, notification_type, related_type, related_id, dedupe_key
         FROM notifications
        WHERE dedupe_key LIKE ?
        ORDER BY id`,
      [`${prefix}:%`]
    );
    return rows as NotificationRow[];
  }

  beforeAll(async () => {

    const pool = getPool();
    const hash = await hashPassword(password);

    const [c] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [coordEmail, hash]);
    coordUserId = (c as { insertId: number }).insertId;
    const [cr] = await pool.execute("SELECT id FROM roles WHERE role_key = 'site_coordinator' LIMIT 1");
    const crid = (cr as Array<{ id: number }>)[0]?.id;
    if (crid) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [coordUserId, crid]);

    const [h] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [hrEmail, hash]);
    hrUserId = (h as { insertId: number }).insertId;
    const [hr] = await pool.execute("SELECT id FROM roles WHERE role_key = 'hr' LIMIT 1");
    const hrid = (hr as Array<{ id: number }>)[0]?.id;
    if (hrid) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [hrUserId, hrid]);

    const [a] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [auditorEmail, hash]);
    auditorUserId = (a as { insertId: number }).insertId;
    const [ar] = await pool.execute("SELECT id FROM roles WHERE role_key = 'auditor' LIMIT 1");
    const arid = (ar as Array<{ id: number }>)[0]?.id;
    if (arid) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [auditorUserId, arid]);

    await coordAgent.post("/api/auth/login").send({ email: coordEmail, password });
    const csrfSetupForcoordAgent = await coordAgent.get("/api/auth/csrf-token");
    coordAgent.set("X-CSRF-Token", csrfSetupForcoordAgent.body.csrfToken);
    await hrAgent.post("/api/auth/login").send({ email: hrEmail, password });
    const csrfSetupForhrAgent = await hrAgent.get("/api/auth/csrf-token");
    hrAgent.set("X-CSRF-Token", csrfSetupForhrAgent.body.csrfToken);
    await auditorAgent.post("/api/auth/login").send({ email: auditorEmail, password });
    const csrfSetupForauditorAgent = await auditorAgent.get("/api/auth/csrf-token");
    auditorAgent.set("X-CSRF-Token", csrfSetupForauditorAgent.body.csrfToken);

    const [adminUser] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [adminEmail, hash]);
    adminUserId = (adminUser as { insertId: number }).insertId;
    const [adminRole] = await pool.execute("SELECT id FROM roles WHERE role_key = 'sam_administrator' LIMIT 1");
    const adminRoleId = (adminRole as Array<{ id: number }>)[0]?.id;
    if (adminRoleId) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [adminUserId, adminRoleId]);
    await adminAgent.post("/api/auth/login").send({ email: adminEmail, password });
    const csrfSetupForadminAgent = await adminAgent.get("/api/auth/csrf-token");
    adminAgent.set("X-CSRF-Token", csrfSetupForadminAgent.body.csrfToken);

    const clientRes = await coordAgent.post("/api/clients").send({ clientCode: `INSP-${Date.now()}`, name: "Insp Client" });
    clientId = clientRes.body.client.id;
    const siteRes = await coordAgent.post("/api/sites").send({ siteCode: `INSPS-${Date.now()}`, name: "Insp Site", clientId });
    siteId = siteRes.body.site.id;

    const [clientUser] = await pool.execute(
      "INSERT INTO users (email, password_hash, account_status, client_id) VALUES (?, ?, 'active', ?)",
      [clientEmail, hash, clientId]
    );
    clientUserId = (clientUser as { insertId: number }).insertId;
    const [clientRole] = await pool.execute("SELECT id FROM roles WHERE role_key = 'client' LIMIT 1");
    const clientRoleId = (clientRole as Array<{ id: number }>)[0]?.id;
    if (clientRoleId) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [clientUserId, clientRoleId]);
    await clientAgent.post("/api/auth/login").send({ email: clientEmail, password });
    const csrfSetupForclientAgent = await clientAgent.get("/api/auth/csrf-token");
    clientAgent.set("X-CSRF-Token", csrfSetupForclientAgent.body.csrfToken);

    const empRes = await hrAgent.post("/api/employees").send({ employeeCode: `INSP-${Date.now()}`, fullName: "Insp Auditor", workEmail: auditorEmail, auditorEligible: true, userId: auditorUserId });
    auditorEmployeeId = empRes.body.employee.id;

    const assignRes = await mutateJson(coordAgent, "post", "/api/assignments", { employeeId: auditorEmployeeId, siteId });
    assignmentId = assignRes.body.assignment.id;

    const visitRes = await mutateJson(coordAgent, "post", "/api/visits", { siteId, employeeId: auditorEmployeeId, assignmentId, plannedStart: `${todayIst}T09:00:00`, plannedEnd: `${todayIst}T11:00:00` });

    visitId = visitRes.body.visit.id;

    // check in/out to complete visit
    const csrf = await auditorAgent.get("/api/auth/csrf-token");
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    await auditorAgent.post(`/api/visits/${visitId}/check-in`).set("X-CSRF-Token", csrf.body.csrfToken).attach("photo", jpeg, "p.jpg");
    const csrf2 = await auditorAgent.get("/api/auth/csrf-token");
    const departure = await auditorAgent.post(`/api/visits/${visitId}/checkin/photo`)
      .set("X-CSRF-Token", csrf2.body.csrfToken)
      .field("eventType", "check_out")
      .attach("photo", jpeg, "departure.jpg");
    const csrf3 = await auditorAgent.get("/api/auth/csrf-token");
    await auditorAgent.post(`/api/visits/${visitId}/check-out`)
      .set("X-CSRF-Token", csrf3.body.csrfToken)
      .send({ evidenceId: departure.body.evidence.id });
  });

  afterAll(async () => {
    const pool = getPool();
    // Capture inspection evidence files before deleting their linking rows.
    const [evidenceRows] = await pool.execute(
      `SELECT ef.id, ef.storage_key
       FROM evidence_files ef
       JOIN inspection_evidence ie ON ie.evidence_file_id = ef.id
       JOIN inspections i ON i.id = ie.inspection_id
       WHERE i.visit_id = ?`,
      [visitId]
    );
    const inspectionEvidenceFileIds = (evidenceRows as Array<{ id: number; storage_key: string }>).map((row) => row.id);
    const inspectionEvidenceStorageKeys = (evidenceRows as Array<{ id: number; storage_key: string }>).map((row) => row.storage_key);

    await pool.execute("DELETE FROM inspection_evidence WHERE inspection_id IN (SELECT id FROM inspections WHERE visit_id = ?)", [visitId]);
    if (inspectionEvidenceFileIds.length > 0) {
      await pool.execute(
        `DELETE FROM evidence_files WHERE id IN (${inspectionEvidenceFileIds.map(() => "?").join(", ")})`,
        inspectionEvidenceFileIds
      );
    }
    for (const key of inspectionEvidenceStorageKeys) {
      await removeStoredFile(key);
    }

    await pool.execute("DELETE FROM corrective_actions WHERE finding_id IN (SELECT id FROM findings WHERE inspection_id IN (SELECT id FROM inspections WHERE visit_id = ?))", [visitId]);
    await pool.execute("DELETE FROM findings WHERE inspection_id IN (SELECT id FROM inspections WHERE visit_id = ?)", [visitId]);
    await pool.execute("DELETE FROM inspection_items WHERE inspection_id IN (SELECT id FROM inspections WHERE visit_id = ?)", [visitId]);
    await pool.execute("DELETE FROM notifications WHERE related_type = 'inspection' AND related_id IN (SELECT id FROM inspections WHERE visit_id = ?)", [visitId]);
    await pool.execute("DELETE FROM inspections WHERE visit_id = ?", [visitId]);
    await pool.execute("DELETE FROM evidence_files WHERE checkin_event_id IN (SELECT id FROM checkin_events WHERE visit_id = ?)", [visitId]);
    await pool.execute("DELETE FROM checkin_events WHERE visit_id = ?", [visitId]);
    await pool.execute("DELETE FROM site_visits WHERE id = ?", [visitId]);
    await pool.execute("DELETE FROM site_assignments WHERE id = ?", [assignmentId]);
    await pool.execute("DELETE FROM leave_requests WHERE employee_id = ?", [auditorEmployeeId]);
    await pool.execute("DELETE FROM employee_availability WHERE employee_id = ?", [auditorEmployeeId]);
    await pool.execute("DELETE FROM employees WHERE id = ?", [auditorEmployeeId]);
    await pool.execute("DELETE FROM sites WHERE id = ?", [siteId]);
    await pool.execute("DELETE FROM clients WHERE id = ?", [clientId]);
    for (const id of [coordUserId, hrUserId, auditorUserId, adminUserId, clientUserId]) {
      await pool.execute("DELETE FROM sessions WHERE user_id = ?", [id]);
      await pool.execute("DELETE FROM user_roles WHERE user_id = ?", [id]);
      await pool.execute("DELETE FROM audit_events WHERE actor_user_id = ?", [id]);
      await pool.execute("DELETE FROM users WHERE id = ?", [id]);
    }
    await pool.end();
  });

  it("creates an inspection", async () => {
    const res = await auditorAgent.post("/api/inspections").send({ visitId, inspectionDate: `${todayIst}T10:00:00`, summary: "Test inspection" });
    expect(res.status).toBe(201);
    inspectionId = res.body.inspection.id;
    expect(res.body.inspection.status).toBe("draft");
  });

  it("adds an inspection item", async () => {
    const res = await auditorAgent.post(`/api/inspections/${inspectionId}/items`).send({ description: "Guardrail check", result: "compliant" });
    expect(res.status).toBe(201);
  });

  it("creates a finding and notifies finding managers", async () => {
    const res = await auditorAgent.post(`/api/inspections/${inspectionId}/findings`).send({ title: "Loose bolt", description: "Bolt loose", severity: "high" });
    expect(res.status).toBe(201);
    expect(res.body.finding.status).toBe("open");
    findingId = res.body.finding.id;

    const rows = await notificationRows(`finding-created:${findingId}`);
    expect(rows.some((row) => (
      Number(row.user_id) === adminUserId &&
      row.notification_type === "finding_created" &&
      row.related_type === "inspection" &&
      Number(row.related_id) === inspectionId
    ))).toBe(true);
    expect(rows.some((row) => Number(row.user_id) === auditorUserId)).toBe(false);
  });

  it("exposes real-name KPIs and register rows through the inspection workspace", async () => {
    const res = await adminAgent.get(`/api/inspections/workspace?search=${inspectionId}&clientId=${clientId}&siteId=${siteId}`);
    expect(res.status).toBe(200);
    const row = res.body.items.find((item: { id: number }) => item.id === inspectionId);
    expect(row).toMatchObject({
      clientName: "Insp Client",
      siteName: "Insp Site",
      auditorName: "Insp Auditor",
      inspectionDateIst: `${todayIst}T10:00:00`,
      status: "draft",
      displayStatus: "Draft",
      reportStatusLabel: "No Report"
    });
    expect(res.body.kpis.totalInspections).toBeGreaterThan(0);
    expect(res.body.kpis.draftInspections).toBeGreaterThan(0);
    expect(res.body.kpis.inProgressInspections).toBeGreaterThanOrEqual(0);
    expect(res.body.kpis.submittedInspections).toBeGreaterThanOrEqual(0);
    expect(res.body.kpis.amendedInspections).toBeGreaterThanOrEqual(0);
    expect(res.body.kpis.totalReports).toBeGreaterThanOrEqual(0);
    expect(res.body.kpis.generatedReports).toBeGreaterThanOrEqual(0);
    expect(res.body.kpis.approvedReports).toBeGreaterThanOrEqual(0);
    expect(res.body.kpis.issuedReports).toBeGreaterThanOrEqual(0);
    expect(res.body.kpis.completedInspections).toBeGreaterThanOrEqual(0);
  });

  it("rejects invalid workspace filters", async () => {
    const badClient = await adminAgent.get("/api/inspections/workspace?clientId=abc");
    expect(badClient.status).toBe(400);
    expect(badClient.body.error.message).toMatch(/valid filters/i);
    const badRange = await adminAgent.get("/api/inspections/workspace?from=2026-12-20&to=2026-12-15");
    expect(badRange.status).toBe(400);
    expect(badRange.body.error.message).toMatch(/date range/i);
  });

  it("rejects workspace access for users without inspection permissions", async () => {
    const res = await clientAgent.get("/api/inspections/workspace");
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/permission/i);
  });

  it("submits the inspection and notifies Admin and Client users once", async () => {
    const res = await auditorAgent.post(`/api/inspections/${inspectionId}/submit`);
    expect(res.status).toBe(200);
    expect(res.body.inspection.status).toBe("submitted");

    const pool = getPool();
    const [notifications] = await pool.execute(
      `SELECT user_id, title, message, notification_type, dedupe_key
         FROM notifications
        WHERE related_type = 'inspection' AND related_id = ?
        ORDER BY id`,
      [inspectionId]
    );
    const rows = notifications as Array<{ user_id: number; title: string; message: string; notification_type: string; dedupe_key: string }>;
    expect(rows.some((row) => Number(row.user_id) === adminUserId && row.notification_type === "inspection_submitted_admin")).toBe(true);
    expect(rows.some((row) => Number(row.user_id) === clientUserId && row.notification_type === "inspection_submitted_client")).toBe(true);
    expect(rows.find((row) => Number(row.user_id) === adminUserId && row.notification_type === "inspection_submitted_admin")?.message).toBe(`Inspection #${inspectionId} for Insp Client at Insp Site has been submitted by Insp Auditor.`);
    expect(rows.find((row) => Number(row.user_id) === clientUserId && row.notification_type === "inspection_submitted_client")?.message).toBe(`Inspection #${inspectionId} for Insp Site has been submitted by Insp Auditor. You can now review the inspection details and report.`);

    const baseline = rows.filter((row) => Number(row.user_id) === adminUserId || Number(row.user_id) === clientUserId).length;
    const retry = await auditorAgent.post(`/api/inspections/${inspectionId}/submit`);
    expect(retry.status).toBe(409);
    const [afterRetry] = await pool.execute(
      `SELECT COUNT(*) AS total FROM notifications
        WHERE related_type = 'inspection' AND related_id = ? AND user_id IN (?, ?)`,
      [inspectionId, adminUserId, clientUserId]
    );
    expect(Number((afterRetry as Array<{ total: number }>)[0]?.total)).toBe(baseline);
  });

  it("exposes submitted inspections to Admin and Client users with RBAC", async () => {
    const adminList = await adminAgent.get("/api/submitted-inspections");
    expect(adminList.status).toBe(200);
    expect(adminList.body.items.some((item: { id: number }) => item.id === inspectionId)).toBe(true);
    expect(adminList.body.summary.totalSubmitted).toBeGreaterThan(0);

    const clientList = await clientAgent.get("/api/submitted-inspections");
    expect(clientList.status).toBe(200);
    expect(clientList.body.items.some((item: { id: number }) => item.id === inspectionId)).toBe(true);

    const clientNotifications = await clientAgent.get("/api/notifications?unread=true");
    expect(clientNotifications.status).toBe(200);
    expect(clientNotifications.body.items.some((item: { relatedType: string | null; relatedId: number | null; notificationType: string; isRead: boolean }) => (
      item.relatedType === "inspection" && item.relatedId === inspectionId && item.notificationType === "inspection_submitted_client" && !item.isRead
    ))).toBe(true);

    const auditorList = await auditorAgent.get("/api/submitted-inspections");
    expect(auditorList.status).toBe(200);
    expect(auditorList.body.role).toBe("auditor");
    expect(auditorList.body.items.some((item: { id: number }) => item.id === inspectionId)).toBe(true);

    const adminDetail = await adminAgent.get(`/api/submitted-inspections/${inspectionId}`);
    expect(adminDetail.status).toBe(200);
    expect(adminDetail.body.inspection.clientName).toBe("Insp Client");
    expect(adminDetail.body.findings.some((finding: { id: number }) => finding.id === findingId)).toBe(true);

    const clientDetail = await clientAgent.get(`/api/submitted-inspections/${inspectionId}`);
    expect(clientDetail.status).toBe(200);
    expect(clientDetail.body.inspection.siteName).toBe("Insp Site");
  });

  it("scopes the self-service workspace to the signed-in auditor", async () => {
    const res = await auditorAgent.get("/api/inspections/workspace?search=Insp%20Site");
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThan(0);
    expect(res.body.items.every((item: { employeeId: number }) => item.employeeId === auditorEmployeeId)).toBe(true);
  });

  it("prevents editing a submitted inspection", async () => {
    const res = await auditorAgent.put(`/api/inspections/${inspectionId}`).send({ summary: "Changed" });
    expect(res.status).toBe(409);
  });

  it("exports a genuine XLSX workbook", async () => {
    const res = await auditorAgent.get(`/api/inspections/${inspectionId}/export/xlsx`).buffer(true);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("spreadsheetml.sheet");
    // res.body may be a string/buffer depending on parser; handle both
    const buf = Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.text ?? "", "binary");
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
  });

  it("rejects inspection creation without a visit", async () => {
    const res = await auditorAgent.post("/api/inspections").send({ inspectionDate: `${todayIst}T10:00:00` });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/visit/i);
  });

  it("rejects inspection creation for an unknown visit", async () => {
    const res = await auditorAgent.post("/api/inspections").send({ visitId: 999999999, inspectionDate: `${todayIst}T10:00:00` });
    expect(res.status).toBe(404);
  });

  it("allows an administrator to create an inspection for another auditor's visit", async () => {
    const res = await adminAgent.post("/api/inspections").send({ visitId, inspectionDate: `${todayIst}T10:00:00`, summary: "Admin created inspection" });
    expect(res.status).toBe(201);
    expect(res.body.inspection.employeeId).toBe(auditorEmployeeId);
    adminInspectionId = res.body.inspection.id;
  });

  it("uploads a valid photograph to an inspection", async () => {
    const res = await auditorAgent.post(`/api/inspections/${inspectionId}/evidence/upload`)
      .attach("photo", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]), "evidence.jpg")
      .field("description", "Guardrail photo")
      .field("findingId", String(findingId));
    expect(res.status).toBe(201);
    expect(res.body.entry.originalFilename).toBe("evidence.jpg");
    expect(res.body.entry.description).toBe("Guardrail photo");
    expect(res.body.entry.findingId).toBe(findingId);
    expect(res.body.entry.uploadedByEmail).toBe(auditorEmail);
    uploadedEvidenceFileId = res.body.entry.evidenceFileId;
    uploadedRegisterEntryId = res.body.entry.id;

    const fetched = await auditorAgent.get(`/api/evidence/${uploadedEvidenceFileId}`);
    expect(fetched.status).toBe(200);
    expect(fetched.headers["content-type"]).toBe("image/jpeg");

    const clientFetched = await clientAgent.get(`/api/evidence/${uploadedEvidenceFileId}`);
    expect(clientFetched.status).toBe(200);
    expect(clientFetched.headers["content-type"]).toBe("image/jpeg");
  });

  it("rejects an unsupported image format", async () => {
    const res = await auditorAgent.post(`/api/inspections/${inspectionId}/evidence/upload`)
      .attach("photo", Buffer.from("not an image"), "bad.txt");
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/JPEG, PNG or WebP/i);
  });

  it("rejects an oversized photograph", async () => {
    const oversized = Buffer.alloc(10 * 1024 * 1024 + 1);
    oversized[0] = 0xff; oversized[1] = 0xd8; oversized[2] = 0xff;
    const res = await auditorAgent.post(`/api/inspections/${inspectionId}/evidence/upload`)
      .attach("photo", oversized, "big.jpg");
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/10 MB/i);
  });

  it("rejects evidence upload for an unknown inspection", async () => {
    const res = await auditorAgent.post("/api/inspections/999999999/evidence/upload")
      .attach("photo", Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "x.jpg");
    expect(res.status).toBe(404);
  });

  it("rejects evidence linked to a finding from another inspection", async () => {
    const findingRes = await adminAgent.post(`/api/inspections/${adminInspectionId}/findings`)
      .send({ title: "Other finding", description: "Other", severity: "low" });
    expect(findingRes.status).toBe(201);
    const otherFindingId = findingRes.body.finding.id;
    const res = await auditorAgent.post(`/api/inspections/${inspectionId}/evidence/upload`)
      .attach("photo", Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "x.jpg")
      .field("findingId", String(otherFindingId));
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/does not belong/i);
  });

  it("updates an evidence register entry", async () => {
    const res = await auditorAgent.put(`/api/inspections/evidence/${uploadedRegisterEntryId}`)
      .send({ description: "Updated description", status: "ready_for_review" });
    expect(res.status).toBe(200);
    expect(res.body.entry.description).toBe("Updated description");
    expect(res.body.entry.status).toBe("ready_for_review");
  });

  it("adds multiple findings to one photograph without changing photograph metadata", async () => {
    const before = await auditorAgent.get(`/api/inspections/${inspectionId}/evidence-register`);
    const original = before.body.items.find((item: { id: number }) => item.id === uploadedRegisterEntryId);
    expect(original).toBeTruthy();

    const res = await auditorAgent.post(`/api/inspections/${inspectionId}/evidence/${uploadedRegisterEntryId}/findings`)
      .send({ title: "Guardrail exposure", description: "Exposed edge requires trim.", comments: "Fit protective trim.", severity: "medium", manualStatus: "Awaiting repair" });
    expect(res.status).toBe(201);
    expect(res.body.finding.comments).toBe("Fit protective trim.");
    expect(res.body.finding.manualStatus).toBe("Awaiting repair");
    expect(res.body.finding.status).toBe("open");
    photographFindingId = res.body.finding.id;

    const after = await auditorAgent.get(`/api/inspections/${inspectionId}/evidence-register`);
    const updated = after.body.items.find((item: { id: number }) => item.id === uploadedRegisterEntryId);
    expect(updated.findingIds).toContain(findingId);
    expect(updated.findingIds).toContain(photographFindingId);
    expect(updated.originalFilename).toBe(original.originalFilename);
    expect(updated.sha256Hash).toBe(original.sha256Hash);
    expect(updated.captureTimestamp).toBe(original.captureTimestamp);
    expect(updated.verificationStatus).toBe(original.verificationStatus);
    expect(updated.description).toBe(original.description);

    const rows = await notificationRows(`finding-created:${photographFindingId}`);
    expect(rows.some((row) => Number(row.user_id) === adminUserId && row.notification_type === "finding_created")).toBe(true);
  });

  it("returns a full inspection detail workspace with linked records", async () => {
    const res = await auditorAgent.get(`/api/inspections/${inspectionId}/workspace`);
    expect(res.status).toBe(200);
    expect(res.body.inspection.id).toBe(inspectionId);
    expect(res.body.inspection.clientName).toBe("Insp Client");
    expect(res.body.inspection.siteName).toBe("Insp Site");
    expect(res.body.items.some((item: { description: string }) => item.description === "Guardrail check")).toBe(true);
    expect(res.body.findings.some((finding: { id: number }) => finding.id === findingId)).toBe(true);
    expect(res.body.evidence.some((entry: { id: number }) => entry.id === uploadedRegisterEntryId)).toBe(true);
    expect(Array.isArray(res.body.actions)).toBe(true);
    expect(Array.isArray(res.body.reports)).toBe(true);
    expect(res.body.activity.some((event: { eventType: string }) => event.eventType === "finding.created")).toBe(true);
  });

  it("exports a genuine Word document with embedded photographic evidence", async () => {
    const res = await auditorAgent.get(`/api/inspections/${inspectionId}/export/docx`).buffer(true);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("wordprocessingml.document");
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="Inspection_Report_\d+_insp_site\.docx"$/);
    const buf = Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.text ?? "", "binary");
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
    expect(buf.includes(Buffer.from("word/document.xml"))).toBe(true);
    expect(buf.includes(Buffer.from("word/media/"))).toBe(true);
  });

  it("allows Admin and Client users to download an inspection report", async () => {
    const adminRes = await adminAgent.get(`/api/submitted-inspections/${inspectionId}/report/docx`).buffer(true);
    expect(adminRes.status).toBe(200);
    expect(adminRes.headers["content-type"]).toContain("wordprocessingml.document");

    const clientRes = await clientAgent.get(`/api/submitted-inspections/${inspectionId}/report/docx`).buffer(true);
    expect(clientRes.status).toBe(200);
    expect(clientRes.headers["content-disposition"]).toMatch(/^attachment; filename="Inspection_Report_\d+_insp_site\.docx"$/);
  });

  it("updates a finding on a submitted inspection and records detailed audit history", async () => {
    const res = await auditorAgent.put(`/api/inspections/findings/${findingId}`)
      .send({ description: "Bolt remains loose", comments: "Escalated to site manager.", status: "in_progress" });
    expect(res.status).toBe(200);
    expect(res.body.finding.comments).toBe("Escalated to site manager.");
    expect(res.body.finding.status).toBe("in_progress");

    const inspectionRes = await auditorAgent.get(`/api/inspections/${inspectionId}`);
    expect(inspectionRes.body.inspection.status).toBe("submitted");

    const pool = getPool();
    const [auditRows] = await pool.execute(
      `SELECT actor_user_id, occurred_at, metadata
         FROM audit_events
        WHERE target_type = 'finding' AND target_id = ? AND event_type = 'finding.updated'
        ORDER BY id DESC LIMIT 1`,
      [findingId]
    );
    const [auditRow] = auditRows as Array<{ actor_user_id: number; occurred_at: Date; metadata: string | null }>;
    if (!auditRow) throw new Error("Expected a finding.updated audit event.");
    expect(Number(auditRow.actor_user_id)).toBe(auditorUserId);
    expect(auditRow.occurred_at).toBeTruthy();
    const metadata = JSON.parse(auditRow.metadata ?? "{}") as { postSubmission?: boolean; changes?: string };
    const changes = JSON.parse(metadata.changes ?? "[]") as Array<{ field: string; previousValue?: unknown; newValue?: unknown }>;
    expect(metadata.postSubmission).toBe(true);
    expect(changes.some((change) => change.field === "comments" && change.newValue === "Escalated to site manager.")).toBe(true);
    expect(changes.some((change) => change.field === "status" && change.newValue === "in_progress")).toBe(true);

    const rows = await notificationRows(`finding-updated:${findingId}`);
    expect(rows.some((row) => (
      Number(row.user_id) === adminUserId &&
      row.notification_type === "finding_updated" &&
      row.related_type === "inspection" &&
      Number(row.related_id) === inspectionId
    ))).toBe(true);
    expect(rows.some((row) => Number(row.user_id) === auditorUserId)).toBe(false);
  });

  it("creates, updates, and verifies corrective actions with real notifications", async () => {
    const createRes = await mutateJson(adminAgent, "post", `/api/inspections/findings/${findingId}/actions`, {
      actionText: "Tighten the loose bolt",
      ownerUserId: auditorUserId,
      targetDate: "2026-12-20"
    });
    expect(createRes.status).toBe(201);
    correctiveActionId = createRes.body.action.id;

    const createdRows = await notificationRows(`corrective-action-created:${correctiveActionId}`);
    expect(createdRows.some((row) => (
      Number(row.user_id) === auditorUserId &&
      row.notification_type === "corrective_action_created" &&
      row.related_type === "inspection" &&
      Number(row.related_id) === inspectionId
    ))).toBe(true);
    expect(createdRows.some((row) => Number(row.user_id) === adminUserId)).toBe(false);

    const updateRes = await adminAgent.put(`/api/inspections/corrective-actions/${correctiveActionId}`)
      .send({ status: "completed_pending_verification" });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.action.status).toBe("completed_pending_verification");

    const updatedRows = await notificationRows(`corrective-action-updated:${correctiveActionId}`);
    expect(updatedRows.some((row) => (
      Number(row.user_id) === auditorUserId &&
      row.notification_type === "corrective_action_updated" &&
      row.related_type === "inspection" &&
      Number(row.related_id) === inspectionId
    ))).toBe(true);

    const verifyRes = await mutateJson(adminAgent, "post", `/api/inspections/corrective-actions/${correctiveActionId}/verify`, {
      reinspectionNotes: "Bolt tightened and checked."
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.action.status).toBe("verified");

    const verifiedRows = await notificationRows(`corrective-action-verified:${correctiveActionId}`);
    expect(verifiedRows.some((row) => (
      Number(row.user_id) === auditorUserId &&
      row.notification_type === "corrective_action_verified" &&
      row.related_type === "inspection" &&
      Number(row.related_id) === inspectionId
    ))).toBe(true);
  });

  it("preserves an existing finding status when the client omits status", async () => {
    const before = await auditorAgent.get(`/api/inspections/${inspectionId}`);
    const existing = before.body.findings.find((finding: { id: number }) => finding.id === findingId);
    expect(existing?.status).toBe("in_progress");

    const res = await auditorAgent.put(`/api/inspections/findings/${findingId}`).send({ comments: "Status left unchanged." });
    expect(res.status).toBe(200);
    expect(res.body.finding.status).toBe("in_progress");
    expect(res.body.finding.comments).toBe("Status left unchanged.");
  });

  it("stores a sanitized manual finding status without changing the workflow status or other findings", async () => {
    const res = await auditorAgent.put(`/api/inspections/findings/${photographFindingId}`)
      .send({ manualStatus: "  Awaiting   supervisor\nreview  " });
    expect(res.status).toBe(200);
    expect(res.body.finding.manualStatus).toBe("Awaiting supervisor review");
    expect(res.body.finding.status).toBe("open");
    expect(res.body.finding.title).toBe("Guardrail exposure");
    expect(res.body.finding.description).toBe("Exposed edge requires trim.");

    const reloaded = await auditorAgent.get(`/api/inspections/${inspectionId}`);
    const findings = reloaded.body.findings as Array<{ id: number; title: string; status: string; manualStatus: string | null }>;
    const updated = findings.find((finding) => finding.id === photographFindingId);
    const other = findings.find((finding) => finding.id === findingId);
    expect(updated?.manualStatus).toBe("Awaiting supervisor review");
    expect(updated?.status).toBe("open");
    expect(other?.manualStatus ?? null).toBeNull();
    expect(other?.status).toBe("in_progress");
  });

  it("clears a manual finding status when the client sends an empty value", async () => {
    const res = await auditorAgent.put(`/api/inspections/findings/${photographFindingId}`).send({ manualStatus: "" });
    expect(res.status).toBe(200);
    expect(res.body.finding.manualStatus).toBeNull();
    expect(res.body.finding.status).toBe("open");
  });

  it("rejects a manual finding status longer than 100 characters", async () => {
    const res = await auditorAgent.put(`/api/inspections/findings/${photographFindingId}`).send({ manualStatus: "x".repeat(101) });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/100/i);
  });

  it("rejects finding edits from users without finding management permission", async () => {
    const res = await hrAgent.put(`/api/inspections/findings/${findingId}`).send({ status: "closed" });
    expect(res.status).toBe(403);
  });

  it("updates a verification note without changing photograph verification status", async () => {
    const before = await auditorAgent.get(`/api/inspections/${inspectionId}/evidence-register`);
    const original = before.body.items.find((item: { id: number }) => item.id === uploadedRegisterEntryId);
    const res = await auditorAgent.put(`/api/inspections/evidence/${uploadedRegisterEntryId}/verification-note`)
      .send({ verificationNote: "Reviewed manually." });
    expect(res.status).toBe(200);
    expect(res.body.entry.verificationReason).toBe("Reviewed manually.");
    expect(res.body.entry.verificationStatus).toBe(original.verificationStatus);
  });

  it("reuses an existing inspection for the same site, auditor and date unless forceNew is confirmed", async () => {
    const reuse = await adminAgent.post("/api/inspections/start").send({
      clientId,
      siteId,
      visitId,
      auditorEmployeeId,
      inspectionDate: `${todayIst}T10:00:00`
    });
    expect(reuse.status).toBe(200);
    expect(reuse.body.reused).toBe(true);
    expect(reuse.body.requiresConfirmation).toBe(true);

    const forced = await adminAgent.post("/api/inspections/start").send({
      clientId,
      siteId,
      visitId,
      auditorEmployeeId,
      inspectionDate: `${todayIst}T10:00:00`,
      forceNew: true
    });
    expect(forced.status).toBe(201);
    expect(forced.body.reused).toBe(false);
    expect(forced.body.inspection.siteId).toBe(siteId);
    expect(forced.body.inspection.employeeId).toBe(auditorEmployeeId);
  });

  it("rejects reinspection for an unknown original inspection", async () => {
    const res = await auditorAgent.post("/api/inspections").send({
      visitId,
      inspectionDate: `${todayIst}T10:00:00`,
      reinspectionOfInspectionId: 999999999
    });
    expect(res.status).toBe(404);
  });

  it("creates a reinspection linked to the original inspection", async () => {
    const res = await auditorAgent.post("/api/inspections").send({
      visitId,
      inspectionDate: `${todayIst}T10:00:00`,
      reinspectionOfInspectionId: inspectionId
    });
    expect(res.status).toBe(201);
    expect(res.body.inspection.reinspectionOfInspectionId).toBe(inspectionId);
  });
});
