import { z } from "zod";
import { getPool } from "../../db/pool.js";
import { recordAuditEvent } from "../../audit/audit.js";

const optionalText = z.string().trim().max(2000).optional().or(z.literal("")).transform((v) => (v ? v : null));

const latitudeSchema = z.union([
  z.number().finite().min(-90).max(90),
  z.literal("").transform(() => null),
  z.null()
]).optional();

const longitudeSchema = z.union([
  z.number().finite().min(-180).max(180),
  z.literal("").transform(() => null),
  z.null()
]).optional();

const radiusSchema = z.union([
  z.number().int().min(0).max(50000),
  z.literal("").transform(() => null),
  z.null()
]).optional();

const siteBaseSchema = z.object({
  siteCode: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(200),
  clientId: z.number().int().positive(),
  address: optionalText,
  city: z.string().trim().max(100).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  state: z.string().trim().max(100).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  postalCode: z.string().trim().max(20).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  country: z.string().trim().max(100).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  timeZone: z.string().trim().max(64).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  contactName: z.string().trim().max(150).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  contactEmail: z.string().trim().email().max(254).optional().or(z.literal("")).transform((v) => (v ? v.toLowerCase() : null)),
  contactPhone: z.string().trim().max(30).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  notes: optionalText,
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  geofenceRadiusMeters: radiusSchema
});

export const siteCreateSchema = siteBaseSchema.refine(
  (value) => (value.latitude == null) === (value.longitude == null),
  { message: "Latitude and longitude must be provided together.", path: ["latitude"] }
);

export const siteUpdateSchema = siteBaseSchema.omit({ clientId: true }).partial().extend({
  isActive: z.boolean().optional()
}).refine(
  (value) => (value.latitude == null) === (value.longitude == null),
  { message: "Latitude and longitude must be provided together.", path: ["latitude"] }
);

export interface SiteRecord {
  id: number;
  siteCode: string;
  name: string;
  clientId: number;
  clientName: string;
  clientCode: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string | null;
  timeZone: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  notes: string | null;
  latitude: number | null;
  longitude: number | null;
  geofenceRadiusMeters: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SiteSummary {
  totalSites: number;
  activeSites: number;
  inactiveSites: number;
  clientsWithSites: number;
}

export interface SiteListParams {
  clientId?: number;
  q?: string;
  siteName?: string;
  siteRef?: string;
  location?: string;
  clientName?: string;
  active?: boolean;
  geofenced?: boolean;
  scopeClientId?: number;
  page: number;
  pageSize: number;
}

export interface SiteListResult {
  items: SiteRecord[];
  total: number;
  summary: SiteSummary;
  page: number;
  pageSize: number;
}

export interface SiteClientOption {
  id: number;
  name: string;
  clientCode: string | null;
  siteCount: number;
}

const siteSelectSql = `
  SELECT s.id, s.site_code, s.name, s.client_id,
         COALESCE(c.name, 'Client record unavailable') AS client_name,
         c.client_code,
         s.address, s.city, s.state, s.postal_code, s.country, s.time_zone,
         s.contact_name, s.contact_email, s.contact_phone, s.notes,
         s.latitude, s.longitude, s.geofence_radius_meters,
         s.is_active, s.created_at, s.updated_at
  FROM sites s
  LEFT JOIN clients c ON c.id = s.client_id`;

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function mapSite(row: Record<string, unknown>): SiteRecord {
  return {
    id: Number(row.id),
    siteCode: String(row.site_code ?? ""),
    name: String(row.name ?? ""),
    clientId: Number(row.client_id),
    clientName: String(row.client_name ?? "Client record unavailable"),
    clientCode: row.client_code === null || row.client_code === undefined ? null : String(row.client_code),
    address: row.address === null || row.address === undefined ? null : String(row.address),
    city: row.city === null || row.city === undefined ? null : String(row.city),
    state: row.state === null || row.state === undefined ? null : String(row.state),
    postalCode: row.postal_code === null || row.postal_code === undefined ? null : String(row.postal_code),
    country: row.country === null || row.country === undefined ? null : String(row.country),
    timeZone: row.time_zone === null || row.time_zone === undefined ? null : String(row.time_zone),
    contactName: row.contact_name === null || row.contact_name === undefined ? null : String(row.contact_name),
    contactEmail: row.contact_email === null || row.contact_email === undefined ? null : String(row.contact_email),
    contactPhone: row.contact_phone === null || row.contact_phone === undefined ? null : String(row.contact_phone),
    notes: row.notes === null || row.notes === undefined ? null : String(row.notes),
    latitude: nullableNumber(row.latitude),
    longitude: nullableNumber(row.longitude),
    geofenceRadiusMeters: Number(row.geofence_radius_meters ?? 100),
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

type DbValue = string | number | boolean | Date | Buffer | null;

function siteWhere(params: SiteListParams): { sql: string; values: DbValue[] } {
  const where: string[] = [];
  const values: DbValue[] = [];
  const effectiveClientId = params.scopeClientId ?? params.clientId;
  if (effectiveClientId) {
    where.push("s.client_id = ?");
    values.push(effectiveClientId);
  }
  const q = params.q?.trim();
  if (q) {
    const like = `%${q}%`;
    where.push(`(s.name LIKE ? OR s.site_code LIKE ? OR CAST(s.id AS CHAR) LIKE ?
      OR COALESCE(s.address, '') LIKE ? OR COALESCE(s.city, '') LIKE ? OR COALESCE(s.state, '') LIKE ?
      OR COALESCE(s.postal_code, '') LIKE ? OR COALESCE(s.country, '') LIKE ? OR COALESCE(c.name, '') LIKE ?)`);
    values.push(like, like, like, like, like, like, like, like, like);
  }
  if (params.siteName?.trim()) { where.push("s.name LIKE ?"); values.push(`%${params.siteName.trim()}%`); }
  if (params.siteRef?.trim()) {
    const ref = params.siteRef.trim();
    if (/^\d+$/.test(ref)) {
      where.push("(s.id = ? OR s.site_code LIKE ?)");
      values.push(Number(ref), `%${ref}%`);
    } else {
      where.push("s.site_code LIKE ?");
      values.push(`%${ref}%`);
    }
  }
  if (params.location?.trim()) {
    const like = `%${params.location.trim()}%`;
    where.push(`(COALESCE(s.address, '') LIKE ? OR COALESCE(s.city, '') LIKE ? OR COALESCE(s.state, '') LIKE ?
      OR COALESCE(s.postal_code, '') LIKE ? OR COALESCE(s.country, '') LIKE ?)`);
    values.push(like, like, like, like, like);
  }
  if (params.clientName?.trim()) { where.push("COALESCE(c.name, '') LIKE ?"); values.push(`%${params.clientName.trim()}%`); }
  if (params.active !== undefined) { where.push("s.is_active = ?"); values.push(params.active ? 1 : 0); }
  if (params.geofenced !== undefined) {
    where.push(params.geofenced
      ? "(s.latitude IS NOT NULL AND s.longitude IS NOT NULL)"
      : "(s.latitude IS NULL OR s.longitude IS NULL)");
  }
  return { sql: where.length ? `WHERE ${where.join(" AND ")}` : "", values };
}

export async function createSite(input: z.infer<typeof siteCreateSchema>, actorUserId: number): Promise<SiteRecord> {
  const pool = getPool();
  const [result] = await pool.execute(
    `INSERT INTO sites (site_code, name, client_id, address, city, state, postal_code, country, time_zone,
       contact_name, contact_email, contact_phone, notes, latitude, longitude, geofence_radius_meters,
       created_by_user_id, updated_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.siteCode, input.name, input.clientId, input.address, input.city, input.state, input.postalCode,
      input.country, input.timeZone, input.contactName, input.contactEmail, input.contactPhone, input.notes,
      input.latitude ?? null, input.longitude ?? null, input.geofenceRadiusMeters ?? 100, actorUserId, actorUserId
    ]
  );
  const id = Number((result as { insertId: number }).insertId);
  await recordAuditEvent({
    actorUserId,
    eventType: "site.created",
    targetType: "site",
    targetId: id,
    metadata: { siteCode: input.siteCode, clientId: input.clientId }
  });
  const site = await getSiteById(id);
  if (!site) throw new Error("Failed to load created site.");
  return site;
}

export async function getSiteById(id: number): Promise<SiteRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute(`${siteSelectSql} WHERE s.id = ? LIMIT 1`, [id]);
  const row = (rows as Record<string, unknown>[])[0];
  return row ? mapSite(row) : null;
}

export async function getSiteSummary(scopeClientId?: number): Promise<SiteSummary> {
  const pool = getPool();
  const values: DbValue[] = [];
  const where = scopeClientId ? "WHERE s.client_id = ?" : "";
  if (scopeClientId) values.push(scopeClientId);
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS totalSites,
            SUM(CASE WHEN s.is_active = 1 THEN 1 ELSE 0 END) AS activeSites,
            SUM(CASE WHEN s.is_active = 0 THEN 1 ELSE 0 END) AS inactiveSites,
            COUNT(DISTINCT s.client_id) AS clientsWithSites
     FROM sites s ${where}`,
    values
  );
  const row = (rows as Record<string, unknown>[])[0] ?? {};
  return {
    totalSites: Number(row.totalSites ?? 0),
    activeSites: Number(row.activeSites ?? 0),
    inactiveSites: Number(row.inactiveSites ?? 0),
    clientsWithSites: Number(row.clientsWithSites ?? 0)
  };
}

export async function listSiteClients(scopeClientId?: number): Promise<SiteClientOption[]> {
  const pool = getPool();
  const values: DbValue[] = [];
  const where = scopeClientId ? "WHERE s.client_id = ?" : "";
  if (scopeClientId) values.push(scopeClientId);
  const [rows] = await pool.execute(
    `SELECT c.id, c.name, c.client_code, COUNT(s.id) AS siteCount
     FROM clients c JOIN sites s ON s.client_id = c.id ${where}
     GROUP BY c.id, c.name, c.client_code
     ORDER BY c.name ASC`,
    values
  );
  return (rows as Record<string, unknown>[]).map((row) => ({
    id: Number(row.id),
    name: String(row.name ?? "Client record unavailable"),
    clientCode: row.client_code === null || row.client_code === undefined ? null : String(row.client_code),
    siteCount: Number(row.siteCount ?? 0)
  }));
}

export async function listSites(params: SiteListParams): Promise<SiteListResult> {
  const pool = getPool();
  const where = siteWhere(params);
  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total FROM sites s LEFT JOIN clients c ON c.id = s.client_id ${where.sql}`,
    where.values
  );
  const total = Number((countRows as Array<{ total: number }>)[0]?.total ?? 0);
  const page = Math.max(1, params.page);
  const pageSize = Math.max(1, params.pageSize);
  const [rows] = await pool.execute(
    `${siteSelectSql} ${where.sql} ORDER BY s.name ASC, s.id ASC LIMIT ? OFFSET ?`,
    [...where.values, pageSize, (page - 1) * pageSize]
  );
  return {
    items: (rows as Record<string, unknown>[]).map(mapSite),
    total,
    summary: await getSiteSummary(params.scopeClientId),
    page,
    pageSize
  };
}

export async function updateSite(id: number, input: z.infer<typeof siteUpdateSchema>, actorUserId: number): Promise<SiteRecord | null> {
  const existing = await getSiteById(id);
  if (!existing) return null;
  const fields: string[] = [];
  const values: DbValue[] = [];
  const set = (column: string, value: DbValue) => { fields.push(`${column} = ?`); values.push(value); };
  if (input.siteCode !== undefined) set("site_code", input.siteCode);
  if (input.name !== undefined) set("name", input.name);
  if (input.address !== undefined) set("address", input.address);
  if (input.city !== undefined) set("city", input.city);
  if (input.state !== undefined) set("state", input.state);
  if (input.postalCode !== undefined) set("postal_code", input.postalCode);
  if (input.country !== undefined) set("country", input.country);
  if (input.timeZone !== undefined) set("time_zone", input.timeZone);
  if (input.contactName !== undefined) set("contact_name", input.contactName);
  if (input.contactEmail !== undefined) set("contact_email", input.contactEmail);
  if (input.contactPhone !== undefined) set("contact_phone", input.contactPhone);
  if (input.notes !== undefined) set("notes", input.notes);
  if (input.latitude !== undefined) set("latitude", input.latitude);
  if (input.longitude !== undefined) set("longitude", input.longitude);
  if (input.geofenceRadiusMeters !== undefined) set("geofence_radius_meters", input.geofenceRadiusMeters ?? 100);
  if (input.isActive !== undefined) set("is_active", input.isActive ? 1 : 0);
  set("updated_by_user_id", actorUserId);
  if (fields.length === 1) return existing;
  const pool = getPool();
  await pool.execute(`UPDATE sites SET ${fields.join(", ")} WHERE id = ?`, [...values, id]);
  await recordAuditEvent({
    actorUserId,
    eventType: "site.updated",
    targetType: "site",
    targetId: id,
    metadata: { siteCode: existing.siteCode }
  });
  return getSiteById(id);
}

export async function setSiteStatus(id: number, isActive: boolean, actorUserId: number): Promise<SiteRecord | null> {
  const existing = await getSiteById(id);
  if (!existing) return null;
  const pool = getPool();
  await pool.execute("UPDATE sites SET is_active = ?, updated_by_user_id = ? WHERE id = ?", [isActive ? 1 : 0, actorUserId, id]);
  await recordAuditEvent({
    actorUserId,
    eventType: isActive ? "site.activated" : "site.deactivated",
    targetType: "site",
    targetId: id,
    metadata: { siteCode: existing.siteCode }
  });
  return getSiteById(id);
}
