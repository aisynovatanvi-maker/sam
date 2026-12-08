import { Router, type Request, type Response } from "express";
import { doubleCsrfProtection } from "../../middleware/csrf.js";
import { requireAuth } from "../../middleware/auth.js";
import { getEmployeeByUserId } from "../employees/employees.service.js";
import {
  cancelLeaveRequest,
  createLeaveRequest,
  decideLeaveRequest,
  leaveCreateSchema,
  leaveDecisionSchema,
  withdrawLeaveRequest
} from "./leave.service.js";
import {
  exportLeavesCsv,
  getLeaveApprovals,
  getLeaveAvailability,
  getLeaveCalendar,
  getLeaveDirectory,
  getLeaveWorkspaceOverview,
  getSchedulingConflicts,
  listLeaveTypes,
  type LeaveCalendarGroup,
  type LeaveCalendarQuery,
  type LeaveScope,
  type LeaveSortBy,
  type LeaveSortDirection,
  type LeaveStatus,
  type LeaveWorkspaceContext,
  type LeaveWorkspaceQuery
} from "./leave-workspace.service.js";

const router = Router();

const statuses: LeaveStatus[] = ["all", "pending", "approved", "rejected", "withdrawn"];
const sortFields: LeaveSortBy[] = ["createdAt", "startDate", "endDate", "employeeName", "leaveType", "status", "id"];
const calendarGroups: LeaveCalendarGroup[] = ["day", "week", "month"];

function parsePositiveInt(value: unknown): number | undefined {
  if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return undefined;
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function parseDate(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? undefined : value;
}

function parseText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function parseLeaveQuery(req: Request): LeaveWorkspaceQuery {
  const scope = req.query.scope === "self" || req.query.scope === "all" ? req.query.scope as LeaveScope : undefined;
  const status = typeof req.query.status === "string" && statuses.includes(req.query.status as LeaveStatus)
    ? req.query.status as LeaveStatus
    : undefined;
  const sortBy = typeof req.query.sortBy === "string" && sortFields.includes(req.query.sortBy as LeaveSortBy)
    ? req.query.sortBy as LeaveSortBy
    : undefined;
  const sortDir = req.query.sortDir === "asc" || req.query.sortDir === "desc" ? req.query.sortDir as LeaveSortDirection : undefined;
  const page = parsePositiveInt(req.query.page);
  const pageSize = parsePositiveInt(req.query.pageSize);
  return {
    scope,
    q: parseText(req.query.q),
    employeeId: parsePositiveInt(req.query.employeeId),
    status,
    leaveType: parseText(req.query.leaveType),
    from: parseDate(req.query.from),
    to: parseDate(req.query.to),
    sortBy,
    sortDir,
    page: page ? Math.min(page, 100000) : 1,
    pageSize: pageSize ? Math.min(pageSize, 100) : 10
  };
}

async function workspaceContext(req: Request, res: Response): Promise<LeaveWorkspaceContext | null> {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return null; }
  const canReadAll = req.auth.permissions.includes("leave.read");
  const canReadSelf = req.auth.permissions.includes("leave.read_self");
  if (!canReadAll && !canReadSelf) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view leave information." } });
    return null;
  }
  const employee = canReadSelf ? await getEmployeeByUserId(req.auth.userId) : null;
  if (!canReadAll && !employee) {
    res.status(200).json({ items: [], total: 0, page: 1, pageSize: 10, capabilities: { canSubmit: false, canDecide: false } });
    return null;
  }
  return {
    userId: req.auth.userId,
    employeeId: employee?.id ?? null,
    canReadAll,
    canReadSelf,
    canCreate: req.auth.permissions.includes("leave.create"),
    canDecide: req.auth.permissions.includes("leave.decide"),
    canManageAvailability: req.auth.permissions.includes("availability.manage") || req.auth.permissions.includes("availability.manage_self")
  };
}

function enforceScope(query: LeaveWorkspaceQuery, context: LeaveWorkspaceContext): void {
  if (!context.canReadAll) query.employeeId = context.employeeId ?? -1;
}

function validationError(res: Response, message: string): void {
  res.status(400).json({ error: { code: "VALIDATION_ERROR", message } });
}

router.get("/overview", requireAuth, async (req, res) => {
  const context = await workspaceContext(req, res);
  if (!context) return;
  const query = parseLeaveQuery(req);
  enforceScope(query, context);
  res.status(200).json(await getLeaveWorkspaceOverview(query, context));
});

router.get("/directory", requireAuth, async (req, res) => {
  const context = await workspaceContext(req, res);
  if (!context) return;
  const query = parseLeaveQuery(req);
  enforceScope(query, context);
  res.status(200).json(await getLeaveDirectory(query, context));
});

router.get("/calendar", requireAuth, async (req, res) => {
  const context = await workspaceContext(req, res);
  if (!context) return;
  const query = parseLeaveQuery(req) as LeaveCalendarQuery;
  query.groupBy = typeof req.query.groupBy === "string" && calendarGroups.includes(req.query.groupBy as LeaveCalendarGroup)
    ? req.query.groupBy as LeaveCalendarGroup
    : "month";
  enforceScope(query, context);
  res.status(200).json(await getLeaveCalendar(query, context));
});

router.get("/approvals", requireAuth, async (req, res) => {
  const context = await workspaceContext(req, res);
  if (!context) return;
  if (!context.canReadAll && !context.canDecide) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view approvals." } });
    return;
  }
  const query = parseLeaveQuery(req);
  enforceScope(query, context);
  res.status(200).json(await getLeaveApprovals(query, context));
});

router.get("/types", requireAuth, async (req, res) => {
  const context = await workspaceContext(req, res);
  if (!context) return;
  res.status(200).json({ items: await listLeaveTypes(context) });
});

router.get("/availability", requireAuth, async (req, res) => {
  const context = await workspaceContext(req, res);
  if (!context) return;
  const query = parseLeaveQuery(req);
  if (!context.canReadAll) query.employeeId = context.employeeId ?? -1;
  if (context.canReadAll && !query.employeeId) {
    validationError(res, "employeeId is required when viewing availability across the organisation.");
    return;
  }
  res.status(200).json(await getLeaveAvailability(query, context));
});

router.get("/conflict", requireAuth, async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const canReadAll = req.auth.permissions.includes("site_visits.read") || req.auth.permissions.includes("leave.read");
  const ownEmployee = await getEmployeeByUserId(req.auth.userId);
  const requestedEmployeeId = parsePositiveInt(req.query.employeeId);
  const employeeId = canReadAll ? requestedEmployeeId : ownEmployee?.id;
  if (!employeeId) { validationError(res, "A valid employeeId is required."); return; }
  if (!canReadAll && ownEmployee?.id !== employeeId) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You can only check conflicts for your own schedule." } });
    return;
  }
  const startDate = parseDate(req.query.startDate);
  const endDate = parseDate(req.query.endDate);
  if (!startDate || !endDate || startDate > endDate) { validationError(res, "Valid startDate and endDate are required."); return; }
  const startTime = typeof req.query.startTime === "string" ? req.query.startTime : undefined;
  const endTime = typeof req.query.endTime === "string" ? req.query.endTime : undefined;
  res.status(200).json(await getSchedulingConflicts({
    employeeId,
    startDate,
    endDate,
    startTime,
    endTime,
    excludeVisitId: parsePositiveInt(req.query.excludeVisitId)
  }));
});

router.get("/export", requireAuth, async (req, res) => {
  const context = await workspaceContext(req, res);
  if (!context) return;
  const query = parseLeaveQuery(req);
  enforceScope(query, context);
  const csv = await exportLeavesCsv(query, context);
  res.status(200)
    .setHeader("Content-Type", "text/csv; charset=utf-8")
    .setHeader("Content-Disposition", 'attachment; filename="leave-requests-filtered.csv"')
    .send(csv);
});

router.post("/requests", requireAuth, doubleCsrfProtection, async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  if (!req.auth.permissions.includes("leave.create")) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to submit leave requests." } });
    return;
  }
  const parsed = leaveCreateSchema.safeParse(req.body);
  if (!parsed.success) { validationError(res, parsed.error.issues.map((issue) => issue.message).join("; ")); return; }
  const employee = await getEmployeeByUserId(req.auth.userId);
  if (!employee) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Employee profile not found." } }); return; }
  try {
    const request = await createLeaveRequest(employee.id, parsed.data, req.auth.userId);
    res.status(201).json({ request });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to submit leave request.";
    if (message === "OVERLAPPING_LEAVE") {
      res.status(409).json({ error: { code: "CONFLICT", message: "An overlapping pending or approved leave request already exists." } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.post("/requests/:id/withdraw", requireAuth, doubleCsrfProtection, async (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id || !req.auth?.permissions.includes("leave.create")) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to withdraw leave requests." } });
    return;
  }
  try {
    const request = await withdrawLeaveRequest(id, req.auth.userId);
    if (!request) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Leave request not found." } }); return; }
    res.status(200).json({ request });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to withdraw leave request.";
    if (message === "INVALID_TRANSITION") { res.status(409).json({ error: { code: "CONFLICT", message: "Only pending requests can be withdrawn." } }); return; }
    if (message === "FORBIDDEN") { res.status(403).json({ error: { code: "FORBIDDEN", message: "You can only withdraw your own request." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.post("/requests/:id/decide", requireAuth, doubleCsrfProtection, async (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id || !req.auth?.permissions.includes("leave.decide")) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to decide leave requests." } });
    return;
  }
  const parsed = leaveDecisionSchema.safeParse(req.body);
  if (!parsed.success) { validationError(res, parsed.error.issues.map((issue) => issue.message).join("; ")); return; }
  try {
    const request = await decideLeaveRequest(id, parsed.data.decision, parsed.data.note, req.auth.userId);
    if (!request) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Leave request not found." } }); return; }
    res.status(200).json({ request });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to decide leave request.";
    if (message === "INVALID_TRANSITION") { res.status(409).json({ error: { code: "CONFLICT", message: "Only pending requests can be decided." } }); return; }
    if (message === "SELF_APPROVAL_NOT_ALLOWED") { res.status(403).json({ error: { code: "FORBIDDEN", message: "You cannot decide your own request." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.post("/requests/:id/cancel", requireAuth, doubleCsrfProtection, async (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id || !req.auth?.permissions.includes("leave.decide")) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to cancel leave requests." } });
    return;
  }
  const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 2000) : "";
  try {
    const request = await cancelLeaveRequest(id, req.auth.userId, note, true);
    if (!request) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Leave request not found." } }); return; }
    res.status(200).json({ request });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to cancel leave request.";
    if (message === "INVALID_TRANSITION") { res.status(409).json({ error: { code: "CONFLICT", message: "Only pending or approved requests can be cancelled." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

export default router;
