import { z } from "zod";
import { getPool } from "../../db/pool.js";
import { recordAuditEvent } from "../../audit/audit.js";
import { createNotification } from "../notifications/notifications.service.js";
import { hasApprovedLeave } from "../leave/leave.service.js";


export const visitCreateSchema = z.object({
  siteId: z.number().int().positive(),
  clientId: z.number().int().positive().optional(),
  employeeId: z.number().int().positive(),
  assignmentId: z.preprocess((value) => (value === "" || value === null ? undefined : value), z.number().int().positive().optional()),
  plannedStart: z.string().min(1),
  plannedEnd: z.string().min(1),
  purpose: z.string().trim().max(200).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  notes: z.string().trim().max(2000).optional().or(z.literal("")).transform((v) => (v ? v : null))
}).refine((v) => new Date(v.plannedEnd).getTime() > new Date(v.plannedStart).getTime(), { message: "plannedEnd must be after plannedStart." });

export const visitUpdateSchema = z.object({
  siteId: z.number().int().positive().optional(),
  plannedStart: z.string().min(1).optional(),

  plannedEnd: z.string().min(1).optional(),
  status: z.enum(["scheduled", "in_progress", "completed", "cancelled", "no_show"]).optional(),
  purpose: z.string().trim().max(200).optional().transform((v) => (v === undefined ? undefined : (v === "" ? null : v))),
  notes: z.string().trim().max(2000).optional().transform((v) => (v === undefined ? undefined : (v === "" ? null : v))),
  employeeId: z.number().int().positive().optional(),
  assignmentId: z.preprocess((value) => (value === "" || value === null ? undefined : value), z.number().int().positive().optional().nullable())
}).refine((v) => {
  if (v.plannedStart && v.plannedEnd) return new Date(v.plannedEnd).getTime() > new Date(v.plannedStart).getTime();
  return true;
}, { message: "plannedEnd must be after plannedStart." });

export interface VisitRecord {
  id: number;
  siteId: number;
  siteName: string | null;
  siteCode: string | null;
  clientId: number | null;
  clientName: string | null;
  employeeId: number;
  employeeName: string | null;
  employeeCode: string | null;
  assignmentId: number | null;
  plannedStart: string;
  plannedEnd: string;
  actualStart: string | null;
  actualEnd: string | null;
  status: "scheduled" | "in_progress" | "completed" | "cancelled" | "no_show";
  purpose: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

const VALID_TRANSITIONS: Record<string, string[]> = {
  scheduled: ["in_progress", "completed", "cancelled", "no_show"],
  in_progress: ["completed", "cancelled", "no_show"],
  completed: [],
  cancelled: [],
  no_show: []
};

const visitSelectSql = `
  SELECT sv.id, sv.site_id, sv.employee_id, sv.assignment_id, sv.planned_start, sv.planned_end,
         sv.actual_start, sv.actual_end, sv.status, sv.purpose, sv.notes, sv.created_at, sv.updated_at,
         s.name AS site_name, s.site_code, s.client_id, COALESCE(c.name, 'Client record unavailable') AS client_name,
         e.full_name AS employee_name, e.employee_code
  FROM site_visits sv
  JOIN sites s ON s.id = sv.site_id
  LEFT JOIN clients c ON c.id = s.client_id
  JOIN employees e ON e.id = sv.employee_id`;

function mapVisit(row: Record<string, unknown>): VisitRecord {
  return {
    id: row.id as number,
    siteId: row.site_id as number,
    siteName: row.site_name === null || row.site_name === undefined ? null : String(row.site_name),
    siteCode: row.site_code === null || row.site_code === undefined ? null : String(row.site_code),
    clientId: row.client_id === null || row.client_id === undefined ? null : Number(row.client_id),
    clientName: row.client_name === null || row.client_name === undefined ? null : String(row.client_name),
    employeeId: row.employee_id as number,
    employeeName: row.employee_name === null || row.employee_name === undefined ? null : String(row.employee_name),
    employeeCode: row.employee_code === null || row.employee_code === undefined ? null : String(row.employee_code),
    assignmentId: row.assignment_id as number | null,
    plannedStart: String(row.planned_start),
    plannedEnd: String(row.planned_end),
    actualStart: row.actual_start ? String(row.actual_start) : null,
    actualEnd: row.actual_end ? String(row.actual_end) : null,
    status: row.status as VisitRecord["status"],
    purpose: row.purpose as string | null,
    notes: row.notes as string | null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

type DbValue = string | number | boolean | Date | Buffer | null;

export async function createVisit(input: z.infer<typeof visitCreateSchema>, actorUserId: number): Promise<VisitRecord> {
  const pool = getPool();

  // Validate site
  const [siteRows] = await pool.execute("SELECT id, is_active, client_id FROM sites WHERE id = ? LIMIT 1", [input.siteId]);
  const site = (siteRows as Array<{ id: number; is_active: number; client_id: number }>)[0];
  if (!site || !site.is_active) throw new Error("INVALID_SITE");
  if (input.clientId && site.client_id !== input.clientId) throw new Error("INVALID_SITE");

  // Validate employee
  const [empRows] = await pool.execute(
    `SELECT e.id, e.employment_status, e.auditor_eligible, u.account_status,
            EXISTS (
              SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
              WHERE ur.user_id = e.user_id AND r.role_key = 'auditor' AND r.is_active = 1
            ) AS has_auditor_role
     FROM employees e
     LEFT JOIN users u ON u.id = e.user_id
     WHERE e.id = ? LIMIT 1`,
    [input.employeeId]
  );
  const emp = (empRows as Array<{ id: number; employment_status: string; auditor_eligible: number; account_status: string | null; has_auditor_role: number }>)[0];
  if (!emp || emp.employment_status !== "active") throw new Error("INVALID_EMPLOYEE");
  if (emp.account_status === "pending_activation") throw new Error("AUDITOR_PENDING_ACTIVATION");
  if (emp.account_status && emp.account_status !== "active") throw new Error("INVALID_EMPLOYEE");
  if (!emp.auditor_eligible && !emp.has_auditor_role) throw new Error("INVALID_EMPLOYEE");

  // Validate assignment if provided
  if (input.assignmentId) {
    const [assignRows] = await pool.execute("SELECT id, status, employee_id, site_id, effective_from, effective_to FROM site_assignments WHERE id = ? LIMIT 1", [input.assignmentId]);
    const assignment = (assignRows as Array<{ id: number; status: string; employee_id: number; site_id: number; effective_from: string | null; effective_to: string | null }>)[0];
    if (!assignment || assignment.status !== "active") throw new Error("INVALID_ASSIGNMENT");
    if (assignment.employee_id !== input.employeeId || assignment.site_id !== input.siteId) throw new Error("INVALID_ASSIGNMENT");
    if (assignment.effective_from && input.plannedStart.slice(0, 10) < assignment.effective_from) throw new Error("INVALID_ASSIGNMENT");
    if (assignment.effective_to && input.plannedStart.slice(0, 10) > assignment.effective_to) throw new Error("INVALID_ASSIGNMENT");
  } else {
    // Require an active assignment
    const [assignRows] = await pool.execute("SELECT id FROM site_assignments WHERE employee_id = ? AND site_id = ? AND status = 'active' LIMIT 1", [input.employeeId, input.siteId]);
    if ((assignRows as Array<{ id: number }>).length === 0) throw new Error("NO_ACTIVE_ASSIGNMENT");
  }

  // Leave check
  const startDate = input.plannedStart.slice(0, 10);
  const endDate = input.plannedEnd.slice(0, 10);
  if (await hasApprovedLeave(input.employeeId, startDate, endDate)) {

    throw new Error("LEAVE_CONFLICT");
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // Overlap check with lock
    const [existingRows] = await connection.execute(
      `SELECT planned_start, planned_end FROM site_visits
       WHERE employee_id = ? AND status IN ('scheduled','in_progress')
       FOR UPDATE`,
      [input.employeeId]
    );
    const newStart = new Date(input.plannedStart).getTime();
    const newEnd = new Date(input.plannedEnd).getTime();
    for (const row of existingRows as Array<{ planned_start: Date; planned_end: Date }>) {
      const existingStart = new Date(row.planned_start).getTime();
      const existingEnd = new Date(row.planned_end).getTime();
      if (newStart < existingEnd && newEnd > existingStart) {
        throw new Error("OVERLAPPING_VISIT");
      }
    }

    const assignmentId = input.assignmentId ?? null;
    const [result] = await connection.execute(
      `INSERT INTO site_visits (site_id, employee_id, assignment_id, planned_start, planned_end, purpose, notes, status, created_by_user_id, updated_by_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`,
      [input.siteId, input.employeeId, assignmentId, new Date(input.plannedStart), new Date(input.plannedEnd), input.purpose, input.notes, actorUserId, actorUserId]
    );
    const id = (result as { insertId: number }).insertId;
    await connection.execute(
      `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata)
       VALUES (?, 'visit.scheduled', 'site_visit', ?, ?)`,
      [actorUserId, id, JSON.stringify({ siteId: input.siteId, employeeId: input.employeeId, plannedStart: input.plannedStart, plannedEnd: input.plannedEnd })]
    );
    await connection.commit();

    // Notify assigned auditor within the application.
    try {
      const [empRows] = await pool.execute("SELECT user_id FROM employees WHERE id = ? LIMIT 1", [input.employeeId]);
      const userId = (empRows as Array<{ user_id: number | null }>)[0]?.user_id;
      if (userId) {
        await createNotification({
          userId,
          title: "New site visit scheduled",
          message: `A site visit has been scheduled for ${input.plannedStart}.`,
          notificationType: "info",
          relatedType: "site_visit",
          relatedId: id
        });
      }
    } catch {
      // Notification failure must not roll back scheduling.
    }

    const visit = await getVisitById(id);
    if (!visit) throw new Error("Failed to load created visit.");
    return visit;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function getVisitById(id: number): Promise<VisitRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute(`${visitSelectSql} WHERE sv.id = ? LIMIT 1`, [id]);
  const row = (rows as Record<string, unknown>[])[0];
  return row ? mapVisit(row) : null;
}

export async function listVisits(params: { siteId?: number; employeeId?: number; status?: string; from?: string; to?: string; page: number; pageSize: number }): Promise<{ items: VisitRecord[]; total: number }> {
  const pool = getPool();
  const where: string[] = [];
  const values: DbValue[] = [];
  if (params.siteId) { where.push("site_id = ?"); values.push(params.siteId); }
  if (params.employeeId) { where.push("employee_id = ?"); values.push(params.employeeId); }
  if (params.status) { where.push("status = ?"); values.push(params.status); }
  if (params.from) { where.push("planned_start >= ?"); values.push(params.from); }
  if (params.to) {
    const end = /^\d{4}-\d{2}-\d{2}$/.test(params.to) ? `${params.to}T23:59:59.999Z` : params.to;
    where.push("planned_end <= ?");
    values.push(end);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [countRows] = await pool.execute(`SELECT COUNT(*) AS total FROM site_visits ${whereSql}`, values);
  const countRow = (countRows as Array<{ total: number }>)[0];
  const total = countRow?.total ?? 0;
  const offset = (params.page - 1) * params.pageSize;
  const [rows] = await pool.execute(`${visitSelectSql} ${whereSql} ORDER BY sv.planned_start ASC, sv.id ASC LIMIT ? OFFSET ?`, [...values, params.pageSize, offset]);
  return { items: (rows as Record<string, unknown>[]).map(mapVisit), total };
}

export async function updateVisit(id: number, input: z.infer<typeof visitUpdateSchema>, actorUserId: number): Promise<VisitRecord | null> {
  const existing = await getVisitById(id);
  if (!existing) return null;

  if (input.status && input.status !== existing.status) {
    const allowed = VALID_TRANSITIONS[existing.status] ?? [];
    if (!allowed.includes(input.status)) throw new Error("INVALID_TRANSITION");
  }

  const finalEmployeeId = input.employeeId ?? existing.employeeId;
  const finalSiteId = input.siteId ?? existing.siteId;
  const finalStatus = input.status ?? existing.status;
  const finalStart = input.plannedStart ?? existing.plannedStart;
  const finalEnd = input.plannedEnd ?? existing.plannedEnd;
  if (new Date(finalEnd).getTime() <= new Date(finalStart).getTime()) throw new Error("INVALID_INTERVAL");

  if (input.siteId !== undefined) {
    const [siteRows] = await getPool().execute("SELECT id, is_active FROM sites WHERE id = ? LIMIT 1", [finalSiteId]);
    const site = (siteRows as Array<{ id: number; is_active: number }>)[0];
    if (!site || !site.is_active) throw new Error("INVALID_SITE");
  }

  let finalAssignmentId = input.assignmentId !== undefined ? input.assignmentId : existing.assignmentId;
  if (input.assignmentId !== undefined && input.assignmentId !== null) {
    const [assignmentRows] = await getPool().execute(
      "SELECT id, status, employee_id, site_id, effective_from, effective_to FROM site_assignments WHERE id = ? LIMIT 1",
      [input.assignmentId]
    );
    const assignment = (assignmentRows as Array<{ id: number; status: string; employee_id: number; site_id: number; effective_from: string | null; effective_to: string | null }>)[0];
    if (!assignment || assignment.status !== "active") throw new Error("INVALID_ASSIGNMENT");
    if (assignment.employee_id !== finalEmployeeId || assignment.site_id !== finalSiteId) throw new Error("INVALID_ASSIGNMENT");
    if (assignment.effective_from && new Date(finalStart.slice(0, 10)) < new Date(assignment.effective_from)) throw new Error("INVALID_ASSIGNMENT");
    if (assignment.effective_to && new Date(finalStart.slice(0, 10)) > new Date(assignment.effective_to)) throw new Error("INVALID_ASSIGNMENT");
  } else if (input.assignmentId === null || finalEmployeeId !== existing.employeeId || finalSiteId !== existing.siteId) {
    const [assignmentRows] = await getPool().execute(
      "SELECT id FROM site_assignments WHERE employee_id = ? AND site_id = ? AND status = 'active' LIMIT 1",
      [finalEmployeeId, finalSiteId]
    );
    const assignmentId = (assignmentRows as Array<{ id: number }>)[0]?.id;
    if (!assignmentId) throw new Error("NO_ACTIVE_ASSIGNMENT");
    finalAssignmentId = assignmentId;
  }

  // Overlap check if rescheduling
  if (input.plannedStart || input.plannedEnd || input.employeeId !== undefined) {
    const newStart = new Date(finalStart);
    const newEnd = new Date(finalEnd);
    if (newEnd.getTime() <= newStart.getTime()) throw new Error("INVALID_INTERVAL");

    const pool = getPool();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [existingRows] = await connection.execute(
        `SELECT planned_start, planned_end FROM site_visits
         WHERE employee_id = ? AND id <> ? AND status IN ('scheduled','in_progress')
         FOR UPDATE`,
        [finalEmployeeId, id]
      );

      for (const row of existingRows as Array<{ planned_start: Date; planned_end: Date }>) {
        const es = new Date(row.planned_start).getTime();
        const ee = new Date(row.planned_end).getTime();
        if (newStart.getTime() < ee && newEnd.getTime() > es) {
          throw new Error("OVERLAPPING_VISIT");
        }
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  if (!["cancelled", "no_show"].includes(finalStatus) && (
    input.plannedStart || input.plannedEnd || input.employeeId !== undefined
  )) {
    const startDate = (input.plannedStart ?? existing.plannedStart).slice(0, 10);
    const endDate = (input.plannedEnd ?? existing.plannedEnd).slice(0, 10);
    if (await hasApprovedLeave(finalEmployeeId, startDate, endDate, id)) {
      throw new Error("LEAVE_CONFLICT");
    }
  }

  const fields: string[] = [];

  const values: DbValue[] = [];
  if (input.siteId !== undefined) { fields.push("site_id = ?"); values.push(finalSiteId); }
  if (input.plannedStart !== undefined) { fields.push("planned_start = ?"); values.push(new Date(input.plannedStart)); }
  if (input.plannedEnd !== undefined) { fields.push("planned_end = ?"); values.push(new Date(input.plannedEnd)); }
  if (input.status !== undefined) { fields.push("status = ?"); values.push(input.status); }
  if (input.purpose !== undefined) { fields.push("purpose = ?"); values.push(input.purpose); }
  if (input.notes !== undefined) { fields.push("notes = ?"); values.push(input.notes); }
  if (input.employeeId !== undefined) { fields.push("employee_id = ?"); values.push(input.employeeId); }
  if (finalAssignmentId !== existing.assignmentId) { fields.push("assignment_id = ?"); values.push(finalAssignmentId); }

  fields.push("updated_by_user_id = ?");
  values.push(actorUserId);

  if (fields.length === 1) return existing;

  const pool = getPool();
  await pool.execute(`UPDATE site_visits SET ${fields.join(", ")} WHERE id = ?`, [...values, id]);

  await recordAuditEvent({
    actorUserId,
    eventType: input.status === "cancelled" ? "visit.cancelled" : "visit.updated",
    targetType: "site_visit",
    targetId: id,
    metadata: { status: input.status ?? existing.status }
  });

  return getVisitById(id);
}

export async function cancelVisit(id: number, actorUserId: number): Promise<VisitRecord | null> {
  const existing = await getVisitById(id);
  if (!existing) return null;
  if (!["scheduled", "in_progress"].includes(existing.status)) throw new Error("INVALID_TRANSITION");

  const pool = getPool();
  await pool.execute("UPDATE site_visits SET status = 'cancelled', updated_by_user_id = ? WHERE id = ?", [actorUserId, id]);
  await recordAuditEvent({ actorUserId, eventType: "visit.cancelled", targetType: "site_visit", targetId: id, metadata: { status: "cancelled" } });
  return getVisitById(id);
}
