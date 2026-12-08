import { Router, type Request, type Response } from "express";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";
import {
  ReportError,
  approveRevision,
  assertReportView,
  createCorrection,
  createReport,
  exportReportsCsv,
  getReportById,
  getReportSummary,
  getReportWorkspace,
  getRevisionById,
  getRevisionFile,
  getRevisionPreview,
  issueRevision,
  listEligibleInspections,
  listReportShares,
  listReports,
  listRevisions,
  requestChanges,
  shareReportWithClient,
  startReportReview,
  submitRevision,
  updateReportContent,
  type ReportListParams,
  type ReportViewer
} from "./reports.service.js";
import { getInspectionById } from "../inspections/inspections.service.js";

const router = Router();

type AsyncHandler = (req: Request, res: Response) => Promise<void>;

function wrap(handler: AsyncHandler) {
  return (req: Request, res: Response): void => {
    void handler(req, res).catch((error: unknown) => sendError(res, error));
  };
}

function sendError(res: Response, error: unknown): void {
  if (error instanceof ReportError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  res.status(500).json({ error: { code: "SERVER_ERROR", message: "An unexpected error occurred." } });
}

function viewerFromRequest(req: Request): ReportViewer {
  return { userId: req.auth!.userId, roles: req.auth!.roles, permissions: req.auth!.permissions };
}

function parseId(value: string | undefined, label: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new ReportError(`Invalid ${label}.`);
  return id;
}

function optionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function reportListParamsFromQuery(req: Request): ReportListParams {
  const sortByRaw = optionalString(req.query.sortBy);
  const sortBy = sortByRaw === "id" || sortByRaw === "createdAt" || sortByRaw === "status" || sortByRaw === "updatedAt" || sortByRaw === "inspectionDate" ? sortByRaw : "createdAt";
  return {
    id: optionalNumber(req.query.id),
    inspectionId: optionalNumber(req.query.inspectionId),
    siteId: optionalNumber(req.query.siteId),
    clientId: optionalNumber(req.query.clientId),
    auditorEmployeeId: optionalNumber(req.query.auditorId),
    search: optionalString(req.query.search),
    status: optionalString(req.query.status),
    dateFrom: optionalString(req.query.dateFrom),
    dateTo: optionalString(req.query.dateTo),
    inspectionDateFrom: optionalString(req.query.inspectionDateFrom),
    inspectionDateTo: optionalString(req.query.inspectionDateTo),
    sortBy,
    sortDir: req.query.sortDir === "asc" ? "asc" : "desc",
    page: Math.max(1, Number(req.query.page ?? 1) || 1),
    pageSize: Math.min(500, Math.max(1, Number(req.query.pageSize ?? 20) || 20))
  };
}

async function assertRevisionView(revisionId: number, viewer: ReportViewer): Promise<void> {
  const revision = await getRevisionById(revisionId);
  if (!revision) throw new ReportError("Revision not found.", 404, "NOT_FOUND");
  const report = await getReportById(revision.reportId);
  if (!report) throw new ReportError("Report not found.", 404, "NOT_FOUND");
  await assertReportView(report.id, viewer);
}

router.get("/", requireAuth, wrap(async (req, res) => {
  const result = await listReports(reportListParamsFromQuery(req), viewerFromRequest(req));
  res.status(200).json(result);
}));

router.get("/summary", requireAuth, wrap(async (req, res) => {
  res.status(200).json(await getReportSummary(viewerFromRequest(req)));
}));

router.get("/eligible-inspections", requireAuth, wrap(async (req, res) => {
  const viewer = viewerFromRequest(req);
  if (!viewer.permissions.includes("reports.create")) {
    throw new ReportError("You do not have permission to generate reports.", 403, "FORBIDDEN");
  }
  res.status(200).json({ items: await listEligibleInspections(viewer) });
}));

router.get("/export.csv", requireAuth, wrap(async (req, res) => {
  const csv = await exportReportsCsv(reportListParamsFromQuery(req), viewerFromRequest(req));
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="reports-register.csv"');
  res.status(200).send(csv);
}));

router.post("/", requireAuth, requirePermission("reports.create"), doubleCsrfProtection, wrap(async (req, res) => {
  const inspectionId = parseId(String(req.body?.inspectionId ?? ""), "inspection id");
  const inspection = await getInspectionById(inspectionId);
  if (!inspection) throw new ReportError("Inspection not found.", 404, "NOT_FOUND");
  if (inspection.status !== "submitted" && inspection.status !== "amended") {
    throw new ReportError("Reports can only be created from completed inspections.", 409, "CONFLICT");
  }
  const result = await createReport(inspectionId, req.auth!.userId, viewerFromRequest(req));
  res.status(201).json(result);
}));

router.get("/revisions/:id/preview", requireAuth, wrap(async (req, res) => {
  const id = parseId(req.params.id, "revision id");
  await assertRevisionView(id, viewerFromRequest(req));
  const preview = await getRevisionPreview(id);
  if (!preview) throw new ReportError("Preview not found.", 404, "NOT_FOUND");
  res.status(200).json(preview);
}));

router.get("/revisions/:id/download/:type", requireAuth, wrap(async (req, res) => {
  const id = parseId(req.params.id, "revision id");
  const type = req.params.type === "pdf" ? "pdf" : req.params.type === "word" ? "word" : null;
  if (!type) throw new ReportError("Invalid file type.");
  const viewer = viewerFromRequest(req);
  if (!viewer.permissions.includes("reports.download") && !viewer.permissions.includes("reports.read") && !viewer.permissions.includes("reports.read_own")) {
    throw new ReportError("You do not have permission to download reports.", 403, "FORBIDDEN");
  }
  await assertRevisionView(id, viewer);
  const file = await getRevisionFile(id, type);
  if (!file) throw new ReportError("File not found.", 404, "NOT_FOUND");
  res.setHeader("Content-Type", file.contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
}));

router.post("/revisions/:id/review/start", requireAuth, requirePermission("reports.review"), doubleCsrfProtection, wrap(async (req, res) => {
  const id = parseId(req.params.id, "revision id");
  const revision = await startReportReview(id, req.auth!.userId);
  if (!revision) throw new ReportError("Revision cannot be reviewed.", 409, "CONFLICT");
  res.status(200).json({ revision });
}));

router.post("/revisions/:id/submit", requireAuth, requirePermission("reports.submit"), doubleCsrfProtection, wrap(async (req, res) => {
  const id = parseId(req.params.id, "revision id");
  const comments = optionalString(req.body?.comments);
  const revision = await submitRevision(id, req.auth!.userId, comments, viewerFromRequest(req));

  if (!revision) throw new ReportError("Revision cannot be submitted.", 409, "CONFLICT");
  res.status(200).json({ revision });
}));

router.post("/revisions/:id/request-changes", requireAuth, requirePermission("reports.review"), doubleCsrfProtection, wrap(async (req, res) => {
  const id = parseId(req.params.id, "revision id");
  const comments = String(req.body?.comments ?? "").trim();
  if (!comments) throw new ReportError("Review comments are required.");
  const revision = await requestChanges(id, req.auth!.userId, comments);
  if (!revision) throw new ReportError("Revision cannot be reviewed.", 409, "CONFLICT");
  res.status(200).json({ revision });
}));

router.post("/revisions/:id/approve", requireAuth, requirePermission("reports.approve"), doubleCsrfProtection, wrap(async (req, res) => {
  const id = parseId(req.params.id, "revision id");
  const revision = await approveRevision(id, req.auth!.userId);
  if (!revision) throw new ReportError("Revision cannot be approved.", 409, "CONFLICT");
  res.status(200).json({ revision });
}));

router.post("/revisions/:id/issue", requireAuth, requirePermission("reports.issue"), doubleCsrfProtection, wrap(async (req, res) => {
  const id = parseId(req.params.id, "revision id");
  const revision = await issueRevision(id, req.auth!.userId);
  if (!revision) throw new ReportError("Revision cannot be issued.", 409, "CONFLICT");
  res.status(200).json({ revision });
}));

router.get("/:id/workspace", requireAuth, wrap(async (req, res) => {
  const id = parseId(req.params.id, "report id");
  const workspace = await getReportWorkspace(id, viewerFromRequest(req));
  if (!workspace) throw new ReportError("Report not found.", 404, "NOT_FOUND");
  res.status(200).json(workspace);
}));

router.get("/:id/revisions", requireAuth, wrap(async (req, res) => {
  const id = parseId(req.params.id, "report id");
  const report = await getReportById(id);
  if (!report) throw new ReportError("Report not found.", 404, "NOT_FOUND");
  await assertReportView(id, viewerFromRequest(req));
  res.status(200).json({ items: await listRevisions(id) });
}));

router.get("/:id/shares", requireAuth, wrap(async (req, res) => {
  const id = parseId(req.params.id, "report id");
  const report = await getReportById(id);
  if (!report) throw new ReportError("Report not found.", 404, "NOT_FOUND");
  await assertReportView(id, viewerFromRequest(req));
  res.status(200).json({ items: await listReportShares(id) });
}));

router.put("/:id/content", requireAuth, doubleCsrfProtection, wrap(async (req, res) => {
  const id = parseId(req.params.id, "report id");
  const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
  res.status(200).json(await updateReportContent(id, viewerFromRequest(req), body));
}));

router.post("/:id/correct", requireAuth, requirePermission("reports.correct"), doubleCsrfProtection, wrap(async (req, res) => {
  const id = parseId(req.params.id, "report id");
  const reason = String(req.body?.reason ?? "").trim();
  if (!reason) throw new ReportError("Correction reason is required.");
  res.status(201).json(await createCorrection(id, reason, req.auth!.userId, viewerFromRequest(req)));
}));

router.post("/:id/share", requireAuth, requirePermission("reports.issue"), doubleCsrfProtection, wrap(async (req, res) => {
  const id = parseId(req.params.id, "report id");
  const result = await shareReportWithClient(id, req.auth!.userId);
  if (!result) throw new ReportError("Report not found.", 404, "NOT_FOUND");
  res.status(200).json(result);
}));

router.get("/:id", requireAuth, wrap(async (req, res) => {
  const id = parseId(req.params.id, "report id");
  const report = await getReportById(id);
  if (!report) throw new ReportError("Report not found.", 404, "NOT_FOUND");
  await assertReportView(id, viewerFromRequest(req));
  const revisions = await listRevisions(id);
  const current = report.currentRevisionId ? revisions.find((revision) => revision.id === report.currentRevisionId) ?? null : revisions[revisions.length - 1] ?? null;
  res.status(200).json({ report, revision: current, revisions });
}));

export default router;
