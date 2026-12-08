import { Router, type Request } from "express";
import { z } from "zod";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { getEmployeeById } from "../employees/employees.service.js";
import {
  addEmployeeAssignment,
  buildEmployeesCsv,
  getEmployeeProfile,
  getWorkforceOverview,
  updateEmployeeAssignment
} from "./workforce.service.js";

const router = Router();

const assignmentCreateSchema = z.object({
  siteId: z.number().int().positive(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
}).refine((value) => !value.effectiveFrom || !value.effectiveTo || value.effectiveFrom <= value.effectiveTo, {
  message: "effectiveFrom must be on or before effectiveTo."
});

const assignmentUpdateSchema = z.object({
  status: z.enum(["active", "inactive"]).optional(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
});

function stringParam(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function intParam(value: unknown, fallback: number, max: number): number {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(1, Math.trunc(parsed))) : fallback;
}

function queryFrom(query: Request["query"]) {
  const statusValue = stringParam(query.status);
  return {
    q: stringParam(query.q),
    status: (statusValue === "active" || statusValue === "inactive" ? statusValue : "all") as "all" | "active" | "inactive",
    department: stringParam(query.department),
    designation: stringParam(query.designation),
    role: stringParam(query.role),
    page: intParam(query.page, 1, 100000),
    pageSize: intParam(query.pageSize, 20, 100)
  };
}

router.get("/overview", requireAuth, requirePermission("employees.read"), asyncHandler(async (req, res) => {
  res.status(200).json(await getWorkforceOverview(queryFrom(req.query)));
}));

router.get("/employees/export.csv", requireAuth, requirePermission("employees.read"), asyncHandler(async (req, res) => {
  const csv = await buildEmployeesCsv(queryFrom(req.query));
  res.status(200)
    .type("text/csv")
    .setHeader("Content-Disposition", 'attachment; filename="sam-employees.csv"')
    .send(csv);
}));

router.get("/employees/:id/profile", requireAuth, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid employee id." } });
    return;
  }

  const employee = await getEmployeeById(id);
  if (!employee) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Employee not found." } });
    return;
  }
  const allowed = req.auth?.permissions.includes("employees.read")
    || (req.auth?.permissions.includes("employees.read_self") && employee.userId === req.auth.userId);
  if (!allowed) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this employee." } });
    return;
  }

  const profile = await getEmployeeProfile(id, {
    userId: req.auth!.userId,
    permissions: req.auth!.permissions
  });
  res.status(200).json({ profile });
}));

router.post("/employees/:id/assignments", requireAuth, requirePermission("site_assignments.manage"), doubleCsrfProtection, asyncHandler(async (req, res) => {
  const employeeId = Number(req.params.id);
  if (!Number.isInteger(employeeId) || employeeId <= 0) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid employee id." } });
    return;
  }
  const parsed = assignmentCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } });
    return;
  }

  try {
    const assignment = await addEmployeeAssignment(employeeId, parsed.data, req.auth!.userId);
    res.status(201).json({ assignment });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create assignment.";
    if (message === "DUPLICATE_ASSIGNMENT" || message === "INVALID_EMPLOYEE" || message === "INVALID_SITE") {
      res.status(409).json({
        error: {
          code: "CONFLICT",
          message: message === "DUPLICATE_ASSIGNMENT"
            ? "This employee is already actively assigned to that site."
            : message === "INVALID_EMPLOYEE"
              ? "Only active employees can be assigned to sites."
              : "Site not found or inactive."
        }
      });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
}));

router.patch("/assignments/:id", requireAuth, requirePermission("site_assignments.manage"), doubleCsrfProtection, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid assignment id." } });
    return;
  }
  const parsed = assignmentUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } });
    return;
  }

  try {
    const assignment = await updateEmployeeAssignment(id, parsed.data, req.auth!.userId);
    if (!assignment) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Assignment not found." } });
      return;
    }
    res.status(200).json({ assignment });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update assignment.";
    if (message === "DUPLICATE_ASSIGNMENT") {
      res.status(409).json({ error: { code: "CONFLICT", message: "This employee is already actively assigned to that site." } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
}));

export default router;
