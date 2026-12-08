import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth.js";
import {
  getAuditorDirectory,
  getAuditorOperationsProfile,
  getOperationsAnalytics,
  getOperationsAttendance,
  getOperationsInspections,
  getOperationsOptions,
  getOperationsOverview,
  getOperationsVisits,
  resolveOperationsScope,
  type OperationsFilters,
  type OperationsScope
} from "./auditor-operations.service.js";

const router = Router();

const monthSchema = z.string().regex(/^\d{4}-\d{2}$/);
const filtersSchema = z.object({
  month: monthSchema,
  search: z.string().trim().max(200).optional(),
  status: z.string().trim().max(64).optional(),
  clientId: z.coerce.number().int().positive().optional(),
  siteId: z.coerce.number().int().positive().optional(),
  employeeId: z.coerce.number().int().positive().optional(),
  attendanceStatus: z.string().trim().max(64).optional(),
  page: z.coerce.number().int().positive().max(10000).default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(50),
  sort: z.enum(["name", "email", "status", "assignedSites", "assignedInspections", "completedInspections", "pendingInspections", "ongoingInspections", "totalVisits", "lastActivityAt"]).default("name"),
  direction: z.enum(["asc", "desc"]).default("asc")
});

type AsyncHandler = (req: Request, res: Response) => Promise<void>;

function route(handler: AsyncHandler) {
  return (req: Request, res: Response): void => {
    handler(req, res).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "Request failed.";
      if (message === "FORBIDDEN") {
        res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this auditor." } });
        return;
      }
      if (message === "AUDITOR_NOT_FOUND") {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "Auditor not found." } });
        return;
      }
      console.error("Auditor operations route failed", { path: req.originalUrl, message });
      res.status(500).json({ error: { code: "SERVER_ERROR", message } });
    });
  };
}

async function scopeFor(req: Request, res: Response): Promise<OperationsScope | null> {
  if (!req.auth) {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } });
    return null;
  }
  const scope = await resolveOperationsScope(req.auth.userId, req.auth.permissions ?? []);
  if (!scope) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view auditor operations." } });
    return null;
  }
  if (!scope.canViewAll && scope.employeeId === null) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Employee profile not found." } });
    return null;
  }
  return scope;
}

function parsedFilters(req: Request, res: Response): OperationsFilters | null {
  const parsed = filtersSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid query parameters." } });
    return null;
  }
  return parsed.data;
}

router.get("/overview", requireAuth, route(async (req, res) => {
  const scope = await scopeFor(req, res);
  if (!scope) return;
  const filters = parsedFilters(req, res);
  if (!filters) return;
  res.status(200).json(await getOperationsOverview(filters, scope));
}));

router.get("/directory", requireAuth, route(async (req, res) => {
  const scope = await scopeFor(req, res);
  if (!scope) return;
  const filters = parsedFilters(req, res);
  if (!filters) return;
  res.status(200).json(await getAuditorDirectory(filters, scope));
}));

router.get("/attendance", requireAuth, route(async (req, res) => {
  const scope = await scopeFor(req, res);
  if (!scope) return;
  const filters = parsedFilters(req, res);
  if (!filters) return;
  res.status(200).json(await getOperationsAttendance(filters, scope));
}));

router.get("/visits", requireAuth, route(async (req, res) => {
  const scope = await scopeFor(req, res);
  if (!scope) return;
  const filters = parsedFilters(req, res);
  if (!filters) return;
  res.status(200).json(await getOperationsVisits(filters, scope));
}));

router.get("/inspections", requireAuth, route(async (req, res) => {
  const scope = await scopeFor(req, res);
  if (!scope) return;
  const filters = parsedFilters(req, res);
  if (!filters) return;
  res.status(200).json(await getOperationsInspections(filters, scope));
}));

router.get("/analytics", requireAuth, route(async (req, res) => {
  const scope = await scopeFor(req, res);
  if (!scope) return;
  const filters = parsedFilters(req, res);
  if (!filters) return;
  res.status(200).json(await getOperationsAnalytics(filters, scope));
}));

router.get("/options", requireAuth, route(async (req, res) => {
  const scope = await scopeFor(req, res);
  if (!scope) return;
  res.status(200).json(await getOperationsOptions(scope));
}));

router.get("/auditors/:id/profile", requireAuth, route(async (req, res) => {
  const scope = await scopeFor(req, res);
  if (!scope) return;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid auditor id." } });
    return;
  }
  const filters = req.query.month ? parsedFilters(req, res) : null;
  if (filters === null && req.query.month) return;
  res.status(200).json(await getAuditorOperationsProfile(id, scope, filters ?? undefined));
}));

export default router;
