import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { getEmployeeByUserId } from "../employees/employees.service.js";
import {
  getAdminAuditorCalendar,
  getAdminOverview,
  getAssignedClientsSites,
  getAssignedVisits,
  getAuditorDashboard,
  getMyAttendance,
  getMyInspections
} from "./auditor.service.js";

const router = Router();

const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const calendarQuerySchema = z.object({
  from: daySchema.optional(),
  to: daySchema.optional(),
  filter: z.enum(["all", "upcoming", "completed", "pending", "in_progress", "missed", "cancelled"]).optional()
});
const attendanceQuerySchema = z.object({
  from: daySchema.optional(),
  to: daySchema.optional(),
  clientId: z.coerce.number().int().positive().optional(),
  siteId: z.coerce.number().int().positive().optional(),
  status: z.enum(["Checked In", "Checked Out", "Incomplete"]).optional()
});
const adminCalendarQuerySchema = calendarQuerySchema.extend({
  employeeId: z.coerce.number().int().positive()
});

type AsyncHandler = (req: Request, res: Response) => Promise<void>;

function route(handler: AsyncHandler) {
  return (req: Request, res: Response): void => {
    handler(req, res).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "Request failed.";
      if (message === "EMPLOYEE_NOT_FOUND") {
        res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Employee profile not found." } });
        return;
      }
      console.error("Auditor route failed", {
        path: req.originalUrl,
        message,
        stack: error instanceof Error ? error.stack : String(error)
      });
      res.status(500).json({ error: { code: "SERVER_ERROR", message } });
    });
  };
}

function failValidation(res: Response): void {
  res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid query parameters." } });
}

router.get("/dashboard", requireAuth, requirePermission("auditor.module.read"), route(async (req, res) => {
  if (!req.auth) return;
  res.status(200).json(await getAuditorDashboard(req.auth.userId));
}));

router.get("/calendar", requireAuth, requirePermission("auditor.module.read"), route(async (req, res) => {
  if (!req.auth) return;
  const parsed = calendarQuerySchema.safeParse(req.query);
  if (!parsed.success) { failValidation(res); return; }
  res.status(200).json({ items: await getAssignedVisits(await employeeId(req.auth.userId), parsed.data) });
}));

router.get("/clients-sites", requireAuth, requirePermission("auditor.module.read"), route(async (req, res) => {
  if (!req.auth) return;
  res.status(200).json({ items: await getAssignedClientsSites(req.auth.userId) });
}));

router.get("/inspections", requireAuth, requirePermission("auditor.module.read"), route(async (req, res) => {
  if (!req.auth) return;
  res.status(200).json({ items: await getMyInspections(req.auth.userId) });
}));

router.get("/attendance", requireAuth, requirePermission("auditor.module.read"), route(async (req, res) => {
  if (!req.auth) return;
  const parsed = attendanceQuerySchema.safeParse(req.query);
  if (!parsed.success) { failValidation(res); return; }
  res.status(200).json({ items: await getMyAttendance(req.auth.userId, parsed.data) });
}));

router.get("/admin/overview", requireAuth, requirePermission("auditor.admin.read"), route(async (_req, res) => {
  res.status(200).json(await getAdminOverview());
}));

router.get("/admin/calendar/:employeeId", requireAuth, requirePermission("auditor.admin.read"), route(async (req, res) => {
  const parsed = adminCalendarQuerySchema.safeParse({ ...req.query, employeeId: req.params.employeeId });
  if (!parsed.success) { failValidation(res); return; }
  const { employeeId, from, to } = parsed.data;
  res.status(200).json({ items: await getAdminAuditorCalendar(employeeId, from, to) });
}));

async function employeeId(userId: number): Promise<number> {
  const employee = await getEmployeeByUserId(userId);
  if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");
  return employee.id;
}

export default router;
