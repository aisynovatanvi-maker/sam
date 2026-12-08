import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import {
  createScheduleWorkspaceContext,
  exportScheduleCsv,
  getScheduleVisitDetails,
  getScheduleWorkspace,
  parseSchedulePositiveInt,
  parseScheduleQuery
} from "./site-schedule.service.js";

const router = Router();

function validationError(res: import("express").Response, message: string): void {
  res.status(400).json({ error: { code: "VALIDATION_ERROR", message } });
}

async function contextFor(req: import("express").Request, res: import("express").Response) {
  const context = await createScheduleWorkspaceContext(req.auth);
  const canReadVisits = context.canReadAllVisits || context.canReadOwnVisits;
  const canReadAssignments = context.canReadAllAssignments || context.canReadOwnAssignments;
  if (!canReadVisits && !canReadAssignments) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view the site schedule." } });
    return null;
  }
  return context;
}

router.get("/", requireAuth, async (req, res) => {
  const context = await contextFor(req, res);
  if (!context) return;
  const parsed = parseScheduleQuery(req.query as Record<string, unknown>);
  if (req.query.status !== undefined && parsed.status === undefined) {
    validationError(res, "Invalid schedule status.");
    return;
  }
  res.status(200).json(await getScheduleWorkspace(parsed, context));
});

router.get("/export", requireAuth, async (req, res) => {
  const context = await contextFor(req, res);
  if (!context) return;
  const parsed = parseScheduleQuery(req.query as Record<string, unknown>, { page: 1, pageSize: 200 });
  if (req.query.status !== undefined && parsed.status === undefined) {
    validationError(res, "Invalid schedule status.");
    return;
  }
  const csv = await exportScheduleCsv(parsed, context);
  res.status(200)
    .setHeader("Content-Type", "text/csv; charset=utf-8")
    .setHeader("Content-Disposition", 'attachment; filename="site-schedule-filtered.csv"')
    .send(csv);
});

router.get("/visits/:id", requireAuth, async (req, res) => {
  const context = await contextFor(req, res);
  if (!context) return;
  const id = parseSchedulePositiveInt(req.params.id);
  if (!id) {
    validationError(res, "Invalid visit id.");
    return;
  }
  const details = await getScheduleVisitDetails(id, context);
  if (details === null) {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Visit not found." } });
    return;
  }
  if (details === "forbidden") {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You can only view your own visits." } });
    return;
  }
  res.status(200).json(details);
});

export default router;
