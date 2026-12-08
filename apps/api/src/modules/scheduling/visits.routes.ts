import { Router } from "express";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";

import { getEmployeeByUserId } from "../employees/employees.service.js";
import { createVisit, getVisitById, listVisits, updateVisit, cancelVisit, visitCreateSchema, visitUpdateSchema } from "./visits.service.js";

const router = Router();

router.get("/", requireAuth, async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const canReadAll = req.auth.permissions.includes("site_visits.read");
  const canReadSelf = req.auth.permissions.includes("site_visits.read_self");
  if (!canReadAll && !canReadSelf) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view visits." } }); return; }

  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 20)));
  const siteId = req.query.siteId ? Number(req.query.siteId) : undefined;
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const from = typeof req.query.from === "string" ? req.query.from : undefined;
  const to = typeof req.query.to === "string" ? req.query.to : undefined;

  let employeeId = req.query.employeeId ? Number(req.query.employeeId) : undefined;
  if (canReadSelf && !canReadAll) {
    const employee = await getEmployeeByUserId(req.auth.userId);
    if (!employee) { res.status(200).json({ items: [], total: 0 }); return; }
    employeeId = employee.id;
  }

  const result = await listVisits({ siteId, employeeId, status, from, to, page, pageSize });
  res.status(200).json(result);
});

router.get("/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid visit id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }

  const canReadAll = req.auth.permissions.includes("site_visits.read");
  const canReadSelf = req.auth.permissions.includes("site_visits.read_self");
  if (!canReadAll && !canReadSelf) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view visits." } }); return; }

  const visit = await getVisitById(id);
  if (!visit) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Visit not found." } }); return; }

  if (canReadSelf && !canReadAll) {
    const employee = await getEmployeeByUserId(req.auth.userId);
    if (!employee || employee.id !== visit.employeeId) {
      res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this visit." } });
      return;
    }
  }

  res.status(200).json({ visit });
});

router.post("/", requireAuth, doubleCsrfProtection, requirePermission("site_visits.manage"), async (req, res) => {

  const parsed = visitCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((issue) => ({ field: issue.path.join(".") || "request", message: issue.message }));
    res.status(400).json({ success: false, message: "Unable to schedule visit", errors, error: { code: "VALIDATION_ERROR", message: errors.map((e) => e.message).join("; ") } });
    return;
  }
  try {
    const visit = await createVisit(parsed.data, req.auth!.userId);
    res.status(201).json({ visit });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to schedule visit.";
    const map: Record<string, { status: number; code: string; message: string }> = {
      INVALID_SITE: { status: 400, code: "VALIDATION_ERROR", message: "Site is missing or inactive." },
      INVALID_EMPLOYEE: { status: 400, code: "VALIDATION_ERROR", message: "Employee is missing or not eligible for auditor assignments." },
      AUDITOR_PENDING_ACTIVATION: { status: 409, code: "CONFLICT", message: "Auditor account is pending activation and cannot be assigned." },
      INVALID_ASSIGNMENT: { status: 400, code: "VALIDATION_ERROR", message: "Assignment is invalid or inactive." },
      NO_ACTIVE_ASSIGNMENT: { status: 400, code: "VALIDATION_ERROR", message: "No active assignment for this employee and site." },
      LEAVE_CONFLICT: { status: 409, code: "CONFLICT", message: "Auditor has approved leave during this visit." },
      OVERLAPPING_VISIT: { status: 409, code: "CONFLICT", message: "Auditor already has an overlapping scheduled visit." }
    };
    const mapped = map[message];
    if (mapped) { res.status(mapped.status).json({ error: { code: mapped.code, message: mapped.message } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.put("/:id", requireAuth, doubleCsrfProtection, requirePermission("site_visits.manage"), async (req, res) => {

  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid visit id." } }); return; }
  const parsed = visitUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((issue) => ({ field: issue.path.join(".") || "request", message: issue.message }));
    res.status(400).json({ success: false, message: "Unable to update visit", errors, error: { code: "VALIDATION_ERROR", message: errors.map((e) => e.message).join("; ") } });
    return;
  }
  try {
    const visit = await updateVisit(id, parsed.data, req.auth!.userId);
    if (!visit) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Visit not found." } }); return; }
    res.status(200).json({ visit });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update visit.";
    const map: Record<string, { status: number; code: string; message: string }> = {
      INVALID_TRANSITION: { status: 409, code: "CONFLICT", message: "Invalid status transition." },
      INVALID_SITE: { status: 400, code: "VALIDATION_ERROR", message: "Site is missing or inactive." },
      INVALID_ASSIGNMENT: { status: 400, code: "VALIDATION_ERROR", message: "Assignment is invalid or inactive." },
      NO_ACTIVE_ASSIGNMENT: { status: 400, code: "VALIDATION_ERROR", message: "No active assignment for this employee and site." },
      INVALID_INTERVAL: { status: 400, code: "VALIDATION_ERROR", message: "plannedEnd must be after plannedStart." },

      LEAVE_CONFLICT: { status: 409, code: "CONFLICT", message: "Auditor has approved leave during this visit." },
      OVERLAPPING_VISIT: { status: 409, code: "CONFLICT", message: "Auditor already has an overlapping scheduled visit." }

    };
    const mapped = map[message];
    if (mapped) { res.status(mapped.status).json({ error: { code: mapped.code, message: mapped.message } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.post("/:id/cancel", requireAuth, doubleCsrfProtection, requirePermission("site_visits.manage"), async (req, res) => {

  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid visit id." } }); return; }
  try {
    const visit = await cancelVisit(id, req.auth!.userId);
    if (!visit) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Visit not found." } }); return; }
    res.status(200).json({ visit });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to cancel visit.";
    if (message === "INVALID_TRANSITION") {
      res.status(409).json({ error: { code: "CONFLICT", message: "This visit can no longer be cancelled." } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});


export default router;
