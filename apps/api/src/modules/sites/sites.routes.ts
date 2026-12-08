import { Router } from "express";
import { z } from "zod";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { getPool } from "../../db/pool.js";
import { getEmployeeByUserId } from "../employees/employees.service.js";
import { listVisits } from "../scheduling/visits.service.js";
import {
  createSite, getSiteById, listSiteClients, listSites, updateSite, setSiteStatus,
  siteCreateSchema, siteUpdateSchema
} from "./sites.service.js";
import { getSiteAnalytics, getSiteProfile, type SiteProfileCapabilities } from "./site-profile.service.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";

const router = Router();

const emptySummary = { totalSites: 0, activeSites: 0, inactiveSites: 0, clientsWithSites: 0 };

function invalidId(res: import("express").Response): boolean {
  const rejected = res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid site id." } });
  return Boolean(rejected);
}

async function userClientId(userId: number): Promise<number | null> {
  const [rows] = await getPool().execute("SELECT client_id FROM users WHERE id = ? LIMIT 1", [userId]);
  return (rows as Array<{ client_id: number | null }>)[0]?.client_id ?? null;
}

function readAccess(req: import("express").Request): { canReadAll: boolean; canReadOwn: boolean } | null {
  if (!req.auth) return null;
  const canReadAll = req.auth.permissions.includes("sites.read");
  const canReadOwn = req.auth.permissions.includes("sites.read_own");
  return canReadAll || canReadOwn ? { canReadAll, canReadOwn } : null;
}

function profileCapabilities(permissions: string[], hasCoordinates: boolean): SiteProfileCapabilities {
  return {
    assignments: permissions.includes("site_assignments.read"),
    visits: permissions.includes("site_visits.read"),
    attendance: permissions.includes("site_visits.read") && permissions.includes("evidence.read"),
    inspections: permissions.includes("inspections.read"),
    findings: permissions.includes("findings.read"),
    correctiveActions: permissions.includes("corrective_actions.read"),
    reports: permissions.includes("reports.read"),
    map: hasCoordinates
  };
}

router.get("/", requireAuth, async (req, res) => {
  const access = readAccess(req);
  if (!access || !req.auth) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view sites." } });
    return;
  }

  const rawPage = Number(req.query.page ?? 1);
  const rawPageSize = Number(req.query.pageSize ?? 20);
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.trunc(rawPage)) : 1;
  const pageSize = Number.isFinite(rawPageSize) ? Math.min(100, Math.max(1, Math.trunc(rawPageSize))) : 20;
  const stringParam = (key: string) => typeof req.query[key] === "string" ? String(req.query[key]).trim() || undefined : undefined;
  const q = stringParam("q");
  const siteName = stringParam("siteName");
  const siteRef = stringParam("siteRef");
  const location = stringParam("location");
  const clientName = stringParam("clientName");
  const clientIdRaw = req.query.clientId ? Number(req.query.clientId) : undefined;
  const clientId = clientIdRaw !== undefined && Number.isFinite(clientIdRaw) ? clientIdRaw : undefined;
  const active = req.query.active === "true" ? true : req.query.active === "false" ? false : undefined;
  const geofenced = req.query.geofenced === "true" ? true : req.query.geofenced === "false" ? false : undefined;

  const scopeClientId = !access.canReadAll && access.canReadOwn ? await userClientId(req.auth.userId) : undefined;
  if (!access.canReadAll && access.canReadOwn && !scopeClientId) {
    res.status(200).json({ items: [], total: 0, summary: emptySummary, page, pageSize });
    return;
  }

  const result = await listSites({
    clientId,
    q,
    siteName,
    siteRef,
    location,
    clientName,
    active,
    geofenced,
    scopeClientId: scopeClientId ?? undefined,
    page,
    pageSize
  });
  res.status(200).json(result);
});

router.get("/clients", requireAuth, async (req, res) => {
  const access = readAccess(req);
  if (!access || !req.auth) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view sites." } });
    return;
  }
  const scopeClientId = !access.canReadAll && access.canReadOwn ? await userClientId(req.auth.userId) : undefined;
  if (!access.canReadAll && access.canReadOwn && !scopeClientId) {
    res.status(200).json({ items: [] });
    return;
  }
  res.status(200).json({ items: await listSiteClients(scopeClientId ?? undefined) });
});

router.get("/:id/profile", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { invalidId(res); return; }
  const access = readAccess(req);
  if (!access || !req.auth) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view sites." } });
    return;
  }

  const site = await getSiteById(id);
  if (!site) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Site not found." } }); return; }
  if (!access.canReadAll && access.canReadOwn) {
    const clientId = await userClientId(req.auth.userId);
    if (clientId !== site.clientId) {
      res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this site." } });
      return;
    }
  }

  const profile = await getSiteProfile(
    id,
    profileCapabilities(req.auth.permissions, site.latitude !== null && site.longitude !== null)
  );
  res.status(200).json({ profile });
});

router.get("/:id/analytics", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { invalidId(res); return; }
  const access = readAccess(req);
  if (!access || !req.auth) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view sites." } });
    return;
  }
  const site = await getSiteById(id);
  if (!site) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Site not found." } }); return; }
  if (!access.canReadAll && access.canReadOwn && await userClientId(req.auth.userId) !== site.clientId) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this site." } });
    return;
  }
  res.status(200).json({ analytics: await getSiteAnalytics(id) });
});

router.get("/:id/schedule", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { invalidId(res); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const canReadAll = req.auth.permissions.includes("site_visits.read");
  const canReadSelf = req.auth.permissions.includes("site_visits.read_self");
  if (!canReadAll && !canReadSelf) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view visits." } });
    return;
  }
  const site = await getSiteById(id);
  if (!site) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Site not found." } }); return; }

  let employeeId: number | undefined;
  if (!canReadAll && canReadSelf) {
    const employee = await getEmployeeByUserId(req.auth.userId);
    if (!employee) { res.status(200).json({ items: [], total: 0, site }); return; }
    employeeId = employee.id;
  }

  const first = await listVisits({ siteId: id, employeeId, page: 1, pageSize: 100 });
  const items = [...first.items];
  for (let page = 2; items.length < first.total; page += 1) {
    const next = await listVisits({ siteId: id, employeeId, page, pageSize: 100 });
    if (next.items.length === 0) break;
    items.push(...next.items);
  }
  res.status(200).json({ items, total: first.total, site });
});

router.get("/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { invalidId(res); return; }
  const access = readAccess(req);
  if (!access || !req.auth) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view sites." } });
    return;
  }

  const site = await getSiteById(id);
  if (!site) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Site not found." } }); return; }
  if (!access.canReadAll && access.canReadOwn && await userClientId(req.auth.userId) !== site.clientId) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this site." } });
    return;
  }
  res.status(200).json({ site });
});

router.post("/", requireAuth, doubleCsrfProtection, requirePermission("sites.manage"), async (req, res) => {
  const parsed = siteCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } });
    return;
  }
  try {
    const site = await createSite(parsed.data, req.auth!.userId);
    res.status(201).json({ site });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create site.";
    if (message.includes("Duplicate entry")) {
      res.status(409).json({ error: { code: "CONFLICT", message: "Site code already exists." } });
      return;
    }
    if (message.includes("foreign key constraint")) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid client reference." } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.put("/:id", requireAuth, doubleCsrfProtection, requirePermission("sites.manage"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { invalidId(res); return; }
  const parsed = siteUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } });
    return;
  }
  const site = await updateSite(id, parsed.data, req.auth!.userId);
  if (!site) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Site not found." } }); return; }
  res.status(200).json({ site });
});

router.patch("/:id/status", requireAuth, doubleCsrfProtection, requirePermission("sites.manage"), async (req, res) => {
  const id = Number(req.params.id);
  const isActive = z.boolean().safeParse(req.body?.isActive);
  if (!Number.isInteger(id) || id <= 0 || !isActive.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid site id or status." } });
    return;
  }
  const site = await setSiteStatus(id, isActive.data, req.auth!.userId);
  if (!site) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Site not found." } }); return; }
  res.status(200).json({ site });
});

export default router;
