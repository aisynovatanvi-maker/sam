import { z } from "zod";
import { getPool } from "../../db/pool.js";
import { recordAuditEvent } from "../../audit/audit.js";
import { hasApprovedLeave } from "../leave/leave.service.js";


export const assignmentCreateSchema = z.object({
  employeeId: z.number().int().positive(),
  siteId: z.number().int().positive(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
}).refine((v) => !v.effectiveFrom || !v.effectiveTo || v.effectiveFrom <= v.effectiveTo, { message: "effectiveFrom must be on or before effectiveTo." });

export const assignmentUpdateSchema = z.object({
  status: z.enum(["active", "inactive"]).optional(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
});

export interface AssignmentRecord {
  id: number;
  employeeId: number;
  siteId: number;
  status: "active" | "inactive";
  effectiveFrom: string | null;
  effectiveTo: string | null;
  createdAt: string;
  updatedAt: string;
}

function mapAssignment(row: Record<string, unknown>): AssignmentRecord {
  return {
    id: row.id as number,
    employeeId: row.employee_id as number,
    siteId: row.site_id as number,
    status: row.status as "active" | "inactive",
    effectiveFrom: row.effective_from ? String(row.effective_from) : null,
    effectiveTo: row.effective_to ? String(row.effective_to) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

type DbValue = string | number | boolean | Date | Buffer | null;

export async function createAssignment(input: z.infer<typeof assignmentCreateSchema>, actorUserId: number): Promise<AssignmentRecord> {
  const pool = getPool();
  // Validate employee active
  const [empRows] = await pool.execute("SELECT id, employment_status FROM employees WHERE id = ? LIMIT 1", [input.employeeId]);
  const emp = (empRows as Array<{ id: number; employment_status: string }>)[0];
  if (!emp || emp.employment_status !== "active") throw new Error("INVALID_EMPLOYEE");

  const [siteRows] = await pool.execute("SELECT id, is_active FROM sites WHERE id = ? LIMIT 1", [input.siteId]);
  const site = (siteRows as Array<{ id: number; is_active: number }>)[0];
  if (!site || !site.is_active) throw new Error("INVALID_SITE");

  // Duplicate active assignment check
  const [dupRows] = await pool.execute(
    "SELECT id FROM site_assignments WHERE employee_id = ? AND site_id = ? AND status = 'active' LIMIT 1",
    [input.employeeId, input.siteId]
  );
  if ((dupRows as Array<{ id: number }>).length > 0) throw new Error("DUPLICATE_ASSIGNMENT");

  if (input.effectiveFrom && input.effectiveTo && await hasApprovedLeave(input.employeeId, input.effectiveFrom, input.effectiveTo)) {
    throw new Error("LEAVE_CONFLICT");
  }

  const [result] = await pool.execute(

    `INSERT INTO site_assignments (employee_id, site_id, status, effective_from, effective_to, created_by_user_id, updated_by_user_id)
     VALUES (?, ?, 'active', ?, ?, ?, ?)`,
    [input.employeeId, input.siteId, input.effectiveFrom ?? null, input.effectiveTo ?? null, actorUserId, actorUserId]
  );
  const id = (result as { insertId: number }).insertId;
  await recordAuditEvent({ actorUserId, eventType: "assignment.created", targetType: "site_assignment", targetId: id, metadata: { employeeId: input.employeeId, siteId: input.siteId } });
  const assignment = await getAssignmentById(id);
  if (!assignment) throw new Error("Failed to load assignment.");
  return assignment;
}

export async function getAssignmentById(id: number): Promise<AssignmentRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT * FROM site_assignments WHERE id = ? LIMIT 1", [id]);
  const row = (rows as Record<string, unknown>[])[0];
  return row ? mapAssignment(row) : null;
}

export async function listAssignments(params: { employeeId?: number; siteId?: number; status?: string; page: number; pageSize: number }): Promise<{ items: AssignmentRecord[]; total: number }> {
  const pool = getPool();
  const where: string[] = [];
  const values: DbValue[] = [];
  if (params.employeeId) { where.push("employee_id = ?"); values.push(params.employeeId); }
  if (params.siteId) { where.push("site_id = ?"); values.push(params.siteId); }
  if (params.status) { where.push("status = ?"); values.push(params.status); }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [countRows] = await pool.execute(`SELECT COUNT(*) AS total FROM site_assignments ${whereSql}`, values);
  const countRow = (countRows as Array<{ total: number }>)[0];
  const total = countRow?.total ?? 0;
  const offset = (params.page - 1) * params.pageSize;
  const [rows] = await pool.execute(`SELECT * FROM site_assignments ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...values, params.pageSize, offset]);
  return { items: (rows as Record<string, unknown>[]).map(mapAssignment), total };
}

export async function updateAssignment(id: number, input: z.infer<typeof assignmentUpdateSchema>, actorUserId: number): Promise<AssignmentRecord | null> {
  const existing = await getAssignmentById(id);
  if (!existing) return null;
  const finalStatus = input.status ?? existing.status;
  const effectiveFrom = input.effectiveFrom ?? existing.effectiveFrom;
  const effectiveTo = input.effectiveTo ?? existing.effectiveTo;
  if (finalStatus === "active" && effectiveFrom && effectiveTo && (
    input.effectiveFrom !== undefined || input.effectiveTo !== undefined || input.status === "active"
  )) {
    if (await hasApprovedLeave(existing.employeeId, effectiveFrom, effectiveTo)) throw new Error("LEAVE_CONFLICT");
  }
  const fields: string[] = [];

  const values: DbValue[] = [];
  if (input.status !== undefined) { fields.push("status = ?"); values.push(input.status); }
  if (input.effectiveFrom !== undefined) { fields.push("effective_from = ?"); values.push(input.effectiveFrom); }
  if (input.effectiveTo !== undefined) { fields.push("effective_to = ?"); values.push(input.effectiveTo); }
  fields.push("updated_by_user_id = ?");
  values.push(actorUserId);
  if (fields.length === 1) return existing;
  const pool = getPool();
  await pool.execute(`UPDATE site_assignments SET ${fields.join(", ")} WHERE id = ?`, [...values, id]);
  await recordAuditEvent({ actorUserId, eventType: "assignment.updated", targetType: "site_assignment", targetId: id, metadata: { status: input.status ?? existing.status } });
  return getAssignmentById(id);
}

export async function deactivateAssignment(id: number, actorUserId: number): Promise<AssignmentRecord | null> {
  return updateAssignment(id, { status: "inactive" }, actorUserId);
}
