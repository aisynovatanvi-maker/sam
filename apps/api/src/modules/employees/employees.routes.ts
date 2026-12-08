import { Router } from "express";
import { z } from "zod";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import {
  createEmployee,
  getEmployeeById,
  getEmployeeByUserId,
  listEmployees,
  updateEmployee,
  setEmployeeStatus,
  employeeCreateSchema,
  employeeUpdateSchema,
  generateAuditorCredentials,
  resetAuditorPassword,
  setAuditorAccountStatus,
  getAuditorCredentialStatus,
  deleteAuditor
} from "./employees.service.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";

const router = Router();

function stringParam(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function intParam(value: unknown, fallback: number, max: number): number {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(1, Math.trunc(parsed))) : fallback;
}

function conflictMessage(message: string): string {
  if (message === "USER_ALREADY_LINKED") return "This login account is already linked to another employee.";
  if (message === "USER_LINK_CONFLICT") return "Choose either an existing login account or an initial password, not both.";
  return "Employee code or work email already exists.";
}

router.get("/me", requireAuth, requirePermission("employees.read_self"), asyncHandler(async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const employee = await getEmployeeByUserId(req.auth.userId);
  if (!employee) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Employee profile not found." } }); return; }
  res.status(200).json({ employee });
}));

router.get("/", requireAuth, requirePermission("employees.read"), asyncHandler(async (req, res) => {
  const statusValue = stringParam(req.query.status);
  const status = statusValue === "active" || statusValue === "inactive" ? statusValue : "all";
  const result = await listEmployees({
    q: stringParam(req.query.q),
    status,
    department: stringParam(req.query.department),
    designation: stringParam(req.query.designation),
    role: stringParam(req.query.role),
    page: intParam(req.query.page, 1, 100000),
    pageSize: intParam(req.query.pageSize, 20, 100)
  });
  res.status(200).json(result);
}));

router.get("/:id", requireAuth, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid employee id." } }); return; }

  const employee = await getEmployeeById(id);
  if (!employee) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Employee not found." } }); return; }

  if (req.auth?.permissions.includes("employees.read")) {
    res.status(200).json({ employee });
    return;
  }

  if (req.auth?.permissions.includes("employees.read_self") && employee.userId === req.auth.userId) {
    res.status(200).json({ employee });
    return;
  }

  res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this employee." } });
}));

router.post("/", requireAuth, doubleCsrfProtection, requirePermission("employees.manage"), asyncHandler(async (req, res) => {
  const parsed = employeeCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } });
    return;
  }

  if (parsed.data.initialPassword && !req.auth?.permissions.includes("accounts.provision")) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to provision accounts." } });
    return;
  }

  try {
    const employee = await createEmployee(parsed.data, req.auth!.userId);
    res.status(201).json({ employee });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create employee.";
    if (message === "NAME_REQUIRED" || message === "INVALID_ROLE" || message === "WEAK_PASSWORD" || message === "ROLE_NOT_FOUND") {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message } });
      return;
    }
    if (message === "DUPLICATE_EMAIL" || message === "USER_NOT_FOUND" || message === "USER_ALREADY_LINKED" || message === "USER_LINK_CONFLICT" || message.includes("Duplicate entry")) {
      res.status(409).json({ error: { code: "CONFLICT", message: conflictMessage(message) } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
}));

router.put("/:id", requireAuth, doubleCsrfProtection, requirePermission("employees.manage"), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid employee id." } }); return; }

  const parsed = employeeUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } });
    return;
  }

  try {
    const employee = await updateEmployee(id, parsed.data, req.auth!.userId);
    if (!employee) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Employee not found." } }); return; }
    res.status(200).json({ employee });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update employee.";
    if (message === "NAME_REQUIRED" || message === "ROLE_NOT_FOUND" || message === "USER_REQUIRED_FOR_ROLE") {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message } });
      return;
    }
    if (message === "USER_NOT_FOUND" || message === "USER_ALREADY_LINKED" || message.includes("Duplicate entry")) {
      res.status(409).json({ error: { code: "CONFLICT", message: conflictMessage(message) } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
}));

router.patch("/:id/status", requireAuth, doubleCsrfProtection, requirePermission("employees.manage"), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const status = z.enum(["active", "inactive"]).safeParse(req.body?.status);
  if (!Number.isInteger(id) || id <= 0 || !status.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid employee id or status." } });
    return;
  }

  try {
    const employee = await setEmployeeStatus(id, status.data, req.auth!.userId);
    if (!employee) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Employee not found." } }); return; }
    res.status(200).json({ employee });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update status.";
    if (message.startsWith("CANNOT_DEACTIVATE:")) {
      res.status(409).json({ error: { code: "CONFLICT", message: `This employee cannot be deactivated while ${message.slice("CANNOT_DEACTIVATE:".length)}` } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
}));



router.post("/:id/generate-credentials", requireAuth, doubleCsrfProtection, requirePermission("employees.manage"), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid employee id." } }); return; }
  try {
    const result = await generateAuditorCredentials(id, req.auth!.userId);
    res.status(201).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to generate credentials.";
    if (message === "EMPLOYEE_NOT_FOUND") { res.status(404).json({ error: { code: "NOT_FOUND", message: "Employee not found." } }); return; }
    if (message === "NOT_AUDITOR") { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Employee is not an auditor." } }); return; }
    if (message === "INVALID_EMAIL") { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Employee has no valid email." } }); return; }
    if (message === "ACCOUNT_ALREADY_EXISTS") { res.status(409).json({ error: { code: "CONFLICT", message: "An account already exists for this employee." } }); return; }
    if (message === "ROLE_NOT_FOUND") { res.status(500).json({ error: { code: "SERVER_ERROR", message: "Auditor role not found." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
}));

router.post("/:id/reset-password", requireAuth, doubleCsrfProtection, requirePermission("employees.manage"), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid employee id." } }); return; }
  try {
    const result = await resetAuditorPassword(id, req.auth!.userId);
    res.status(200).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to reset password.";
    if (message === "EMPLOYEE_NOT_FOUND" || message === "NO_ACCOUNT") { res.status(404).json({ error: { code: "NOT_FOUND", message: "Employee or account not found." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
}));

router.patch("/:id/account-status", requireAuth, doubleCsrfProtection, requirePermission("employees.manage"), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const status = z.enum(["active", "disabled"]).safeParse(req.body?.status);
  if (!Number.isInteger(id) || id <= 0 || !status.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid employee id or status." } });
    return;
  }
  try {
    await setAuditorAccountStatus(id, status.data, req.auth!.userId);
    res.status(204).send();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update status.";
    if (message === "EMPLOYEE_NOT_FOUND" || message === "NO_ACCOUNT") { res.status(404).json({ error: { code: "NOT_FOUND", message: "Employee or account not found." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
}));

router.get("/:id/credential-status", requireAuth, requirePermission("employees.read"), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid employee id." } }); return; }
  try {
    const result = await getAuditorCredentialStatus(id);
    res.status(200).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed.";
    if (message === "EMPLOYEE_NOT_FOUND") { res.status(404).json({ error: { code: "NOT_FOUND", message: "Employee not found." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
}));



router.delete("/:id", requireAuth, doubleCsrfProtection, requirePermission("employees.manage"), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid employee id." } }); return; }
  try {
    await deleteAuditor(id, req.auth!.userId);
    res.status(204).send();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete.";
    if (message === "EMPLOYEE_NOT_FOUND") { res.status(404).json({ error: { code: "NOT_FOUND", message: "Employee not found." } }); return; }
    if (message === "NOT_AUDITOR") { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Only auditor records can be deleted here." } }); return; }
    if (message === "HAS_HISTORICAL_RECORDS") { res.status(409).json({ error: { code: "CONFLICT", message: "This auditor has historical records (visits, assignments, inspections, attendance, leave or availability). Deactivate the account instead of deleting." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
}));

export default router;
