import { getPool } from "../../db/pool.js";
import { createNotification } from "../notifications/notifications.service.js";
import { getEmployeeByUserId } from "../employees/employees.service.js";
import {
  listCorrectiveActions,
  listEvidenceRegister,
  listFindings,
  listInspectionItems
} from "../inspections/inspections.service.js";
import { getClientIdForUser } from "../portal/portal.service.js";

export type SubmittedViewerRole = "admin" | "client" | "auditor";
export type InspectionReviewStatus = "under_review" | "approved" | "amendment_requested" | "rejected";
export type InspectionReviewDecision = "approve" | "request_amendment" | "reject";

interface Viewer {
  userId: number;
  roles: string[];
  permissions: string[];
}

type Scope =
  | { role: "admin" }
  | { role: "client"; clientId: number }
  | { role: "auditor"; employeeId: number };

export interface SubmittedInspectionListQuery {
  search?: string;
  status?: string;
  reviewStatus?: string;
  clientId?: number | null;
  siteId?: number | null;
  auditor?: string;
  dateFrom?: string;
  dateTo?: string;
  reportStatus?: string;
  sort?: string;
  direction?: string;
  page?: number;
  pageSize?: number;
}

export interface ReviewDecisionInput {
  remarks?: string;
  findingIds?: number[];
  checklistItemIds?: number[];
}

interface SubmittedInspectionRow {
  id: number;
  status: "submitted" | "amended";
  review_status: InspectionReviewStatus;
  review_started_at: string | null;
  reviewed_by_user_id: number | null;
  reviewed_at: string | null;
  review_remarks: string | null;
  amendment_submission_no: number;
  inspection_date: string;
  submitted_at: string | null;
  visit_id: number;
  summary: string | null;
  notes: string | null;
  client_id: number;
  client_name: string;
  site_id: number;
  site_name: string;
  site_code: string;
  auditor_name: string | null;
  submitted_by_name: string | null;
  report_id: number | null;
  report_number: string | null;
  report_status: string | null;
  report_created_at: string | null;
  current_revision_id: number | null;
  findings_count: number;
  evidence_count: number;
}

const INSPECTION_FROM_SQL = `
  FROM inspections i
  JOIN sites s ON s.id = i.site_id
  JOIN clients c ON c.id = s.client_id
  JOIN site_visits v ON v.id = i.visit_id
  LEFT JOIN employees e ON e.id = i.employee_id
  LEFT JOIN users submitter ON submitter.id = i.submitted_by_user_id
  LEFT JOIN (
    SELECT r.*
      FROM reports r
      JOIN (SELECT inspection_id, MAX(id) AS id FROM reports GROUP BY inspection_id) latest
        ON latest.id = r.id
  ) latest_report ON latest_report.inspection_id = i.id
  WHERE i.status IN ('submitted', 'amended')
`;

const INSPECTION_SELECT = `
  SELECT i.id, i.status, i.review_status, i.review_started_at, i.reviewed_by_user_id,
         i.reviewed_at, i.review_remarks, i.amendment_submission_no,
         i.inspection_date, i.submitted_at, i.visit_id, i.summary, i.notes,
         c.id AS client_id, c.name AS client_name,
         s.id AS site_id, s.name AS site_name, s.site_code,
         e.full_name AS auditor_name,
         CASE WHEN submitter.id IS NOT NULL THEN COALESCE(e.full_name, submitter.email) ELSE NULL END AS submitted_by_name,
         latest_report.id AS report_id, latest_report.report_number, latest_report.status AS report_status,
         latest_report.created_at AS report_created_at, latest_report.current_revision_id,
         (SELECT COUNT(*) FROM findings f WHERE f.inspection_id = i.id) AS findings_count,
         (SELECT COUNT(*) FROM inspection_evidence ie WHERE ie.inspection_id = i.id) AS evidence_count
  ${INSPECTION_FROM_SQL}
`;

const SORT_COLUMNS: Record<string, string> = {
  submitted_at: "i.submitted_at",
  id: "i.id",
  client_name: "c.name",
  site_name: "s.name",
  auditor_name: "e.full_name",
  review_status: "i.review_status",
  report_number: "latest_report.report_number"
};

const REPORT_STATUSES = ["not_created", "draft", "submitted", "changes_requested", "approved", "issued"];

export const REVIEW_STATUS_LABELS: Record<InspectionReviewStatus, string> = {
  under_review: "Under Review",
  approved: "Approved",
  amendment_requested: "Amendment Requested",
  rejected: "Rejected"
};

export const REPORT_STATUS_LABELS: Record<string, string> = {
  not_created: "Not generated",
  draft: "Draft",
  submitted: "Submitted",
  changes_requested: "Changes requested",
  approved: "Approved",
  issued: "Issued"
};

function scopeSql(scope: Scope): { sql: string; params: Array<number> } {
  if (scope.role === "client") return { sql: " AND s.client_id = ?", params: [scope.clientId] };
  if (scope.role === "auditor") return { sql: " AND i.employee_id = ?", params: [scope.employeeId] };
  return { sql: "", params: [] };
}

function mapSubmittedInspection(row: SubmittedInspectionRow, viewer: Viewer) {
  const reviewStatus: InspectionReviewStatus = row.review_status ?? "under_review";
  const reportStatus = row.report_status ?? "not_created";
  return {
    id: Number(row.id),
    inspectionId: Number(row.id),
    status: row.status,
    displayStatus: row.status === "amended" ? "Amended" : "Submitted",
    inspectionDate: String(row.inspection_date),
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    clientId: Number(row.client_id),
    clientName: String(row.client_name),
    projectName: String(row.client_name),
    siteId: Number(row.site_id),
    siteName: String(row.site_name),
    siteCode: String(row.site_code),
    auditorName: row.auditor_name ? String(row.auditor_name) : "Unknown auditor",
    submittedByName: row.submitted_by_name ?? null,
    reportId: row.report_id === null ? null : Number(row.report_id),
    reportNumber: row.report_number ?? null,
    reportStatus,
    reportStatusLabel: REPORT_STATUS_LABELS[reportStatus] ?? reportStatus,
    reportGeneratedAt: row.report_created_at ? String(row.report_created_at) : null,
    currentRevisionId: row.current_revision_id === null ? null : Number(row.current_revision_id),
    reviewStatus,
    reviewStatusLabel: REVIEW_STATUS_LABELS[reviewStatus] ?? REVIEW_STATUS_LABELS.under_review,
    reviewStartedAt: row.review_started_at ? String(row.review_started_at) : null,
    reviewedByUserId: row.reviewed_by_user_id === null || row.reviewed_by_user_id === undefined ? null : Number(row.reviewed_by_user_id),
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    reviewRemarks: row.review_remarks ?? null,
    amendmentSubmissionNo: Number(row.amendment_submission_no ?? 0),
    findingsCount: Number(row.findings_count ?? 0),
    evidenceCount: Number(row.evidence_count ?? 0),
    canReview: viewer.permissions.includes("inspections.approve"),
    canGenerateReport: viewer.permissions.includes("reports.create")
  };
}

export async function resolveSubmittedViewer(viewer: Viewer): Promise<Scope> {
  if (viewer.permissions.includes("inspections.review") || viewer.permissions.includes("auditor.admin.read")) return { role: "admin" };
  if (viewer.roles.includes("client") && viewer.permissions.includes("client_portal.read")) {
    const clientId = await getClientIdForUser(viewer.userId);
    if (clientId) return { role: "client", clientId };
  }
  if (viewer.permissions.includes("inspections.read_self")) {
    const employee = await getEmployeeByUserId(viewer.userId);
    if (employee) return { role: "auditor", employeeId: employee.id };
  }
  throw new Error("FORBIDDEN");
}

function buildFilterSql(query: SubmittedInspectionListQuery): { sql: string; params: Array<string | number> } {
  let sql = "";
  const params: Array<string | number> = [];

  if (query.status === "submitted" || query.status === "amended") {
    sql += " AND i.status = ?";
    params.push(query.status);
  }
  if (["under_review", "approved", "amendment_requested", "rejected"].includes(query.reviewStatus ?? "")) {
    sql += " AND i.review_status = ?";
    params.push(query.reviewStatus as string);
  }
  if (REPORT_STATUSES.includes(query.reportStatus ?? "")) {
    if (query.reportStatus === "not_created") {
      sql += " AND latest_report.id IS NULL";
    } else {
      sql += " AND latest_report.status = ?";
      params.push(query.reportStatus as string);
    }
  }
  if (Number.isInteger(query.clientId) && Number(query.clientId) > 0) {
    sql += " AND c.id = ?";
    params.push(Number(query.clientId));
  }
  if (Number.isInteger(query.siteId) && Number(query.siteId) > 0) {
    sql += " AND s.id = ?";
    params.push(Number(query.siteId));
  }
  if (query.auditor && query.auditor.trim()) {
    sql += " AND e.full_name LIKE ?";
    params.push(`%${query.auditor.trim()}%`);
  }
  if (query.dateFrom) {
    sql += " AND DATE(i.submitted_at) >= ?";
    params.push(query.dateFrom);
  }
  if (query.dateTo) {
    sql += " AND DATE(i.submitted_at) <= ?";
    params.push(query.dateTo);
  }
  if (query.search) {
    sql += ` AND (
      CAST(i.id AS CHAR) LIKE ?
      OR c.name LIKE ?
      OR s.name LIKE ?
      OR s.site_code LIKE ?
      OR COALESCE(e.full_name, '') LIKE ?
      OR COALESCE(latest_report.report_number, '') LIKE ?
    )`;
    const term = `%${query.search}%`;
    params.push(term, term, term, term, term, term);
  }
  return { sql, params };
}

function orderBySql(query: SubmittedInspectionListQuery): string {
  const column = SORT_COLUMNS[query.sort ?? "submitted_at"] ?? "i.submitted_at";
  const direction = query.direction === "asc" ? "ASC" : "DESC";
  return ` ORDER BY ${column} ${direction}, i.id DESC`;
}

export async function listSubmittedInspections(viewer: Viewer, query: SubmittedInspectionListQuery) {
  const scope = await resolveSubmittedViewer(viewer);
  const scoped = scopeSql(scope);
  const filtered = buildFilterSql(query);
  const pool = getPool();

  const page = Number.isInteger(query.page) && Number(query.page) > 0 ? Number(query.page) : 1;
  const pageSize = Number.isInteger(query.pageSize) && Number(query.pageSize) > 0 ? Math.min(Number(query.pageSize), 100) : 20;

  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total ${INSPECTION_FROM_SQL}${scoped.sql}${filtered.sql}`,
    [...scoped.params, ...filtered.params]
  );
  const total = Number((countRows as Array<{ total: number }>)[0]?.total ?? 0);

  const [rows] = await pool.execute(
    `${INSPECTION_SELECT}${scoped.sql}${filtered.sql}${orderBySql(query)}
     LIMIT ? OFFSET ?`,
    [...scoped.params, ...filtered.params, pageSize, (page - 1) * pageSize]
  );

  const [summaryRows] = await pool.execute(
    `SELECT COUNT(*) AS total_submitted,
            COALESCE(SUM(CASE WHEN i.submitted_at >= DATE_FORMAT(CURRENT_DATE, '%Y-%m-01') THEN 1 ELSE 0 END), 0) AS submitted_this_month,
            COALESCE(SUM(CASE WHEN i.review_status = 'under_review' THEN 1 ELSE 0 END), 0) AS under_review,
            COALESCE(SUM(CASE WHEN i.review_status = 'approved' THEN 1 ELSE 0 END), 0) AS approved,
            COALESCE(SUM(CASE WHEN i.review_status = 'rejected' THEN 1 ELSE 0 END), 0) AS rejected,
            COALESCE(SUM(CASE WHEN i.review_status = 'amendment_requested' THEN 1 ELSE 0 END), 0) AS amendment_requested,
            COALESCE(SUM(CASE WHEN i.amendment_submission_no > 0 THEN 1 ELSE 0 END), 0) AS amendments_resubmitted,
            COALESCE(SUM(CASE WHEN latest_report.id IS NULL OR latest_report.status IN ('draft', 'submitted') THEN 1 ELSE 0 END), 0) AS reports_pending,
            COALESCE(SUM(CASE WHEN latest_report.id IS NOT NULL THEN 1 ELSE 0 END), 0) AS reports_generated,
            COALESCE(AVG(CASE WHEN i.reviewed_at IS NOT NULL AND i.submitted_at IS NOT NULL
                              THEN TIMESTAMPDIFF(MINUTE, i.submitted_at, i.reviewed_at) END), 0) AS average_review_minutes
       ${INSPECTION_FROM_SQL}${scoped.sql}`,
    scoped.params
  );
  const summaryRow = (summaryRows as Array<Record<string, unknown>>)[0] ?? {};

  return {
    role: scope.role,
    items: (rows as SubmittedInspectionRow[]).map((row) => mapSubmittedInspection(row, viewer)),
    total,
    page,
    pageSize,
    summary: {
      totalSubmitted: Number(summaryRow.total_submitted ?? 0),
      submittedThisMonth: Number(summaryRow.submitted_this_month ?? 0),
      underReview: Number(summaryRow.under_review ?? 0),
      approved: Number(summaryRow.approved ?? 0),
      rejected: Number(summaryRow.rejected ?? 0),
      amendmentRequested: Number(summaryRow.amendment_requested ?? 0),
      amendmentsResubmitted: Number(summaryRow.amendments_resubmitted ?? 0),
      reportsPending: Number(summaryRow.reports_pending ?? 0),
      reportsGenerated: Number(summaryRow.reports_generated ?? 0),
      averageReviewMinutes: Math.round(Number(summaryRow.average_review_minutes ?? 0))
    }
  };
}

export async function exportSubmittedInspectionsCsv(viewer: Viewer, query: SubmittedInspectionListQuery): Promise<string> {
  const scope = await resolveSubmittedViewer(viewer);
  const scoped = scopeSql(scope);
  const filtered = buildFilterSql(query);
  const [rows] = await getPool().execute(
    `${INSPECTION_SELECT}${scoped.sql}${filtered.sql}${orderBySql(query)}`,
    [...scoped.params, ...filtered.params]
  );
  const items = (rows as SubmittedInspectionRow[]).map((row) => mapSubmittedInspection(row, viewer));
  const escape = (value: string | number | null): string => {
    const text = value === null || value === undefined ? "" : String(value);
    return `"${text.replace(/"/g, '""')}"`;
  };
  const headers = [
    "Inspection ID", "Submission status", "Review status", "Client", "Site", "Site code", "Auditor",
    "Inspection date", "Submitted at", "Findings", "Evidence", "Report number", "Report status", "Amendment resubmissions"
  ];
  const lines = [headers.map(escape).join(",")];
  for (const item of items) {
    lines.push([
      item.id, item.displayStatus, item.reviewStatusLabel, item.clientName, item.siteName, item.siteCode,
      item.auditorName, item.inspectionDate, item.submittedAt, item.findingsCount, item.evidenceCount,
      item.reportNumber, item.reportStatusLabel, item.amendmentSubmissionNo
    ].map(escape).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

interface ReviewHistoryEntry {
  id: string;
  event: string;
  label: string;
  actor: string | null;
  actorUserId: number | null;
  timestamp: string;
  remarks: string | null;
  previousStatus: string | null;
  newStatus: string | null;
}

async function reviewHistory(inspectionId: number): Promise<ReviewHistoryEntry[]> {
  const pool = getPool();
  const [decisionRows] = await pool.execute(
    `SELECT r.id, r.decision, r.remarks, r.previous_review_status, r.new_review_status,
            r.created_at, r.actor_user_id, u.email AS actor_email
       FROM inspection_reviews r
       LEFT JOIN users u ON u.id = r.actor_user_id
      WHERE r.inspection_id = ?
      ORDER BY r.created_at ASC, r.id ASC`,
    [inspectionId]
  );
  const labels: Record<string, string> = {
    review_started: "Review started",
    approved: "Approved",
    amendment_requested: "Amendment requested",
    amendment_resubmitted: "Amendment resubmitted",
    rejected: "Rejected"
  };
  const entries: ReviewHistoryEntry[] = (decisionRows as Array<Record<string, unknown>>).map((row) => ({
    id: `review-${row.id}`,
    event: String(row.decision),
    label: labels[String(row.decision)] ?? String(row.decision).replace(/_/g, " "),
    actor: row.actor_email ? String(row.actor_email) : null,
    actorUserId: row.actor_user_id === null || row.actor_user_id === undefined ? null : Number(row.actor_user_id),
    timestamp: String(row.created_at),
    remarks: row.remarks ? String(row.remarks) : null,
    previousStatus: row.previous_review_status ? String(row.previous_review_status) : null,
    newStatus: row.new_review_status ? String(row.new_review_status) : null
  }));

  const [auditRows] = await pool.execute(
    `SELECT ae.id, ae.event_type, ae.metadata, ae.occurred_at, ae.actor_user_id, u.email AS actor_email
       FROM audit_events ae
       LEFT JOIN users u ON u.id = ae.actor_user_id
      WHERE ae.target_type = 'inspection' AND ae.target_id = ?
        AND ae.event_type IN ('inspection.submitted', 'inspection.amended')
      ORDER BY ae.occurred_at ASC, ae.id ASC`,
    [inspectionId]
  );
  const auditLabels: Record<string, string> = {
    "inspection.submitted": "Inspection submitted",
    "inspection.amended": "Inspection amended"
  };
  for (const row of auditRows as Array<Record<string, unknown>>) {
    const event = String(row.event_type);
    entries.push({
      id: `audit-${row.id}`,
      event,
      label: auditLabels[event] ?? event,
      actor: row.actor_email ? String(row.actor_email) : null,
      actorUserId: row.actor_user_id === null || row.actor_user_id === undefined ? null : Number(row.actor_user_id),
      timestamp: String(row.occurred_at),
      remarks: null,
      previousStatus: null,
      newStatus: null
    });
  }

  const [reportRows] = await pool.execute(
    `SELECT r.id, r.report_number, r.created_at, r.created_by_user_id, u.email AS actor_email
       FROM reports r
       LEFT JOIN users u ON u.id = r.created_by_user_id
      WHERE r.inspection_id = ?
      ORDER BY r.created_at ASC, r.id ASC`,
    [inspectionId]
  );
  for (const row of reportRows as Array<Record<string, unknown>>) {
    entries.push({
      id: `report-${row.id}`,
      event: "report.generated",
      label: `Report generated (${row.report_number ?? `draft #${row.id}`})`,
      actor: row.actor_email ? String(row.actor_email) : null,
      actorUserId: row.created_by_user_id === null || row.created_by_user_id === undefined ? null : Number(row.created_by_user_id),
      timestamp: String(row.created_at),
      remarks: null,
      previousStatus: null,
      newStatus: null
    });
  }

  return entries.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

export async function getSubmittedInspectionDetail(viewer: Viewer, inspectionId: number) {
  const scope = await resolveSubmittedViewer(viewer);
  const scoped = scopeSql(scope);
  const pool = getPool();
  const [rows] = await pool.execute(
    `${INSPECTION_SELECT}${scoped.sql} AND i.id = ? LIMIT 1`,
    [...scoped.params, inspectionId]
  );
  const row = (rows as SubmittedInspectionRow[])[0];
  if (!row) throw new Error("NOT_FOUND");

  const findingRows = await listFindings(inspectionId);
  const evidenceRows = await listEvidenceRegister(inspectionId);
  const checklistRows = await listInspectionItems(inspectionId);
  const findings = [];
  for (const finding of findingRows) {
    const correctiveActions = await listCorrectiveActions(finding.id);
    const relatedEvidence = evidenceRows.filter((entry) => entry.findingIds.includes(finding.id) || entry.findingId === finding.id);
    const requiresAttention =
      ["high", "critical"].includes(finding.severity) ||
      ["open", "in_progress", "resolved_pending_verification"].includes(finding.status) ||
      relatedEvidence.some((entry) => ["warning", "review_required", "unverified"].includes(entry.verificationStatus));
    findings.push({
      ...finding,
      workflowStatus: finding.status,
      status: finding.manualStatus || finding.status,
      correctiveActions,
      evidenceIds: relatedEvidence.map((entry) => entry.id),
      requiresAttention
    });
  }

  const [attendanceRows] = await pool.execute(
    `SELECT ef.id AS evidence_file_id, ef.original_filename, ef.content_type, ef.evidence_type,
            ef.created_at, ef.uploaded_by_user_id, u.email AS uploaded_by_email, e.full_name AS uploaded_by_name,
            ce.event_type, ce.server_recorded_at, ce.latitude, ce.longitude
       FROM checkin_events ce
       JOIN evidence_files ef ON ef.checkin_event_id = ce.id
       LEFT JOIN users u ON u.id = ef.uploaded_by_user_id
       LEFT JOIN employees e ON e.user_id = u.id
      WHERE ce.visit_id = ? AND ce.event_type IN ('check_in', 'check_out')
      ORDER BY ce.server_recorded_at ASC`,
    [Number(row.visit_id)]
  );

  const [attendanceTimings] = await pool.execute(
    `SELECT ci.server_recorded_at AS check_in_at, co.server_recorded_at AS check_out_at,
            (TIMESTAMPDIFF(SECOND, ci.server_recorded_at, co.server_recorded_at) / 60.0) AS duration_minutes,
            ci.latitude AS check_in_latitude, ci.longitude AS check_in_longitude, ci.accuracy_meters AS check_in_accuracy,
            co.latitude AS check_out_latitude, co.longitude AS check_out_longitude, co.accuracy_meters AS check_out_accuracy
       FROM checkin_events ci
       LEFT JOIN checkin_events co ON co.visit_id = ci.visit_id AND co.event_type = 'check_out'
      WHERE ci.visit_id = (SELECT visit_id FROM inspections WHERE id = ?) AND ci.event_type = 'check_in'
      LIMIT 1`,
    [inspectionId]
  );

  const [visitRows] = await pool.execute(
    `SELECT v.planned_start, v.planned_end, v.status AS visit_status,
            c.email AS client_email, c.phone AS client_phone,
            s.address AS site_address, s.city AS site_city, s.country AS site_country,
            e.work_email AS auditor_email, submitter.email AS submitted_by_email
       FROM inspections i
       JOIN site_visits v ON v.id = i.visit_id
       JOIN sites s ON s.id = i.site_id
       JOIN clients c ON c.id = s.client_id
       LEFT JOIN employees e ON e.id = i.employee_id
       LEFT JOIN users submitter ON submitter.id = i.submitted_by_user_id
      WHERE i.id = ? LIMIT 1`,
    [inspectionId]
  );
  const visit = (visitRows as Array<Record<string, unknown>>)[0] ?? {};

  const [reviewerRows] = await pool.execute(
    `SELECT u.email FROM users u LEFT JOIN employees e ON e.user_id = u.id WHERE u.id = ? LIMIT 1`,
    [row.reviewed_by_user_id ?? -1]
  );
  const reviewerEmail = (reviewerRows as Array<{ email: string }>)[0]?.email ?? null;

  const base = mapSubmittedInspection(row, viewer);
  const report = row.report_id === null ? null : {
    id: Number(row.report_id),
    reportNumber: row.report_number,
    status: row.report_status ?? "draft",
    statusLabel: REPORT_STATUS_LABELS[row.report_status ?? "draft"] ?? row.report_status,
    generatedAt: row.report_created_at ? String(row.report_created_at) : null,
    currentRevisionId: row.current_revision_id === null ? null : Number(row.current_revision_id),
    previewUrl: row.current_revision_id === null ? null : `/api/reports/revisions/${row.current_revision_id}/preview`,
    pdfUrl: row.current_revision_id === null ? null : `/api/reports/revisions/${row.current_revision_id}/download/pdf`,
    docxUrl: `/api/submitted-inspections/${inspectionId}/report/docx`
  };

  return {
    role: scope.role,
    inspection: {
      ...base,
      summary: row.summary ?? null,
      notes: row.notes ?? null,
      visitId: row.visit_id ?? null,
      clientEmail: visit.client_email ?? null,
      clientPhone: visit.client_phone ?? null,
      siteAddress: visit.site_address ?? null,
      siteCity: visit.site_city ?? null,
      siteCountry: visit.site_country ?? null,
      auditorEmail: visit.auditor_email ?? null,
      submittedByEmail: visit.submitted_by_email ?? null,
      visitPlannedStart: visit.planned_start ? String(visit.planned_start) : null,
      visitPlannedEnd: visit.planned_end ? String(visit.planned_end) : null,
      visitStatus: visit.visit_status ? String(visit.visit_status) : null,
      reportDownloadUrl: `/api/submitted-inspections/${inspectionId}/report/docx`
    },
    findings,
    checklist: checklistRows.map((item) => ({
      id: item.id,
      section: item.category ?? "General",
      question: item.description,
      response: item.result,
      observedCondition: item.observedCondition ?? null,
      remarks: item.notes ?? null,
      completionStatus: item.result === "requires_review" ? "Requires review" : "Complete",
      evidenceIds: evidenceRows.filter((entry) => entry.inspectionItemId === item.id).map((entry) => entry.id)
    })),
    inspectionItems: checklistRows,
    evidence: evidenceRows.map((entry) => ({
      ...entry,
      group: entry.findingIds.length > 0 ? `finding-${Math.min(...entry.findingIds)}` : "general",
      fullSizeUrl: `/api/evidence/${entry.evidenceFileId}`
    })),
    attendanceEvidence: (attendanceRows as Array<Record<string, unknown>>).map((entry) => ({
      evidenceFileId: Number(entry.evidence_file_id),
      type: String(entry.evidence_type),
      originalFilename: String(entry.original_filename),
      contentType: String(entry.content_type),
      capturedAt: entry.server_recorded_at instanceof Date ? entry.server_recorded_at.toISOString() : (entry.server_recorded_at ? String(entry.server_recorded_at) : (entry.created_at instanceof Date ? entry.created_at.toISOString() : String(entry.created_at))),
      uploadedBy: entry.uploaded_by_name ? String(entry.uploaded_by_name) : (entry.uploaded_by_email ? String(entry.uploaded_by_email) : null),
      fullSizeUrl: `/api/evidence/${entry.evidence_file_id}`
    })),
    attendance: (() => {
      const timing = (attendanceTimings as Array<Record<string, unknown>>)[0] ?? {};
      return {
        checkInAt: timing.check_in_at instanceof Date ? timing.check_in_at.toISOString() : (timing.check_in_at ? String(timing.check_in_at) : null),
        checkOutAt: timing.check_out_at instanceof Date ? timing.check_out_at.toISOString() : (timing.check_out_at ? String(timing.check_out_at) : null),
        durationMinutes: timing.duration_minutes === null || timing.duration_minutes === undefined
          ? null : Number(timing.duration_minutes)
      };
    })(),
    report,
    review: {
      status: base.reviewStatus,
      statusLabel: base.reviewStatusLabel,
      startedAt: base.reviewStartedAt,
      reviewedByUserId: base.reviewedByUserId,
      reviewedByEmail: reviewerEmail,
      reviewedAt: base.reviewedAt,
      remarks: base.reviewRemarks,
      amendmentSubmissionNo: base.amendmentSubmissionNo
    },
    reviewHistory: await reviewHistory(inspectionId),
    reviewStatus: base.reviewStatus,
    reviewStatusLabel: base.reviewStatusLabel
  };
}

export async function assertSubmittedInspectionAccess(viewer: Viewer, inspectionId: number): Promise<void> {
  await getSubmittedInspectionDetail(viewer, inspectionId);
}

async function notifyReviewParty(input: {
  inspectionId: number;
  decision: InspectionReviewDecision;
  reviewId: number;
  siteName: string;
  recipientIds: number[];
}): Promise<void> {
  const titles: Record<InspectionReviewDecision, string> = {
    approve: "Inspection approved",
    request_amendment: "Inspection amendment requested",
    reject: "Inspection rejected"
  };
  const messages: Record<InspectionReviewDecision, string> = {
    approve: `Inspection #${input.inspectionId} for ${input.siteName} has been approved by management.`,
    request_amendment: `Management has requested amendments to inspection #${input.inspectionId} for ${input.siteName}.`,
    reject: `Inspection #${input.inspectionId} for ${input.siteName} has been rejected by management.`
  };
  for (const userId of [...new Set(input.recipientIds.filter((id) => Number.isInteger(id) && id > 0))]) {
    await createNotification({
      userId,
      title: titles[input.decision],
      message: messages[input.decision],
      notificationType: `inspection_review_${input.decision}`,
      relatedType: "inspection",
      relatedId: input.inspectionId,
      dedupeKey: `inspection-review-${input.decision}:${input.inspectionId}:${input.reviewId}:user:${userId}`
    });
  }
}

export async function startSubmittedInspectionReview(viewer: Viewer, inspectionId: number): Promise<void> {
  const scope = await resolveSubmittedViewer(viewer);
  if (scope.role !== "admin" || !viewer.permissions.includes("inspections.review")) throw new Error("FORBIDDEN");
  const pool = getPool();
  const connection = await pool.getConnection();
  let committed = false;
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      "SELECT review_status, review_started_at FROM inspections WHERE id = ? AND status IN ('submitted','amended') FOR UPDATE",
      [inspectionId]
    );
    const current = (rows as Array<{ review_status: InspectionReviewStatus; review_started_at: string | null }>)[0];
    if (!current) throw new Error("NOT_FOUND");
    if (current.review_status !== "under_review" || current.review_started_at) {
      await connection.rollback();
      committed = true;
      return;
    }
    await connection.execute("UPDATE inspections SET review_started_at = CURRENT_TIMESTAMP WHERE id = ?", [inspectionId]);
    await connection.execute(
      `INSERT INTO inspection_reviews (inspection_id, decision, actor_user_id, previous_review_status, new_review_status)
       VALUES (?, 'review_started', ?, 'under_review', 'under_review')`,
      [inspectionId, viewer.userId]
    );
    await connection.execute(
      `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata)
       VALUES (?, 'inspection.review_started', 'inspection', ?, ?)`,
      [viewer.userId, inspectionId, JSON.stringify({})]
    );
    await connection.commit();
    committed = true;
  } finally {
    if (!committed) await connection.rollback();
    connection.release();
  }
}

export async function decideSubmittedInspection(viewer: Viewer, inspectionId: number, decision: InspectionReviewDecision, input: ReviewDecisionInput) {
  const scope = await resolveSubmittedViewer(viewer);
  if (scope.role !== "admin" || !viewer.permissions.includes("inspections.approve")) throw new Error("FORBIDDEN");
  const remarks = (input.remarks ?? "").trim();
  if (decision !== "approve" && !remarks) throw new Error("REMARKS_REQUIRED");
  const findingIds = Array.isArray(input.findingIds) ? input.findingIds.filter((id) => Number.isInteger(id)) : [];
  const checklistItemIds = Array.isArray(input.checklistItemIds) ? input.checklistItemIds.filter((id) => Number.isInteger(id)) : [];

  const pool = getPool();
  const connection = await pool.getConnection();
  let committed = false;
  let reviewId = 0;
  let recipients: number[] = [];
  let siteName = "site";
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT i.review_status, i.review_started_at, s.name AS site_name
         FROM inspections i JOIN sites s ON s.id = i.site_id
        WHERE i.id = ? AND i.status IN ('submitted','amended') FOR UPDATE`,
      [inspectionId]
    );
    const current = (rows as Array<{ review_status: InspectionReviewStatus; review_started_at: string | null; site_name: string }>)[0];
    if (!current) throw new Error("NOT_FOUND");
    if (current.review_status !== "under_review") throw new Error("CONFLICT");
    siteName = current.site_name;

    const nextStatus: InspectionReviewStatus = decision === "approve"
      ? "approved" : decision === "reject" ? "rejected" : "amendment_requested";
    const reviewDecision = decision === "approve"
      ? "approved" : decision === "reject" ? "rejected" : "amendment_requested";
    const auditEvent = decision === "approve"
      ? "inspection.review_approved"
      : decision === "reject" ? "inspection.review_rejected" : "inspection.review_amendment_requested";

    if (decision === "request_amendment") {
      await connection.execute(
        `UPDATE inspections
            SET status = 'amended', review_status = ?, review_remarks = ?,
                review_started_at = COALESCE(review_started_at, CURRENT_TIMESTAMP),
                reviewed_by_user_id = ?, reviewed_at = CURRENT_TIMESTAMP, updated_by_user_id = ?
          WHERE id = ?`,
        [nextStatus, remarks, viewer.userId, viewer.userId, inspectionId]
      );
    } else {
      await connection.execute(
        `UPDATE inspections
            SET review_status = ?, review_remarks = ?,
                review_started_at = COALESCE(review_started_at, CURRENT_TIMESTAMP),
                reviewed_by_user_id = ?, reviewed_at = CURRENT_TIMESTAMP
          WHERE id = ?`,
        [nextStatus, remarks || null, viewer.userId, inspectionId]
      );
    }

    const [reviewResult] = await connection.execute(
      `INSERT INTO inspection_reviews
        (inspection_id, decision, actor_user_id, previous_review_status, new_review_status, remarks, finding_ids, checklist_item_ids)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [inspectionId, reviewDecision, viewer.userId, current.review_status, nextStatus, remarks || null,
        JSON.stringify(findingIds), JSON.stringify(checklistItemIds)]
    );
    reviewId = (reviewResult as { insertId: number }).insertId;

    await connection.execute(
      `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata)
       VALUES (?, ?, 'inspection', ?, ?)`,
      [viewer.userId, auditEvent, inspectionId, JSON.stringify({
        previousReviewStatus: current.review_status,
        newReviewStatus: nextStatus,
        reviewId,
        remarks: remarks || null
      })]
    );

    const [recipientRows] = await connection.execute(
      `SELECT DISTINCT u.id
         FROM users u
         LEFT JOIN employees e ON e.user_id = u.id
        WHERE u.account_status = 'active'
          AND (e.id = (SELECT employee_id FROM inspections WHERE id = ?)
               OR u.id = (SELECT submitted_by_user_id FROM inspections WHERE id = ?))`,
      [inspectionId, inspectionId]
    );
    recipients = (recipientRows as Array<{ id: number }>).map((row) => row.id);
    await connection.commit();
    committed = true;
  } finally {
    if (!committed) await connection.rollback();
    connection.release();
  }

  await notifyReviewParty({ inspectionId, decision, reviewId, siteName, recipientIds: recipients });
  return getSubmittedInspectionDetail(viewer, inspectionId);
}
