import { Router } from "express";
import { z } from "zod";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";

import { getEmployeeByUserId } from "../employees/employees.service.js";
import { createAssignment, getAssignmentById, listAssignments, updateAssignment, assignmentCreateSchema, assignmentUpdateSchema } from "./assignments.service.js";

const router = Router();

router.get("/", requireAuth, async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const canReadAll = req.auth.permissions.includes("site_assignments.read");
  const canReadSelf = req.auth.permissions.includes("site_assignments.read_self");
  if (!canReadAll && !canReadSelf) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view assignments." } }); return; }

  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 20)));
  const employeeId = req.query.employeeId ? Number(req.query.employeeId) : undefined;
  const siteId = req.query.siteId ? Number(req.query.siteId) : undefined;
  const status = typeof req.query.status === "string" ? req.query.status : undefined;

  if (canReadSelf && !canReadAll) {
    const employee = await getEmployeeByUserId(req.auth.userId);
    if (!employee) { res.status(200).json({ items: [], total: 0 }); return; }
    const result = await listAssignments({ employeeId: employee.id, siteId, status, page, pageSize });
    res.status(200).json(result);
    return;
  }

  const result = await listAssignments({ employeeId, siteId, status, page, pageSize });
  res.status(200).json(result);
});

router.get("/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid assignment id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }

  const canReadAll = req.auth.permissions.includes("site_assignments.read");
  const canReadSelf = req.auth.permissions.includes("site_assignments.read_self");
  if (!canReadAll && !canReadSelf) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view assignments." } }); return; }

  const assignment = await getAssignmentById(id);
  if (!assignment) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Assignment not found." } }); return; }

  if (canReadSelf && !canReadAll) {
    const employee = await getEmployeeByUserId(req.auth.userId);
    if (!employee || employee.id !== assignment.employeeId) {
      res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this assignment." } });
      return;
    }
  }

  res.status(200).json({ assignment });
});

router.post("/", requireAuth, doubleCsrfProtection, requirePermission("site_assignments.manage"), async (req, res) => {

  const parsed = assignmentCreateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } }); return; }
  try {
    const assignment = await createAssignment(parsed.data, req.auth!.userId);
    res.status(201).json({ assignment });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create assignment.";
    const map: Record<string, { status: number; code: string; message: string }> = {
      INVALID_EMPLOYEE: { status: 400, code: "VALIDATION_ERROR", message: "Employee is missing or inactive." },
      INVALID_SITE: { status: 400, code: "VALIDATION_ERROR", message: "Site is missing or inactive." },
      DUPLICATE_ASSIGNMENT: { status: 409, code: "CONFLICT", message: "An active assignment already exists for this employee and site." },
      LEAVE_CONFLICT: { status: 409, code: "CONFLICT", message: "Auditor has approved leave during this assignment period." }

    };
    const mapped = map[message];
    if (mapped) { res.status(mapped.status).json({ error: { code: mapped.code, message: mapped.message } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.put("/:id", requireAuth, doubleCsrfProtection, requirePermission("site_assignments.manage"), async (req, res) => {

  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid assignment id." } }); return; }
  const parsed = assignmentUpdateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } }); return; }
  try {
    const assignment = await updateAssignment(id, parsed.data, req.auth!.userId);
    if (!assignment) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Assignment not found." } }); return; }
    res.status(200).json({ assignment });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update assignment.";
    if (message === "LEAVE_CONFLICT") {
      res.status(409).json({ error: { code: "CONFLICT", message: "Auditor has approved leave during this assignment period." } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.patch("/:id/status", requireAuth, doubleCsrfProtection, requirePermission("site_assignments.manage"), async (req, res) => {

  const id = Number(req.params.id);
  const status = z.enum(["active", "inactive"]).safeParse(req.body?.status);
  if (!Number.isInteger(id) || id <= 0 || !status.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid assignment id or status." } }); return; }
  try {
    const assignment = await updateAssignment(id, { status: status.data }, req.auth!.userId);
    if (!assignment) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Assignment not found." } }); return; }
    res.status(200).json({ assignment });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update assignment status.";
    if (message === "LEAVE_CONFLICT") {
      res.status(409).json({ error: { code: "CONFLICT", message: "Auditor has approved leave during this assignment period." } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});


export default router;
