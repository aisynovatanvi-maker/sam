import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("submitted inspection review integration", () => {
  const app = createApp();
  const managerAgent = request.agent(app);
  const auditorAgent = request.agent(app);
  const clientAgent = request.agent(app);
  const suffix = Date.now();
  const password = "IntegrationPass123!";
  const managerEmail = `si-manager-${suffix}@example.com`;
  const auditorEmail = `si-auditor-${suffix}@example.com`;
  const clientEmail = `si-client-${suffix}@example.com`;
  const inspectionIds: number[] = [];
  const visitIds: number[] = [];
  const evidenceFileIds: number[] = [];
  const findingIdByInspection = new Map<number, number>();
  const itemIdByInspection = new Map<number, number>();

  let managerUserId: number;
  let auditorUserId: number;
  let clientUserId: number;
  let auditorEmployeeId: number;
  let clientAId: number;
  let clientBId: number;
  let siteAId: number;
  let siteBId: number;
  let primaryInspectionId: number;
  let amendmentInspectionId: number;
  let otherInspectionId: number;
  let reportId: number;
  let reportNumber: string;

  type TestAgent = ReturnType<typeof request.agent>;

  async function postJson(agent: TestAgent, path: string, body: Record<string, unknown> = {}) {
    const csrf = await agent.get("/api/auth/csrf-token");
    return agent.post(path).set("X-CSRF-Token", String(csrf.body.csrfToken)).send(body);
  }

  async function assignRole(userId: number, roleKey: string): Promise<void> {
    const pool = getPool();
    const [rows] = await pool.execute("SELECT id FROM roles WHERE role_key = ? LIMIT 1", [roleKey]);
    const roleId = (rows as Array<{ id: number }>)[0]?.id;
    if (!roleId) throw new Error(`Missing role: ${roleKey}`);
    await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [userId, roleId]);
  }

  async function createVisit(siteId: number): Promise<number> {
    const pool = getPool();
    const [visitResult] = await pool.execute(
      `INSERT INTO site_visits (site_id, employee_id, planned_start, planned_end, status, created_by_user_id, updated_by_user_id)
       VALUES (?, ?, '2026-11-20 09:00:00', '2026-11-20 11:00:00', 'completed', ?, ?)`,
      [siteId, auditorEmployeeId, auditorUserId, auditorUserId]
    );
    const visitId = (visitResult as { insertId: number }).insertId;
    visitIds.push(visitId);
    await pool.execute(
      "INSERT INTO checkin_events (visit_id, employee_id, event_type, created_by_user_id) VALUES (?, ?, 'check_in', ?)",
      [visitId, auditorEmployeeId, auditorUserId]
    );
    return visitId;
  }

  async function createInspection(visitId: number, siteId: number, label: string): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute(
      `INSERT INTO inspections
        (visit_id, site_id, employee_id, status, review_status, inspection_date, submitted_at, submitted_by_user_id, summary, notes, created_by_user_id, updated_by_user_id)
       VALUES (?, ?, ?, 'submitted', 'under_review', '2026-11-20 10:00:00', NOW(), ?, ?, ?, ?, ?)`,
      [visitId, siteId, auditorEmployeeId, auditorUserId, `Summary for ${label}`, `Notes for ${label}`, auditorUserId, auditorUserId]
    );
    const inspectionId = (result as { insertId: number }).insertId;
    inspectionIds.push(inspectionId);

    const [itemResult] = await pool.execute(
      `INSERT INTO inspection_items (inspection_id, category, item_reference, description, observed_condition, result, notes, created_by_user_id)
       VALUES (?, 'Safety', 'S-1', 'Guardrail check', 'Guardrail secure', 'compliant', 'Checked', ?)`,
      [inspectionId, auditorUserId]
    );
    const itemId = (itemResult as { insertId: number }).insertId;
    itemIdByInspection.set(inspectionId, itemId);

    const [findingResult] = await pool.execute(
      `INSERT INTO findings
        (inspection_id, inspection_item_id, title, description, comments, severity, category, status, manual_status, created_by_user_id, updated_by_user_id)
       VALUES (?, ?, ?, ?, ?, 'high', 'Safety', 'open', 'Awaiting repair', ?, ?)`,
      [inspectionId, itemId, `${label} finding`, "Guard rail requires replacement.", "Escalate to site manager", auditorUserId, auditorUserId]
    );
    const findingId = (findingResult as { insertId: number }).insertId;
    findingIdByInspection.set(inspectionId, findingId);

    const [fileResult] = await pool.execute(
      `INSERT INTO evidence_files
        (checkin_event_id, evidence_type, original_filename, storage_key, content_type, size_bytes, sha256_hash, uploaded_by_user_id, metadata_json)
       VALUES (NULL, 'inspection', ?, ?, 'image/jpeg', 4, ?, ?, '{}')`,
      [`evidence-${inspectionId}.jpg`, `si-test/evidence-${inspectionId}-${suffix}.jpg`, `${inspectionId}`.padStart(64, "0"), auditorUserId]
    );
    const evidenceFileId = (fileResult as { insertId: number }).insertId;
    evidenceFileIds.push(evidenceFileId);

    await pool.execute(
      `INSERT INTO inspection_evidence
        (inspection_id, finding_id, evidence_file_id, description, register_status, created_by_user_id, verification_status)
       VALUES (?, ?, ?, 'Finding photograph', 'uploaded', ?, 'verified')`,
      [inspectionId, findingId, evidenceFileId, auditorUserId]
    );
    return inspectionId;
  }

  beforeAll(async () => {
    const pool = getPool();
    const hash = await hashPassword(password);

    const [managerResult] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [managerEmail, hash]);
    managerUserId = (managerResult as { insertId: number }).insertId;
    const [managerRoles] = await pool.execute("SELECT id FROM roles WHERE role_key IN ('management', 'audit_manager') ORDER BY role_key = 'management' DESC LIMIT 1");
    const managerRoleId = (managerRoles as Array<{ id: number }>)[0]?.id;
    if (!managerRoleId) throw new Error("Missing management review role");
    await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [managerUserId, managerRoleId]);

    const [auditorResult] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [auditorEmail, hash]);
    auditorUserId = (auditorResult as { insertId: number }).insertId;
    await assignRole(auditorUserId, "auditor");

    const [clientAResult] = await pool.execute("INSERT INTO clients (client_code, name, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?)", [`SIA-${suffix}`, "Review Client A", managerUserId, managerUserId]);
    clientAId = (clientAResult as { insertId: number }).insertId;
    const [clientBResult] = await pool.execute("INSERT INTO clients (client_code, name, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?)", [`SIB-${suffix}`, "Review Client B", managerUserId, managerUserId]);
    clientBId = (clientBResult as { insertId: number }).insertId;

    const [clientUserResult] = await pool.execute(
      "INSERT INTO users (email, password_hash, account_status, client_id) VALUES (?, ?, 'active', ?)",
      [clientEmail, hash, clientAId]
    );
    clientUserId = (clientUserResult as { insertId: number }).insertId;
    await assignRole(clientUserId, "client");

    const [siteAResult] = await pool.execute(
      "INSERT INTO sites (site_code, name, client_id, address, city, country, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [`SISA-${suffix}`, "Review Site A", clientAId, "A Street", "Mumbai", "India", managerUserId, managerUserId]
    );
    siteAId = (siteAResult as { insertId: number }).insertId;
    const [siteBResult] = await pool.execute(
      "INSERT INTO sites (site_code, name, client_id, address, city, country, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [`SISB-${suffix}`, "Review Site B", clientBId, "B Street", "Pune", "India", managerUserId, managerUserId]
    );
    siteBId = (siteBResult as { insertId: number }).insertId;

    const [employeeResult] = await pool.execute(
      `INSERT INTO employees (employee_code, full_name, work_email, user_id, auditor_eligible, created_by_user_id, updated_by_user_id)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
      [`SIEMP-${suffix}`, "Review Auditor", auditorEmail, auditorUserId, managerUserId, managerUserId]
    );
    auditorEmployeeId = (employeeResult as { insertId: number }).insertId;

    await managerAgent.post("/api/auth/login").send({ email: managerEmail, password });
    const csrfSetupFormanagerAgent = await managerAgent.get("/api/auth/csrf-token");
    managerAgent.set("X-CSRF-Token", csrfSetupFormanagerAgent.body.csrfToken);
    await auditorAgent.post("/api/auth/login").send({ email: auditorEmail, password });
    const csrfSetupForauditorAgent = await auditorAgent.get("/api/auth/csrf-token");
    auditorAgent.set("X-CSRF-Token", csrfSetupForauditorAgent.body.csrfToken);
    await clientAgent.post("/api/auth/login").send({ email: clientEmail, password });
    const csrfSetupForclientAgent = await clientAgent.get("/api/auth/csrf-token");
    clientAgent.set("X-CSRF-Token", csrfSetupForclientAgent.body.csrfToken);

    primaryInspectionId = await createInspection(await createVisit(siteAId), siteAId, "Primary");
    amendmentInspectionId = await createInspection(await createVisit(siteAId), siteAId, "Amendment");
    otherInspectionId = await createInspection(await createVisit(siteBId), siteBId, "Other");
  });

  afterAll(async () => {
    const pool = getPool();
    const ids = inspectionIds.map(() => "?").join(", ");
    if (inspectionIds.length > 0) {
      await pool.execute(
        `DELETE FROM report_review_comments WHERE revision_id IN (
           SELECT id FROM report_revisions WHERE report_id IN (SELECT id FROM reports WHERE inspection_id IN (${ids}))
         )`,
        inspectionIds
      );
      await pool.execute(
        `DELETE FROM report_revisions WHERE report_id IN (SELECT id FROM reports WHERE inspection_id IN (${ids}))`,
        inspectionIds
      );
      await pool.execute(`DELETE FROM reports WHERE inspection_id IN (${ids})`, inspectionIds);
      await pool.execute(`DELETE FROM notifications WHERE related_type = 'inspection' AND related_id IN (${ids})`, inspectionIds);
      await pool.execute(
        `DELETE FROM inspection_evidence_findings WHERE inspection_evidence_id IN (
           SELECT id FROM inspection_evidence WHERE inspection_id IN (${ids})
         )`,
        inspectionIds
      );
      await pool.execute(`DELETE FROM inspection_evidence WHERE inspection_id IN (${ids})`, inspectionIds);
      if (evidenceFileIds.length > 0) {
        await pool.execute(
          `DELETE FROM evidence_files WHERE id IN (${evidenceFileIds.map(() => "?").join(", ")})`,
          evidenceFileIds
        );
      }
      await pool.execute(
        `DELETE FROM corrective_actions WHERE finding_id IN (SELECT id FROM findings WHERE inspection_id IN (${ids}))`,
        inspectionIds
      );
      await pool.execute(`DELETE FROM findings WHERE inspection_id IN (${ids})`, inspectionIds);
      await pool.execute(`DELETE FROM inspection_items WHERE inspection_id IN (${ids})`, inspectionIds);
      await pool.execute(`DELETE FROM audit_events WHERE target_type = 'inspection' AND target_id IN (${ids})`, inspectionIds);
      await pool.execute(`DELETE FROM inspections WHERE id IN (${ids})`, inspectionIds);
    }
    if (visitIds.length > 0) {
      const visitPlaceholders = visitIds.map(() => "?").join(", ");
      await pool.execute(`DELETE FROM checkin_events WHERE visit_id IN (${visitPlaceholders})`, visitIds);
      await pool.execute(`DELETE FROM site_visits WHERE id IN (${visitPlaceholders})`, visitIds);
    }
    await pool.execute("DELETE FROM employees WHERE id = ?", [auditorEmployeeId]);
    await pool.execute("DELETE FROM sites WHERE id IN (?, ?)", [siteAId, siteBId]);
    await pool.execute("DELETE FROM clients WHERE id IN (?, ?)", [clientAId, clientBId]);
    for (const userId of [managerUserId, auditorUserId, clientUserId]) {
      await pool.execute("DELETE FROM sessions WHERE user_id = ?", [userId]);
      await pool.execute("DELETE FROM user_roles WHERE user_id = ?", [userId]);
      await pool.execute("DELETE FROM audit_events WHERE actor_user_id = ?", [userId]);
      await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    }
    await pool.end();
  });

  it("returns backend-calculated KPIs, real register rows and CSV", async () => {
    const res = await managerAgent.get(
      `/api/submitted-inspections?search=${encodeURIComponent("Review Client A")}&reviewStatus=under_review&reportStatus=not_created&sort=id&direction=asc&page=1&pageSize=10`
    );
    expect(res.status).toBe(200);
    expect(res.body.role).toBe("admin");
    expect(res.body.items.some((item: { id: number }) => item.id === primaryInspectionId)).toBe(true);
    expect(res.body.items.every((item: { reviewStatus: string; reportStatus: string }) => item.reviewStatus === "under_review" && item.reportStatus === "not_created")).toBe(true);
    const row = res.body.items.find((item: { id: number }) => item.id === primaryInspectionId);
    expect(row).toMatchObject({
      clientName: "Review Client A",
      siteName: "Review Site A",
      auditorName: "Review Auditor",
      reviewStatusLabel: "Under Review",
      findingsCount: 1,
      evidenceCount: 1
    });
    expect(res.body.summary.totalSubmitted).toBeGreaterThanOrEqual(3);
    expect(res.body.summary.submittedThisMonth).toBeGreaterThanOrEqual(3);
    expect(res.body.summary.underReview).toBeGreaterThanOrEqual(3);

    const csv = await managerAgent.get(`/api/submitted-inspections/export/csv?search=${primaryInspectionId}`);
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain("Inspection ID");
    expect(csv.text).toContain(`"${primaryInspectionId}"`);
    expect(csv.text).toContain("Review Client A");
  });

  it("rejects invalid filters", async () => {
    const res = await managerAgent.get("/api/submitted-inspections?clientId=abc");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("scopes client and auditor viewers to their authorized records", async () => {
    const clientList = await clientAgent.get("/api/submitted-inspections");
    expect(clientList.status).toBe(200);
    expect(clientList.body.role).toBe("client");
    expect(clientList.body.items.some((item: { id: number }) => item.id === primaryInspectionId)).toBe(true);
    expect(clientList.body.items.some((item: { id: number }) => item.id === otherInspectionId)).toBe(false);

    const auditorList = await auditorAgent.get("/api/submitted-inspections");
    expect(auditorList.status).toBe(200);
    expect(auditorList.body.role).toBe("auditor");
    expect(auditorList.body.items.some((item: { id: number }) => item.id === primaryInspectionId)).toBe(true);

    const foreignDetail = await clientAgent.get(`/api/submitted-inspections/${otherInspectionId}`);
    expect(foreignDetail.status).toBe(404);
  });

  it("returns a linked review workspace with findings, checklist, evidence and attendance", async () => {
    const res = await managerAgent.get(`/api/submitted-inspections/${primaryInspectionId}`);
    expect(res.status).toBe(200);
    expect(res.body.findings.some((finding: { id: number; title: string }) => finding.id === findingIdByInspection.get(primaryInspectionId) && finding.title === "Primary finding")).toBe(true);
    expect(res.body.checklist.some((item: { id: number; question: string }) => item.id === itemIdByInspection.get(primaryInspectionId) && item.question === "Guardrail check")).toBe(true);
    expect(res.body.evidence.some((entry: { description: string; fullSizeUrl: string }) => entry.description === "Finding photograph" && entry.fullSizeUrl.includes(`/api/evidence/`))).toBe(true);
    expect(res.body.attendance.checkInAt).toBeTruthy();
    expect(res.body.report).toBeNull();
    expect(res.body.review.status).toBe("under_review");
  });

  it("starts a review once and records the action", async () => {
    const start = await postJson(managerAgent, `/api/submitted-inspections/${primaryInspectionId}/review/start`);
    expect(start.status).toBe(200);

    const [rows] = await getPool().execute("SELECT review_started_at FROM inspections WHERE id = ?", [primaryInspectionId]);
    expect((rows as Array<{ review_started_at: string | null }>)[0]?.review_started_at).not.toBeNull();

    const again = await postJson(managerAgent, `/api/submitted-inspections/${primaryInspectionId}/review/start`);
    expect(again.status).toBe(200);
    const [historyRows] = await getPool().execute(
      "SELECT COUNT(*) AS total FROM inspection_reviews WHERE inspection_id = ? AND decision = 'review_started'",
      [primaryInspectionId]
    );
    expect(Number((historyRows as Array<{ total: number }>)[0]?.total)).toBe(1);

    const denied = await postJson(clientAgent, `/api/submitted-inspections/${amendmentInspectionId}/review/start`);
    expect(denied.status).toBe(403);
  });

  it("creates one report through the existing report service", async () => {
    const first = await postJson(managerAgent, "/api/reports", { inspectionId: primaryInspectionId });
    expect(first.status).toBe(201);
    reportId = first.body.report.id;
    reportNumber = first.body.report.reportNumber;

    const second = await postJson(managerAgent, "/api/reports", { inspectionId: primaryInspectionId });
    expect(second.status).toBe(201);
    expect(second.body.report.id).toBe(reportId);

    const [rows] = await getPool().execute("SELECT COUNT(*) AS total FROM reports WHERE inspection_id = ?", [primaryInspectionId]);
    expect(Number((rows as Array<{ total: number }>)[0]?.total)).toBe(1);

    const detail = await managerAgent.get(`/api/submitted-inspections/${primaryInspectionId}`);
    expect(detail.body.report.reportNumber).toBe(reportNumber);
    expect(detail.body.inspection.reportStatus).toBe("draft");
    expect(detail.body.reviewHistory.some((entry: { event: string }) => entry.event === "report.generated")).toBe(true);
  });

  it("requires permissions, CSRF and a reason before rejecting", async () => {
    const clientDenied = await postJson(clientAgent, `/api/submitted-inspections/${primaryInspectionId}/review/reject`, { remarks: "No" });
    expect(clientDenied.status).toBe(403);
    const auditorDenied = await postJson(auditorAgent, `/api/submitted-inspections/${primaryInspectionId}/review/approve`);
    expect(auditorDenied.status).toBe(403);

    const noCsrfAgent = request.agent(app);
    await noCsrfAgent.post("/api/auth/login").send({ email: managerEmail, password });
    const noCsrf = await noCsrfAgent.post(`/api/submitted-inspections/${primaryInspectionId}/review/reject`).send({ remarks: "Evidence incomplete." });
    expect(noCsrf.status).toBe(403);

    const missingReason = await postJson(managerAgent, `/api/submitted-inspections/${primaryInspectionId}/review/reject`, { remarks: "   " });
    expect(missingReason.status).toBe(400);
    expect(missingReason.body.error.code).toBe("REMARKS_REQUIRED");

    const rejected = await postJson(managerAgent, `/api/submitted-inspections/${primaryInspectionId}/review/reject`, { remarks: "Evidence incomplete." });
    expect(rejected.status).toBe(200);
    expect(rejected.body.review.status).toBe("rejected");
    expect(rejected.body.review.remarks).toBe("Evidence incomplete.");
    expect(rejected.body.review.reviewedByUserId).toBe(managerUserId);
    expect(rejected.body.reviewHistory.some((entry: { event: string; remarks: string | null }) => entry.event === "rejected" && entry.remarks === "Evidence incomplete.")).toBe(true);

    const [notifications] = await getPool().execute(
      `SELECT user_id FROM notifications
        WHERE related_type = 'inspection' AND related_id = ? AND notification_type = 'inspection_review_reject'`,
      [primaryInspectionId]
    );
    expect((notifications as Array<{ user_id: number }>).some((row) => Number(row.user_id) === auditorUserId)).toBe(true);

    const conflict = await postJson(managerAgent, `/api/submitted-inspections/${primaryInspectionId}/review/approve`);
    expect(conflict.status).toBe(409);
  });

  it("records an amendment resubmission and approves without generating a report", async () => {
    const start = await postJson(managerAgent, `/api/submitted-inspections/${amendmentInspectionId}/review/start`);
    expect(start.status).toBe(200);

    const requested = await postJson(managerAgent, `/api/submitted-inspections/${amendmentInspectionId}/review/request-amendment`, {
      remarks: "Add the missing photograph.",
      findingIds: [findingIdByInspection.get(amendmentInspectionId)],
      checklistItemIds: [itemIdByInspection.get(amendmentInspectionId)]
    });
    expect(requested.status).toBe(200);
    expect(requested.body.review.status).toBe("amendment_requested");
    expect(requested.body.inspection.status).toBe("amended");

    const [decisionRows] = await getPool().execute(
      "SELECT finding_ids, checklist_item_ids FROM inspection_reviews WHERE inspection_id = ? AND decision = 'amendment_requested' LIMIT 1",
      [amendmentInspectionId]
    );
    const decisionRow = (decisionRows as Array<{ finding_ids: string; checklist_item_ids: string }>)[0];
    if (!decisionRow) throw new Error("Missing amendment decision");
    expect(JSON.parse(decisionRow.finding_ids)).toContain(findingIdByInspection.get(amendmentInspectionId));
    expect(JSON.parse(decisionRow.checklist_item_ids)).toContain(itemIdByInspection.get(amendmentInspectionId));

    const resubmit = await auditorAgent.post(`/api/inspections/${amendmentInspectionId}/submit`);
    expect(resubmit.status).toBe(200);
    expect(resubmit.body.inspection.status).toBe("submitted");
    expect(resubmit.body.inspection.reviewStatus).toBe("under_review");
    expect(resubmit.body.inspection.amendmentSubmissionNo).toBe(1);

    const afterResubmit = await managerAgent.get(`/api/submitted-inspections/${amendmentInspectionId}`);
    expect(afterResubmit.body.reviewHistory.some((entry: { event: string }) => entry.event === "amendment_resubmitted")).toBe(true);
    expect(afterResubmit.body.inspection.amendmentSubmissionNo).toBe(1);

    const [reviewerNotifications] = await getPool().execute(
      `SELECT user_id FROM notifications
        WHERE related_type = 'inspection' AND related_id = ? AND notification_type = 'inspection_amendment_resubmitted'`,
      [amendmentInspectionId]
    );
    expect((reviewerNotifications as Array<{ user_id: number }>).some((row) => Number(row.user_id) === managerUserId)).toBe(true);

    const approved = await postJson(managerAgent, `/api/submitted-inspections/${amendmentInspectionId}/review/approve`, { remarks: "Approved after correction." });
    expect(approved.status).toBe(200);
    expect(approved.body.review.status).toBe("approved");
    expect(approved.body.review.reviewedByUserId).toBe(managerUserId);
    expect(approved.body.report).toBeNull();
    expect(approved.body.reviewHistory.some((entry: { event: string }) => entry.event === "approved")).toBe(true);

    const [approvalNotifications] = await getPool().execute(
      `SELECT user_id FROM notifications
        WHERE related_type = 'inspection' AND related_id = ? AND notification_type = 'inspection_review_approve'`,
      [amendmentInspectionId]
    );
    expect((approvalNotifications as Array<{ user_id: number }>).some((row) => Number(row.user_id) === auditorUserId)).toBe(true);

    const conflict = await postJson(managerAgent, `/api/submitted-inspections/${amendmentInspectionId}/review/reject`, { remarks: "Too late" });
    expect(conflict.status).toBe(409);
  });
});
