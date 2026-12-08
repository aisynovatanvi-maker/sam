import { z } from "zod";
import { getPool } from "../../db/pool.js";
import { recordAuditEvent } from "../../audit/audit.js";
import {
  createClient,
  getClientById,
  updateClient,
  setClientStatus,
  clientCreateSchema,
  clientUpdateSchema
} from "../clients/clients.service.js";
import {
  createSite,
  getSiteById,
  listSites,
  updateSite,
  setSiteStatus,
  siteCreateSchema,
  siteUpdateSchema,
  type SiteRecord
} from "../sites/sites.service.js";

type DbRow = Record<string, unknown>;
type DbValue = string | number | boolean | Date | Buffer | null;

export type ClientSortBy = "name" | "clientCode" | "siteCount" | "status" | "createdAt";
export type ClientSortDirection = "asc" | "desc";
export type ClientAuditActivity = "all" | "with_audits" | "without_audits" | "visits" | "inspections" | "reports";
export type ClientInspectionStatus = "all" | "draft" | "submitted" | "amended";
export type ClientVisitStatus = "all" | "scheduled" | "in_progress" | "completed" | "cancelled" | "no_show";

export interface ClientWorkspaceQuery {
  q?: string;
  clientRef?: string;
  clientId?: number;
  contactPerson?: string;
  email?: string;
  phone?: string;
  status?: "all" | "active" | "inactive";
  minSites?: number;
  maxSites?: number;
  registeredFrom?: string;
  registeredTo?: string;
  auditActivity?: ClientAuditActivity;
  inspectionStatus?: ClientInspectionStatus;
  visitStatus?: ClientVisitStatus;
  sortBy?: ClientSortBy;
  sortDir?: ClientSortDirection;
  page?: number;
  pageSize?: number;
}

export interface ClientListItem {
  id: number;
  clientCode: string;
  name: string;
  contactPerson: string | null;
  industry: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  siteCount: number;
  status: "active" | "inactive";
  createdAt: string;
  updatedAt: string;
}

export interface ClientOverview {
  kpis: { totalClients: number; activeClients: number; inactiveClients: number; totalSites: number };
  definitions: Array<{ label: string; description: string }>;
  items: ClientListItem[];
  total: number;
  page: number;
  pageSize: number;
  generatedAt: string;
}

export type ProfileRow = Record<string, unknown>;

export interface ClientAuditSummary {
  totalSites: number;
  activeSites: number;
  totalVisits: number;
  scheduledVisits: number;
  completedVisits: number;
  totalInspections: number;
  submittedInspections: number;
  pendingInspections: number;
  totalFindings: number;
  openFindings: number;
  correctiveActions: number;
  openCorrectiveActions: number;
  overdueCorrectiveActions: number;
  totalReports: number;
  issuedReports: number;
}

export interface ClientProfileCapabilities {
  visits: boolean;
  inspections: boolean;
  findings: boolean;
  correctiveActions: boolean;
  reports: boolean;
  conversations: boolean;
  clientUsers: boolean;
  visitEmployeeId?: number;
  reportOwnerUserId?: number;
}

export interface ClientProfile {
  client: ClientListItem;
  businessInformation: ProfileRow;
  contactInformation: ProfileRow;
  associatedSites: ProfileRow[];
  scheduledVisits: ProfileRow[];
  visitHistory: ProfileRow[];
  inspectionHistory: ProfileRow[];
  findings: ProfileRow[];
  correctiveActions: ProfileRow[];
  reports: ProfileRow[];
  conversations: ProfileRow[];
  clientUsers: ProfileRow[];
  activityHistory: ProfileRow[];
  auditSummary: ClientAuditSummary;
  generatedAt: string;
}

export interface AvailableSite {
  id: number;
  siteCode: string;
  name: string;
  clientId: number;
  clientName: string;
  location: string;
  isActive: boolean;
}

export interface ClientRecordQuery {
  q?: string;
  page?: number;
  pageSize?: number;
}

function display(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

function asNumber(value: unknown): number {
  return Number(value ?? 0);
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function serviceError(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

async function queryRows(sql: string, values: DbValue[] = []): Promise<DbRow[]> {
  const pool = getPool();
  const [rows] = await pool.execute(sql, values);
  return rows as DbRow[];
}

function mapClientListRow(row: DbRow): ClientListItem {
  return {
    id: asNumber(row.id),
    clientCode: display(row.client_code),
    name: display(row.name),
    contactPerson: nullableText(row.contact_person),
    industry: nullableText(row.industry),
    website: nullableText(row.website),
    email: nullableText(row.email),
    phone: nullableText(row.phone),
    address: nullableText(row.address),
    notes: nullableText(row.notes),
    siteCount: asNumber(row.siteCount),
    status: row.is_active ? "active" : "inactive",
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

function clientWhere(query: ClientWorkspaceQuery): { sql: string; values: DbValue[] } {
  const where: string[] = [];
  const values: DbValue[] = [];
  if (query.clientId !== undefined) {
    where.push("c.id = ?");
    values.push(query.clientId);
  }
  if (query.q) {
    const like = `%${query.q}%`;
    where.push("(c.client_code LIKE ? OR c.name LIKE ? OR c.contact_person LIKE ? OR c.industry LIKE ? OR c.email LIKE ? OR c.phone LIKE ?)");
    values.push(like, like, like, like, like, like);
  }
  if (query.clientRef) {
    where.push("c.client_code LIKE ?");
    values.push(`%${query.clientRef}%`);
  }
  if (query.contactPerson) { where.push("c.contact_person LIKE ?"); values.push(`%${query.contactPerson}%`); }
  if (query.email) { where.push("c.email LIKE ?"); values.push(`%${query.email}%`); }
  if (query.phone) { where.push("c.phone LIKE ?"); values.push(`%${query.phone}%`); }
  if (query.status === "active" || query.status === "inactive") {
    where.push("c.is_active = ?");
    values.push(query.status === "active" ? 1 : 0);
  }
  if (query.registeredFrom) { where.push("DATE(c.created_at) >= ?"); values.push(query.registeredFrom); }
  if (query.registeredTo) { where.push("DATE(c.created_at) <= ?"); values.push(query.registeredTo); }
  if (query.auditActivity && query.auditActivity !== "all") {
    const visitExists = "EXISTS (SELECT 1 FROM site_visits sv JOIN sites svs ON svs.id = sv.site_id WHERE svs.client_id = c.id)";
    const inspectionExists = "EXISTS (SELECT 1 FROM inspections ins JOIN sites ins_s ON ins_s.id = ins.site_id WHERE ins_s.client_id = c.id)";
    const reportExists = "EXISTS (SELECT 1 FROM reports rep WHERE rep.client_id = c.id)";
    if (query.auditActivity === "with_audits") where.push(`(${visitExists} OR ${inspectionExists} OR ${reportExists})`);
    else if (query.auditActivity === "without_audits") where.push(`NOT (${visitExists} OR ${inspectionExists} OR ${reportExists})`);
    else if (query.auditActivity === "visits") where.push(visitExists);
    else if (query.auditActivity === "inspections") where.push(inspectionExists);
    else if (query.auditActivity === "reports") where.push(reportExists);
  }
  if (query.inspectionStatus && query.inspectionStatus !== "all") {
    where.push("EXISTS (SELECT 1 FROM inspections ins JOIN sites ins_s ON ins_s.id = ins.site_id WHERE ins_s.client_id = c.id AND ins.status = ?)");
    values.push(query.inspectionStatus);
  }
  if (query.visitStatus && query.visitStatus !== "all") {
    where.push("EXISTS (SELECT 1 FROM site_visits sv JOIN sites svs ON svs.id = sv.site_id WHERE svs.client_id = c.id AND sv.status = ?)");
    values.push(query.visitStatus);
  }
  return { sql: where.length ? `WHERE ${where.join(" AND ")}` : "", values };
}

function siteHaving(query: ClientWorkspaceQuery): { sql: string; values: DbValue[] } {
  const having: string[] = [];
  const values: DbValue[] = [];
  if (query.minSites !== undefined) { having.push("siteCount >= ?"); values.push(query.minSites); }
  if (query.maxSites !== undefined) { having.push("siteCount <= ?"); values.push(query.maxSites); }
  return { sql: having.length ? `HAVING ${having.join(" AND ")}` : "", values };
}

function clientOrderBy(query: ClientWorkspaceQuery): string {
  const columns: Record<ClientSortBy, string> = {
    name: "c.name",
    clientCode: "c.client_code",
    siteCount: "siteCount",
    status: "c.is_active",
    createdAt: "c.created_at"
  };
  const key = query.sortBy && columns[query.sortBy] ? query.sortBy : "name";
  const direction = query.sortDir === "desc" ? "DESC" : "ASC";
  return `ORDER BY ${columns[key]} ${direction}, c.name ASC`;
}

const clientSelectSql = `
  SELECT c.id, c.client_code, c.name, c.contact_person, c.industry, c.website, c.email, c.phone,
         c.address, c.notes, c.is_active, c.created_at, c.updated_at,
         COALESCE(sc.siteCount, 0) AS siteCount
  FROM clients c
  LEFT JOIN (SELECT client_id, COUNT(*) AS siteCount FROM sites GROUP BY client_id) sc ON sc.client_id = c.id`;

async function listClientRows(
  query: ClientWorkspaceQuery,
  options: { unlimited?: boolean } = {}
): Promise<{ items: ClientListItem[]; total: number }> {
  const where = clientWhere(query);
  const having = siteHaving(query);
  const pool = getPool();
  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total FROM (${clientSelectSql} ${where.sql} ${having.sql}) AS filtered_clients`,
    [...where.values, ...having.values]
  );
  const total = asNumber((countRows as Array<{ total: number }>)[0]?.total);
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(1000, Math.max(1, query.pageSize ?? 10));
  const [rows] = await pool.execute(
    `${clientSelectSql} ${where.sql} ${having.sql} ${clientOrderBy(query)}${options.unlimited ? "" : " LIMIT ? OFFSET ?"}`,
    options.unlimited
      ? [...where.values, ...having.values]
      : [...where.values, ...having.values, pageSize, (page - 1) * pageSize]
  );
  return { items: (rows as DbRow[]).map(mapClientListRow), total };
}

export async function getClientOverview(query: ClientWorkspaceQuery = {}): Promise<ClientOverview> {
  const scopeWhere = query.clientId !== undefined ? "WHERE c.id = ?" : "";
  const siteScopeWhere = query.clientId !== undefined ? "WHERE s.client_id = ?" : "";
  const scopeValues: DbValue[] = query.clientId !== undefined ? [query.clientId, query.clientId] : [];
  const [kpiRows] = await getPool().execute(
    `SELECT COUNT(*) AS totalClients,
            SUM(CASE WHEN c.is_active = 1 THEN 1 ELSE 0 END) AS activeClients,
            SUM(CASE WHEN c.is_active = 0 THEN 1 ELSE 0 END) AS inactiveClients,
            (SELECT COUNT(*) FROM sites s ${siteScopeWhere}) AS totalSites
     FROM clients c ${scopeWhere}`,
    scopeValues
  );
  const kpi = (kpiRows as DbRow[])[0] ?? {};
  const result = await listClientRows(query);
  return {
    kpis: {
      totalClients: asNumber(kpi.totalClients),
      activeClients: asNumber(kpi.activeClients),
      inactiveClients: asNumber(kpi.inactiveClients),
      totalSites: asNumber(kpi.totalSites)
    },
    definitions: [
      { label: "Total Clients", description: "All registered client records." },
      { label: "Active Clients", description: "Clients currently marked active." },
      { label: "Inactive Clients", description: "Clients deactivated without deleting history." },
      { label: "Total Associated Sites", description: "Sites linked to client records." }
    ],
    items: result.items,
    total: result.total,
    page: Math.max(1, query.page ?? 1),
    pageSize: Math.min(1000, Math.max(1, query.pageSize ?? 10)),
    generatedAt: new Date().toISOString()
  };
}

export async function getClientListItem(id: number): Promise<ClientListItem | null> {
  const rows = await queryRows(`${clientSelectSql} WHERE c.id = ? LIMIT 1`, [id]);
  const row = rows[0];
  return row ? mapClientListRow(row) : null;
}

export async function getClientAuditSummary(id: number): Promise<ClientAuditSummary> {
  const rows = await queryRows(
    `SELECT
       (SELECT COUNT(*) FROM sites s WHERE s.client_id = ?) AS totalSites,
       (SELECT COUNT(*) FROM sites s WHERE s.client_id = ? AND s.is_active = 1) AS activeSites,
       (SELECT COUNT(*) FROM site_visits sv JOIN sites s ON s.id = sv.site_id WHERE s.client_id = ?) AS totalVisits,
       (SELECT COUNT(*) FROM site_visits sv JOIN sites s ON s.id = sv.site_id WHERE s.client_id = ? AND sv.status = 'scheduled') AS scheduledVisits,
       (SELECT COUNT(*) FROM site_visits sv JOIN sites s ON s.id = sv.site_id WHERE s.client_id = ? AND sv.status = 'completed') AS completedVisits,
       (SELECT COUNT(*) FROM inspections i JOIN sites s ON s.id = i.site_id WHERE s.client_id = ?) AS totalInspections,
       (SELECT COUNT(*) FROM inspections i JOIN sites s ON s.id = i.site_id WHERE s.client_id = ? AND i.status = 'submitted') AS submittedInspections,
       (SELECT COUNT(*) FROM inspections i JOIN sites s ON s.id = i.site_id WHERE s.client_id = ? AND i.status IN ('draft', 'amended')) AS pendingInspections,
       (SELECT COUNT(*) FROM findings f JOIN inspections i ON i.id = f.inspection_id JOIN sites s ON s.id = i.site_id WHERE s.client_id = ?) AS totalFindings,
       (SELECT COUNT(*) FROM findings f JOIN inspections i ON i.id = f.inspection_id JOIN sites s ON s.id = i.site_id WHERE s.client_id = ? AND f.status IN ('open', 'in_progress', 'resolved_pending_verification')) AS openFindings,
       (SELECT COUNT(*) FROM corrective_actions ca JOIN findings f ON f.id = ca.finding_id JOIN inspections i ON i.id = f.inspection_id JOIN sites s ON s.id = i.site_id WHERE s.client_id = ?) AS correctiveActions,
       (SELECT COUNT(*) FROM corrective_actions ca JOIN findings f ON f.id = ca.finding_id JOIN inspections i ON i.id = f.inspection_id JOIN sites s ON s.id = i.site_id WHERE s.client_id = ? AND ca.status IN ('open', 'in_progress', 'completed_pending_verification')) AS openCorrectiveActions,
       (SELECT COUNT(*) FROM corrective_actions ca JOIN findings f ON f.id = ca.finding_id JOIN inspections i ON i.id = f.inspection_id JOIN sites s ON s.id = i.site_id WHERE s.client_id = ? AND ca.target_date < CURDATE() AND ca.status IN ('open', 'in_progress', 'completed_pending_verification')) AS overdueCorrectiveActions,
       (SELECT COUNT(*) FROM reports r WHERE r.client_id = ?) AS totalReports,
       (SELECT COUNT(*) FROM reports r WHERE r.client_id = ? AND r.status IN ('approved', 'issued')) AS issuedReports`,
    [id, id, id, id, id, id, id, id, id, id, id, id, id, id, id]
  );
  const row = rows[0] ?? {};
  return {
    totalSites: asNumber(row.totalSites),
    activeSites: asNumber(row.activeSites),
    totalVisits: asNumber(row.totalVisits),
    scheduledVisits: asNumber(row.scheduledVisits),
    completedVisits: asNumber(row.completedVisits),
    totalInspections: asNumber(row.totalInspections),
    submittedInspections: asNumber(row.submittedInspections),
    pendingInspections: asNumber(row.pendingInspections),
    totalFindings: asNumber(row.totalFindings),
    openFindings: asNumber(row.openFindings),
    correctiveActions: asNumber(row.correctiveActions),
    openCorrectiveActions: asNumber(row.openCorrectiveActions),
    overdueCorrectiveActions: asNumber(row.overdueCorrectiveActions),
    totalReports: asNumber(row.totalReports),
    issuedReports: asNumber(row.issuedReports)
  };
}

async function pageRows(
  selectSql: string,
  fromSql: string,
  whereSql: string,
  values: DbValue[],
  query: ClientRecordQuery,
  orderSql: string
): Promise<{ items: ProfileRow[]; total: number }> {
  const countResult = await queryRows(`SELECT COUNT(*) AS total ${fromSql} ${whereSql}`, values);
  const total = asNumber(countResult[0]?.total);
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));
  const items = await queryRows(
    `${selectSql} ${fromSql} ${whereSql} ${orderSql} LIMIT ? OFFSET ?`,
    [...values, pageSize, (page - 1) * pageSize]
  );
  return { items, total };
}

function addSearch(where: string[], values: DbValue[], q: string | undefined, columns: string[]): void {
  if (!q) return;
  const like = `%${q}%`;
  where.push(`(${columns.join(" LIKE ? OR ")} LIKE ?)`);
  for (let index = 0; index < columns.length; index += 1) values.push(like);
}

const visitSelectSql = `
  SELECT sv.id AS visitId, sv.site_id AS siteId, s.name AS siteName, sv.planned_start AS plannedStart,
         sv.planned_end AS plannedEnd, sv.status, sv.purpose, e.full_name AS auditorName`;
const visitFromSql = `
  FROM site_visits sv
  JOIN sites s ON s.id = sv.site_id
  JOIN employees e ON e.id = sv.employee_id`;

export async function listClientVisits(
  clientId: number,
  query: ClientRecordQuery = {},
  employeeId?: number,
  status?: string
): Promise<{ items: ProfileRow[]; total: number }> {
  const where = ["s.client_id = ?"];
  const values: DbValue[] = [clientId];
  if (status) { where.push("sv.status = ?"); values.push(status); }
  if (employeeId !== undefined) { where.push("sv.employee_id = ?"); values.push(employeeId); }
  addSearch(where, values, query.q, ["s.name", "s.site_code", "sv.purpose", "e.full_name", "CAST(sv.id AS CHAR)"]);
  return pageRows(visitSelectSql, visitFromSql, `WHERE ${where.join(" AND ")}`, values, query, "ORDER BY sv.planned_start DESC");
}

const inspectionSelectSql = `
  SELECT i.id AS inspectionId, i.site_id AS siteId, s.name AS siteName, i.inspection_date AS inspectionDate,
         i.status, i.summary, i.submitted_at AS submittedAt, e.full_name AS auditorName`;
const inspectionFromSql = `
  FROM inspections i
  JOIN sites s ON s.id = i.site_id
  JOIN employees e ON e.id = i.employee_id`;

export async function listClientInspections(
  clientId: number,
  query: ClientRecordQuery = {}
): Promise<{ items: ProfileRow[]; total: number }> {
  const where = ["s.client_id = ?"];
  const values: DbValue[] = [clientId];
  addSearch(where, values, query.q, ["s.name", "s.site_code", "i.status", "i.summary", "e.full_name", "CAST(i.id AS CHAR)"]);
  return pageRows(inspectionSelectSql, inspectionFromSql, `WHERE ${where.join(" AND ")}`, values, query, "ORDER BY i.inspection_date DESC");
}

const findingSelectSql = `
  SELECT f.id AS findingId, f.title, f.severity, f.status, f.description,
         f.inspection_id AS inspectionId, i.inspection_date AS inspectionDate,
         s.id AS siteId, s.name AS siteName`;
const findingFromSql = `
  FROM findings f
  JOIN inspections i ON i.id = f.inspection_id
  JOIN sites s ON s.id = i.site_id`;

export async function listClientFindings(
  clientId: number,
  query: ClientRecordQuery = {}
): Promise<{ items: ProfileRow[]; total: number }> {
  const where = ["s.client_id = ?"];
  const values: DbValue[] = [clientId];
  addSearch(where, values, query.q, ["f.title", "f.description", "f.severity", "f.status", "s.name", "CAST(f.id AS CHAR)"]);
  return pageRows(findingSelectSql, findingFromSql, `WHERE ${where.join(" AND ")}`, values, query, "ORDER BY f.created_at DESC");
}

const correctiveActionSelectSql = `
  SELECT ca.id AS correctiveActionId, ca.finding_id AS findingId, ca.action_text AS actionText,
         f.title AS title, ca.status AS status, ca.target_date AS dueDate,
         ca.completed_at AS completedAt, ca.verified_at AS verifiedAt, ca.created_at AS createdAt,
         f.severity, f.status AS findingStatus, i.id AS inspectionId, i.inspection_date AS inspectionDate,
         s.id AS siteId, s.name AS siteName`;
const correctiveActionFromSql = `
  FROM corrective_actions ca
  JOIN findings f ON f.id = ca.finding_id
  JOIN inspections i ON i.id = f.inspection_id
  JOIN sites s ON s.id = i.site_id`;

export async function listClientCorrectiveActions(
  clientId: number,
  query: ClientRecordQuery = {}
): Promise<{ items: ProfileRow[]; total: number }> {
  const where = ["s.client_id = ?"];
  const values: DbValue[] = [clientId];
  addSearch(where, values, query.q, ["f.title", "ca.action_text", "ca.status", "s.name", "CAST(ca.id AS CHAR)"]);
  return pageRows(correctiveActionSelectSql, correctiveActionFromSql, `WHERE ${where.join(" AND ")}`, values, query, "ORDER BY ca.created_at DESC");
}

const reportSelectSql = `
  SELECT r.id AS reportId, r.report_number AS reportNumber, r.site_id AS siteId, s.name AS siteName,
         r.status, r.created_at AS createdAt, r.updated_at AS updatedAt`;
const reportFromSql = `
  FROM reports r
  JOIN sites s ON s.id = r.site_id`;

export async function listClientReports(
  clientId: number,
  query: ClientRecordQuery = {},
  ownerUserId?: number
): Promise<{ items: ProfileRow[]; total: number }> {
  const where = ["r.client_id = ?"];
  const values: DbValue[] = [clientId];
  if (ownerUserId !== undefined) { where.push("r.created_by_user_id = ?"); values.push(ownerUserId); }
  addSearch(where, values, query.q, ["r.report_number", "r.status", "s.name", "CAST(r.id AS CHAR)"]);
  return pageRows(reportSelectSql, reportFromSql, `WHERE ${where.join(" AND ")}`, values, query, "ORDER BY r.created_at DESC");
}

const activitySelectSql = `
  SELECT ae.id AS eventId, ae.event_type AS eventType, ae.target_type AS targetType, ae.target_id AS targetId,
         ae.metadata, ae.occurred_at AS occurredAt, u.email AS actorEmail`;
const activityFromSql = `
  FROM audit_events ae LEFT JOIN users u ON u.id = ae.actor_user_id`;

function clientActivityFilter(clientId: number): { sql: string; values: DbValue[] } {
  return {
    sql: `WHERE ((ae.target_type = 'client' AND ae.target_id = ?)
       OR (ae.target_type = 'site' AND ae.target_id IN (SELECT s.id FROM sites s WHERE s.client_id = ?))
       OR (ae.target_type = 'site_visit' AND ae.target_id IN (SELECT sv.id FROM site_visits sv JOIN sites s ON s.id = sv.site_id WHERE s.client_id = ?))
       OR (ae.target_type = 'inspection' AND ae.target_id IN (SELECT i.id FROM inspections i JOIN sites s ON s.id = i.site_id WHERE s.client_id = ?))
       OR (ae.target_type = 'finding' AND ae.target_id IN (SELECT f.id FROM findings f JOIN inspections i ON i.id = f.inspection_id JOIN sites s ON s.id = i.site_id WHERE s.client_id = ?))
       OR (ae.target_type = 'corrective_action' AND ae.target_id IN (SELECT ca.id FROM corrective_actions ca JOIN findings f ON f.id = ca.finding_id JOIN inspections i ON i.id = f.inspection_id JOIN sites s ON s.id = i.site_id WHERE s.client_id = ?))
       OR (ae.target_type = 'report' AND ae.target_id IN (SELECT r.id FROM reports r WHERE r.client_id = ?)))`,
    values: [clientId, clientId, clientId, clientId, clientId, clientId, clientId]
  };
}

export async function listClientActivity(
  clientId: number,
  query: ClientRecordQuery = {}
): Promise<{ items: ProfileRow[]; total: number }> {
  const filter = clientActivityFilter(clientId);
  const where = [filter.sql];
  const values = [...filter.values];
  addSearch(where, values, query.q, ["ae.event_type", "ae.target_type", "u.email", "ae.metadata"]);
  return pageRows(activitySelectSql, activityFromSql, where.join(" AND "), values, query, "ORDER BY ae.occurred_at DESC");
}

export async function getClientProfile(id: number, access: ClientProfileCapabilities): Promise<ClientProfile | null> {
  const client = await getClientListItem(id);
  if (!client) return null;
  const [associatedSites, conversations, clientUsers] = await Promise.all([
    queryRows(
      `SELECT s.id AS siteId, s.site_code AS siteCode, s.name AS siteName, s.address, s.city, s.state,
              s.postal_code AS postalCode, s.country, s.time_zone AS timeZone,
              s.contact_name AS contactName, s.contact_email AS contactEmail,
              s.contact_phone AS contactPhone, s.notes, s.is_active AS isActive,
              (SELECT GROUP_CONCAT(DISTINCT e.full_name SEPARATOR ', ')
               FROM site_assignments sa JOIN employees e ON e.id = sa.employee_id
               WHERE sa.site_id = s.id AND sa.status = 'active') AS assignedAuditors,
              (SELECT COUNT(*) FROM site_visits sv WHERE sv.site_id = s.id) AS visitCount,
              (SELECT COUNT(*) FROM inspections i WHERE i.site_id = s.id) AS inspectionCount,
              (SELECT COUNT(*) FROM reports r WHERE r.site_id = s.id) AS reportCount
       FROM sites s WHERE s.client_id = ? ORDER BY s.name ASC`,
      [id]
    ),
    access.conversations ? queryRows(
      `SELECT c.id AS conversationId, c.subject, c.status, c.updated_at AS updatedAt, s.name AS siteName,
              (SELECT m.body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS latestMessage
       FROM conversations c LEFT JOIN sites s ON s.id = c.site_id
       WHERE c.client_id = ? ORDER BY c.updated_at DESC LIMIT 100`,
      [id]
    ) : Promise.resolve([]),
    access.clientUsers ? queryRows(
      `SELECT u.id AS userId, u.email, u.account_status AS accountStatus,
              (SELECT GROUP_CONCAT(r.role_key ORDER BY r.role_key SEPARATOR ', ')
               FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS roles
       FROM users u WHERE u.client_id = ? ORDER BY u.email ASC`,
      [id]
    ) : Promise.resolve([])
  ]);
  const [scheduledVisits, visitHistory, inspectionHistory, findings, correctiveActions, reports, activityHistory] = await Promise.all([
    access.visits ? listClientVisits(id, { page: 1, pageSize: 100 }, access.visitEmployeeId, "scheduled") : Promise.resolve({ items: [], total: 0 }),
    access.visits ? listClientVisits(id, { page: 1, pageSize: 100 }, access.visitEmployeeId) : Promise.resolve({ items: [], total: 0 }),
    access.inspections ? listClientInspections(id, { page: 1, pageSize: 100 }) : Promise.resolve({ items: [], total: 0 }),
    access.findings ? listClientFindings(id, { page: 1, pageSize: 100 }) : Promise.resolve({ items: [], total: 0 }),
    access.correctiveActions ? listClientCorrectiveActions(id, { page: 1, pageSize: 100 }) : Promise.resolve({ items: [], total: 0 }),
    access.reports ? listClientReports(id, { page: 1, pageSize: 100 }, access.reportOwnerUserId) : Promise.resolve({ items: [], total: 0 }),
    listClientActivity(id, { page: 1, pageSize: 100 })
  ]);
  return {
    client,
    businessInformation: {
      clientCode: client.clientCode,
      name: client.name,
      industry: client.industry ?? "—",
      website: client.website ?? "—",
      address: client.address ?? "—",
      notes: client.notes ?? "—",
      status: client.status
    },
    contactInformation: {
      contactPerson: client.contactPerson ?? "—",
      email: client.email ?? "—",
      phone: client.phone ?? "—"
    },
    associatedSites,
    scheduledVisits: scheduledVisits.items,
    visitHistory: visitHistory.items,
    inspectionHistory: inspectionHistory.items,
    findings: findings.items,
    correctiveActions: correctiveActions.items,
    reports: reports.items,
    conversations,
    clientUsers,
    activityHistory: activityHistory.items,
    auditSummary: await getClientAuditSummary(id),
    generatedAt: new Date().toISOString()
  };
}

export async function createWorkspaceClient(input: z.infer<typeof clientCreateSchema>, actorUserId: number) {
  const client = await createClient(input, actorUserId);
  return getClientListItem(client.id);
}

export async function updateWorkspaceClient(id: number, input: z.infer<typeof clientUpdateSchema>, actorUserId: number) {
  const client = await updateClient(id, input, actorUserId);
  return client ? getClientListItem(id) : null;
}

export async function setWorkspaceClientStatus(id: number, isActive: boolean, actorUserId: number) {
  const client = await setClientStatus(id, isActive, actorUserId);
  return client ? getClientListItem(id) : null;
}

export async function listWorkspaceSites(clientId: number, query: { q?: string; active?: boolean; page: number; pageSize: number }) {
  return listSites({ clientId, ...query });
}

export async function listAvailableWorkspaceSites(
  clientId: number,
  query: ClientRecordQuery = {}
): Promise<{ items: AvailableSite[]; total: number }> {
  const where = ["s.client_id <> ?"];
  const values: DbValue[] = [clientId];
  addSearch(where, values, query.q, [
    "s.name", "s.site_code", "COALESCE(c.name, '')", "COALESCE(s.address, '')", "COALESCE(s.city, '')",
    "COALESCE(s.state, '')", "COALESCE(s.postal_code, '')", "COALESCE(s.country, '')"
  ]);
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const fromSql = `FROM sites s LEFT JOIN clients c ON c.id = s.client_id`;
  const countResult = await queryRows(`SELECT COUNT(*) AS total ${fromSql} ${whereSql}`, values);
  const total = asNumber(countResult[0]?.total);
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));
  const rows = await queryRows(
    `SELECT s.id, s.site_code AS siteCode, s.name, s.client_id AS clientId,
            COALESCE(c.name, 'Client record unavailable') AS clientName,
            CONCAT_WS(', ', NULLIF(s.address, ''), NULLIF(s.city, ''), NULLIF(s.state, ''),
                     NULLIF(s.postal_code, ''), NULLIF(s.country, '')) AS location,
            s.is_active AS isActive
     ${fromSql} ${whereSql} ORDER BY s.name ASC, s.id ASC LIMIT ? OFFSET ?`,
    [...values, pageSize, (page - 1) * pageSize]
  );
  return {
    items: rows.map((row) => ({
      id: asNumber(row.id),
      siteCode: display(row.siteCode),
      name: display(row.name),
      clientId: asNumber(row.clientId),
      clientName: display(row.clientName),
      location: display(row.location),
      isActive: Boolean(row.isActive)
    })),
    total
  };
}

export async function attachWorkspaceSite(clientId: number, siteId: number, actorUserId: number): Promise<SiteRecord> {
  const client = await getClientById(clientId);
  if (!client) throw serviceError("ClientNotFound", "Client not found.");
  const site = await getSiteById(siteId);
  if (!site) throw serviceError("SiteNotFound", "Site not found.");
  if (site.clientId === clientId) throw serviceError("SiteAlreadyAssigned", "Site is already assigned to this client.");
  const duplicates = await queryRows(
    `SELECT id FROM sites WHERE client_id = ? AND (LOWER(name) = LOWER(?) OR LOWER(site_code) = LOWER(?)) LIMIT 1`,
    [clientId, site.name, site.siteCode]
  );
  if (duplicates.length) throw serviceError("DuplicateSite", "A site with this name or code already exists for this client.");
  await getPool().execute("UPDATE sites SET client_id = ?, updated_by_user_id = ? WHERE id = ?", [clientId, actorUserId, siteId]);
  await recordAuditEvent({
    actorUserId,
    eventType: "site.attached",
    targetType: "site",
    targetId: siteId,
    metadata: {
      siteId,
      siteCode: site.siteCode,
      siteName: site.name,
      fromClientId: site.clientId,
      toClientId: clientId
    }
  });
  const updated = await getSiteById(siteId);
  if (!updated) throw serviceError("SiteNotFound", "Site not found.");
  return updated;
}

export async function createWorkspaceSite(clientId: number, input: z.infer<typeof siteCreateSchema>, actorUserId: number) {
  if (!(await getClientById(clientId))) return null;
  const rows = await queryRows(
    "SELECT id FROM sites WHERE client_id = ? AND LOWER(name) = LOWER(?) LIMIT 1",
    [clientId, input.name]
  );
  if (rows.length) {
    throw serviceError("DuplicateSite", "A site with this name already exists for this client.");
  }
  return createSite({ ...input, clientId }, actorUserId);
}

export async function updateWorkspaceSite(clientId: number, siteId: number, input: z.infer<typeof siteUpdateSchema>, actorUserId: number) {
  const site = await getSiteById(siteId);
  if (!site || site.clientId !== clientId) return null;
  return updateSite(siteId, input, actorUserId);
}

export async function setWorkspaceSiteStatus(clientId: number, siteId: number, isActive: boolean, actorUserId: number) {
  const site = await getSiteById(siteId);
  if (!site || site.clientId !== clientId) return null;
  return setSiteStatus(siteId, isActive, actorUserId);
}

export async function exportClientsCsv(query: ClientWorkspaceQuery = {}): Promise<string> {
  const { items } = await listClientRows({ ...query, page: 1, pageSize: 100000 }, { unlimited: true });
  const cell = (value: unknown): string => {
    const text = value === null || value === undefined ? "" : String(value);
    return `"${text.replace(/"/g, '""')}"`;
  };
  const header = ["Client ID", "Client Name", "Contact Person", "Industry", "Email", "Phone", "Associated Sites", "Status"];
  const lines = [header.map(cell).join(",")];
  for (const item of items) {
    lines.push([
      item.clientCode,
      item.name,
      item.contactPerson ?? "",
      item.industry ?? "",
      item.email ?? "",
      item.phone ?? "",
      item.siteCount,
      item.status
    ].map(cell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
