import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { getDashboardOverview, type DashboardQuery } from "./dashboard.service.js";

const router = Router();

function optionalInt(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined;
}

router.get("/overview", requireAuth, asyncHandler(async (req, res) => {
  const permissions = req.auth?.permissions ?? [];
  const allowed = ["clients.read", "sites.read", "employees.read", "site_visits.read", "reports.read", "inspections.read", "recovery.requests.read"]
    .some((permission) => permissions.includes(permission));
  if (!allowed) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "Insufficient permissions." } });
    return;
  }

  const query: DashboardQuery = {
    activityType: typeof req.query.activityType === "string" ? req.query.activityType : undefined,
    activityLimit: optionalInt(req.query.activityLimit),
    activityOffset: optionalInt(req.query.activityOffset),
    from: typeof req.query.from === "string" ? req.query.from : undefined,
    to: typeof req.query.to === "string" ? req.query.to : undefined
  };

  res.status(200).json(await getDashboardOverview(query, { permissions, roles: req.auth?.roles ?? [] }));
}));

export default router;
