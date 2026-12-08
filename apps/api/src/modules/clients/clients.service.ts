import { z } from "zod";
import { getPool } from "../../db/pool.js";
import { recordAuditEvent } from "../../audit/audit.js";

export const clientCreateSchema = z.object({
  clientCode: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(200),
  contactPerson: z.string().trim().max(150).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  industry: z.string().trim().max(120).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  website: z.string().trim().max(255).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  email: z.string().trim().email().max(254).optional().or(z.literal("")).transform((v) => (v ? v.toLowerCase() : null)),
  phone: z.string().trim().max(30).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  address: z.string().trim().max(2000).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  notes: z.string().trim().max(2000).optional().or(z.literal("")).transform((v) => (v ? v : null))
});

export const clientUpdateSchema = clientCreateSchema.partial().extend({
  isActive: z.boolean().optional()
});

export interface ClientRecord {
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
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

function mapClient(row: Record<string, unknown>): ClientRecord {
  return {
    id: row.id as number,
    clientCode: row.client_code as string,
    name: row.name as string,
    contactPerson: row.contact_person as string | null,
    industry: row.industry as string | null,
    website: row.website as string | null,
    email: row.email as string | null,
    phone: row.phone as string | null,
    address: row.address as string | null,
    notes: row.notes as string | null,
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

type DbValue = string | number | boolean | Date | Buffer | null;

export async function createClient(input: z.infer<typeof clientCreateSchema>, actorUserId: number): Promise<ClientRecord> {
  const pool = getPool();
  const [result] = await pool.execute(
    `INSERT INTO clients (client_code, name, contact_person, industry, website, email, phone, address, notes, created_by_user_id, updated_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [input.clientCode, input.name, input.contactPerson, input.industry, input.website, input.email, input.phone, input.address, input.notes, actorUserId, actorUserId]
  );
  const id = (result as { insertId: number }).insertId;
  await recordAuditEvent({ actorUserId, eventType: "client.created", targetType: "client", targetId: id, metadata: { clientCode: input.clientCode } });
  const client = await getClientById(id);
  if (!client) throw new Error("Failed to load created client.");
  return client;
}

export async function getClientById(id: number): Promise<ClientRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT id, client_code AS client_code, name, contact_person, industry, website, email, phone,
            address, notes, is_active, created_at, updated_at
     FROM clients WHERE id = ? LIMIT 1`,
    [id]
  );
  const row = (rows as Record<string, unknown>[])[0];
  return row ? mapClient(row) : null;
}

export async function listClients(params: { q?: string; active?: boolean; page: number; pageSize: number }): Promise<{ items: ClientRecord[]; total: number }> {
  const pool = getPool();
  const where: string[] = [];
  const values: DbValue[] = [];
  if (params.q) {
    where.push("(client_code LIKE ? OR name LIKE ? OR contact_person LIKE ? OR industry LIKE ? OR email LIKE ? OR phone LIKE ?)");
    const like = `%${params.q}%`;
    values.push(like, like, like, like, like, like);
  }
  if (params.active !== undefined) {
    where.push("is_active = ?");
    values.push(params.active ? 1 : 0);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [countRows] = await pool.execute(`SELECT COUNT(*) AS total FROM clients ${whereSql}`, values);
  const countRow = (countRows as Array<{ total: number }>)[0];
  const total = countRow?.total ?? 0;
  const offset = (params.page - 1) * params.pageSize;
  const [rows] = await pool.execute(
    `SELECT id, client_code, name, contact_person, industry, website, email, phone,
            address, notes, is_active, created_at, updated_at
     FROM clients ${whereSql} ORDER BY name ASC LIMIT ? OFFSET ?`,
    [...values, params.pageSize, offset]
  );
  return { items: (rows as Record<string, unknown>[]).map(mapClient), total };
}

export async function updateClient(id: number, input: z.infer<typeof clientUpdateSchema>, actorUserId: number): Promise<ClientRecord | null> {
  const existing = await getClientById(id);
  if (!existing) return null;
  const fields: string[] = [];
  const values: DbValue[] = [];
  if (input.clientCode !== undefined) { fields.push("client_code = ?"); values.push(input.clientCode); }
  if (input.name !== undefined) { fields.push("name = ?"); values.push(input.name); }
  if (input.contactPerson !== undefined) { fields.push("contact_person = ?"); values.push(input.contactPerson); }
  if (input.industry !== undefined) { fields.push("industry = ?"); values.push(input.industry); }
  if (input.website !== undefined) { fields.push("website = ?"); values.push(input.website); }
  if (input.email !== undefined) { fields.push("email = ?"); values.push(input.email); }
  if (input.phone !== undefined) { fields.push("phone = ?"); values.push(input.phone); }
  if (input.address !== undefined) { fields.push("address = ?"); values.push(input.address); }
  if (input.notes !== undefined) { fields.push("notes = ?"); values.push(input.notes); }
  if (input.isActive !== undefined) { fields.push("is_active = ?"); values.push(input.isActive ? 1 : 0); }
  fields.push("updated_by_user_id = ?");
  values.push(actorUserId);
  if (fields.length === 1) return existing;
  const pool = getPool();
  await pool.execute(`UPDATE clients SET ${fields.join(", ")} WHERE id = ?`, [...values, id]);
  await recordAuditEvent({ actorUserId, eventType: "client.updated", targetType: "client", targetId: id, metadata: { clientCode: existing.clientCode } });
  return getClientById(id);
}

export async function setClientStatus(id: number, isActive: boolean, actorUserId: number): Promise<ClientRecord | null> {
  const existing = await getClientById(id);
  if (!existing) return null;
  const pool = getPool();
  await pool.execute("UPDATE clients SET is_active = ?, updated_by_user_id = ? WHERE id = ?", [isActive ? 1 : 0, actorUserId, id]);
  await recordAuditEvent({ actorUserId, eventType: isActive ? "client.activated" : "client.deactivated", targetType: "client", targetId: id, metadata: { clientCode: existing.clientCode } });
  return getClientById(id);
}
