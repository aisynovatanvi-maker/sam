import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";
import { getPool } from "../../db/pool.js";
import { getClientById, clientCreateSchema, clientUpdateSchema } from "../clients/clients.service.js";
import { getEmployeeByUserId } from "../employees/employees.service.js";
import { siteCreateSchema, siteUpdateSchema } from "../sites/sites.service.js";
import {
  attachWorkspaceSite,
  createWorkspaceClient,
  exportClientsCsv,
  getClientOverview,
  getClientProfile,
  listAvailableWorkspaceSites,
  listClientActivity,
  listClientCorrectiveActions,
  listClientFindings,
  listClientInspections,
  listClientReports,
  listClientVisits,
  listWorkspaceSites,
  setWorkspaceClientStatus,
  setWorkspaceSiteStatus,
  updateWorkspaceClient,
  updateWorkspaceSite,
  createWorkspaceSite,
  type ClientAuditActivity,
  type ClientInspectionStatus,
  type ClientProfileCapabilities,
  type ClientSortBy,
  type ClientSortDirection,
  type ClientVisitStatus,
  type ClientWorkspaceQuery,
  type ClientRecordQuery
} from "./client-relationships.service.js";

const router = Router();

function parseNumber(value: unknown): number | undefined {
  if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return undefined;
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

function parseId(value: unknown): number | undefined {
  const parsed = parseNumber(value);
  return parsed !== undefined && parsed > 0 ? parsed : undefined;
}

function parseEnum<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === "string" && allowed.includes(value as T) ? value as T : undefined;
}

function parseDate(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? undefined : value;
}

function parseQuery(req: Request): ClientWorkspaceQuery {
  const status = req.query.status === "active" || req.query.status === "inactive" ? req.query.status : "all";
  return {
    q: typeof req.query.q === "string" && req.query.q.trim() ? req.query.q.trim() : undefined,
    clientRef: typeof req.query.clientRef === "string" && req.query.clientRef.trim() ? req.query.clientRef.trim() : undefined,
    contactPerson: typeof req.query.contactPerson === "string" && req.query.contactPerson.trim() ? req.query.contactPerson.trim() : undefined,
    email: typeof req.query.email === "string" && req.query.email.trim() ? req.query.email.trim() : undefined,
    phone: typeof req.query.phone === "string" && req.query.phone.trim() ? req.query.phone.trim() : undefined,
    status,
    minSites: parseNumber(req.query.minSites),
    maxSites: parseNumber(req.query.maxSites),
    registeredFrom: parseDate(req.query.registeredFrom),
    registeredTo: parseDate(req.query.registeredTo),
    auditActivity: parseEnum<ClientAuditActivity>(req.query.auditActivity, ["all", "with_audits", "without_audits", "visits", "inspections", "reports"]),
    inspectionStatus: parseEnum<ClientInspectionStatus>(req.query.inspectionStatus, ["all", "draft", "submitted", "amended"]),
    visitStatus: parseEnum<ClientVisitStatus>(req.query.visitStatus, ["all", "scheduled", "in_progress", "completed", "cancelled", "no_show"]),
    sortBy: parseEnum<ClientSortBy>(req.query.sortBy, ["name", "clientCode", "siteCount", "status", "createdAt"]),
    sortDir: parseEnum<ClientSortDirection>(req.query.sortDir, ["asc", "desc"]),
    page: parseNumber(req.query.page) ?? 1,
    pageSize: parseNumber(req.query.pageSize) ?? 10
  };
}

function parseRecordQuery(req: Request): ClientRecordQuery {
  return {
    q: typeof req.query.q === "string" && req.query.q.trim() ? req.query.q.trim() : undefined,
    page: parseNumber(req.query.page) ?? 1,
    pageSize: parseNumber(req.query.pageSize) ?? 20
  };
}

async function ownClientId(userId: number): Promise<number | null> {
  const [rows] = await getPool().execute("SELECT client_id FROM users WHERE id = ? LIMIT 1", [userId]);
  return (rows as Array<{ client_id: number | null }>)[0]?.client_id ?? null;
}

function hasPermission(req: Request, permission: string): boolean {
  return Boolean(req.auth?.permissions.includes(permission));
}

function hasAnyPermission(req: Request, permissions: string[]): boolean {
  return permissions.some((permission) => hasPermission(req, permission));
}

function requireClientRead(req: Request, res: Response): boolean {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return false; }
  const canReadAll = req.auth.permissions.includes("clients.read");
  const canReadOwn = req.auth.permissions.includes("clients.read_own");
  if (!canReadAll && !canReadOwn) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view clients." } });
    return false;
  }
  return true;
}

function requireAnyPermission(req: Request, res: Response, permissions: string[], message: string): boolean {
  if (!hasAnyPermission(req, permissions)) {
    res.status(403).json({ error: { code: "FORBIDDEN", message } });
    return false;
  }
  return true;
}

async function allowedClientId(req: Request, requestedId: number): Promise<number | null> {
  if (!req.auth) return null;
  if (req.auth.permissions.includes("clients.read")) return requestedId;
  const ownId = await ownClientId(req.auth.userId);
  return ownId === requestedId ? requestedId : null;
}

async function clientScope(req: Request, res: Response): Promise<number | null> {
  const id = parseId(req.params.id);
  if (id === undefined) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid client id." } }); return null; }
  if (await allowedClientId(req, id) === null) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this client." } });
    return null;
  }
  return id;
}

async function profileCapabilities(req: Request): Promise<ClientProfileCapabilities> {
  const canReadVisits = hasPermission(req, "site_visits.read");
  const canReadReports = hasPermission(req, "reports.read");
  const employee = !canReadVisits && hasPermission(req, "site_visits.read_self")
    ? await getEmployeeByUserId(req.auth!.userId)
    : null;
  return {
    visits: canReadVisits || hasPermission(req, "site_visits.read_self"),
    inspections: hasPermission(req, "inspections.read"),
    findings: hasPermission(req, "findings.read"),
    correctiveActions: hasPermission(req, "corrective_actions.read"),
    reports: canReadReports || hasPermission(req, "reports.read_own"),
    conversations: hasPermission(req, "clients.read") || hasPermission(req, "reports.read"),
    clientUsers: hasPermission(req, "users.read"),
    visitEmployeeId: canReadVisits ? undefined : employee?.id ?? -1,
    reportOwnerUserId: canReadReports ? undefined : req.auth!.userId
  };
}

router.get("/overview", requireAuth, async (req, res) => {
  if (!requireClientRead(req, res)) return;
  const query = parseQuery(req);
  if (!req.auth!.permissions.includes("clients.read")) {
    const ownId = await ownClientId(req.auth!.userId);
    query.clientId = ownId ?? -1;
  }
  res.status(200).json(await getClientOverview(query));
});

router.get("/export", requireAuth, async (req, res) => {
  if (!requireClientRead(req, res)) return;
  const query = parseQuery(req);
  if (!req.auth!.permissions.includes("clients.read")) {
    const ownId = await ownClientId(req.auth!.userId);
    query.clientId = ownId ?? -1;
  }
  const csv = await exportClientsCsv(query);
  res.status(200)
    .setHeader("Content-Type", "text/csv; charset=utf-8")
    .setHeader("Content-Disposition", 'attachment; filename="clients-filtered.csv"')
    .send(csv);
});

router.post("/clients", requireAuth, doubleCsrfProtection, requirePermission("clients.manage"), async (req, res) => {
  const parsed = clientCreateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } }); return; }
  try {
    const client = await createWorkspaceClient(parsed.data, req.auth!.userId);
    res.status(201).json({ client });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create client.";
    if (message.includes("Duplicate entry")) { res.status(409).json({ error: { code: "CONFLICT", message: "Client code already exists." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.put("/clients/:id", requireAuth, doubleCsrfProtection, requirePermission("clients.manage"), async (req, res) => {
  const id = parseId(req.params.id);
  const parsed = clientUpdateSchema.safeParse(req.body);
  if (id === undefined || !parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid client or client fields." } }); return; }
  try {
    const client = await updateWorkspaceClient(id, parsed.data, req.auth!.userId);
    if (!client) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Client not found." } }); return; }
    res.status(200).json({ client });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update client.";
    if (message.includes("Duplicate entry")) { res.status(409).json({ error: { code: "CONFLICT", message: "Client code already exists." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.patch("/clients/:id/status", requireAuth, doubleCsrfProtection, requirePermission("clients.manage"), async (req, res) => {
  const id = parseId(req.params.id);
  const parsed = z.boolean().safeParse(req.body?.isActive);
  if (id === undefined || !parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid client id or status." } }); return; }
  const client = await setWorkspaceClientStatus(id, parsed.data, req.auth!.userId);
  if (!client) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Client not found." } }); return; }
  res.status(200).json({ client });
});

router.get("/clients/:id/profile", requireAuth, async (req, res) => {
  if (!requireClientRead(req, res)) return;
  const id = await clientScope(req, res);
  if (id === null) return;
  const profile = await getClientProfile(id, await profileCapabilities(req));
  if (!profile) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Client not found." } }); return; }
  res.status(200).json({ profile });
});

router.get("/clients/:id/sites", requireAuth, async (req, res) => {
  if (!requireClientRead(req, res)) return;
  const id = await clientScope(req, res);
  if (id === null) return;
  const result = await listWorkspaceSites(id, {
    q: typeof req.query.q === "string" ? req.query.q : undefined,
    active: req.query.active === "true" ? true : req.query.active === "false" ? false : undefined,
    page: parseNumber(req.query.page) ?? 1,
    pageSize: Math.min(100, parseNumber(req.query.pageSize) ?? 50)
  });
  res.status(200).json(result);
});

router.get("/clients/:id/available-sites", requireAuth, async (req, res) => {
  if (!requireClientRead(req, res)) return;
  if (!requireAnyPermission(req, res, ["sites.manage"], "You do not have permission to manage sites.")) return;
  const id = await clientScope(req, res);
  if (id === null) return;
  if (!(await getClientById(id))) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Client not found." } }); return; }
  res.status(200).json(await listAvailableWorkspaceSites(id, parseRecordQuery(req)));
});

router.post("/clients/:id/sites", requireAuth, doubleCsrfProtection, requirePermission("sites.manage"), async (req, res) => {
  const id = parseId(req.params.id);
  const parsed = siteCreateSchema.safeParse({ ...req.body, clientId: id });
  if (id === undefined || !parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid site fields." } }); return; }
  try {
    const site = await createWorkspaceSite(id, parsed.data, req.auth!.userId);
    if (!site) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Client not found." } }); return; }
    res.status(201).json({ site });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create site.";
    if (error instanceof Error && error.name === "DuplicateSite") { res.status(409).json({ error: { code: "CONFLICT", message } }); return; }
    if (message.includes("Duplicate entry")) { res.status(409).json({ error: { code: "CONFLICT", message: "Site code already exists." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.put("/clients/:id/sites/:siteId", requireAuth, doubleCsrfProtection, requirePermission("sites.manage"), async (req, res) => {
  const id = parseId(req.params.id);
  const siteId = parseId(req.params.siteId);
  const parsed = siteUpdateSchema.safeParse(req.body);
  if (id === undefined || siteId === undefined || !parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid site fields." } }); return; }
  try {
    const site = await updateWorkspaceSite(id, siteId, parsed.data, req.auth!.userId);
    if (!site) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Site not found for this client." } }); return; }
    res.status(200).json({ site });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update site.";
    if (message.includes("Duplicate entry")) { res.status(409).json({ error: { code: "CONFLICT", message: "Site code already exists." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.patch("/clients/:id/sites/:siteId/status", requireAuth, doubleCsrfProtection, requirePermission("sites.manage"), async (req, res) => {
  const id = parseId(req.params.id);
  const siteId = parseId(req.params.siteId);
  const parsed = z.boolean().safeParse(req.body?.isActive);
  if (id === undefined || siteId === undefined || !parsed.success) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid site status." } }); return; }
  const site = await setWorkspaceSiteStatus(id, siteId, parsed.data, req.auth!.userId);
  if (!site) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Site not found for this client." } }); return; }
  res.status(200).json({ site });
});

router.post("/clients/:id/sites/:siteId/attach", requireAuth, doubleCsrfProtection, requirePermission("sites.manage"), async (req, res) => {
  const id = parseId(req.params.id);
  const siteId = parseId(req.params.siteId);
  if (id === undefined || siteId === undefined) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid client or site id." } }); return; }
  try {
    const site = await attachWorkspaceSite(id, siteId, req.auth!.userId);
    res.status(200).json({ site });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to attach site.";
    const name = error instanceof Error ? error.name : "";
    if (name === "ClientNotFound" || name === "SiteNotFound") { res.status(404).json({ error: { code: "NOT_FOUND", message } }); return; }
    if (name === "SiteAlreadyAssigned" || name === "DuplicateSite") { res.status(409).json({ error: { code: "CONFLICT", message } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.get("/clients/:id/visits", requireAuth, async (req, res) => {
  if (!requireClientRead(req, res)) return;
  if (!requireAnyPermission(req, res, ["site_visits.read", "site_visits.read_self"], "You do not have permission to view visits.")) return;
  const id = await clientScope(req, res);
  if (id === null) return;
  let employeeId: number | undefined;
  if (!hasPermission(req, "site_visits.read")) {
    const employee = await getEmployeeByUserId(req.auth!.userId);
    employeeId = employee?.id ?? -1;
  }
  res.status(200).json(await listClientVisits(id, parseRecordQuery(req), employeeId));
});

router.get("/clients/:id/inspections", requireAuth, async (req, res) => {
  if (!requireClientRead(req, res)) return;
  if (!requireAnyPermission(req, res, ["inspections.read"], "You do not have permission to view inspections.")) return;
  const id = await clientScope(req, res);
  if (id === null) return;
  res.status(200).json(await listClientInspections(id, parseRecordQuery(req)));
});

router.get("/clients/:id/findings", requireAuth, async (req, res) => {
  if (!requireClientRead(req, res)) return;
  if (!requireAnyPermission(req, res, ["findings.read"], "You do not have permission to view findings.")) return;
  const id = await clientScope(req, res);
  if (id === null) return;
  res.status(200).json(await listClientFindings(id, parseRecordQuery(req)));
});

router.get("/clients/:id/corrective-actions", requireAuth, async (req, res) => {
  if (!requireClientRead(req, res)) return;
  if (!requireAnyPermission(req, res, ["corrective_actions.read"], "You do not have permission to view corrective actions.")) return;
  const id = await clientScope(req, res);
  if (id === null) return;
  res.status(200).json(await listClientCorrectiveActions(id, parseRecordQuery(req)));
});

router.get("/clients/:id/reports", requireAuth, async (req, res) => {
  if (!requireClientRead(req, res)) return;
  if (!requireAnyPermission(req, res, ["reports.read", "reports.read_own"], "You do not have permission to view reports.")) return;
  const id = await clientScope(req, res);
  if (id === null) return;
  const ownerUserId = hasPermission(req, "reports.read") ? undefined : req.auth!.userId;
  res.status(200).json(await listClientReports(id, parseRecordQuery(req), ownerUserId));
});

router.get("/clients/:id/activity", requireAuth, async (req, res) => {
  if (!requireClientRead(req, res)) return;
  const id = await clientScope(req, res);
  if (id === null) return;
  res.status(200).json(await listClientActivity(id, parseRecordQuery(req)));
});

export default router;
