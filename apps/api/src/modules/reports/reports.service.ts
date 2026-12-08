import { createHash } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  PageOrientation,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType
} from "docx";
import PDFDocument from "pdfkit";
import { getEvidenceStorageKey } from "../../checkin/checkin.service.js";
import { resolveEvidencePath } from "../../checkin/storage.js";
import { getPool } from "../../db/pool.js";
import { recordAuditEvent } from "../../audit/audit.js";
import { env } from "../../config/env.js";
import { createNotification } from "../notifications/notifications.service.js";
import { listInspectionItems, listEvidenceRegister } from "../inspections/inspections.service.js";


export interface ReportMetadata {
  title: string;
  executiveSummary: string;
  scope: string;
  methodology: string;
  observations: string;
  keyRisks: string;
  recommendations: string;
  conclusion: string;
  signOffName: string;
  signOffRole: string;
}

export interface ReportData {
  correctionReason?: string;
  reportMetadata?: ReportMetadata;
  reportNumber: string;
  revisionNumber: number;
  client: { name: string; email: string | null; phone: string | null; address: string | null };
  site: { name: string; code: string; address: string | null; city: string | null; country: string | null };
  visit: { id: number; plannedStart: string; plannedEnd: string; status: string };
  inspection: { id: number; status: string; inspectionDate: string; submittedAt: string | null; summary: string | null; notes: string | null };
  auditor: { fullName: string; email: string | null };
  findings: Array<{ id: number; title: string; description: string; comments: string | null; severity: string; status: string; category: string | null }>;
  correctiveActions: Array<{ id: number; findingId: number; actionText: string; status: string; targetDate: string | null; ownerUserId: number | null }>;
  evidenceCount: number;
  inspectionItems: Array<{ id: number; category: string | null; description: string; observedCondition: string | null; result: string; notes: string | null }>;
  evidenceEntries: Array<{
    id: number;
    evidenceFileId: number;
    findingId: number | null;
    findingIds: number[];
    findingTitles: string[];
    findingComments: string[];
    inspectionItemId: number | null;
    description: string | null;
    remark: string | null;
    originalFilename: string;
    contentType: string;
    sizeBytes: number;
    sha256Hash: string;
    captureMethod: string;
    captureTimestamp: string | null;
    gpsLatitude: number | null;
    gpsLongitude: number | null;
    browserLatitude: number | null;
    browserLongitude: number | null;
    browserAccuracy: number | null;
    cameraMake: string | null;
    cameraModel: string | null;
    imageWidth: number | null;
    imageHeight: number | null;
    verificationStatus: string;
    verificationReason: string | null;
    createdAt: string;
    storageKey: string | null;
  }>;
  attendance: {
    checkInAt: string | null;
    checkOutAt: string | null;
    durationMinutes: number | null;
    checkInEvidenceId: number | null;
    checkOutEvidenceId: number | null;
    checkInStorageKey: string | null;
    checkOutStorageKey: string | null;
    checkInLatitude: number | null;
    checkInLongitude: number | null;
    checkInAccuracy: number | null;
  };
}

export interface ReportRecord {
  id: number;
  reportNumber: string;
  inspectionId: number;
  siteId: number;
  clientId: number;
  status: "draft" | "submitted" | "changes_requested" | "approved" | "issued";
  currentRevisionId: number | null;
  createdByUserId: number;
  sharedAt: string | null;
  sharedByUserId: number | null;
  sharedToClientId: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface RevisionRecord {
  id: number;
  reportId: number;
  revisionNumber: number;
  status: "draft" | "submitted" | "changes_requested" | "approved" | "issued";
  previousRevisionId: number | null;
  correctionReason: string | null;
  preparedByUserId: number;
  submittedAt: string | null;
  reviewStartedAt: string | null;
  reviewStartedByUserId: number | null;
  reviewedByUserId: number | null;
  reviewComments: string | null;
  approvedByUserId: number | null;
  approvedAt: string | null;
  issuedByUserId: number | null;
  issuedAt: string | null;
  wordStorageKey: string | null;
  pdfStorageKey: string | null;
  wordSha256: string | null;
  pdfSha256: string | null;
  createdAt: string;
}

function toLocalISOString(value: unknown): string {
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return String(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function mapReport(row: Record<string, unknown>): ReportRecord {
  return {
    id: row.id as number,
    reportNumber: row.report_number as string,
    inspectionId: row.inspection_id as number,
    siteId: row.site_id as number,
    clientId: row.client_id as number,
    status: row.status as ReportRecord["status"],
    currentRevisionId: row.current_revision_id as number | null,
    createdByUserId: row.created_by_user_id as number,
    sharedAt: row.shared_at ? String(row.shared_at) : null,
    sharedByUserId: row.shared_by_user_id as number | null,
    sharedToClientId: row.shared_to_client_id as number | null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

function mapRevision(row: Record<string, unknown>): RevisionRecord {
  return {
    id: row.id as number,
    reportId: row.report_id as number,
    revisionNumber: row.revision_number as number,
    status: row.status as RevisionRecord["status"],
    previousRevisionId: row.previous_revision_id as number | null,
    correctionReason: row.correction_reason as string | null,
    preparedByUserId: row.prepared_by_user_id as number,
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    reviewStartedAt: row.review_started_at ? String(row.review_started_at) : null,
    reviewStartedByUserId: row.review_started_by_user_id as number | null,
    reviewedByUserId: row.reviewed_by_user_id as number | null,
    reviewComments: row.review_comments as string | null,
    approvedByUserId: row.approved_by_user_id as number | null,
    approvedAt: row.approved_at ? String(row.approved_at) : null,
    issuedByUserId: row.issued_by_user_id as number | null,
    issuedAt: row.issued_at ? String(row.issued_at) : null,
    wordStorageKey: row.word_storage_key as string | null,
    pdfStorageKey: row.pdf_storage_key as string | null,
    wordSha256: row.word_sha256 as string | null,
    pdfSha256: row.pdf_sha256 as string | null,
    createdAt: String(row.created_at)
  };
}

type DbValue = string | number | boolean | Date | Buffer | null;

export class ReportError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 400, code = "VALIDATION_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface ReportViewer {
  userId: number;
  roles: string[];
  permissions: string[];
}

type ReportScope = { all: true } | { all: false; employeeId: number | null };

function hasPermission(viewer: ReportViewer, permission: string): boolean {
  return viewer.permissions.includes(permission);
}

async function resolveReportScope(viewer: ReportViewer): Promise<ReportScope> {
  if (hasPermission(viewer, "reports.read")) return { all: true };
  if (!hasPermission(viewer, "reports.read_own")) {
    throw new ReportError("You do not have permission to view reports.", 403, "FORBIDDEN");
  }
  const pool = getPool();
  const [rows] = await pool.execute("SELECT id FROM employees WHERE user_id = ? LIMIT 1", [viewer.userId]);
  return { all: false, employeeId: (rows as Array<{ id: number }>)[0]?.id ?? null };
}

async function reportEmployeeId(reportId: number): Promise<number | null> {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT i.employee_id FROM reports r JOIN inspections i ON i.id = r.inspection_id WHERE r.id = ? LIMIT 1`,
    [reportId]
  );
  const value = (rows as Array<{ employee_id: number | null }>)[0]?.employee_id;
  return value === undefined || value === null ? null : Number(value);
}

export async function assertReportView(reportId: number, viewer: ReportViewer): Promise<void> {
  const scope = await resolveReportScope(viewer);
  if (scope.all) return;
  const ownerEmployeeId = await reportEmployeeId(reportId);
  if (!scope.employeeId || ownerEmployeeId !== scope.employeeId) {
    throw new ReportError("You do not have permission to view this report.", 403, "FORBIDDEN");
  }
}

async function assertReportPreparation(reportId: number, viewer: ReportViewer): Promise<void> {
  const scope = await resolveReportScope(viewer);
  if (scope.all || hasPermission(viewer, "reports.review") || hasPermission(viewer, "reports.correct")) return;
  const ownerEmployeeId = await reportEmployeeId(reportId);
  if (!scope.employeeId || ownerEmployeeId !== scope.employeeId) {
    throw new ReportError("You do not have permission to work on this report.", 403, "FORBIDDEN");
  }
}

async function reportOwnerUserIds(reportId: number): Promise<number[]> {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT DISTINCT uid AS id FROM (
       SELECT r.created_by_user_id AS uid FROM reports r WHERE r.id = ?
       UNION
       SELECT rev.prepared_by_user_id AS uid FROM reports r JOIN report_revisions rev ON rev.id = r.current_revision_id WHERE r.id = ?
     ) owners WHERE uid IS NOT NULL`,
    [reportId, reportId]
  );
  return (rows as Array<{ id: number }>).map((row) => Number(row.id));
}

async function usersWithPermissions(permissions: string[]): Promise<number[]> {
  if (permissions.length === 0) return [];
  const pool = getPool();
  const placeholders = permissions.map(() => "?").join(",");
  const [rows] = await pool.execute(
    `SELECT DISTINCT ur.user_id AS id
       FROM user_roles ur
       JOIN role_permissions rp ON rp.role_id = ur.role_id
       JOIN permissions p ON p.id = rp.permission_id
       JOIN users u ON u.id = ur.user_id
      WHERE p.permission_key IN (${placeholders}) AND u.account_status = 'active'`,
    permissions
  );
  return (rows as Array<{ id: number }>).map((row) => Number(row.id));
}

async function clientUserIds(clientId: number): Promise<number[]> {
  const pool = getPool();
  const [rows] = await pool.execute(
    "SELECT id FROM users WHERE client_id = ? AND account_status = 'active'",
    [clientId]
  );
  return (rows as Array<{ id: number }>).map((row) => Number(row.id));
}

async function notifyReportUsers(options: {
  reportId: number;
  userIds: number[];
  actorUserId: number;
  title: string;
  message: string;
  notificationType: string;
  dedupeKey: string;
}): Promise<void> {
  const recipientIds = [...new Set(options.userIds.map(Number))].filter((id) => id !== options.actorUserId);
  for (const userId of recipientIds) {
    await createNotification({
      userId,
      title: options.title,
      message: options.message,
      notificationType: options.notificationType,
      relatedType: "report",
      relatedId: options.reportId,
      dedupeKey: `${options.dedupeKey}:${userId}`
    });
  }
}

function parseReportMetadata(value: unknown): ReportMetadata | null {
  if (!value || typeof value !== "object") return null;
  return value as ReportMetadata;
}

async function getRevisionData(revisionId: number): Promise<ReportData | null> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT snapshot_json FROM report_revisions WHERE id = ? LIMIT 1", [revisionId]);
  const value = (rows as Array<{ snapshot_json: string | null }>)[0]?.snapshot_json;
  if (!value) return null;
  try {
    return JSON.parse(value) as ReportData;
  } catch {
    return null;
  }
}

function defaultReportMetadata(data: Omit<ReportData, "reportMetadata">): ReportMetadata {
  return {
    title: "Site Audit Report",
    executiveSummary: data.inspection.summary ?? "",
    scope: "",
    methodology: "",
    observations: data.inspection.notes ?? "",
    keyRisks: "",
    recommendations: data.correctiveActions.map((action) => action.actionText).join("\n"),
    conclusion: "",
    signOffName: data.auditor.fullName,
    signOffRole: "Auditor"
  };
}

export async function buildReportData(reportNumber: string, revisionNumber: number, inspectionId: number): Promise<ReportData> {
  const pool = getPool();

  const [inspRows] = await pool.execute("SELECT * FROM inspections WHERE id = ? LIMIT 1", [inspectionId]);
  const inspection = (inspRows as Record<string, unknown>[])[0];
  if (!inspection) throw new Error("Inspection not found.");

  const [visitRows] = await pool.execute("SELECT * FROM site_visits WHERE id = ? LIMIT 1", [inspection.visit_id as number]);
  const visit = (visitRows as Record<string, unknown>[])[0];
  if (!visit) throw new Error("Visit not found.");

  const [siteRows] = await pool.execute("SELECT * FROM sites WHERE id = ? LIMIT 1", [inspection.site_id as number]);
  const site = (siteRows as Record<string, unknown>[])[0];
  if (!site) throw new Error("Site not found.");

  const [clientRows] = await pool.execute("SELECT * FROM clients WHERE id = ? LIMIT 1", [site.client_id as number]);
  const client = (clientRows as Record<string, unknown>[])[0];
  if (!client) throw new Error("Client not found.");

  const [empRows] = await pool.execute("SELECT full_name, work_email FROM employees WHERE id = ? LIMIT 1", [inspection.employee_id as number]);
  const emp = (empRows as Record<string, unknown>[])[0];

  const [findingRows] = await pool.execute("SELECT * FROM findings WHERE inspection_id = ? ORDER BY id ASC", [inspectionId]);
  const findings = (findingRows as Record<string, unknown>[]).map((f) => ({
    id: f.id as number,
    title: f.title as string,
    description: f.description as string,
    comments: (f.comments as string | null) ?? null,
    severity: f.severity as string,
    status: ((f.manual_status as string | null) || (f.status as string)),
    category: f.category as string | null
  }));

  const findingIds = findings.map((f) => f.id);
  let correctiveActions: ReportData["correctiveActions"] = [];
  if (findingIds.length > 0) {
    const placeholders = findingIds.map(() => "?").join(",");
    const [actionRows] = await pool.execute(`SELECT * FROM corrective_actions WHERE finding_id IN (${placeholders}) ORDER BY id ASC`, findingIds);
    correctiveActions = (actionRows as Record<string, unknown>[]).map((a) => ({
      id: a.id as number,
      findingId: a.finding_id as number,
      actionText: a.action_text as string,
      status: a.status as string,
      targetDate: a.target_date ? String(a.target_date) : null,
      ownerUserId: a.owner_user_id as number | null
    }));
  }

  const [evidenceRows] = await pool.execute(
    `SELECT COUNT(*) AS total FROM inspection_evidence WHERE inspection_id = ?`,
    [inspectionId]
  );
  const evidenceCount = (evidenceRows as Array<{ total: number }>)[0]?.total ?? 0;

  const inspectionItems = await listInspectionItems(inspectionId);
  const evidenceEntries = await listEvidenceRegister(inspectionId);
  const evidenceWithKeys = await Promise.all(evidenceEntries.map(async (e) => {
    const storageKey = await getEvidenceStorageKey(e.evidenceFileId);
    return { ...e, storageKey };
  }));
  const findingById = new Map(findings.map((finding) => [finding.id, finding]));

  // Attendance / check-in / check-out data for the linked visit.
  const [checkinRows] = await pool.execute(
    `SELECT ci.server_recorded_at AS checkInAt, co.server_recorded_at AS checkOutAt,
            (TIMESTAMPDIFF(SECOND, ci.server_recorded_at, co.server_recorded_at) / 60.0) AS durationMinutes,
            ci.latitude AS ciLat, ci.longitude AS ciLon, ci.accuracy_meters AS ciAcc,
            (SELECT ef.id FROM evidence_files ef WHERE ef.checkin_event_id = ci.id LIMIT 1) AS checkInEvidenceId,
            (SELECT ef.id FROM evidence_files ef WHERE ef.checkin_event_id = co.id LIMIT 1) AS checkOutEvidenceId
     FROM checkin_events ci
     LEFT JOIN checkin_events co ON co.visit_id = ci.visit_id AND co.event_type = 'check_out'
     WHERE ci.visit_id = ? AND ci.event_type = 'check_in'
     LIMIT 1`,
    [inspection.visit_id as number]
  );
  const checkinRow = (checkinRows as Record<string, unknown>[])[0];
  const checkInEvidenceId = checkinRow?.checkInEvidenceId ? Number(checkinRow.checkInEvidenceId) : null;
  const checkOutEvidenceId = checkinRow?.checkOutEvidenceId ? Number(checkinRow.checkOutEvidenceId) : null;
  const checkInStorageKey = checkInEvidenceId ? await getEvidenceStorageKey(checkInEvidenceId) : null;
  const checkOutStorageKey = checkOutEvidenceId ? await getEvidenceStorageKey(checkOutEvidenceId) : null;

  const data: ReportData = {
    reportMetadata: undefined,
    reportNumber,
    revisionNumber,
    client: {
      name: client.name as string,
      email: client.email as string | null,
      phone: client.phone as string | null,
      address: client.address as string | null
    },
    site: {
      name: site.name as string,
      code: site.site_code as string,
      address: site.address as string | null,
      city: site.city as string | null,
      country: site.country as string | null
    },
    visit: {
      id: visit.id as number,
      plannedStart: toLocalISOString(visit.planned_start),
      plannedEnd: toLocalISOString(visit.planned_end),
      status: visit.status as string
    },
    inspection: {
      id: inspection.id as number,
      status: inspection.status as string,
      inspectionDate: toLocalISOString(inspection.inspection_date),
      submittedAt: inspection.submitted_at ? toLocalISOString(inspection.submitted_at) : null,
      summary: inspection.summary as string | null,
      notes: inspection.notes as string | null
    },
    auditor: {
      fullName: (emp?.full_name as string) ?? "Unknown",
      email: (emp?.work_email as string) ?? null
    },
    findings,
    correctiveActions,
    evidenceCount,
    inspectionItems: inspectionItems.map((it) => ({
      id: it.id,
      category: it.category,
      description: it.description,
      observedCondition: it.observedCondition,
      result: it.result,
      notes: it.notes
    })),
    evidenceEntries: evidenceWithKeys.map((e) => ({
      id: e.id,
      evidenceFileId: e.evidenceFileId,
      findingId: e.findingId,
      findingIds: e.findingIds,
      findingTitles: e.findingIds.map((findingId) => findingById.get(findingId)?.title ?? `Finding ${findingId}`),
      findingComments: e.findingIds.map((findingId) => findingById.get(findingId)?.comments ?? ""),
      inspectionItemId: e.inspectionItemId,
      description: e.description,
      remark: e.remark,
      originalFilename: e.originalFilename,
      contentType: e.contentType,
      sizeBytes: e.sizeBytes,
      sha256Hash: e.sha256Hash,
      captureMethod: e.captureMethod,
      captureTimestamp: e.captureTimestamp ? toLocalISOString(e.captureTimestamp) : null,
      gpsLatitude: e.gpsLatitude,
      gpsLongitude: e.gpsLongitude,
      browserLatitude: e.browserLatitude,
      browserLongitude: e.browserLongitude,
      browserAccuracy: e.browserAccuracy,
      cameraMake: e.cameraMake,
      cameraModel: e.cameraModel,
      imageWidth: e.imageWidth,
      imageHeight: e.imageHeight,
      verificationStatus: e.verificationStatus,
      verificationReason: e.verificationReason,
      createdAt: toLocalISOString(e.createdAt),
      storageKey: e.storageKey
    })),
    attendance: {
      checkInAt: checkinRow?.checkInAt ? toLocalISOString(checkinRow.checkInAt) : null,
      checkOutAt: checkinRow?.checkOutAt ? toLocalISOString(checkinRow.checkOutAt) : null,
      durationMinutes: checkinRow?.durationMinutes !== undefined && checkinRow?.durationMinutes !== null ? Number(checkinRow.durationMinutes) : null,
      checkInEvidenceId,
      checkOutEvidenceId,
      checkInStorageKey,
      checkOutStorageKey,
      checkInLatitude: checkinRow?.ciLat !== undefined && checkinRow?.ciLat !== null ? Number(checkinRow.ciLat) : null,
      checkInLongitude: checkinRow?.ciLon !== undefined && checkinRow?.ciLon !== null ? Number(checkinRow.ciLon) : null,
      checkInAccuracy: checkinRow?.ciAcc !== undefined && checkinRow?.ciAcc !== null ? Number(checkinRow.ciAcc) : null
    }
  };
  data.reportMetadata = defaultReportMetadata(data);
  return data;
}

function getReportStorageRoot(): string {
  return path.resolve(process.cwd(), env.UPLOAD_DIR, "reports");
}

const DOCX_BORDER = { style: BorderStyle.SINGLE, size: 2, color: "CBD5E1" };
const DOCX_BORDERS = {
  top: DOCX_BORDER,
  bottom: DOCX_BORDER,
  left: DOCX_BORDER,
  right: DOCX_BORDER,
  insideHorizontal: DOCX_BORDER,
  insideVertical: DOCX_BORDER
};

function displayValue(value: string | number | null | undefined, fallback = "Not recorded"): string {
  if (value === null || value === undefined || value === "") return fallback;
  return String(value);
}

function displayDateTime(value: string | null | undefined): string {
  if (!value) return "Not recorded";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
}

function bodyParagraph(text: string, options: { bold?: boolean; color?: string; size?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType] } = {}): Paragraph {
  return new Paragraph({
    alignment: options.align,
    spacing: { after: 120 },
    children: [new TextRun({ text, bold: options.bold, color: options.color, size: options.size })]
  });
}

function labeledParagraph(label: string, value: string): Paragraph {
  return new Paragraph({
    spacing: { after: 45 },
    children: [
      new TextRun({ text: `${label}: `, bold: true, size: 18, color: "334155" }),
      new TextRun({ text: value, size: 18, color: "334155" })
    ]
  });
}

function sectionHeading(text: string): Paragraph {
  return new Paragraph({ text, heading: HeadingLevel.HEADING_1, keepNext: true, spacing: { before: 240, after: 120 } });
}

function metadataTable(rows: Array<[string, string]>): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: DOCX_BORDERS,
    rows: rows.map(([label, value]) => new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: 30, type: WidthType.PERCENTAGE },
          shading: { fill: "E2E8F0" },
          children: [new Paragraph({ children: [new TextRun({ text: label, bold: true, size: 19 })] })]
        }),
        new TableCell({
          width: { size: 70, type: WidthType.PERCENTAGE },
          children: [new Paragraph({ children: [new TextRun({ text: value, size: 19 })] })]
        })
      ]
    }))
  });
}

function dataTable(headers: string[], rows: string[][]): Table {
  const headerRow = new TableRow({
    cantSplit: true,
    tableHeader: true,
    children: headers.map((header) => new TableCell({
      shading: { fill: "1E293B" },
      children: [new Paragraph({ children: [new TextRun({ text: header, bold: true, color: "FFFFFF", size: 18 })] })]
    }))
  });
  const bodyRows = rows.length === 0
    ? [new TableRow({
        cantSplit: true,
        children: [new TableCell({
          columnSpan: headers.length,
          children: [new Paragraph({ children: [new TextRun({ text: "None recorded.", italics: true, size: 18 })] })]
        })]
      })]
    : rows.map((row) => new TableRow({
        cantSplit: true,
        children: headers.map((_header, index) => new TableCell({
          children: [new Paragraph({ children: [new TextRun({ text: displayValue(row[index], "—"), size: 18 })] })]
        }))
      }));
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: DOCX_BORDERS,
    rows: [headerRow, ...bodyRows]
  });
}

function imageTypeFor(contentType: string): "jpg" | "png" | "gif" | "bmp" | null {
  if (contentType === "image/jpeg") return "jpg";
  if (contentType === "image/png") return "png";
  if (contentType === "image/gif") return "gif";
  if (contentType === "image/bmp") return "bmp";
  return null;
}

function imageTransformation(entry: Pick<ReportData["evidenceEntries"][number], "imageWidth" | "imageHeight">): { width: number; height: number } {
  const sourceWidth = Number(entry.imageWidth) > 0 ? Number(entry.imageWidth) : 320;
  const sourceHeight = Number(entry.imageHeight) > 0 ? Number(entry.imageHeight) : 220;
  const scale = Math.min(320 / sourceWidth, 220 / sourceHeight);
  return { width: Math.max(80, Math.round(sourceWidth * scale)), height: Math.max(60, Math.round(sourceHeight * scale)) };
}

function imageParagraph(storageKey: string | null | undefined, contentType: string, dimensions: { imageWidth: number | null; imageHeight: number | null }, label: string): Paragraph {
  const type = imageTypeFor(contentType);
  if (!storageKey || !type) {
    return bodyParagraph(`${label}: image cannot be embedded (${displayValue(contentType, "unknown format")}).`, { color: "64748B", size: 18 });
  }
  try {
    const buffer = readFileSync(resolveEvidencePath(storageKey));
    return new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new ImageRun({ data: buffer, transformation: imageTransformation(dimensions), type })]
    });
  } catch {
    return bodyParagraph(`${label}: image file is unavailable.`, { color: "64748B", size: 18 });
  }
}

function photoBlock(
  title: string,
  image: Paragraph,
  metadata: string[],
  findings: Array<{ title: string; status: string; comments: string | null }>
): Table {
  const findingParagraphs: Paragraph[] = findings.length === 0
    ? [labeledParagraph("Linked findings", "None")]
    : findings.flatMap((finding, index) => [
        labeledParagraph(`Finding ${index + 1}`, `${finding.title} (${finding.status})`),
        labeledParagraph("Comments", displayValue(finding.comments, "No comments recorded"))
      ]);
  const metadataParagraphs: Paragraph[] = [
    new Paragraph({ children: [new TextRun({ text: title, bold: true, size: 20, color: "0F172A" })], spacing: { after: 60 } }),
    ...metadata.map((line) => {
      const separator = line.indexOf(":");
      return labeledParagraph(separator >= 0 ? line.slice(0, separator) : line, separator >= 0 ? line.slice(separator + 1).trim() : "");
    }),
    ...findingParagraphs
  ];
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: DOCX_BORDERS,
    rows: [new TableRow({
      cantSplit: true,
      children: [
        new TableCell({ width: { size: 42, type: WidthType.PERCENTAGE }, children: [image] }),
        new TableCell({ width: { size: 58, type: WidthType.PERCENTAGE }, children: metadataParagraphs })
      ]
    })]
  });
}

export async function renderInspectionDocx(data: ReportData): Promise<Buffer> {
  const reportMetadata = data.reportMetadata ?? defaultReportMetadata(data);
  const inspectionItems = data.inspectionItems.map((item) => [
    item.description,
    displayValue(item.observedCondition, "—"),
    item.result.replaceAll("_", " "),
    displayValue(item.notes, "—")
  ]);
  const findings = data.findings.map((finding) => [
    finding.title,
    finding.severity,
    finding.status.replaceAll("_", " "),
    finding.description,
    displayValue(finding.comments, "—")
  ]);
  const correctiveActions = data.correctiveActions.map((action) => [
    `Action ${action.id}`,
    `Finding ${action.findingId}`,
    action.actionText,
    action.status.replaceAll("_", " "),
    displayValue(action.targetDate, "—")
  ]);
  const evidenceBlocks: Array<Paragraph | Table> = data.evidenceEntries.flatMap((entry) => {
    const findingDetails = entry.findingIds.map((findingId, index) => ({
      title: entry.findingTitles[index] ?? `Finding ${findingId}`,
      status: "linked",
      comments: entry.findingComments[index] ?? null
    }));
    return [
      new Paragraph({
        text: `Photograph ${entry.id} — ${entry.originalFilename}`,
        heading: HeadingLevel.HEADING_2,
        keepNext: true,
        spacing: { before: 200, after: 80 }
      }),
      photoBlock(
        `Photo ${entry.id}`,
        imageParagraph(entry.storageKey, entry.contentType, entry, `Photo ${entry.id}`),
        [
          `Filename: ${entry.originalFilename}`,
          `Description: ${displayValue(entry.description, "No description recorded")}`,
          `Observation: ${displayValue(entry.remark, "No remark recorded")}`,
          `Capture method: ${entry.captureMethod}`,
          `Captured: ${displayDateTime(entry.captureTimestamp)}`,
          `Uploaded: ${displayDateTime(entry.createdAt)}`,
          `EXIF GPS: ${entry.gpsLatitude !== null && entry.gpsLongitude !== null ? `${entry.gpsLatitude}, ${entry.gpsLongitude}` : "Not available"}`,
          `Browser GPS: ${entry.browserLatitude !== null && entry.browserLongitude !== null ? `${entry.browserLatitude}, ${entry.browserLongitude}` : "Not available"}`,
          `Device: ${displayValue([entry.cameraMake, entry.cameraModel].filter(Boolean).join(" "), "Not available")}`,
          `Dimensions: ${entry.imageWidth && entry.imageHeight ? `${entry.imageWidth} x ${entry.imageHeight}` : "Not available"}`,
          `Verification: ${entry.verificationStatus.replaceAll("_", " ")}`,
          `Verification note: ${displayValue(entry.verificationReason, "None recorded")}`,
          `SHA-256: ${entry.sha256Hash}`
        ],
        findingDetails
      )
    ];
  });
  const attendanceBlocks: Array<Paragraph | Table> = [];
  if (data.attendance.checkInStorageKey) {
    attendanceBlocks.push(
      new Paragraph({ text: "Check-in photograph", heading: HeadingLevel.HEADING_2, keepNext: true }),
      photoBlock("Check-in photograph", imageParagraph(data.attendance.checkInStorageKey, "image/jpeg", { imageWidth: null, imageHeight: null }, "Check-in photograph"), [
        `Captured: ${displayDateTime(data.attendance.checkInAt)}`,
        `GPS: ${data.attendance.checkInLatitude !== null && data.attendance.checkInLongitude !== null ? `${data.attendance.checkInLatitude}, ${data.attendance.checkInLongitude}` : "Not available"}`,
        `Accuracy: ${displayValue(data.attendance.checkInAccuracy, "Not available")}`
      ], [])
    );
  }
  if (data.attendance.checkOutStorageKey) {
    attendanceBlocks.push(
      new Paragraph({ text: "Check-out photograph", heading: HeadingLevel.HEADING_2, keepNext: true }),
      photoBlock("Check-out photograph", imageParagraph(data.attendance.checkOutStorageKey, "image/jpeg", { imageWidth: null, imageHeight: null }, "Check-out photograph"), [
        `Captured: ${displayDateTime(data.attendance.checkOutAt)}`
      ], [])
    );
  }

  const document = new Document({
    styles: {
      default: {
        document: {
          run: { font: "Calibri", size: 22, color: "1E293B" },
          paragraph: { spacing: { after: 120, line: 276 } }
        },
        heading1: { run: { size: 30, bold: true, color: "0F172A" } },
        heading2: { run: { size: 24, bold: true, color: "1E293B" } },
        title: { run: { size: 44, bold: true, color: "0F172A" } }
      }
    },
    sections: [{
      properties: {
        page: {
          size: { width: 11906, height: 16838, orientation: PageOrientation.PORTRAIT },
          margin: { top: 1134, right: 1134, bottom: 1134, left: 1134, header: 567, footer: 567 }
        }
      },
      headers: {
        default: new Header({
          children: [new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [new TextRun({ text: `${data.reportNumber} · ${data.client.name}`, size: 16, color: "64748B" })]
          })]
        })
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                children: ["Confidential — Site Audit Management · Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES],
                size: 16,
                color: "64748B"
              })
            ]
          })]
        })
      },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 1200, after: 200 },
          children: [new TextRun({ text: "SITE AUDIT INSPECTION REPORT", bold: true, size: 44, color: "0F172A" })]
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 600 },
          children: [new TextRun({ text: data.reportNumber, size: 28, color: "475569" })]
        }),
        metadataTable([
          ["Client", data.client.name],
          ["Site", `${data.site.name}${data.site.code ? ` (${data.site.code})` : ""}`],
          ["Inspection", `INS-${data.inspection.id}`],
          ["Inspection date", displayDateTime(data.inspection.inspectionDate)],
          ["Auditor", data.auditor.fullName],
          ["Status", data.inspection.status.replaceAll("_", " ")],
          ["Generated", displayDateTime(new Date().toISOString())]
        ]),
        new Paragraph({ children: [new PageBreak()] }),
        sectionHeading("Report details"),
        metadataTable([
          ["Report reference", data.reportNumber],
          ["Revision", String(data.revisionNumber)],
          ["Visit", `VIS-${data.visit.id}`],
          ["Planned visit", `${displayDateTime(data.visit.plannedStart)} to ${displayDateTime(data.visit.plannedEnd)}`],
          ["Visit status", data.visit.status.replaceAll("_", " ")],
          ["Auditor email", displayValue(data.auditor.email)],
          ["Client email", displayValue(data.client.email)],
          ["Client phone", displayValue(data.client.phone)],
          ["Site address", displayValue([data.site.address, data.site.city, data.site.country].filter(Boolean).join(", "))],
          ["Submitted", displayDateTime(data.inspection.submittedAt)]
        ]),
        sectionHeading("Executive summary"),
        bodyParagraph(displayValue(reportMetadata.executiveSummary || data.inspection.summary, "No summary provided.")),
        sectionHeading("Purpose and scope"),
        bodyParagraph(displayValue(reportMetadata.scope, "Not recorded.")),
        sectionHeading("Methodology"),
        bodyParagraph(displayValue(reportMetadata.methodology, "Not recorded.")),
        sectionHeading("Observations"),
        bodyParagraph(displayValue(reportMetadata.observations || data.inspection.notes, "No additional observations recorded.")),
        sectionHeading("Key risks"),
        bodyParagraph(displayValue(reportMetadata.keyRisks, "No key risks recorded.")),
        sectionHeading("Recommendations"),
        bodyParagraph(displayValue(reportMetadata.recommendations, "No recommendations recorded.")),
        sectionHeading("Conclusion"),
        bodyParagraph(displayValue(reportMetadata.conclusion, "No conclusion recorded.")),
        sectionHeading("Inspection checklist"),
        dataTable(["Checklist item", "Observed condition", "Result", "Notes"], inspectionItems),
        sectionHeading("Findings"),
        dataTable(["Finding", "Severity", "Status", "Description", "Comments"], findings),
        sectionHeading("Corrective actions"),
        dataTable(["Action", "Finding", "Action required", "Status", "Target date"], correctiveActions),
        sectionHeading("Attendance"),
        metadataTable([
          ["Check-in", displayDateTime(data.attendance.checkInAt)],
          ["Check-out", displayDateTime(data.attendance.checkOutAt)],
          ["Working duration", data.attendance.durationMinutes !== null ? `${Math.round(data.attendance.durationMinutes)} minutes` : "Not available"],
          ["Check-in GPS", data.attendance.checkInLatitude !== null && data.attendance.checkInLongitude !== null ? `${data.attendance.checkInLatitude}, ${data.attendance.checkInLongitude}` : "Not available"]
        ]),
        sectionHeading("Photographic evidence"),
        bodyParagraph(`${data.evidenceEntries.length} inspection photograph(s) included with capture metadata and linked findings.`, { color: "475569" }),
        ...evidenceBlocks,
        ...(attendanceBlocks.length > 0 ? [sectionHeading("Attendance photographs"), ...attendanceBlocks] : []),
        sectionHeading("Prepared by and sign-off"),
        metadataTable([
          ["Auditor", data.auditor.fullName],
          ["Email", displayValue(data.auditor.email)],
          ["Sign-off name", displayValue(reportMetadata.signOffName, data.auditor.fullName)],
          ["Sign-off role", displayValue(reportMetadata.signOffRole, "Auditor")],
          ["Generated", displayDateTime(new Date().toISOString())]
        ]),
        bodyParagraph("This document was generated from the inspection register and includes all recorded findings and photographic evidence available at generation time.", { color: "64748B", size: 18 })
      ]
    }]
  });
  return Packer.toBuffer(document);
}

async function generateDocx(data: ReportData, storageKey: string): Promise<{ hash: string }> {
  const buffer = await renderInspectionDocx(data);
  const fullPath = path.join(getReportStorageRoot(), storageKey);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, buffer);
  return { hash: createHash("sha256").update(buffer).digest("hex") };
}
async function generatePdf(data: ReportData, storageKey: string): Promise<{ hash: string }> {
  const reportMetadata = data.reportMetadata ?? defaultReportMetadata(data);
  const doc = new PDFDocument({ size: "A4", margin: 50, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));

  const done = new Promise<Buffer>((resolve) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
  });

  const margin = 50;
  const pageWidth = doc.page.width;
  const contentWidth = pageWidth - margin * 2;
  const pageHeight = doc.page.height;
  const bottom = pageHeight - margin;

  const pad2 = (n: number) => String(n).padStart(2, "0");
  const fmtDateTime = (value: string | null | undefined) => {
    if (!value) return "Not available";
    const d = new Date(String(value).trim());
    if (Number.isNaN(d.getTime())) return String(value);
    return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  };
  const fmtDate = (value: string | null | undefined) => {
    if (!value) return "Not available";
    const d = new Date(String(value).trim());
    if (Number.isNaN(d.getTime())) return String(value);
    return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
  };

  const ensureSpace = (height: number) => {
    if (doc.y + height > bottom) doc.addPage();
  };

  const sectionTitle = (title: string) => {
    ensureSpace(30);
    doc.moveDown(0.5);
    doc.fontSize(13).fillColor("#1f3864").text(title);
    doc.moveTo(margin, doc.y + 2).lineTo(margin + contentWidth, doc.y + 2).strokeColor("#1f3864").stroke();
    doc.moveDown(0.4);
    doc.fillColor("black");
  };

  const labelValue = (label: string, value: string) => {
    doc.fontSize(10).text(`${label}: ${value}`);
  };

  // Cover
  doc.fontSize(14).fillColor("#1f3864").text("SCE / Site Audit Management", { align: "center" });
  doc.moveDown(0.5);
  doc.fontSize(24).text("Inspection Report", { align: "center" });
  doc.moveDown(1);
  doc.fontSize(11).fillColor("black");
  labelValue("Report Reference", data.reportNumber);
  labelValue("Revision", String(data.revisionNumber));
  labelValue("Scheduled Inspection Date", fmtDate(data.inspection.inspectionDate));
  labelValue("Report Generated", fmtDateTime(new Date().toISOString()));
  doc.moveDown(0.5);
  labelValue("Client", data.client.name);
  labelValue("Site", `${data.site.name} (${data.site.code})`);
  labelValue("Auditor", data.auditor.fullName);
  labelValue("Inspection Status", data.inspection.status);
  doc.addPage();

  // Client and Site Information
  sectionTitle("Client and Site Information");
  labelValue("Client Name", data.client.name);
  labelValue("Client Email", data.client.email ?? "Not available");
  labelValue("Client Phone", data.client.phone ?? "Not available");
  labelValue("Client Address", data.client.address ?? "Not available");
  labelValue("Site Name", data.site.name);
  labelValue("Site Code", data.site.code);
  labelValue("Site Address", [data.site.address, data.site.city, data.site.country].filter(Boolean).join(", ") || "Not available");
  labelValue("Auditor Name", data.auditor.fullName);
  labelValue("Auditor Email", data.auditor.email ?? "Not available");
  labelValue("Inspection Reference", `INS-${data.inspection.id}`);
  labelValue("Visit Reference", `VIS-${data.visit.id}`);

  // Inspection Summary
  sectionTitle("Inspection Summary");
  const totalItems = data.inspectionItems.length;
  const passed = data.inspectionItems.filter((i) => i.result === "compliant").length;
  const failed = data.inspectionItems.filter((i) => i.result === "non_compliant").length;
  const pending = totalItems - passed - failed;
  const sevCounts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of data.findings) {
    const s = f.severity.toLowerCase();
    if (s in sevCounts) sevCounts[s as keyof typeof sevCounts]++;
  }
  labelValue("Total Checklist Items", String(totalItems));
  labelValue("Passed Items", String(passed));
  labelValue("Failed Items", String(failed));
  labelValue("Pending / Other Items", String(pending));
  labelValue("Total Findings", String(data.findings.length));
  labelValue("Critical Findings", String(sevCounts.critical));
  labelValue("High Findings", String(sevCounts.high));
  labelValue("Medium Findings", String(sevCounts.medium));
  labelValue("Low Findings", String(sevCounts.low));
  labelValue("Total Evidence Records", String(data.evidenceEntries.length));
  if (data.inspection.summary) labelValue("Inspection Summary", data.inspection.summary);
  if (data.inspection.notes) labelValue("Inspection Notes", data.inspection.notes);
  sectionTitle("Executive Summary");
  doc.fontSize(10).text(reportMetadata.executiveSummary || data.inspection.summary || "No summary provided.");
  sectionTitle("Purpose and Scope");
  doc.fontSize(10).text(reportMetadata.scope || "Not recorded.");
  sectionTitle("Methodology");
  doc.fontSize(10).text(reportMetadata.methodology || "Not recorded.");
  sectionTitle("Observations");
  doc.fontSize(10).text(reportMetadata.observations || data.inspection.notes || "No additional observations recorded.");
  sectionTitle("Key Risks");
  doc.fontSize(10).text(reportMetadata.keyRisks || "No key risks recorded.");
  sectionTitle("Recommendations");
  doc.fontSize(10).text(reportMetadata.recommendations || "No recommendations recorded.");
  sectionTitle("Conclusion");
  doc.fontSize(10).text(reportMetadata.conclusion || "No conclusion recorded.");

  // Checklist
  sectionTitle("Inspection Checklist");
  if (data.inspectionItems.length === 0) {
    doc.fontSize(10).text("No checklist items recorded.");
  } else {
    for (const item of data.inspectionItems) {
      ensureSpace(45);
      doc.fontSize(10).fillColor("black").text(`${item.id}. ${item.description}`);
      doc.fontSize(9).fillColor("#444").text(`Category: ${item.category ?? "General"} | Result: ${item.result} | Remarks: ${item.notes ?? "None"}`);
      if (item.observedCondition) doc.text(`Observed: ${item.observedCondition}`);
      doc.moveDown(0.3);
      doc.fillColor("black");
    }
  }

  // Photo Evidence
  sectionTitle("Photo Evidence and Findings");
  const findingMap = new Map(data.findings.map((f) => [f.id, f]));
  const correctiveByFinding = new Map(data.correctiveActions.map((a) => [a.findingId, a]));
  const linkedEvidence = data.evidenceEntries.filter((e) => e.findingId !== null);
  const generalEvidence = data.evidenceEntries.filter((e) => e.findingId === null);

  let photoNo = 1;
  const renderEvidenceRow = (e: ReportData["evidenceEntries"][number], isGeneral: boolean) => {
    const finding = e.findingId !== null ? findingMap.get(e.findingId) : null;
    const action = finding ? correctiveByFinding.get(finding.id) : null;
    const imgWidth = contentWidth * 0.30;
    const findingWidth = contentWidth * 0.40;
    const timestampWidth = contentWidth * 0.25;
    const findingX = margin + contentWidth * 0.34;
    const timestampX = margin + contentWidth * 0.75;
    let imgHeight = 120;
    if (e.imageWidth && e.imageHeight) {
      const ratio = e.imageWidth / e.imageHeight;
      imgHeight = imgWidth / ratio;
      if (imgHeight > 160) imgHeight = 160;
      if (imgHeight < 70) imgHeight = 70;
    }

    const findingLines: string[] = [];
    findingLines.push(`Finding #${finding ? String(finding.id).padStart(2, "0") : (isGeneral ? "General" : "Unlinked")}`);
    if (finding) {
      findingLines.push(`Observation: ${finding.title}`);
      findingLines.push(`Details: ${finding.description}`);
      findingLines.push(`Severity: ${finding.severity}`);
      findingLines.push(`Status: ${finding.status}`);
    } else {
      findingLines.push(`Observation: ${e.description ?? "General site evidence"}`);
      if (e.remark) findingLines.push(`Remark: ${e.remark}`);
    }
    if (action) findingLines.push(`Recommendation: ${action.actionText}`);
    findingLines.push(`Verification: ${e.verificationStatus}`);

    const timestampLines: string[] = [];
    timestampLines.push("Timestamp:");
    timestampLines.push(fmtDateTime(e.captureTimestamp ?? e.createdAt));
    timestampLines.push("");
    timestampLines.push(`Photo: ${e.originalFilename}`);

    const findingHeight = findingLines.reduce((sum, line) => sum + doc.heightOfString(line, { width: findingWidth, lineGap: 2 }) + 2, 0);
    const timestampHeight = timestampLines.reduce((sum, line) => sum + doc.heightOfString(line, { width: timestampWidth, lineGap: 2 }) + 2, 0);
    const rowHeight = Math.max(imgHeight + 20, findingHeight, timestampHeight) + 12;
    ensureSpace(rowHeight + 8);

    const startY = doc.y;
    // left image
    if (e.storageKey) {
      try {
        const imgPath = resolveEvidencePath(e.storageKey);
        doc.image(imgPath, margin, startY, { fit: [imgWidth, imgHeight], align: "center", valign: "center" });
      } catch {
        doc.fontSize(9).fillColor("red").text("[Image could not be included]", margin, startY, { width: imgWidth, align: "center" });
      }
    } else {
      doc.fontSize(9).fillColor("#888").text("[No image available]", margin, startY, { width: imgWidth, align: "center" });
    }
    doc.fillColor("black");
    doc.fontSize(9).text(`Photo ${photoNo}`, margin, startY + imgHeight + 4, { width: imgWidth, align: "center" });
    doc.fontSize(8).fillColor("#555").text(e.originalFilename, margin, doc.y, { width: imgWidth, align: "center" });
    doc.fillColor("black");

    // middle finding
    let fy = startY;
    doc.fontSize(10);
    for (const line of findingLines) {
      const h = doc.heightOfString(line, { width: findingWidth, lineGap: 2 });
      doc.text(line, findingX, fy, { width: findingWidth, lineGap: 2 });
      fy += h + 2;
    }

    // right timestamp
    let ty = startY;
    doc.fontSize(9).fillColor("#1f3864");
    for (const line of timestampLines) {
      const h = doc.heightOfString(line, { width: timestampWidth, lineGap: 2 });
      doc.text(line, timestampX, ty, { width: timestampWidth, lineGap: 2 });
      ty += h + 2;
    }
    doc.fillColor("black");

    const endY = Math.max(startY + imgHeight + 16, fy, ty);
    doc.moveTo(margin, endY + 4).lineTo(margin + contentWidth, endY + 4).strokeColor("#d9d9d9").stroke();
    doc.y = endY + 10;
    photoNo++;
  };

  if (linkedEvidence.length === 0 && generalEvidence.length === 0) {
    doc.fontSize(10).text("No photographic evidence recorded.");
  } else {
    if (linkedEvidence.length > 0) {
      doc.fontSize(11).fillColor("#1f3864").text("Linked Photo Evidence");
      doc.moveDown(0.3);
      doc.fillColor("black");
      for (const e of linkedEvidence) renderEvidenceRow(e, false);
    }
    if (generalEvidence.length > 0) {
      doc.moveDown(0.5);
      doc.fontSize(11).fillColor("#1f3864").text("General Site Evidence");
      doc.moveDown(0.3);
      doc.fillColor("black");
      for (const e of generalEvidence) renderEvidenceRow(e, true);
    }
  }

  // Findings without photos
  sectionTitle("Findings Without Photographic Evidence");
  const evidenceFindingIds = new Set(data.evidenceEntries.map((e) => e.findingId).filter((v): v is number => v !== null));
  const findingsWithoutPhotos = data.findings.filter((f) => !evidenceFindingIds.has(f.id));
  if (findingsWithoutPhotos.length === 0) {
    doc.fontSize(10).text("All findings have associated photographic evidence (or no findings recorded).");
  } else {
    for (const f of findingsWithoutPhotos) {
      ensureSpace(50);
      doc.fontSize(10).text(`Finding #${String(f.id).padStart(2, "0")}: ${f.title}`);
      doc.fontSize(9).fillColor("#444").text(`Severity: ${f.severity} | Status: ${f.status} | Category: ${f.category ?? "General"}`);
      doc.text(f.description);
      const action = correctiveByFinding.get(f.id);
      if (action) doc.text(`Recommendation: ${action.actionText}`);
      doc.moveDown(0.4);
      doc.fillColor("black");
    }
  }

  // Attendance
  sectionTitle("Attendance and Visit Information");
  labelValue("Planned Start", fmtDateTime(data.visit.plannedStart));
  labelValue("Planned End", fmtDateTime(data.visit.plannedEnd));
  labelValue("Visit Status", data.visit.status);
  labelValue("Check-in Timestamp", fmtDateTime(data.attendance.checkInAt));
  labelValue("Check-out Timestamp", fmtDateTime(data.attendance.checkOutAt));
  if (data.attendance.durationMinutes !== null) labelValue("Visit Duration (minutes)", data.attendance.durationMinutes.toFixed(1));
  labelValue("Check-in GPS", data.attendance.checkInLatitude !== null ? `${data.attendance.checkInLatitude}, ${data.attendance.checkInLongitude} (±${data.attendance.checkInAccuracy?.toFixed(0) ?? "?"} m)` : "Not available");
  const renderAttendancePhoto = (label: string, storageKey: string | null) => {
    if (!storageKey) { doc.fontSize(9).fillColor("#888").text(`${label}: Not available`); doc.fillColor("black"); return; }
    ensureSpace(135);
    doc.fontSize(9).fillColor("#555").text(label);
    doc.fillColor("black");
    try {
      const imgPath = resolveEvidencePath(storageKey);
      doc.image(imgPath, margin, doc.y, { fit: [220, 120] });
      doc.moveDown(7.5);
    } catch {
      doc.fontSize(9).fillColor("red").text("[Image could not be included]");
      doc.fillColor("black");
    }
  };
  renderAttendancePhoto("Arrival Photograph", data.attendance.checkInStorageKey);
  renderAttendancePhoto("Departure Photograph", data.attendance.checkOutStorageKey);

  // Submission history
  sectionTitle("Submission History and Report Information");
  labelValue("Inspection Status", data.inspection.status);
  labelValue("Inspection Submitted At", fmtDateTime(data.inspection.submittedAt));
  labelValue("Report Version", `Revision ${data.revisionNumber}`);
  labelValue("Report Generated", fmtDateTime(new Date().toISOString()));

  // Final summary
  sectionTitle("Final Inspection Summary");
  doc.fontSize(10).text(data.inspection.summary ?? "No summary provided.");
  doc.moveDown(0.3);
  doc.text("Key Observations:");
  if (data.findings.length === 0) doc.text("No findings recorded.");
  for (const f of data.findings) doc.text(`- ${f.title} (${f.severity})`);
  doc.moveDown(0.3);
  doc.text("Outstanding Issues:");
  const openFindings = data.findings.filter((f) => f.status !== "closed" && f.status !== "verified");
  if (openFindings.length === 0) doc.text("None.");
  for (const f of openFindings) doc.text(`- ${f.title}`);
  doc.moveDown(0.3);
  doc.text("Recommendations:");
  if (data.correctiveActions.length === 0) doc.text("No corrective actions recorded.");
  for (const a of data.correctiveActions) doc.text(`- ${a.actionText}`);
  doc.moveDown(0.3);
  labelValue("Submission Status", data.inspection.status);
  sectionTitle("Prepared By and Sign-off");
  labelValue("Auditor", data.auditor.fullName);
  labelValue("Sign-off name", reportMetadata.signOffName || data.auditor.fullName);
  labelValue("Sign-off role", reportMetadata.signOffRole || "Auditor");

  // Headers/footers
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.fontSize(8).fillColor("#555");
    doc.text(data.reportNumber, margin, 30, { lineBreak: false });
    doc.text("Site Audit Management - Inspection Report", margin, 30, { align: "right", width: contentWidth, lineBreak: false });
    doc.text(`Page ${i + 1} of ${range.count}`, margin, pageHeight - 30, { align: "center", width: contentWidth, lineBreak: false });
    doc.fillColor("black");
  }

  doc.end();
  const buffer = await done;
  const fullPath = path.join(getReportStorageRoot(), storageKey);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, buffer);
  return { hash: createHash("sha256").update(buffer).digest("hex") };
}

export async function createReport(inspectionId: number, actorUserId: number, viewer?: ReportViewer): Promise<{ report: ReportRecord; revision: RevisionRecord; reused: boolean }> {
  const pool = getPool();
  if (viewer && !hasPermission(viewer, "reports.create")) {
    throw new ReportError("You do not have permission to generate reports.", 403, "FORBIDDEN");
  }
  const connection = await pool.getConnection();
  let reportId = 0;
  let revisionId = 0;
  const reused = false;
  let reportNumber = "";
  try {
    await connection.beginTransaction();
    const [inspRows] = await connection.execute("SELECT site_id FROM inspections WHERE id = ? LIMIT 1", [inspectionId]);
    const insp = (inspRows as Array<{ site_id: number }>)[0];
    if (!insp) throw new ReportError("Inspection not found.", 404, "NOT_FOUND");

    const [siteRows] = await connection.execute("SELECT client_id FROM sites WHERE id = ? LIMIT 1", [insp.site_id]);
    const site = (siteRows as Array<{ client_id: number }>)[0];
    if (!site) throw new ReportError("Site not found.", 404, "NOT_FOUND");

    const [existingRows] = await connection.execute(
      `SELECT r.id, r.current_revision_id, r.report_number
         FROM reports r
        WHERE r.inspection_id = ?
        ORDER BY r.id DESC
        LIMIT 1
        FOR UPDATE`,
      [inspectionId]
    );
    const existing = (existingRows as Array<{ id: number; current_revision_id: number | null; report_number: string }>)[0];
    if (existing) {
      const report = await getReportById(existing.id);
      const revision = existing.current_revision_id ? await getRevisionById(existing.current_revision_id) : null;
      if (report && revision) {
        await connection.commit();
        return { report, revision, reused: true };
      }
      throw new ReportError("An existing report for this inspection is incomplete.", 409, "CONFLICT");
    }

    const [result] = await connection.execute(
      "INSERT INTO reports (report_number, inspection_id, site_id, client_id, status, created_by_user_id) VALUES (?, ?, ?, ?, 'draft', ?)",
      [`TMP-${Date.now()}`, inspectionId, insp.site_id, site.client_id, actorUserId]
    );
    reportId = (result as { insertId: number }).insertId;
    reportNumber = `RPT-${String(reportId).padStart(6, "0")}`;
    await connection.execute("UPDATE reports SET report_number = ? WHERE id = ?", [reportNumber, reportId]);

    const data = await buildReportData(reportNumber, 1, inspectionId);
    const [revResult] = await connection.execute(
      `INSERT INTO report_revisions (report_id, revision_number, status, snapshot_json, prepared_by_user_id)
       VALUES (?, 1, 'draft', ?, ?)`,
      [reportId, JSON.stringify(data), actorUserId]
    );
    revisionId = (revResult as { insertId: number }).insertId;
    await connection.execute("UPDATE reports SET current_revision_id = ? WHERE id = ?", [revisionId, reportId]);

    const wordKey = `reports/${reportId}/rev-${revisionId}.docx`;
    const pdfKey = `reports/${reportId}/rev-${revisionId}.pdf`;
    const word = await generateDocx(data, wordKey);
    const pdf = await generatePdf(data, pdfKey);
    await connection.execute(
      "UPDATE report_revisions SET word_storage_key = ?, pdf_storage_key = ?, word_sha256 = ?, pdf_sha256 = ? WHERE id = ?",
      [wordKey, pdfKey, word.hash, pdf.hash, revisionId]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (error instanceof ReportError) throw error;
    throw new ReportError(error instanceof Error ? error.message : "Failed to generate report.", 500, "SERVER_ERROR");
  } finally {
    connection.release();
  }

  await recordAuditEvent({ actorUserId, eventType: "report.created", targetType: "report", targetId: reportId, metadata: { inspectionId, reportNumber } });
  const report = await getReportById(reportId);
  const revision = await getRevisionById(revisionId);
  if (!report || !revision) throw new ReportError("Failed to load report.", 500, "SERVER_ERROR");
  return { report, revision, reused };
}

export async function getReportById(id: number): Promise<ReportRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT * FROM reports WHERE id = ? LIMIT 1", [id]);
  const row = (rows as Record<string, unknown>[])[0];
  return row ? mapReport(row) : null;
}

export interface RevisionListItem extends RevisionRecord {
  preparedByEmail: string | null;
  reviewedByEmail: string | null;
  approvedByEmail: string | null;
  issuedByEmail: string | null;
}

export async function listRevisions(reportId: number): Promise<RevisionListItem[]> {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT rr.*, u1.email AS prepared_by_email, u2.email AS reviewed_by_email, u3.email AS approved_by_email, u4.email AS issued_by_email
       FROM report_revisions rr
       LEFT JOIN users u1 ON u1.id = rr.prepared_by_user_id
       LEFT JOIN users u2 ON u2.id = rr.reviewed_by_user_id
       LEFT JOIN users u3 ON u3.id = rr.approved_by_user_id
       LEFT JOIN users u4 ON u4.id = rr.issued_by_user_id
      WHERE rr.report_id = ?
      ORDER BY rr.revision_number ASC`,
    [reportId]
  );
  return (rows as Record<string, unknown>[]).map((row) => ({
    ...mapRevision(row),
    preparedByEmail: row.prepared_by_email ? String(row.prepared_by_email) : null,
    reviewedByEmail: row.reviewed_by_email ? String(row.reviewed_by_email) : null,
    approvedByEmail: row.approved_by_email ? String(row.approved_by_email) : null,
    issuedByEmail: row.issued_by_email ? String(row.issued_by_email) : null
  }));
}

export interface ReportSummary {
  totalReports: number;
  draftReports: number;
  submittedForReview: number;
  changesRequested: number;
  approvedReports: number;
  issuedReports: number;
  completedReports: number;
  pendingReports: number;
  completedInspections: number;
  inspectionStatusCounts: Record<string, number>;
  total: number;
  completed: number;
  pending: number;
  byStatus: Record<string, number>;
}

export async function getReportSummary(viewer?: ReportViewer): Promise<ReportSummary> {
  const pool = getPool();
  const scope = viewer ? await resolveReportScope(viewer) : { all: true } as ReportScope;
  const where = scope.all ? "" : "WHERE i.employee_id = ?";
  const values = scope.all ? [] : [scope.employeeId ?? -1];
  const [reportRows] = await pool.execute(
    `SELECT r.status, COUNT(*) AS total
       FROM reports r
       JOIN inspections i ON i.id = r.inspection_id
       ${where}
      GROUP BY r.status`,
    values
  );
  const byStatus: Record<string, number> = {};
  let totalReports = 0;
  for (const row of reportRows as Array<{ status: string; total: number }>) {
    const count = Number(row.total ?? 0);
    byStatus[row.status] = count;
    totalReports += count;
  }
  const draftReports = byStatus.draft ?? 0;
  const submittedForReview = byStatus.submitted ?? 0;
  const changesRequested = byStatus.changes_requested ?? 0;
  const approvedReports = byStatus.approved ?? 0;
  const issuedReports = byStatus.issued ?? 0;
  const [inspRows] = await pool.execute(
    `SELECT i.status, COUNT(*) AS total
       FROM inspections i
       ${scope.all ? "" : "WHERE i.employee_id = ?"}
      GROUP BY i.status`,
    values
  );
  const inspectionStatusCounts: Record<string, number> = {};
  let completedInspections = 0;
  for (const row of inspRows as Array<{ status: string; total: number }>) {
    const count = Number(row.total ?? 0);
    inspectionStatusCounts[row.status] = count;
    if (row.status === "submitted" || row.status === "amended") completedInspections += count;
  }
  const completedReports = approvedReports + issuedReports;
  return {
    totalReports,
    draftReports,
    submittedForReview,
    changesRequested,
    approvedReports,
    issuedReports,
    completedReports,
    pendingReports: draftReports + changesRequested,
    completedInspections,
    inspectionStatusCounts,
    total: totalReports,
    completed: completedReports,
    pending: totalReports - completedReports,
    byStatus
  };
}

export async function listEligibleInspections(viewer?: ReportViewer): Promise<Array<{ id: number; inspectionDate: string; status: string; siteName: string; clientName: string; auditorName: string | null; reportId: number | null; reportNumber: string | null }>> {
  const pool = getPool();
  const scope = viewer ? await resolveReportScope(viewer) : { all: true } as ReportScope;
  const ownWhere = scope.all ? "" : "AND i.employee_id = ?";
  const values = scope.all ? [] : [scope.employeeId ?? -1];
  const [rows] = await pool.execute(
    `SELECT i.id, i.inspection_date, i.status, s.name AS site_name, c.name AS client_name, e.full_name AS auditor_name,
            r.id AS report_id, r.report_number
       FROM inspections i
       JOIN sites s ON s.id = i.site_id
       JOIN clients c ON c.id = s.client_id
       LEFT JOIN employees e ON e.id = i.employee_id
       LEFT JOIN (
         SELECT r1.* FROM reports r1
         JOIN (SELECT inspection_id, MAX(id) AS id FROM reports GROUP BY inspection_id) latest ON latest.id = r1.id
       ) r ON r.inspection_id = i.id
      WHERE i.status IN ('submitted','amended') ${ownWhere}
      ORDER BY i.inspection_date DESC, i.id DESC`,
    values
  );
  return (rows as Array<Record<string, unknown>>).map((row) => ({
    id: Number(row.id),
    inspectionDate: String(row.inspection_date),
    status: String(row.status),
    siteName: String(row.site_name),
    clientName: String(row.client_name),
    auditorName: row.auditor_name ? String(row.auditor_name) : null,
    reportId: row.report_id === null ? null : Number(row.report_id),
    reportNumber: row.report_number ? String(row.report_number) : null
  }));
}

export async function listReportShares(reportId: number): Promise<Array<{ id: number; reportId: number; revisionId: number; sharedByUserId: number; sharedByEmail: string | null; clientId: number; clientName: string | null; sharedAt: string }>> {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT rs.id, rs.report_id, rs.revision_id, rs.shared_by_user_id, u.email AS shared_by_email, rs.client_id, c.name AS client_name, rs.shared_at
       FROM report_shares rs
       LEFT JOIN users u ON u.id = rs.shared_by_user_id
       LEFT JOIN clients c ON c.id = rs.client_id
      WHERE rs.report_id = ?
      ORDER BY rs.shared_at DESC, rs.id DESC`,
    [reportId]
  );
  return (rows as Array<Record<string, unknown>>).map((row) => ({
    id: Number(row.id),
    reportId: Number(row.report_id),
    revisionId: Number(row.revision_id),
    sharedByUserId: Number(row.shared_by_user_id),
    sharedByEmail: row.shared_by_email ? String(row.shared_by_email) : null,
    clientId: Number(row.client_id),
    clientName: row.client_name ? String(row.client_name) : null,
    sharedAt: String(row.shared_at)
  }));
}

export async function getRevisionById(id: number): Promise<RevisionRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT * FROM report_revisions WHERE id = ? LIMIT 1", [id]);
  const row = (rows as Record<string, unknown>[])[0];
  return row ? mapRevision(row) : null;
}

export async function getRevisionPreview(revisionId: number): Promise<{ revision: RevisionRecord; report: ReportRecord; data: ReportData } | null> {
  const revision = await getRevisionById(revisionId);
  if (!revision) return null;
  const report = await getReportById(revision.reportId);
  if (!report) return null;
  const pool = getPool();
  const [rows] = await pool.execute("SELECT snapshot_json FROM report_revisions WHERE id = ? LIMIT 1", [revisionId]);
  const row = (rows as Array<{ snapshot_json: string }>)[0];
  if (!row?.snapshot_json) return null;
  try {
    const data = JSON.parse(row.snapshot_json) as ReportData;
    return { revision, report, data };
  } catch {
    return null;
  }
}

export interface ReportListItem extends ReportRecord {
  inspectionStatus: string | null;
  inspectionDate: string | null;
  siteName: string | null;
  siteCode: string | null;
  clientName: string | null;
  auditorName: string | null;
  latestRevisionNumber: number | null;
  latestRevisionStatus: RevisionRecord["status"] | null;
  latestRevisionCreatedAt: string | null;
  latestRevisionSubmittedAt: string | null;
  latestRevisionApprovedAt: string | null;
  latestRevisionIssuedAt: string | null;
  latestPreparedByName: string | null;
  latestApprovedByName: string | null;
  latestIssuedByName: string | null;
}

export interface ReportListParams {
  id?: number;
  inspectionId?: number;
  siteId?: number;
  clientId?: number;
  auditorEmployeeId?: number;
  search?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  inspectionDateFrom?: string;
  inspectionDateTo?: string;
  sortBy?: "id" | "createdAt" | "status" | "updatedAt" | "inspectionDate";
  sortDir?: "asc" | "desc";
  page: number;
  pageSize: number;
}

const REPORT_SORT: Record<string, string> = {
  id: "r.id",
  createdAt: "r.created_at",
  status: "r.status",
  updatedAt: "r.updated_at",
  inspectionDate: "i.inspection_date"
};
const REPORT_STATUS_FILTERS = new Set(["draft", "submitted", "changes_requested", "approved", "issued", "pending"]);

function mapReportListItem(row: Record<string, unknown>): ReportListItem {
  return {
    ...mapReport(row),
    inspectionStatus: row.inspection_status ? String(row.inspection_status) : null,
    inspectionDate: row.inspection_date ? String(row.inspection_date) : null,
    siteName: row.site_name ? String(row.site_name) : null,
    siteCode: row.site_code ? String(row.site_code) : null,
    clientName: row.client_name ? String(row.client_name) : null,
    auditorName: row.auditor_name ? String(row.auditor_name) : null,
    latestRevisionNumber: row.latest_revision_number === null || row.latest_revision_number === undefined ? null : Number(row.latest_revision_number),
    latestRevisionStatus: (row.latest_revision_status as RevisionRecord["status"] | null) ?? null,
    latestRevisionCreatedAt: row.latest_revision_created_at ? String(row.latest_revision_created_at) : null,
    latestRevisionSubmittedAt: row.latest_revision_submitted_at ? String(row.latest_revision_submitted_at) : null,
    latestRevisionApprovedAt: row.latest_revision_approved_at ? String(row.latest_revision_approved_at) : null,
    latestRevisionIssuedAt: row.latest_revision_issued_at ? String(row.latest_revision_issued_at) : null,
    latestPreparedByName: row.latest_prepared_by_name ? String(row.latest_prepared_by_name) : null,
    latestApprovedByName: row.latest_approved_by_name ? String(row.latest_approved_by_name) : null,
    latestIssuedByName: row.latest_issued_by_name ? String(row.latest_issued_by_name) : null
  };
}

export async function listReports(params: ReportListParams, viewer?: ReportViewer): Promise<{ items: ReportListItem[]; total: number; page: number; pageSize: number }> {
  const pool = getPool();
  const where: string[] = [];
  const values: DbValue[] = [];
  if (params.id) { where.push("r.id = ?"); values.push(params.id); }
  if (params.inspectionId) { where.push("r.inspection_id = ?"); values.push(params.inspectionId); }
  if (params.siteId) { where.push("r.site_id = ?"); values.push(params.siteId); }
  if (params.clientId) { where.push("r.client_id = ?"); values.push(params.clientId); }
  if (params.auditorEmployeeId) { where.push("i.employee_id = ?"); values.push(params.auditorEmployeeId); }
  if (params.status) {
    if (!REPORT_STATUS_FILTERS.has(params.status)) throw new ReportError("Invalid report status.", 400, "INVALID_STATUS");
    if (params.status === "pending") where.push("r.status IN ('draft','changes_requested')");
    else { where.push("r.status = ?"); values.push(params.status); }
  }
  if (params.dateFrom) { where.push("DATE(r.created_at) >= ?"); values.push(params.dateFrom); }
  if (params.dateTo) { where.push("DATE(r.created_at) <= ?"); values.push(params.dateTo); }
  if (params.inspectionDateFrom) { where.push("DATE(i.inspection_date) >= ?"); values.push(params.inspectionDateFrom); }
  if (params.inspectionDateTo) { where.push("DATE(i.inspection_date) <= ?"); values.push(params.inspectionDateTo); }
  if (params.search) {
    const term = `%${params.search}%`;
    where.push("(r.report_number LIKE ? OR CAST(r.id AS CHAR) LIKE ? OR CAST(i.id AS CHAR) LIKE ? OR s.name LIKE ? OR s.site_code LIKE ? OR c.name LIKE ? OR e.full_name LIKE ?)");
    values.push(term, term, term, term, term, term, term);
  }
  if (viewer) {
    const scope = await resolveReportScope(viewer);
    if (!scope.all) { where.push("i.employee_id = ?"); values.push(scope.employeeId ?? -1); }
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const sortCol = REPORT_SORT[params.sortBy ?? "createdAt"] ?? "r.created_at";
  const sortDir = params.sortDir === "asc" ? "ASC" : "DESC";

  const fromSql = `
    FROM reports r
    JOIN inspections i ON i.id = r.inspection_id
    JOIN sites s ON s.id = r.site_id
    JOIN clients c ON c.id = r.client_id
    LEFT JOIN employees e ON e.id = i.employee_id
    LEFT JOIN report_revisions rev ON rev.id = r.current_revision_id
    LEFT JOIN users prep ON prep.id = rev.prepared_by_user_id
    LEFT JOIN users appr ON appr.id = rev.approved_by_user_id
    LEFT JOIN users iss ON iss.id = rev.issued_by_user_id
  `;

  const [countRows] = await pool.execute(`SELECT COUNT(*) AS total ${fromSql} ${whereSql}`, values);
  const total = (countRows as Array<{ total: number }>)[0]?.total ?? 0;
  const offset = (params.page - 1) * params.pageSize;
  const [rows] = await pool.execute(
    `SELECT r.*,
            i.status AS inspection_status, i.inspection_date,
            s.name AS site_name, s.site_code,
            c.name AS client_name,
            e.full_name AS auditor_name,
            rev.revision_number AS latest_revision_number, rev.status AS latest_revision_status,
            rev.created_at AS latest_revision_created_at, rev.submitted_at AS latest_revision_submitted_at,
            rev.approved_at AS latest_revision_approved_at, rev.issued_at AS latest_revision_issued_at,
            prep.email AS latest_prepared_by_name, appr.email AS latest_approved_by_name, iss.email AS latest_issued_by_name
       ${fromSql}
       ${whereSql}
      ORDER BY ${sortCol} ${sortDir}, r.id DESC
      LIMIT ? OFFSET ?`,
    [...values, params.pageSize, offset]
  );
  return { items: (rows as Record<string, unknown>[]).map(mapReportListItem), total, page: params.page, pageSize: params.pageSize };
}

export async function startReportReview(revisionId: number, actorUserId: number): Promise<RevisionRecord | null> {
  const revision = await getRevisionById(revisionId);
  if (!revision || revision.status !== "submitted" || revision.reviewStartedAt) return null;
  const pool = getPool();
  await pool.execute(
    "UPDATE report_revisions SET review_started_at = CURRENT_TIMESTAMP, review_started_by_user_id = ? WHERE id = ?",
    [actorUserId, revisionId]
  );
  await recordAuditEvent({ actorUserId, eventType: "report.review_started", targetType: "report_revision", targetId: revisionId, metadata: {} });
  return getRevisionById(revisionId);
}

export async function submitRevision(revisionId: number, actorUserId: number, comments?: string, viewer?: ReportViewer): Promise<RevisionRecord | null> {
  const revision = await getRevisionById(revisionId);
  if (!revision || (revision.status !== "draft" && revision.status !== "changes_requested")) return null;
  if (viewer) await assertReportPreparation(revision.reportId, viewer);
  const pool = getPool();
  const [countRows] = await pool.execute(
    "SELECT COUNT(*) AS total FROM audit_events WHERE target_type = 'report_revision' AND target_id = ? AND event_type = 'report.submitted'",
    [revisionId]
  );
  const submissionRound = Number((countRows as Array<{ total: number }>)[0]?.total ?? 0) + 1;
  await pool.execute(
    "UPDATE report_revisions SET status = 'submitted', submitted_at = CURRENT_TIMESTAMP, reviewed_by_user_id = NULL, review_comments = ? WHERE id = ?",
    [comments ?? null, revisionId]
  );
  await pool.execute("UPDATE reports SET status = 'submitted' WHERE id = ?", [revision.reportId]);
  await recordAuditEvent({ actorUserId, eventType: "report.submitted", targetType: "report_revision", targetId: revisionId, metadata: { round: submissionRound } });
  const report = await getReportById(revision.reportId);
  if (report) {
    await notifyReportUsers({
      reportId: report.id,
      userIds: await usersWithPermissions(["reports.review", "reports.approve"]),
      actorUserId,
      title: "Report submitted for review",
      message: `${report.reportNumber} revision ${revision.revisionNumber} is ready for review.`,
      notificationType: "report_submitted",
      dedupeKey: `report:${report.id}:revision:${revisionId}:submitted:${submissionRound}`
    });
  }
  return getRevisionById(revisionId);
}

export async function requestChanges(revisionId: number, actorUserId: number, comments: string): Promise<RevisionRecord | null> {
  const revision = await getRevisionById(revisionId);
  if (!revision || revision.status !== "submitted") return null;
  const pool = getPool();
  await pool.execute(
    "UPDATE report_revisions SET status = 'changes_requested', reviewed_by_user_id = ?, review_comments = ? WHERE id = ?",
    [actorUserId, comments, revisionId]
  );
  await pool.execute("UPDATE reports SET status = 'changes_requested' WHERE id = ?", [revision.reportId]);
  await pool.execute("INSERT INTO report_review_comments (revision_id, author_user_id, comment) VALUES (?, ?, ?)", [revisionId, actorUserId, comments]);
  await recordAuditEvent({ actorUserId, eventType: "report.changes_requested", targetType: "report_revision", targetId: revisionId, metadata: {} });
  const report = await getReportById(revision.reportId);
  if (report) {
    await notifyReportUsers({
      reportId: report.id,
      userIds: await reportOwnerUserIds(report.id),
      actorUserId,
      title: "Report changes requested",
      message: `${report.reportNumber} revision ${revision.revisionNumber} requires changes: ${comments}`,
      notificationType: "report_changes_requested",
      dedupeKey: `report:${report.id}:revision:${revisionId}:changes`
    });
  }
  return getRevisionById(revisionId);
}

export async function approveRevision(revisionId: number, actorUserId: number): Promise<RevisionRecord | null> {
  const revision = await getRevisionById(revisionId);
  if (!revision || revision.status !== "submitted") return null;
  const pool = getPool();
  await pool.execute(
    "UPDATE report_revisions SET status = 'approved', approved_by_user_id = ?, approved_at = CURRENT_TIMESTAMP WHERE id = ?",
    [actorUserId, revisionId]
  );
  await pool.execute("UPDATE reports SET status = 'approved' WHERE id = ?", [revision.reportId]);
  await recordAuditEvent({ actorUserId, eventType: "report.approved", targetType: "report_revision", targetId: revisionId, metadata: {} });
  const report = await getReportById(revision.reportId);
  if (report) {
    await notifyReportUsers({
      reportId: report.id,
      userIds: [...await reportOwnerUserIds(report.id), ...await usersWithPermissions(["reports.issue"])],
      actorUserId,
      title: "Report approved",
      message: `${report.reportNumber} revision ${revision.revisionNumber} was approved and is ready for issuing.`,
      notificationType: "report_approved",
      dedupeKey: `report:${report.id}:revision:${revisionId}:approved`
    });
  }
  return getRevisionById(revisionId);
}

export async function shareReportWithClient(reportId: number, actorUserId: number): Promise<{ shared: boolean; shareId: number; notifiedUsers: number; alreadyShared: boolean } | null> {
  const report = await getReportById(reportId);
  if (!report || !report.currentRevisionId) return null;
  const revision = await getRevisionById(report.currentRevisionId);
  if (!revision || (revision.status !== "approved" && revision.status !== "issued")) {
    throw new ReportError("Only an approved report can be shared with the client.", 409, "CONFLICT");
  }
  const pool = getPool();
  const [existingRows] = await pool.execute(
    "SELECT id FROM report_shares WHERE report_id = ? AND revision_id = ? LIMIT 1",
    [reportId, revision.id]
  );
  const existing = (existingRows as Array<{ id: number }>)[0];
  if (existing) return { shared: true, shareId: existing.id, notifiedUsers: 0, alreadyShared: true };

  const recipients = await clientUserIds(report.clientId);
  const [shareResult] = await pool.execute(
    "INSERT INTO report_shares (report_id, revision_id, shared_by_user_id, client_id) VALUES (?, ?, ?, ?)",
    [reportId, revision.id, actorUserId, report.clientId]
  );
  const shareId = (shareResult as { insertId: number }).insertId;
  await pool.execute(
    "UPDATE reports SET shared_at = CURRENT_TIMESTAMP, shared_by_user_id = ?, shared_to_client_id = ?, status = 'issued', current_revision_id = ? WHERE id = ?",
    [actorUserId, report.clientId, revision.id, reportId]
  );
  await pool.execute(
    "UPDATE report_revisions SET status = 'issued', issued_by_user_id = ?, issued_at = CURRENT_TIMESTAMP WHERE id = ? AND status != 'issued'",
    [actorUserId, revision.id]
  );
  await notifyReportUsers({
    reportId,
    userIds: recipients,
    actorUserId,
    title: "New site audit report available",
    message: `Report ${report.reportNumber} revision ${revision.revisionNumber} has been issued. Please log in to SAM to view your report.`,
    notificationType: "report_shared",
    dedupeKey: `report:${reportId}:revision:${revision.id}:shared`
  });
  await recordAuditEvent({ actorUserId, eventType: "report.shared", targetType: "report", targetId: reportId, metadata: { revisionId: revision.id, clientUserCount: recipients.length } });
  return { shared: true, shareId, notifiedUsers: recipients.length, alreadyShared: false };
}

export async function issueRevision(revisionId: number, actorUserId: number): Promise<RevisionRecord | null> {
  const revision = await getRevisionById(revisionId);
  if (!revision || revision.status !== "approved") return null;
  const pool = getPool();
  await pool.execute(
    "UPDATE report_revisions SET status = 'issued', issued_by_user_id = ?, issued_at = CURRENT_TIMESTAMP WHERE id = ?",
    [actorUserId, revisionId]
  );
  await pool.execute("UPDATE reports SET status = 'issued', current_revision_id = ? WHERE id = ?", [revisionId, revision.reportId]);
  await recordAuditEvent({ actorUserId, eventType: "report.issued", targetType: "report_revision", targetId: revisionId, metadata: {} });
  const report = await getReportById(revision.reportId);
  if (report) {
    await notifyReportUsers({
      reportId: report.id,
      userIds: await reportOwnerUserIds(report.id),
      actorUserId,
      title: "Report issued",
      message: `${report.reportNumber} revision ${revision.revisionNumber} has been officially issued.`,
      notificationType: "report_issued",
      dedupeKey: `report:${report.id}:revision:${revisionId}:issued`
    });
    await shareReportWithClient(report.id, actorUserId);
  }
  return getRevisionById(revisionId);
}

export async function createCorrection(reportId: number, reason: string, actorUserId: number, viewer?: ReportViewer): Promise<{ report: ReportRecord; revision: RevisionRecord }> {
  if (viewer) await assertReportPreparation(reportId, viewer);
  const report = await getReportById(reportId);
  if (!report) throw new ReportError("Report not found.", 404, "NOT_FOUND");
  if (report.status !== "issued") throw new ReportError("Only issued reports can be corrected.", 409, "CONFLICT");
  const lastRevision = report.currentRevisionId ? await getRevisionById(report.currentRevisionId) : null;
  if (!lastRevision) throw new ReportError("Report has no revision to correct.", 409, "CONFLICT");

  const pool = getPool();
  const [revRows] = await pool.execute("SELECT COALESCE(MAX(revision_number), 0) AS maxRev FROM report_revisions WHERE report_id = ?", [reportId]);
  const nextRev = ((revRows as Array<{ maxRev: number }>)[0]?.maxRev ?? 0) + 1;
  const data = await buildReportData(report.reportNumber, nextRev, report.inspectionId);
  const previousData = await getRevisionData(lastRevision.id);
  const previousMetadata = parseReportMetadata(previousData?.reportMetadata);
  if (previousMetadata) data.reportMetadata = previousMetadata;
  data.correctionReason = reason;

  const [revResult] = await pool.execute(
    `INSERT INTO report_revisions (report_id, revision_number, status, previous_revision_id, correction_reason, snapshot_json, prepared_by_user_id)
     VALUES (?, ?, 'draft', ?, ?, ?, ?)`,
    [reportId, nextRev, lastRevision.id, reason, JSON.stringify(data), actorUserId]
  );
  const revisionId = (revResult as { insertId: number }).insertId;
  await pool.execute("UPDATE reports SET status = 'draft', current_revision_id = ? WHERE id = ?", [revisionId, reportId]);

  const wordKey = `reports/${reportId}/rev-${revisionId}.docx`;
  const pdfKey = `reports/${reportId}/rev-${revisionId}.pdf`;
  const word = await generateDocx(data, wordKey);
  const pdf = await generatePdf(data, pdfKey);
  await pool.execute(
    "UPDATE report_revisions SET word_storage_key = ?, pdf_storage_key = ?, word_sha256 = ?, pdf_sha256 = ? WHERE id = ?",
    [wordKey, pdfKey, word.hash, pdf.hash, revisionId]
  );
  await recordAuditEvent({ actorUserId, eventType: "report.correction_created", targetType: "report_revision", targetId: revisionId, metadata: { reason } });

  const updatedReport = await getReportById(reportId);
  const revision = await getRevisionById(revisionId);
  if (!updatedReport || !revision) throw new ReportError("Failed to load correction revision.", 500, "SERVER_ERROR");
  return { report: updatedReport, revision };
}

export type ReportContentUpdate = Partial<ReportMetadata>;

export async function updateReportContent(reportId: number, viewer: ReportViewer, input: ReportContentUpdate): Promise<ReportWorkspace> {
  await assertReportView(reportId, viewer);
  await assertReportPreparation(reportId, viewer);
  const report = await getReportById(reportId);
  if (!report) throw new ReportError("Report not found.", 404, "NOT_FOUND");
  if (report.status !== "draft" && report.status !== "changes_requested") {
    throw new ReportError("Only draft or changes-requested reports can be edited.", 409, "CONFLICT");
  }
  const revisions = await listRevisions(reportId);
  const revision = report.currentRevisionId ? revisions.find((item) => item.id === report.currentRevisionId) ?? null : revisions[revisions.length - 1] ?? null;
  if (!revision) throw new ReportError("Report has no revision to edit.", 409, "CONFLICT");
  const data = await getRevisionData(revision.id);
  if (!data) throw new ReportError("Report snapshot is unavailable.", 409, "CONFLICT");
  const metadata = parseReportMetadata(data.reportMetadata) ?? defaultReportMetadata(data);
  const fields: Array<keyof ReportMetadata> = ["title", "executiveSummary", "scope", "methodology", "observations", "keyRisks", "recommendations", "conclusion", "signOffName", "signOffRole"];
  for (const field of fields) {
    const value = input[field];
    if (typeof value === "string") metadata[field] = value.slice(0, 20000);
  }
  data.reportMetadata = metadata;
  const pool = getPool();
  await pool.execute("UPDATE report_revisions SET snapshot_json = ? WHERE id = ?", [JSON.stringify(data), revision.id]);
  const wordKey = revision.wordStorageKey || `reports/${reportId}/rev-${revision.id}.docx`;
  const pdfKey = revision.pdfStorageKey || `reports/${reportId}/rev-${revision.id}.pdf`;
  const word = await generateDocx(data, wordKey);
  const pdf = await generatePdf(data, pdfKey);
  await pool.execute(
    "UPDATE report_revisions SET word_storage_key = ?, pdf_storage_key = ?, word_sha256 = ?, pdf_sha256 = ? WHERE id = ?",
    [wordKey, pdfKey, word.hash, pdf.hash, revision.id]
  );
  await recordAuditEvent({ actorUserId: viewer.userId, eventType: "report.edited", targetType: "report_revision", targetId: revision.id, metadata: {} });
  const workspace = await getReportWorkspace(reportId, viewer);
  if (!workspace) throw new ReportError("Failed to load edited report.", 500, "SERVER_ERROR");
  return workspace;
}

export interface ReportHistoryEvent {
  id: number;
  eventType: string;
  occurredAt: string;
  actorEmail: string | null;
  targetType: string | null;
  targetId: number | null;
  details: string | null;
}

export async function getReportHistory(reportId: number): Promise<ReportHistoryEvent[]> {
  const revisions = await listRevisions(reportId);
  const revisionIds = revisions.map((revision) => revision.id);
  const placeholders = revisionIds.length > 0 ? revisionIds.map(() => "?").join(",") : "?";
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT ae.id, ae.event_type, ae.occurred_at, ae.target_type, ae.target_id, ae.metadata, u.email AS actor_email
       FROM audit_events ae
       LEFT JOIN users u ON u.id = ae.actor_user_id
      WHERE (ae.target_type = 'report' AND ae.target_id = ?)
         OR (ae.target_type = 'report_revision' AND ae.target_id IN (${placeholders}))
      ORDER BY ae.occurred_at DESC, ae.id DESC
      LIMIT 100`,
    [reportId, ...(revisionIds.length > 0 ? revisionIds : [-1])]
  );
  return (rows as Array<Record<string, unknown>>).map((row) => ({
    id: Number(row.id),
    eventType: String(row.event_type),
    occurredAt: String(row.occurred_at),
    actorEmail: row.actor_email ? String(row.actor_email) : null,
    targetType: row.target_type ? String(row.target_type) : null,
    targetId: row.target_id === null || row.target_id === undefined ? null : Number(row.target_id),
    details: row.metadata ? String(row.metadata) : null
  }));
}

export interface ReportCapabilities {
  view: boolean;
  editContent: boolean;
  submit: boolean;
  startReview: boolean;
  requestChanges: boolean;
  approve: boolean;
  issue: boolean;
  share: boolean;
  correct: boolean;
  download: boolean;
  preview: boolean;
  history: boolean;
  exportCsv: boolean;
}

export interface ReportWorkspace {
  report: ReportListItem;
  revision: RevisionListItem | null;
  revisions: RevisionListItem[];
  snapshot: ReportData | null;
  findings: ReportData["findings"];
  evidenceEntries: Array<ReportData["evidenceEntries"][number] & { thumbnailUrl: string; fullSizeUrl: string }>;
  correctiveActions: ReportData["correctiveActions"];
  inspectionItems: ReportData["inspectionItems"];
  history: ReportHistoryEvent[];
  shares: Awaited<ReturnType<typeof listReportShares>>;
  capabilities: ReportCapabilities;
}

async function getReportCapabilities(report: ReportListItem, revision: RevisionListItem | null, viewer: ReportViewer): Promise<ReportCapabilities> {
  const canView = hasPermission(viewer, "reports.read") || hasPermission(viewer, "reports.read_own");
  const isOwner = (await reportOwnerUserIds(report.id)).includes(viewer.userId);
  const editable = revision !== null && (revision.status === "draft" || revision.status === "changes_requested");
  return {
    view: canView,
    editContent: editable && (isOwner || hasPermission(viewer, "reports.review") || hasPermission(viewer, "reports.correct")),
    submit: hasPermission(viewer, "reports.submit") && editable,
    startReview: hasPermission(viewer, "reports.review") && revision?.status === "submitted" && !revision.reviewStartedAt,
    requestChanges: hasPermission(viewer, "reports.review") && revision?.status === "submitted",
    approve: hasPermission(viewer, "reports.approve") && revision?.status === "submitted",
    issue: hasPermission(viewer, "reports.issue") && revision?.status === "approved",
    share: hasPermission(viewer, "reports.issue") && (revision?.status === "approved" || revision?.status === "issued"),
    correct: hasPermission(viewer, "reports.correct") && report.status === "issued",
    download: hasPermission(viewer, "reports.download") && revision !== null,
    preview: canView && revision !== null,
    history: canView,
    exportCsv: canView
  };
}

export async function getReportWorkspace(reportId: number, viewer: ReportViewer): Promise<ReportWorkspace | null> {
  await assertReportView(reportId, viewer);
  const list = await listReports({ id: reportId, page: 1, pageSize: 1 });
  const report = list.items[0];
  if (!report) return null;
  const revisions = await listRevisions(reportId);
  const revision = report.currentRevisionId ? revisions.find((item) => item.id === report.currentRevisionId) ?? null : revisions[revisions.length - 1] ?? null;
  const snapshot = revision ? await getRevisionData(revision.id) : null;
  const history = await getReportHistory(reportId);
  const shares = await listReportShares(reportId);
  const capabilities = await getReportCapabilities(report, revision, viewer);
  return {
    report,
    revision,
    revisions,
    snapshot,
    findings: snapshot?.findings ?? [],
    evidenceEntries: (snapshot?.evidenceEntries ?? []).map((entry) => ({
      ...entry,
      thumbnailUrl: `/api/evidence/${entry.evidenceFileId}`,
      fullSizeUrl: `/api/evidence/${entry.evidenceFileId}`
    })),
    correctiveActions: snapshot?.correctiveActions ?? [],
    inspectionItems: snapshot?.inspectionItems ?? [],
    history,
    shares,
    capabilities
  };
}

export async function exportReportsCsv(params: ReportListParams, viewer: ReportViewer): Promise<string> {
  const result = await listReports({ ...params, page: 1, pageSize: 1000000 }, viewer);
  const escape = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const headers = ["Report ID", "Inspection ID", "Client", "Site", "Auditor", "Created Date", "Updated Date", "Status"];
  const rows = result.items.map((item) => [
    item.reportNumber,
    item.inspectionId,
    item.clientName,
    item.siteName,
    item.auditorName,
    item.createdAt,
    item.updatedAt,
    item.status
  ].map(escape).join(","));
  return `\ufeff${[headers.map(escape).join(","), ...rows].join("\r\n")}`;
}

function filenamePart(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60) || "inspection";
}

export async function exportInspectionDocx(inspectionId: number): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
  const data = await buildReportData(`INS-${inspectionId}`, 1, inspectionId);
  const buffer = await renderInspectionDocx(data);
  return {
    buffer,
    filename: `Inspection_Report_${inspectionId}_${filenamePart(data.site.name)}.docx`,
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  };
}

export async function getRevisionFile(revisionId: number, type: "word" | "pdf"): Promise<{ buffer: Buffer; filename: string; contentType: string } | null> {
  const revision = await getRevisionById(revisionId);
  if (!revision) return null;
  const key = type === "word" ? revision.wordStorageKey : revision.pdfStorageKey;
  if (!key) return null;
  const root = getReportStorageRoot();
  const fullPath = path.resolve(root, key);
  if (!fullPath.startsWith(root + path.sep)) return null;
  try {
    const buffer = await readFile(fullPath);
    const expectedHash = type === "word" ? revision.wordSha256 : revision.pdfSha256;
    if (expectedHash) {
      const actualHash = createHash("sha256").update(buffer).digest("hex");
      if (actualHash !== expectedHash) return null;
    }
    const filename = path.basename(key);
    const contentType = type === "word" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf";
    return { buffer, filename, contentType };
  } catch {
    return null;
  }
}


