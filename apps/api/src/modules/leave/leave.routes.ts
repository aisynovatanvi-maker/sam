import { Router } from "express";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import {
  createLeaveRequest,
  listLeaveRequests,
  withdrawLeaveRequest,
  decideLeaveRequest,
  leaveCreateSchema,
  leaveDecisionSchema,
  createAvailability,
  listAvailability,
  availabilitySchema
} from "./leave.service.js";
import { getEmployeeByUserId } from "../employees/employees.service.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";

const router = Router();

router.get("/me", requireAuth, requirePermission("leave.read_self"), async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const employee = await getEmployeeByUserId(req.auth.userId);
  if (!employee) { res.status(200).json({ items: [] }); return; }
  const items = await listLeaveRequests({ canReadAll: false, requesterUserId: req.auth.userId });
  res.status(200).json({ items });
});

router.get("/", requireAuth, requirePermission("leave.read"), async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const employeeId = req.query.employeeId ? Number(req.query.employeeId) : undefined;
  const items = await listLeaveRequests({ status, employeeId, canReadAll: true, requesterUserId: req.auth!.userId });
  res.status(200).json({ items });
});

router.post("/", requireAuth, doubleCsrfProtection, requirePermission("leave.create"), async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const parsed = leaveCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } });
    return;
  }
  const employee = await getEmployeeByUserId(req.auth.userId);
  if (!employee) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Employee profile not found." } }); return; }

  try {
    const request = await createLeaveRequest(employee.id, parsed.data, req.auth.userId);
    res.status(201).json({ request });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create leave request.";
    if (message === "OVERLAPPING_LEAVE") {
      res.status(409).json({ error: { code: "CONFLICT", message: "An overlapping pending or approved leave request already exists." } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.post("/:id/withdraw", requireAuth, doubleCsrfProtection, requirePermission("leave.create"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid request id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }

  try {
    const request = await withdrawLeaveRequest(id, req.auth.userId);
    if (!request) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Leave request not found." } }); return; }
    res.status(200).json({ request });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to withdraw leave request.";
    if (message === "INVALID_TRANSITION") {
      res.status(409).json({ error: { code: "CONFLICT", message: "Only pending requests can be withdrawn." } });
      return;
    }
    if (message === "FORBIDDEN") {
      res.status(403).json({ error: { code: "FORBIDDEN", message: "You can only withdraw your own request." } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.post("/:id/decide", requireAuth, doubleCsrfProtection, requirePermission("leave.decide"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid request id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }

  const parsed = leaveDecisionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } });
    return;
  }

  try {
    const request = await decideLeaveRequest(id, parsed.data.decision, parsed.data.note, req.auth.userId);
    if (!request) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Leave request not found." } }); return; }
    res.status(200).json({ request });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to decide leave request.";
    if (message === "INVALID_TRANSITION") {
      res.status(409).json({ error: { code: "CONFLICT", message: "Only pending requests can be decided." } });
      return;
    }
    if (message === "SELF_APPROVAL_NOT_ALLOWED") {
      res.status(403).json({ error: { code: "FORBIDDEN", message: "You cannot approve or reject your own request." } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

// Availability
router.get("/availability/me", requireAuth, requirePermission("availability.read_self"), async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const employee = await getEmployeeByUserId(req.auth.userId);
  if (!employee) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Employee profile not found." } }); return; }
  const items = await listAvailability(employee.id);
  res.status(200).json({ items });
});

router.get("/availability", requireAuth, requirePermission("availability.read"), async (req, res) => {
  const employeeId = Number(req.query.employeeId);
  if (!Number.isInteger(employeeId) || employeeId <= 0) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid employee id." } });
    return;
  }
  const items = await listAvailability(employeeId);
  res.status(200).json({ items });
});

router.post("/availability", requireAuth, doubleCsrfProtection, async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const parsed = availabilitySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } });
    return;
  }

  const employee = await getEmployeeByUserId(req.auth.userId);
  if (!employee) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Employee profile not found." } }); return; }

  const canManageAll = req.auth.permissions.includes("availability.manage");
  const canManageSelf = req.auth.permissions.includes("availability.manage_self");
  if (!canManageAll && !canManageSelf) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to manage availability." } });
    return;
  }

  const record = await createAvailability(employee.id, parsed.data, req.auth.userId);
  res.status(201).json({ record });
});

export default router;
