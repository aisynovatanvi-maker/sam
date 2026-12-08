import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import type { Pool } from "mysql2/promise";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("report integration", () => {
  const app = createApp();
  const auditorAgent = request.agent(app);
  const reviewerAgent = request.agent(app);
  const auditorEmail = `rep-aud-${Date.now()}@example.com`;
  const reviewerEmail = `rep-rev-${Date.now()}@example.com`;
  const password = "IntegrationPass123!";
  let auditorUserId: number;
  let reviewerUserId: number;
  let auditorEmployeeId: number;
  let clientId: number;
  let siteId: number;
  let assignmentId: number;
  let visitId: number;
  let inspectionId: number;
  let reportId: number;
  let revisionId: number;

  type TestAgent = ReturnType<typeof request.agent>;

  async function postJson(agent: TestAgent, path: string, body: Record<string, unknown> = {}) {
    const csrf = await agent.get("/api/auth/csrf-token");
    return agent.post(path).set("X-CSRF-Token", String(csrf.body.csrfToken)).send(body);
  }

  async function putJson(agent: TestAgent, path: string, body: Record<string, unknown>) {
    const csrf = await agent.get("/api/auth/csrf-token");
    return agent.put(path).set("X-CSRF-Token", String(csrf.body.csrfToken)).send(body);
  }

  function resolverRevisionId(): number {
    return revisionId;
  }

  beforeAll(async () => {
    const pool = getPool();
    const hash = await hashPassword(password);

    const [a] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [auditorEmail, hash]);
    auditorUserId = (a as { insertId: number }).insertId;
    const [ar] = await pool.execute("SELECT id FROM roles WHERE role_key = 'auditor' LIMIT 1");
    const arid = (ar as Array<{ id: number }>)[0]?.id;
    if (arid) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [auditorUserId, arid]);

    const [r] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [reviewerEmail, hash]);
    reviewerUserId = (r as { insertId: number }).insertId;
    const [rr] = await pool.execute("SELECT id FROM roles WHERE role_key = 'audit_manager' LIMIT 1");
    const rrid = (rr as Array<{ id: number }>)[0]?.id;
    if (rrid) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [reviewerUserId, rrid]);

    await auditorAgent.post("/api/auth/login").send({ email: auditorEmail, password });
    const csrfSetupForauditorAgent = await auditorAgent.get("/api/auth/csrf-token");
    auditorAgent.set("X-CSRF-Token", csrfSetupForauditorAgent.body.csrfToken);
    await reviewerAgent.post("/api/auth/login").send({ email: reviewerEmail, password });
    const csrfSetupForreviewerAgent = await reviewerAgent.get("/api/auth/csrf-token");
    reviewerAgent.set("X-CSRF-Token", csrfSetupForreviewerAgent.body.csrfToken);

    // HR user for employee creation
    const hrEmail = `hr-rep-${Date.now()}@example.com`;
    const [h] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [hrEmail, hash]);
    const hrUserId = (h as { insertId: number }).insertId;
    const [hrr] = await pool.execute("SELECT id FROM roles WHERE role_key = 'hr' LIMIT 1");
    const hrid = (hrr as Array<{ id: number }>)[0]?.id;
    if (hrid) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [hrUserId, hrid]);
    const hrAgent = request.agent(app);
    await hrAgent.post("/api/auth/login").send({ email: hrEmail, password });
    const csrfSetupForhrAgent = await hrAgent.get("/api/auth/csrf-token");
    hrAgent.set("X-CSRF-Token", csrfSetupForhrAgent.body.csrfToken);

    // auditor lacks clients.manage; use direct DB for client/site.
    const [cr] = await pool.execute("INSERT INTO clients (client_code, name, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?)", [`RC-${Date.now()}`, "Report Client", auditorUserId, auditorUserId]);
    clientId = (cr as { insertId: number }).insertId;
    const [sRes] = await pool.execute("INSERT INTO sites (site_code, name, client_id, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?, ?)", [`RS-${Date.now()}`, "Report Site", clientId, auditorUserId, auditorUserId]);
    siteId = (sRes as { insertId: number }).insertId;

    const empRes = await hrAgent.post("/api/employees").send({ employeeCode: `REMP-${Date.now()}`, fullName: "Report Auditor", workEmail: auditorEmail, auditorEligible: true, userId: auditorUserId });
    auditorEmployeeId = empRes.body.employee.id;

    const [assignRes] = await pool.execute("INSERT INTO site_assignments (employee_id, site_id, status, created_by_user_id, updated_by_user_id) VALUES (?, ?, 'active', ?, ?)", [auditorEmployeeId, siteId, auditorUserId, auditorUserId]);
    assignmentId = (assignRes as { insertId: number }).insertId;

    visitId = await coordAgentOrDirect(pool, siteId, auditorEmployeeId, assignmentId, auditorUserId);
    await pool.execute(
      "INSERT INTO checkin_events (visit_id, employee_id, event_type, created_by_user_id) VALUES (?, ?, 'check_in', ?)",
      [visitId, auditorEmployeeId, auditorUserId]
    );

    const inspRes = await auditorAgent.post("/api/inspections").send({ visitId, inspectionDate: "2026-12-15T10:00:00", summary: "Report inspection" });
    inspectionId = inspRes.body.inspection.id;
    await auditorAgent.post(`/api/inspections/${inspectionId}/findings`).send({
      title: "Report finding",
      description: "Finding included in report snapshot.",
      comments: "Report compatibility note.",
      severity: "medium"
    });
    await auditorAgent.post(`/api/inspections/${inspectionId}/submit`);
  });

  afterAll(async () => {
    const pool = getPool();
    // cleanup reports
    await pool.execute("DELETE FROM report_shares WHERE report_id IN (SELECT id FROM reports WHERE inspection_id = ?)", [inspectionId]);
    await pool.execute("DELETE FROM report_review_comments WHERE revision_id IN (SELECT id FROM report_revisions WHERE report_id IN (SELECT id FROM reports WHERE inspection_id = ?))", [inspectionId]);
    await pool.execute("DELETE FROM report_revisions WHERE report_id IN (SELECT id FROM reports WHERE inspection_id = ?)", [inspectionId]);
    await pool.execute("DELETE FROM reports WHERE inspection_id = ?", [inspectionId]);
    await pool.execute("DELETE FROM inspection_evidence WHERE inspection_id = ?", [inspectionId]);
    await pool.execute("DELETE FROM corrective_actions WHERE finding_id IN (SELECT id FROM findings WHERE inspection_id = ?)", [inspectionId]);
    await pool.execute("DELETE FROM findings WHERE inspection_id = ?", [inspectionId]);
    await pool.execute("DELETE FROM inspection_items WHERE inspection_id = ?", [inspectionId]);
    await pool.execute("DELETE FROM inspections WHERE id = ?", [inspectionId]);
    await pool.execute("DELETE FROM checkin_events WHERE visit_id = ?", [visitId]);
    await pool.execute("DELETE FROM site_visits WHERE id = ?", [visitId]);
    await pool.execute("DELETE FROM site_assignments WHERE id = ?", [assignmentId]);
    await pool.execute("DELETE FROM employees WHERE id = ?", [auditorEmployeeId]);
    await pool.execute("DELETE FROM sites WHERE id = ?", [siteId]);
    await pool.execute("DELETE FROM clients WHERE id = ?", [clientId]);
    for (const id of [auditorUserId, reviewerUserId]) {
      await pool.execute("DELETE FROM sessions WHERE user_id = ?", [id]);
      await pool.execute("DELETE FROM user_roles WHERE user_id = ?", [id]);
      await pool.execute("DELETE FROM audit_events WHERE actor_user_id = ?", [id]);
      await pool.execute("DELETE FROM users WHERE id = ?", [id]);
    }
    await pool.end();
  });

  it("creates a report from a submitted inspection", async () => {
    const res = await postJson(auditorAgent, "/api/reports", { inspectionId });
    expect(res.status).toBe(201);
    reportId = res.body.report.id;
    revisionId = res.body.revision.id;
    expect(res.body.report.status).toBe("draft");
  });

  it("submits the report for review", async () => {
    const res = await postJson(auditorAgent, `/api/reports/revisions/${revisionId}/submit`);
    expect(res.status).toBe(200);
    expect(res.body.revision.status).toBe("submitted");
  });

  it("reviewer requests changes", async () => {
    const res = await postJson(reviewerAgent, `/api/reports/revisions/${revisionId}/request-changes`, { comments: "Fix summary" });
    expect(res.status).toBe(200);
    expect(res.body.revision.status).toBe("changes_requested");
  });

  it("auditor cannot approve own report", async () => {
    // submit again first
    await postJson(auditorAgent, `/api/reports/revisions/${revisionId}/submit`);
    const res = await postJson(auditorAgent, `/api/reports/revisions/${revisionId}/approve`);
    expect([403, 409]).toContain(res.status);
  });

  it("reviewer approves", async () => {
    const res = await postJson(reviewerAgent, `/api/reports/revisions/${revisionId}/approve`);
    expect(res.status).toBe(200);
    expect(res.body.revision.status).toBe("approved");
  });

  it("reviewer issues", async () => {
    const res = await postJson(reviewerAgent, `/api/reports/revisions/${revisionId}/issue`);
    expect(res.status).toBe(200);
    expect(res.body.revision.status).toBe("issued");
  });

  it("downloads word and pdf", async () => {
    const word = await reviewerAgent.get(`/api/reports/revisions/${revisionId}/download/word`);
    expect(word.status).toBe(200);
    const pdf = await reviewerAgent.get(`/api/reports/revisions/${revisionId}/download/pdf`);
    expect(pdf.status).toBe(200);
  });

  it("creates a correction revision", async () => {
    const res = await postJson(reviewerAgent, `/api/reports/${reportId}/correct`, { reason: "Correct typo" });
    expect(res.status).toBe(201);
    expect(res.body.revision.revisionNumber).toBeGreaterThan(1);
    revisionId = res.body.revision.id;
  });

  it("returns report KPIs, filtered register rows and CSV", async () => {
    const summary = await reviewerAgent.get("/api/reports/summary");
    expect(summary.status).toBe(200);
    expect(summary.body.totalReports).toBeGreaterThanOrEqual(1);
    expect(typeof summary.body.submittedForReview).toBe("number");
    expect(typeof summary.body.pendingReports).toBe("number");

    const list = await reviewerAgent.get("/api/reports?search=Report&status=draft&sortBy=id&sortDir=asc&page=1&pageSize=10");
    expect(list.status).toBe(200);
    expect(list.body.items.some((item: { id: number }) => item.id === reportId)).toBe(true);

    const invalidStatus = await reviewerAgent.get("/api/reports?status=unknown");
    expect(invalidStatus.status).toBe(400);

    const csv = await reviewerAgent.get("/api/reports/export.csv?status=draft");
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('"Report ID","Inspection ID","Client","Site","Auditor","Created Date","Updated Date","Status"');
    expect(csv.text).toContain("RPT-");
  });

  it("reuses the existing report instead of creating a duplicate", async () => {
    const before = await reviewerAgent.get(`/api/reports?inspectionId=${inspectionId}&pageSize=100`);
    const res = await postJson(auditorAgent, "/api/reports", { inspectionId });
    expect(res.status).toBe(201);
    expect(res.body.reused).toBe(true);
    expect(res.body.report.id).toBe(reportId);
    const after = await reviewerAgent.get(`/api/reports?inspectionId=${inspectionId}&pageSize=100`);
    expect(after.body.total).toBe(before.body.total);
  });

  it("loads a full report workspace with capabilities and history", async () => {
    const res = await auditorAgent.get(`/api/reports/${reportId}/workspace`);
    expect(res.status).toBe(200);
    expect(res.body.report.id).toBe(reportId);
    expect(res.body.revision.id).toBe(res.body.report.currentRevisionId);
    expect(Array.isArray(res.body.findings)).toBe(true);
    expect(Array.isArray(res.body.evidenceEntries)).toBe(true);
    expect(Array.isArray(res.body.correctiveActions)).toBe(true);
    expect(Array.isArray(res.body.inspectionItems)).toBe(true);
    expect(Array.isArray(res.body.history)).toBe(true);
    expect(res.body.capabilities.editContent).toBe(true);
  });

  it("requires CSRF for report mutations", async () => {
    const noCsrfAgent = request.agent(app);
    await noCsrfAgent.post("/api/auth/login").send({ email: reviewerEmail, password });
    const res = await noCsrfAgent.post(`/api/reports/${reportId}/correct`).send({ reason: "No CSRF" });
    expect(res.status).toBe(403);
  });

  it("rejects invalid workflow transitions", async () => {
    const res = await postJson(reviewerAgent, `/api/reports/revisions/${resolverRevisionId()}/approve`);
    expect(res.status).toBe(409);
  });

  it("edits draft report content and regenerates its documents", async () => {
    const revisionIdForEdit = resolverRevisionId();
    const edited = await putJson(auditorAgent, `/api/reports/${reportId}/content`, {
      title: "Integrated Report",
      executiveSummary: "Edited executive summary for the report workflow test.",
      scope: "Verification of report editing.",
      recommendations: "Close the recorded finding."
    });
    expect(edited.status).toBe(200);
    expect(edited.body.snapshot.reportMetadata.executiveSummary).toContain("Edited executive summary");
    const preview = await auditorAgent.get(`/api/reports/revisions/${revisionIdForEdit}/preview`);
    expect(preview.status).toBe(200);
    expect(preview.body.data.reportMetadata.scope).toContain("Verification");
  });

  it("records review history and notifies the report owner on changes", async () => {
    const currentRevisionId = resolverRevisionId();
    const submit = await postJson(auditorAgent, `/api/reports/revisions/${currentRevisionId}/submit`);
    expect(submit.status).toBe(200);
    const start = await postJson(reviewerAgent, `/api/reports/revisions/${currentRevisionId}/review/start`);
    expect(start.status).toBe(200);
    const changes = await postJson(reviewerAgent, `/api/reports/revisions/${currentRevisionId}/request-changes`, { comments: "Clarify the conclusion." });
    expect(changes.status).toBe(200);
    const workspace = await auditorAgent.get(`/api/reports/${reportId}/workspace`);
    expect(workspace.body.history.some((event: { eventType: string }) => event.eventType === "report.review_started")).toBe(true);
    expect(workspace.body.revision.reviewComments).toContain("Clarify");
    const pool = getPool();
    const [notifications] = await pool.execute(
      "SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND dedupe_key LIKE ?",
      [auditorUserId, `%:revision:${currentRevisionId}:changes:%`]
    );
    expect(Number((notifications as Array<{ total: number }>)[0]?.total ?? 0)).toBeGreaterThanOrEqual(1);
  });

  it("issues, shares once and preserves earlier revisions", async () => {
    const currentRevisionId = resolverRevisionId();
    const resubmit = await postJson(auditorAgent, `/api/reports/revisions/${currentRevisionId}/submit`);
    expect(resubmit.status).toBe(200);
    const approve = await postJson(reviewerAgent, `/api/reports/revisions/${currentRevisionId}/approve`);
    expect(approve.status).toBe(200);
    const issued = await postJson(reviewerAgent, `/api/reports/revisions/${currentRevisionId}/issue`);
    expect(issued.status).toBe(200);
    const share = await postJson(reviewerAgent, `/api/reports/${reportId}/share`);
    expect(share.status).toBe(200);
    expect(share.body.alreadyShared).toBe(true);
    const pool = getPool();
    const [shares] = await pool.execute("SELECT COUNT(*) AS total FROM report_shares WHERE report_id = ? AND revision_id = ?", [reportId, currentRevisionId]);
    expect(Number((shares as Array<{ total: number }>)[0]?.total)).toBe(1);
    const workspace = await reviewerAgent.get(`/api/reports/${reportId}/workspace`);
    expect(workspace.body.revisions.length).toBeGreaterThanOrEqual(2);
    expect(workspace.body.history.some((event: { eventType: string }) => event.eventType === "report.issued")).toBe(true);
  });

  it("blocks editing an issued report and creates a preserved correction", async () => {
    const currentRevisionId = resolverRevisionId();
    const blocked = await putJson(reviewerAgent, `/api/reports/${reportId}/content`, { conclusion: "Should be blocked." });
    expect(blocked.status).toBe(409);
    const correction = await postJson(reviewerAgent, `/api/reports/${reportId}/correct`, { reason: "Final wording correction" });
    expect(correction.status).toBe(201);
    expect(correction.body.revision.previousRevisionId).toBe(currentRevisionId);
    expect(correction.body.revision.correctionReason).toBe("Final wording correction");
    const workspace = await reviewerAgent.get(`/api/reports/${reportId}/workspace`);
    expect(workspace.body.revisions.some((item: { id: number }) => item.id === currentRevisionId)).toBe(true);
    expect(workspace.body.revisions.some((item: { correctionReason: string | null }) => item.correctionReason === "Final wording correction")).toBe(true);
  });
});

async function coordAgentOrDirect(pool: Pool, siteId: number, employeeId: number, assignmentId: number, actorUserId: number): Promise<number> {
  const [result] = await pool.execute(
    "INSERT INTO site_visits (site_id, employee_id, assignment_id, planned_start, planned_end, status, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, '2026-12-15 09:00:00', '2026-12-15 11:00:00', 'completed', ?, ?)",
    [siteId, employeeId, assignmentId, actorUserId, actorUserId]
  );
  return (result as { insertId: number }).insertId;
}
