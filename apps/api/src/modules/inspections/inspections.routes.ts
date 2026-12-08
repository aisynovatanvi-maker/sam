import { Router, type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { getEmployeeByUserId } from "../employees/employees.service.js";
import { getVisitById, createVisit } from "../scheduling/visits.service.js";
import { getPool } from "../../db/pool.js";
import {
  createInspection, getInspectionById, listInspections, updateInspection, submitInspection, amendInspection,
  createInspectionItem, listInspectionItems, updateInspectionItem, itemSchema,
  createFinding, createFindingForEvidence, getFindingById, listFindings, updateFinding, findingSchema, findingUpdateSchema,
  createCorrectiveAction, listCorrectiveActions, updateCorrectiveAction, verifyCorrectiveAction, correctiveActionSchema, correctiveActionUpdateSchema,
  inspectionCreateSchema, inspectionUpdateSchema,
  listEvidenceRegister, updateEvidenceRegisterEntry, updateEvidenceVerificationNote, getInspectionEvidenceRecordById, uploadInspectionEvidence,
  createAcknowledgement, listAcknowledgements, submissionErrorMessages,
  getInspectionWorkspace, getInspectionWorkspaceDetail,
  type InspectionWorkspaceFilters, type InspectionWorkspaceScope
} from "./inspections.service.js";
import ExcelJS from "exceljs";
import { exportInspectionDocx } from "../reports/reports.service.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";

const router = Router();

const INSPECTION_EVIDENCE_MAX_BYTES = 10 * 1024 * 1024;
const evidenceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: INSPECTION_EVIDENCE_MAX_BYTES, files: 1 }
});

function evidenceUploadMiddleware(req: Request, res: Response, next: NextFunction) {
  evidenceUpload.single("photo")(req, res, (error: unknown) => {
    if (error) {
      const message = (error as { code?: string }).code === "LIMIT_FILE_SIZE"
        ? "Photograph must be 10 MB or smaller."
        : "The photograph could not be uploaded. Choose a JPEG, PNG or WebP image.";
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message } });
      return;
    }
    next();
  });
}

function parseOptionalPositiveInt(value: unknown): number | null | "invalid" {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : "invalid";
}

function parseOptionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

async function workspaceScope(req: Request): Promise<InspectionWorkspaceScope | null> {
  if (!req.auth) return null;
  if (req.auth.permissions.includes("inspections.read")) return { canViewAll: true, employeeId: null };
  if (!req.auth.permissions.includes("inspections.read_self")) return null;
  const employee = await getEmployeeByUserId(req.auth.userId);
  return { canViewAll: false, employeeId: employee?.id ?? null };
}

// Start (or resume) a spreadsheet-style inspection register for a site/date.
router.post("/start", requireAuth, doubleCsrfProtection, requirePermission("inspections.create"), async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const siteId = Number(req.body?.siteId);
  const clientId = parseOptionalPositiveInt(req.body?.clientId);
  const requestedVisitId = parseOptionalPositiveInt(req.body?.visitId);
  const requestedAuditorEmployeeId = parseOptionalPositiveInt(req.body?.auditorEmployeeId);
  const inspectionDate = (typeof req.body?.inspectionDate === "string" ? req.body.inspectionDate : "") as string;
  const forceNew = Boolean(req.body?.forceNew);
  if (!Number.isInteger(siteId) || siteId <= 0) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Select a valid site." } }); return;
  }
  if (clientId === "invalid") {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Select a valid client." } }); return;
  }
  if (requestedVisitId === "invalid") {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Select a valid scheduled visit." } }); return;
  }
  if (requestedAuditorEmployeeId === "invalid") {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Select a valid auditor." } }); return;
  }
  if (!inspectionDate || Number.isNaN(Date.parse(inspectionDate))) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Select a valid inspection date and time." } }); return;
  }

  const pool = getPool();
  const [siteRows] = await pool.execute("SELECT id, client_id, is_active FROM sites WHERE id = ? LIMIT 1", [siteId]);
  const site = (siteRows as Array<{ id: number; client_id: number; is_active: number }>)[0];
  if (!site || !site.is_active) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Site not found or inactive." } }); return;
  }
  if (clientId && Number(site.client_id) !== clientId) {
    res.status(409).json({ error: { code: "CONFLICT", message: "The selected site does not belong to the selected client." } }); return;
  }

  const canChooseAuditor = req.auth.permissions.includes("inspections.read");
  const signedInEmployee = await getEmployeeByUserId(req.auth.userId);
  let resolvedEmployeeId = signedInEmployee?.id ?? null;
  if (requestedAuditorEmployeeId && canChooseAuditor) {
    const [auditorRows] = await pool.execute(
      "SELECT id FROM employees WHERE id = ? AND auditor_eligible = 1 AND employment_status = 'active' LIMIT 1",
      [requestedAuditorEmployeeId]
    );
    if ((auditorRows as Array<{ id: number }>).length === 0) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Select an active eligible auditor." } }); return;
    }
    resolvedEmployeeId = requestedAuditorEmployeeId;
  }
  if (!resolvedEmployeeId) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Your account is not linked to an employee profile." } }); return;
  }

  const dateOnly = inspectionDate.slice(0, 10);
  let visit = null;
  if (requestedVisitId) {
    const [visitRows] = await pool.execute(
      `SELECT id FROM site_visits
       WHERE id = ? AND site_id = ? AND employee_id = ? AND DATE(planned_start) = ? AND status NOT IN ('cancelled','no_show')
       LIMIT 1`,
      [requestedVisitId, siteId, resolvedEmployeeId, dateOnly]
    );
    const matchedVisitId = (visitRows as Array<{ id: number }>)[0]?.id;
    if (!matchedVisitId) {
      res.status(409).json({ error: { code: "CONFLICT", message: "The selected visit does not match this client, site, auditor and inspection date." } }); return;
    }
    visit = await getVisitById(Number(matchedVisitId));
  } else {
    const [visitRows] = await pool.execute(
      `SELECT id FROM site_visits
       WHERE site_id = ? AND employee_id = ? AND DATE(planned_start) = ? AND status NOT IN ('cancelled','no_show')
       ORDER BY planned_start ASC LIMIT 1`,
      [siteId, resolvedEmployeeId, dateOnly]
    );
    const matchedVisitId = (visitRows as Array<{ id: number }>)[0]?.id;
    visit = matchedVisitId ? await getVisitById(Number(matchedVisitId)) : null;
  }

  if (!visit) {
    const end = new Date(inspectionDate);
    end.setHours(end.getHours() + 2);
    const plannedEnd = end.toISOString().slice(0, 19).replace("T", " ");
    try {
      visit = await createVisit(
        { siteId, employeeId: resolvedEmployeeId, plannedStart: inspectionDate, plannedEnd, purpose: null, notes: null },
        req.auth.userId
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to create visit.";
      const map: Record<string, string> = {
        NO_ACTIVE_ASSIGNMENT: "No active assignment links the selected auditor to this site. Choose an assigned visit or ask a coordinator to schedule one.",
        INVALID_ASSIGNMENT: "No active assignment links the selected auditor to this site. Choose an assigned visit or ask a coordinator to schedule one.",
        LEAVE_CONFLICT: "The selected auditor has approved leave on this date.",
        OVERLAPPING_VISIT: "The selected auditor already has an overlapping visit on this date."
      };
      res.status(409).json({ error: { code: "CONFLICT", message: map[message] ?? "A visit could not be created for this site and date." } });
      return;
    }
  }

  if (!forceNew) {
    const [existingRows] = await pool.execute(
      `SELECT id FROM inspections
       WHERE site_id = ? AND employee_id = ? AND DATE(inspection_date) = ?
       ORDER BY created_at DESC LIMIT 1`,
      [siteId, resolvedEmployeeId, dateOnly]
    );
    const existingId = (existingRows as Array<{ id: number }>)[0]?.id;
    if (existingId) {
      const existing = await getInspectionById(existingId);
      res.status(200).json({ inspection: existing, visit, reused: true, requiresConfirmation: true, message: "An inspection already exists for this site and date. Continue editing it or start a new one." });
      return;
    }
  }

  const inspection = await createInspection(
    { visitId: visit.id, inspectionDate, summary: null, notes: null, reinspectionOfInspectionId: undefined },
    req.auth.userId,
    visit.employeeId,
    visit.siteId
  );
  res.status(201).json({ inspection, visit, reused: false, requiresConfirmation: false });
});

router.get("/", requireAuth, async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  if (!req.auth.permissions.includes("inspections.read") && !req.auth.permissions.includes("inspections.read_self")) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view inspections." } }); return;
  }
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 20)));
  const visitId = req.query.visitId ? Number(req.query.visitId) : undefined;
  const siteId = req.query.siteId ? Number(req.query.siteId) : undefined;
  const status = typeof req.query.status === "string" ? req.query.status : undefined;

  if (req.auth.permissions.includes("inspections.read_self") && !req.auth.permissions.includes("inspections.read")) {
    const employee = await getEmployeeByUserId(req.auth.userId);
    if (!employee) { res.status(200).json({ items: [], total: 0 }); return; }
    const result = await listInspections({ visitId, siteId, status, page, pageSize });
    const filtered = result.items.filter((i) => i.employeeId === employee.id);
    res.status(200).json({ items: filtered, total: filtered.length });
    return;
  }

  const result = await listInspections({ visitId, siteId, status, page, pageSize });
  res.status(200).json(result);
});

router.get("/workspace", requireAuth, async (req, res) => {
  const scope = await workspaceScope(req);
  if (!scope) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view inspections." } }); return; }
  const clientId = parseOptionalPositiveInt(req.query.clientId);
  const siteId = parseOptionalPositiveInt(req.query.siteId);
  const employeeId = parseOptionalPositiveInt(req.query.employeeId);
  if (clientId === "invalid" || siteId === "invalid" || employeeId === "invalid") {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Select valid filters." } }); return;
  }
  const from = parseOptionalText(req.query.from);
  const to = parseOptionalText(req.query.to);
  if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from) || to && !/^\d{4}-\d{2}-\d{2}$/.test(to) || from && to && from > to) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Choose a valid date range." } }); return;
  }
  const filters: InspectionWorkspaceFilters = {
    search: parseOptionalText(req.query.search),
    clientId: clientId ?? undefined,
    siteId: siteId ?? undefined,
    employeeId: employeeId ?? undefined,
    status: parseOptionalText(req.query.status),
    reportStatus: parseOptionalText(req.query.reportStatus),
    from,
    to,
    page: Number(req.query.page ?? 1),
    pageSize: Number(req.query.pageSize ?? 20),
    sort: parseOptionalText(req.query.sort) ?? "inspectionDate",
    direction: req.query.direction === "asc" ? "asc" : "desc"
  };
  res.status(200).json(await getInspectionWorkspace(filters, scope));
});

router.get("/:id/workspace", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } }); return; }
  if (!(await ownsInspection(req, id))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this inspection." } }); return; }
  const detail = await getInspectionWorkspaceDetail(id, { canViewAll: true, employeeId: null });
  if (!detail) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Inspection not found." } }); return; }
  res.status(200).json(detail);
});

router.get("/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  if (!(await ownsInspection(req, id))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this inspection." } }); return; }
  const inspection = await getInspectionById(id);
  if (!inspection) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Inspection not found." } }); return; }
  const items = await listInspectionItems(id);
  const findings = await listFindings(id);
  res.status(200).json({ inspection, items, findings });
});

router.post("/", requireAuth, doubleCsrfProtection, requirePermission("inspections.create"), async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const parsed = inspectionCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join(" ") || "Check the inspection details and try again." } });
    return;
  }
  const visit = await getVisitById(parsed.data.visitId);
  if (!visit) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Visit not found. Choose a valid visit." } }); return; }
  if (visit.status === "cancelled" || visit.status === "no_show") {
    res.status(409).json({ error: { code: "CONFLICT", message: "Inspections cannot be created for cancelled or no-show visits." } }); return;
  }
  const employee = await getEmployeeByUserId(req.auth.userId);
  const hasGlobalAccess = req.auth.permissions.includes("inspections.read");
  const isAssignedAuditor = Boolean(employee && employee.id === visit.employeeId);
  if (!hasGlobalAccess && !isAssignedAuditor) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You can only create inspections for visits assigned to you. Choose one of your own visits." } });
    return;
  }
  if (parsed.data.reinspectionOfInspectionId) {
    const original = await getInspectionById(parsed.data.reinspectionOfInspectionId);
    if (!original) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "The original inspection was not found. Choose a valid inspection." } });
      return;
    }
    if (original.siteId !== visit.siteId) {
      res.status(409).json({ error: { code: "CONFLICT", message: "The original inspection belongs to a different site. Choose an inspection from the same site." } });
      return;
    }
  }
  try {
    const inspection = await createInspection(parsed.data, req.auth.userId, visit.employeeId, visit.siteId);
    res.status(201).json({ inspection });
  } catch (error) {
    res.status(500).json({ error: { code: "SERVER_ERROR", message: error instanceof Error ? error.message : "Failed to create inspection." } });
  }
});

router.put("/:id", requireAuth, doubleCsrfProtection, requirePermission("inspections.update"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } }); return; }
  if (!(await ownsInspection(req, id))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to update this inspection." } }); return; }
  const parsed = inspectionUpdateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } }); return; }
  try {
    const inspection = await updateInspection(id, parsed.data, req.auth!.userId);
    if (!inspection) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Inspection not found." } }); return; }
    res.status(200).json({ inspection });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update inspection.";
    if (message === "INVALID_STATUS") { res.status(409).json({ error: { code: "CONFLICT", message: "Only draft or amended inspections can be edited." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.post("/:id/submit", requireAuth, doubleCsrfProtection, requirePermission("inspections.submit"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } }); return; }
  if (!(await ownsInspection(req, id))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to submit this inspection." } }); return; }
  try {
    const inspection = await submitInspection(id, req.auth!.userId);
    if (!inspection) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Inspection not found." } }); return; }
    res.status(200).json({ inspection });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to submit inspection.";
    if (message === "INVALID_STATUS") { res.status(409).json({ error: { code: "CONFLICT", message: "Only draft or amended inspections can be submitted." } }); return; }
    if (message === "NOT_FOUND") { res.status(404).json({ error: { code: "NOT_FOUND", message: "Inspection not found." } }); return; }
    if (submissionErrorMessages[message]) { res.status(422).json({ error: { code: message, message: submissionErrorMessages[message] } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.post("/:id/amend", requireAuth, doubleCsrfProtection, requirePermission("inspections.update"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } }); return; }
  if (!req.auth?.permissions.includes("inspections.read")) {
    if (!(await ownsInspection(req, id))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to amend this inspection." } }); return; }
  }
  try {
    const inspection = await amendInspection(id, req.auth!.userId);
    if (!inspection) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Inspection not found." } }); return; }
    res.status(200).json({ inspection });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to amend inspection.";
    if (message === "INVALID_STATUS") { res.status(409).json({ error: { code: "CONFLICT", message: "Only submitted inspections can be amended." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.get("/:id/items", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } }); return; }
  if (!(await ownsInspection(req, id))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "Forbidden." } }); return; }
  const items = await listInspectionItems(id);
  res.status(200).json({ items });
});

router.post("/:id/items", requireAuth, doubleCsrfProtection, requirePermission("inspections.update"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } }); return; }
  if (!(await ownsInspection(req, id))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "Forbidden." } }); return; }
  const inspection = await getInspectionById(id);
  if (!inspection || (inspection.status !== "draft" && inspection.status !== "amended")) {
    res.status(409).json({ error: { code: "CONFLICT", message: "Items can only be added to draft or amended inspections." } }); return;
  }
  const parsed = itemSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } }); return; }
  const item = await createInspectionItem(id, parsed.data, req.auth!.userId);
  res.status(201).json({ item });
});

router.put("/:id/items/:itemId", requireAuth, doubleCsrfProtection, requirePermission("inspections.update"), async (req, res) => {
  const inspectionId = Number(req.params.id);
  const itemId = Number(req.params.itemId);
  if (!Number.isInteger(inspectionId) || inspectionId <= 0 || !Number.isInteger(itemId) || itemId <= 0) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection or item id." } }); return;
  }
  if (!(await ownsInspection(req, inspectionId))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "Forbidden." } }); return; }
  const parsed = itemSchema.partial().safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } }); return; }
  const item = await updateInspectionItem(itemId, parsed.data, req.auth!.userId);
  if (!item) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Inspection item not found." } }); return; }
  res.status(200).json({ item });
});

router.get("/:id/findings", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } }); return; }
  if (!(await ownsInspection(req, id))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "Forbidden." } }); return; }
  const findings = await listFindings(id);
  res.status(200).json({ findings });
});

router.post("/:id/findings", requireAuth, doubleCsrfProtection, requirePermission("findings.manage"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } }); return; }
  if (!(await ownsInspection(req, id))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "Forbidden." } }); return; }
  const parsed = findingSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } }); return; }
  const finding = await createFinding({ ...parsed.data, inspectionId: id }, req.auth!.userId);
  res.status(201).json({ finding });
});

router.post("/:id/evidence/:evidenceId/findings", requireAuth, doubleCsrfProtection, requirePermission("findings.manage"), async (req, res) => {
  const inspectionId = Number(req.params.id);
  const evidenceId = Number(req.params.evidenceId);
  if (!Number.isInteger(inspectionId) || inspectionId <= 0 || !Number.isInteger(evidenceId) || evidenceId <= 0) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection or photograph id." } }); return;
  }
  const evidence = await getInspectionEvidenceRecordById(evidenceId);
  if (!evidence || evidence.inspectionId !== inspectionId) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Photograph not found for this inspection." } }); return; }
  if (!(await ownsInspection(req, inspectionId))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to add findings to this inspection." } }); return; }
  const parsed = findingSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } }); return; }
  try {
    const finding = await createFindingForEvidence({ ...parsed.data, inspectionId, evidenceRegisterId: evidenceId }, req.auth!.userId);
    res.status(201).json({ finding });
  } catch (error) {
    if (error instanceof Error && error.message === "EVIDENCE_NOT_FOUND") {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Photograph not found for this inspection." } }); return;
    }
    throw error;
  }
});

router.put("/findings/:id", requireAuth, doubleCsrfProtection, requirePermission("findings.manage"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid finding id." } }); return; }
  const existing = await getFindingById(id);
  if (!existing) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Finding not found." } }); return; }
  if (!(await ownsInspection(req, existing.inspectionId))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to update this finding." } }); return; }
  const parsed = findingUpdateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } }); return; }
  const finding = await updateFinding(id, parsed.data, req.auth!.userId);
  if (!finding) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Finding not found." } }); return; }
  res.status(200).json({ finding });
});

router.post("/findings/:id/actions", requireAuth, doubleCsrfProtection, requirePermission("corrective_actions.manage"), async (req, res) => {
  const findingId = Number(req.params.id);
  if (!Number.isInteger(findingId) || findingId <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid finding id." } }); return; }
  const parsed = correctiveActionSchema.safeParse({ ...req.body, findingId });
  if (!parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } }); return; }
  const action = await createCorrectiveAction(parsed.data, req.auth!.userId);
  res.status(201).json({ action });
});

router.get("/findings/:id/actions", requireAuth, async (req, res) => {
  const findingId = Number(req.params.id);
  if (!Number.isInteger(findingId) || findingId <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid finding id." } }); return; }
  const actions = await listCorrectiveActions(findingId);
  res.status(200).json({ actions });
});

router.put("/corrective-actions/:id", requireAuth, doubleCsrfProtection, requirePermission("corrective_actions.manage"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid action id." } }); return; }
  const parsed = correctiveActionUpdateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } }); return; }
  const action = await updateCorrectiveAction(id, parsed.data, req.auth!.userId);
  if (!action) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Corrective action not found." } }); return; }
  res.status(200).json({ action });
});

router.post("/corrective-actions/:id/verify", requireAuth, doubleCsrfProtection, requirePermission("corrective_actions.verify"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid action id." } }); return; }
  try {
    const action = await verifyCorrectiveAction(id, req.auth!.userId, req.body?.reinspectionNotes);
    if (!action) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Corrective action not found." } }); return; }
    res.status(200).json({ action });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to verify.";
    if (message === "INVALID_STATUS") { res.status(409).json({ error: { code: "CONFLICT", message: "Only completed actions can be verified." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.post("/:id/evidence/upload", requireAuth, doubleCsrfProtection, requirePermission("inspections.update"), evidenceUploadMiddleware, async (req: Request, res: Response) => {
  const inspectionId = Number(req.params.id);
  if (!Number.isInteger(inspectionId) || inspectionId <= 0) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } });
    return;
  }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const inspection = await getInspectionById(inspectionId);
  if (!inspection) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Inspection not found." } }); return; }
  const pool = getPool();
  // Fetch site GPS for geofence comparison
  const [siteRows] = await pool.execute("SELECT latitude, longitude, geofence_radius_meters FROM sites WHERE id = ? LIMIT 1", [inspection.siteId]);
  const siteRow = (siteRows as Array<{ latitude: number | null; longitude: number | null; geofence_radius_meters: number }>)[0];
  if (!(await ownsInspection(req, inspectionId))) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to add evidence to this inspection." } });
    return;
  }
  if (!req.file) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Choose a JPEG, PNG or WebP photograph to upload." } });
    return;
  }
  const findingId = parseOptionalPositiveInt(req.body?.findingId);
  const inspectionItemId = parseOptionalPositiveInt(req.body?.inspectionItemId);
  const correctiveActionId = parseOptionalPositiveInt(req.body?.correctiveActionId);
  if (findingId === "invalid" || inspectionItemId === "invalid" || correctiveActionId === "invalid") {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Choose a valid finding, item or corrective action." } });
    return;
  }
  if (findingId) {
    const [rows] = await pool.execute("SELECT inspection_id FROM findings WHERE id = ? LIMIT 1", [findingId]);
    const finding = (rows as Array<{ inspection_id: number }>)[0];
    if (!finding || Number(finding.inspection_id) !== inspectionId) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "The selected finding does not belong to this inspection." } });
      return;
    }
  }
  if (inspectionItemId) {
    const [rows] = await pool.execute("SELECT inspection_id FROM inspection_items WHERE id = ? LIMIT 1", [inspectionItemId]);
    const item = (rows as Array<{ inspection_id: number }>)[0];
    if (!item || Number(item.inspection_id) !== inspectionId) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "The selected inspection item does not belong to this inspection." } });
      return;
    }
  }
  if (correctiveActionId) {
    const [rows] = await pool.execute(
      `SELECT f.inspection_id FROM corrective_actions ca JOIN findings f ON f.id = ca.finding_id WHERE ca.id = ? LIMIT 1`,
      [correctiveActionId]
    );
    const action = (rows as Array<{ inspection_id: number }>)[0];
    if (!action || Number(action.inspection_id) !== inspectionId) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "The selected corrective action does not belong to this inspection." } });
      return;
    }
  }
  const browserLat = req.body?.browserLatitude !== undefined && req.body?.browserLatitude !== "" ? Number(req.body.browserLatitude) : null;
  const browserLon = req.body?.browserLongitude !== undefined && req.body?.browserLongitude !== "" ? Number(req.body.browserLongitude) : null;
  const browserAcc = req.body?.browserAccuracy !== undefined && req.body?.browserAccuracy !== "" ? Number(req.body.browserAccuracy) : null;
  const browserCaptureTimestamp = typeof req.body?.browserCaptureTimestamp === "string" ? req.body.browserCaptureTimestamp : null;
  const description = typeof req.body?.description === "string" ? req.body.description.trim() : "";
  const remark = typeof req.body?.remark === "string" ? req.body.remark.trim() : "";
  if (description.length > 4000 || remark.length > 4000) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Description and remark must be 4000 characters or fewer." } });
    return;
  }
  const captureMethod = req.body?.captureMethod === "camera" ? "camera" : "gallery";
  try {
    const entry = await uploadInspectionEvidence({
      inspectionId,
      findingId,
      inspectionItemId,
      correctiveActionId,
      description: description || null,
      remark: remark || null,
      originalFilename: req.file.originalname || "inspection-photo",
      mimetype: req.file.mimetype,
      buffer: req.file.buffer,
      actorUserId: req.auth.userId,
      captureMethod,
      inspectionDate: inspection.inspectionDate,
      browserLatitude: browserLat,
      browserLongitude: browserLon,
      browserAccuracy: browserAcc,
      browserCaptureTimestamp: browserCaptureTimestamp,
      siteLatitude: siteRow?.latitude ?? null,
      siteLongitude: siteRow?.longitude ?? null,
      siteGeofenceRadius: siteRow?.geofence_radius_meters ?? 100
    });
    res.status(201).json({ entry });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to upload evidence.";
    if (message === "INVALID_FILE_SIZE") {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Photograph must be between 1 byte and 10 MB." } });
      return;
    }
    if (message === "INVALID_FILE_TYPE") {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Photograph must be a JPEG, PNG or WebP image." } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message: "The evidence could not be saved. Please try again." } });
  }
});

router.post("/:id/evidence", requireAuth, doubleCsrfProtection, requirePermission("inspections.update"), async (req, res) => {
  const inspectionId = Number(req.params.id);
  const evidenceFileId = parseOptionalPositiveInt(req.body?.evidenceFileId);
  const findingId = parseOptionalPositiveInt(req.body?.findingId);
  const correctiveActionId = parseOptionalPositiveInt(req.body?.correctiveActionId);
  if (!Number.isInteger(inspectionId) || inspectionId <= 0 || evidenceFileId === null || evidenceFileId === "invalid") {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Choose a valid inspection and evidence file." } }); return;
  }
  if (findingId === "invalid" || correctiveActionId === "invalid") {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Choose a valid finding or corrective action." } }); return;
  }
  if (!(await ownsInspection(req, inspectionId))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to add evidence to this inspection." } }); return; }
  const pool = getPool();
  const [evidenceRows] = await pool.execute("SELECT id FROM evidence_files WHERE id = ? LIMIT 1", [evidenceFileId]);
  if ((evidenceRows as Array<{ id: number }>).length === 0) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Evidence file not found." } });
    return;
  }
  try {
    await pool.execute(
      "INSERT INTO inspection_evidence (inspection_id, finding_id, corrective_action_id, evidence_file_id, created_by_user_id) VALUES (?, ?, ?, ?, ?)",
      [inspectionId, findingId, correctiveActionId, evidenceFileId, req.auth!.userId]
    );
    res.status(201).json({ linked: true });
  } catch {
    res.status(500).json({ error: { code: "SERVER_ERROR", message: "The evidence could not be linked. Please try again." } });
  }
});

router.get("/:id/evidence-register", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } }); return; }
  if (!(await ownsInspection(req, id))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "Forbidden." } }); return; }
  const items = await listEvidenceRegister(id);
  res.status(200).json({ items });
});

router.put("/evidence/:id", requireAuth, doubleCsrfProtection, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid evidence register entry id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const record = await getInspectionEvidenceRecordById(id);
  if (!record) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Evidence register entry not found." } }); return; }
  if (!(await ownsInspection(req, record.inspectionId))) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to update this evidence." } });
    return;
  }
  const allowedStatuses = ["uploaded", "ready_for_review", "finding_raised", "corrective_action_open", "closed"];
  if (req.body?.status !== undefined && !allowedStatuses.includes(req.body.status)) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Select a valid evidence status." } }); return;
  }
  const description = typeof req.body?.description === "string" ? req.body.description.trim() : req.body?.description;
  const remark = typeof req.body?.remark === "string" ? req.body.remark.trim() : req.body?.remark;
  if (description !== undefined && description !== null && String(description).length > 4000) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Description must be 4000 characters or fewer." } }); return;
  }
  if (remark !== undefined && remark !== null && String(remark).length > 4000) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Remark must be 4000 characters or fewer." } }); return;
  }
  const entry = await updateEvidenceRegisterEntry(id, {
    description: description as string | null | undefined,
    remark: remark as string | null | undefined,
    status: req.body?.status
  }, req.auth.userId);
  if (!entry) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Evidence register entry not found." } }); return; }
  res.status(200).json({ entry });
});

router.put("/evidence/:id/verification-note", requireAuth, doubleCsrfProtection, requirePermission("findings.manage"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid evidence register entry id." } }); return; }
  const record = await getInspectionEvidenceRecordById(id);
  if (!record) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Evidence register entry not found." } }); return; }
  if (!(await ownsInspection(req, record.inspectionId))) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to update this verification note." } });
    return;
  }
  const note = typeof req.body?.verificationNote === "string" ? req.body.verificationNote.trim() : req.body?.verificationNote;
  if (note !== undefined && note !== null && String(note).length > 4000) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Verification note must be 4000 characters or fewer." } }); return;
  }
  const entry = await updateEvidenceVerificationNote(id, note === undefined ? null : note || null, req.auth!.userId);
  if (!entry) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Evidence register entry not found." } }); return; }
  res.status(200).json({ entry });
});

function ownsInspection(req: { auth?: { userId: number; permissions: string[] } }, inspectionId: number): Promise<boolean> {
  return (async () => {
    if (req.auth?.permissions.includes("inspections.read")) return true;
    if (!req.auth?.permissions.includes("inspections.read_self")) return false;
    const inspection = await getInspectionById(inspectionId);
    if (!inspection || !req.auth) return false;
    const employee = await getEmployeeByUserId(req.auth.userId);
    return Boolean(employee && employee.id === inspection.employeeId);
  })();
}

router.get("/:id/export/xlsx", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } }); return; }
  if (!(await ownsInspection(req, id))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "Forbidden." } }); return; }
  const inspection = await getInspectionById(id);
  if (!inspection) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Inspection not found." } }); return; }
  const items = await listInspectionItems(id);
  const evidence = await listEvidenceRegister(id);

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Inspection Register");
  sheet.columns = [
    { header: "No.", key: "no", width: 6 },
    { header: "Description / Observation", key: "desc", width: 40 },
    { header: "Status", key: "status", width: 16 },
    { header: "Remarks / Corrective Action", key: "remarks", width: 40 },
    { header: "Photographs", key: "photos", width: 40 },
    { header: "Capture Date", key: "capture", width: 22 },
    { header: "Verification", key: "verification", width: 22 }
  ];
  items.forEach((it, idx) => {
    const photos = evidence.filter((e) => e.inspectionItemId === it.id);
    sheet.addRow({
      no: idx + 1,
      desc: it.description,
      status: it.result,
      remarks: it.notes ?? "",
      photos: photos.map((e) => e.originalFilename).join(", "),
      capture: photos.map((e) => e.captureTimestamp ?? "Unavailable").join(", "),
      verification: photos.map((e) => e.verificationStatus).join(", ")
    });
  });
  sheet.getRow(1).font = { bold: true };

  const buffer = await workbook.xlsx.writeBuffer();
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="inspection-${id}.xlsx"`);
  res.send(buffer);
});

router.get("/:id/export/docx", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } }); return; }
  if (!(await ownsInspection(req, id))) { res.status(403).json({ error: { code: "FORBIDDEN", message: "Forbidden." } }); return; }
  const inspection = await getInspectionById(id);
  if (!inspection) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Inspection not found." } }); return; }
  try {
    const file = await exportInspectionDocx(id);
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  } catch (error) {
    res.status(500).json({ error: { code: "SERVER_ERROR", message: error instanceof Error ? error.message : "Failed to generate Word report." } });
  }
});

router.post("/:id/acknowledgements", requireAuth, doubleCsrfProtection, async (req, res) => {
  const inspectionId = Number(req.params.id);
  if (!Number.isInteger(inspectionId) || inspectionId <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }

  // Authorization: allow owners, global readers, or client users with portal access to this inspection's client
  let authorized = await ownsInspection(req, inspectionId);
  if (!authorized && req.auth.permissions.includes("client_portal.read")) {
    const inspection = await getInspectionById(inspectionId);
    if (inspection) {
      const pool = getPool();
      const [siteRows] = await pool.execute("SELECT client_id FROM sites WHERE id = ? LIMIT 1", [inspection.siteId]);
      const siteClientId = (siteRows as Array<{ client_id: number }>)[0]?.client_id;
      const userClientId = await (await import("../portal/portal.service.js")).getClientIdForUser(req.auth.userId);
      if (siteClientId && userClientId && siteClientId === userClientId) {
        authorized = true;
      }
    }
  }
  if (!authorized) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to acknowledge this inspection." } }); return; }
  const type = req.body?.acknowledgementType === "objection" ? "objection" : "acknowledged";
  const comment = typeof req.body?.comment === "string" ? req.body.comment.trim() : null;
  const entry = await createAcknowledgement({ inspectionId, userId: req.auth!.userId, reportRevisionId: req.body?.reportRevisionId ? Number(req.body.reportRevisionId) : null, acknowledgementType: type, comment });
  res.status(201).json({ acknowledgement: entry });
});

router.get("/:id/acknowledgements", requireAuth, async (req, res) => {
  const inspectionId = Number(req.params.id);
  if (!Number.isInteger(inspectionId) || inspectionId <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid inspection id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  let authorized = await ownsInspection(req, inspectionId);
  if (!authorized && req.auth.permissions.includes("client_portal.read")) {
    const inspection = await getInspectionById(inspectionId);
    if (inspection) {
      const pool = getPool();
      const [siteRows] = await pool.execute("SELECT client_id FROM sites WHERE id = ? LIMIT 1", [inspection.siteId]);
      const siteClientId = (siteRows as Array<{ client_id: number }>)[0]?.client_id;
      const userClientId = await (await import("../portal/portal.service.js")).getClientIdForUser(req.auth.userId);
      if (siteClientId && userClientId && siteClientId === userClientId) {
        authorized = true;
      }
    }
  }
  if (!authorized) { res.status(403).json({ error: { code: "FORBIDDEN", message: "Forbidden." } }); return; }
  const items = await listAcknowledgements(inspectionId);
  res.status(200).json({ items });
});

export default router;
