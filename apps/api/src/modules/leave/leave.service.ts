import type { Pool, PoolConnection } from "mysql2/promise";
import { z } from "zod";
import { getPool } from "../../db/pool.js";
import { createNotificationForConnection } from "../notifications/notifications.service.js";

type DbValue = string | number | boolean | Date | Buffer | null;
type Executor = Pool | PoolConnection;


export const availabilitySchema = z.object({
  availableFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  availableTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(["available", "unavailable", "tentative"]).default("available"),
  notes: z.string().trim().max(255).optional().or(z.literal(""))
}).refine((v) => v.availableFrom <= v.availableTo, { message: "availableFrom must be on or before availableTo." });

export const leaveCreateSchema = z.object({
  leaveType: z.string().trim().min(1).max(50),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().trim().min(1).max(2000)
}).refine((v) => v.startDate <= v.endDate, { message: "startDate must be on or before endDate." });

export const leaveDecisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(2000).optional().or(z.literal(""))
});

export interface AvailabilityRecord {
  id: number;
  employeeId: number;
  availableFrom: string;
  availableTo: string;
  status: "available" | "unavailable" | "tentative";
  notes: string | null;
  createdAt: string;
}

export interface LeaveRequestRecord {
  id: number;
  employeeId: number;
  leaveType: string;
  startDate: string;
  endDate: string;
  reason: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  decisionByUserId: number | null;
  decisionNote: string | null;
  decidedAt: string | null;
  withdrawnAt: string | null;
  createdAt: string;
}

function mapAvailability(row: Record<string, unknown>): AvailabilityRecord {
  return {
    id: row.id as number,
    employeeId: row.employee_id as number,
    availableFrom: String(row.available_from),
    availableTo: String(row.available_to),
    status: row.availability_status as "available" | "unavailable" | "tentative",
    notes: row.notes as string | null,
    createdAt: String(row.created_at)
  };
}

function mapLeave(row: Record<string, unknown>): LeaveRequestRecord {
  return {
    id: row.id as number,
    employeeId: row.employee_id as number,
    leaveType: row.leave_type as string,
    startDate: String(row.start_date),
    endDate: String(row.end_date),
    reason: row.reason as string,
    status: row.status as "pending" | "approved" | "rejected" | "withdrawn",
    decisionByUserId: row.decision_by_user_id as number | null,
    decisionNote: row.decision_note as string | null,
    decidedAt: row.decided_at ? String(row.decided_at) : null,
    withdrawnAt: row.withdrawn_at ? String(row.withdrawn_at) : null,
    createdAt: String(row.created_at)
  };
}

export async function createAvailability(employeeId: number, input: z.infer<typeof availabilitySchema>, actorUserId: number): Promise<AvailabilityRecord> {
  const pool = getPool();
  const [result] = await pool.execute(
    `INSERT INTO employee_availability (employee_id, available_from, available_to, availability_status, notes, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [employeeId, input.availableFrom, input.availableTo, input.status, input.notes || null, actorUserId]
  );
  const id = (result as { insertId: number }).insertId;
  const [rows] = await pool.execute("SELECT * FROM employee_availability WHERE id = ? LIMIT 1", [id]);
  const row = (rows as Record<string, unknown>[])[0];
  if (!row) throw new Error("Failed to load availability.");
  return mapAvailability(row);
}

export async function listAvailability(employeeId: number): Promise<AvailabilityRecord[]> {
  const pool = getPool();
  const [rows] = await pool.execute(
    "SELECT * FROM employee_availability WHERE employee_id = ? ORDER BY available_from ASC",
    [employeeId]
  );
  return (rows as Record<string, unknown>[]).map(mapAvailability);
}

async function hasOverlappingLeaveInStatuses(
  executor: Executor,
  employeeId: number,
  startDate: string,
  endDate: string,
  statuses: string[],
  excludeId?: number
): Promise<boolean> {
  const params: DbValue[] = [employeeId, endDate, startDate, ...statuses];
  let sql = `SELECT COUNT(*) AS total FROM leave_requests
             WHERE employee_id = ? AND start_date <= ? AND end_date >= ?
               AND status IN (${statuses.map(() => "?").join(",")})`;
  if (excludeId) {
    sql += " AND id <> ?";
    params.push(excludeId);
  }
  const [rows] = await executor.execute(sql, params);
  const countRow = (rows as Array<{ total: number }>)[0];
  return (countRow?.total ?? 0) > 0;
}

export async function hasOverlappingLeave(employeeId: number, startDate: string, endDate: string, excludeId?: number): Promise<boolean> {
  return hasOverlappingLeaveInStatuses(getPool(), employeeId, startDate, endDate, ["pending", "approved"], excludeId);
}

export async function hasApprovedLeave(employeeId: number, startDate: string, endDate: string, excludeId?: number): Promise<boolean> {
  return hasOverlappingLeaveInStatuses(getPool(), employeeId, startDate, endDate, ["approved"], excludeId);
}

async function approverUserIds(connection: PoolConnection): Promise<number[]> {
  const [rows] = await connection.execute(
    `SELECT DISTINCT u.id
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN roles r ON r.id = ur.role_id AND r.is_active = 1
     JOIN role_permissions rp ON rp.role_id = r.id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE p.permission_key = 'leave.decide' AND u.account_status = 'active'`
  );
  return (rows as Array<{ id: number }>).map((row) => row.id);
}

async function notifyApprovers(
  connection: PoolConnection,
  request: { id: number; employeeId: number; leaveType: string; startDate: string; endDate: string; status: string },
  event: "submitted" | "cancelled"
): Promise<void> {
  const recipientIds = await approverUserIds(connection);
  for (const userId of recipientIds) {
    await createNotificationForConnection(connection, {
      userId,
      title: event === "submitted" ? "New leave request" : "Approved leave cancelled",
      message: `${request.leaveType} leave for employee #${request.employeeId} (${request.startDate} to ${request.endDate}) was ${event}.`,
      notificationType: event === "submitted" ? "info" : "warning",
      relatedType: "leave_request",
      relatedId: request.id,
      dedupeKey: `leave:${event}:${request.id}:user:${userId}`
    });
  }
}

async function notifyOwner(
  connection: PoolConnection,
  requestId: number,
  employeeId: number,
  event: "approved" | "rejected" | "cancelled",
  suffix: string
): Promise<void> {
  const [rows] = await connection.execute("SELECT user_id FROM employees WHERE id = ? LIMIT 1", [employeeId]);
  const userId = (rows as Array<{ user_id: number | null }>)[0]?.user_id;
  if (!userId) return;
  const titles: Record<typeof event, string> = {
    approved: "Leave request approved",
    rejected: "Leave request rejected",
    cancelled: "Leave request cancelled"
  };
  await createNotificationForConnection(connection, {
    userId,
    title: titles[event],
    message: `Your leave request #${requestId} was ${event}${suffix ? `: ${suffix}` : "."}`,
    notificationType: event === "approved" ? "success" : event === "rejected" ? "warning" : "info",
    relatedType: "leave_request",
    relatedId: requestId,
    dedupeKey: `leave:${event}:${requestId}`
  });
}


export async function createLeaveRequest(employeeId: number, input: z.infer<typeof leaveCreateSchema>, actorUserId: number): Promise<LeaveRequestRecord> {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("SELECT id FROM employees WHERE id = ? FOR UPDATE", [employeeId]);
    if (await hasOverlappingLeaveInStatuses(connection, employeeId, input.startDate, input.endDate, ["pending", "approved"])) {
      throw new Error("OVERLAPPING_LEAVE");
    }
    const [result] = await connection.execute(
      `INSERT INTO leave_requests (employee_id, leave_type, start_date, end_date, reason, status)
       VALUES (?, ?, ?, ?, ?, 'pending')`,
      [employeeId, input.leaveType, input.startDate, input.endDate, input.reason]
    );
    const id = (result as { insertId: number }).insertId;
    await connection.execute(
      `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata)
       VALUES (?, 'leave.submitted', 'leave_request', ?, ?)`,
      [actorUserId, id, JSON.stringify({ employeeId, leaveType: input.leaveType, startDate: input.startDate, endDate: input.endDate })]
    );
    await notifyApprovers(connection, {
      id,
      employeeId,
      leaveType: input.leaveType,
      startDate: input.startDate,
      endDate: input.endDate,
      status: "pending"
    }, "submitted");
    await connection.commit();

    const [rows] = await pool.execute("SELECT * FROM leave_requests WHERE id = ? LIMIT 1", [id]);
    const row = (rows as Record<string, unknown>[])[0];
    if (!row) throw new Error("Failed to load leave request.");
    return mapLeave(row);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}


export async function listLeaveRequests(params: { employeeId?: number; status?: string; canReadAll: boolean; requesterUserId: number }): Promise<LeaveRequestRecord[]> {
  const pool = getPool();
  const where: string[] = [];
  const values: DbValue[] = [];

  if (!params.canReadAll) {
    // restrict to requester's employee record
    const [empRows] = await pool.execute("SELECT id FROM employees WHERE user_id = ? LIMIT 1", [params.requesterUserId]);
    const empRow = (empRows as Array<{ id: number }>)[0];
    const empId = empRow?.id;
    if (!empId) return [];
    where.push("employee_id = ?");
    if (empId !== undefined) values.push(empId);
  } else if (params.employeeId) {
    where.push("employee_id = ?");
    values.push(params.employeeId);
  }

  if (params.status) {
    where.push("status = ?");
    values.push(params.status);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [rows] = await pool.execute(`SELECT * FROM leave_requests ${whereSql} ORDER BY created_at DESC`, values);
  return (rows as Record<string, unknown>[]).map(mapLeave);
}

export async function withdrawLeaveRequest(id: number, actorUserId: number): Promise<LeaveRequestRecord | null> {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute("SELECT * FROM leave_requests WHERE id = ? FOR UPDATE", [id]);
    const existing = (rows as Record<string, unknown>[])[0];
    if (!existing) { await connection.rollback(); return null; }
    if (existing.status !== "pending") throw new Error("INVALID_TRANSITION");

    const [empRows] = await connection.execute("SELECT user_id FROM employees WHERE id = ? LIMIT 1", [existing.employee_id as number]);
    const ownerId = (empRows as Array<{ user_id: number | null }>)[0]?.user_id ?? null;
    if (ownerId !== actorUserId) throw new Error("FORBIDDEN");

    await connection.execute(
      "UPDATE leave_requests SET status = 'withdrawn', withdrawn_at = CURRENT_TIMESTAMP WHERE id = ?",
      [id]
    );
    await connection.execute(
      `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata)
       VALUES (?, 'leave.withdrawn', 'leave_request', ?, ?)`,
      [actorUserId, id, JSON.stringify({ employeeId: existing.employee_id })]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const [updatedRows] = await pool.execute("SELECT * FROM leave_requests WHERE id = ? LIMIT 1", [id]);
  const updatedRow = (updatedRows as Record<string, unknown>[])[0];
  return updatedRow ? mapLeave(updatedRow) : null;
}

export async function decideLeaveRequest(
  id: number,
  decision: "approved" | "rejected",
  note: string | undefined,
  actorUserId: number
): Promise<LeaveRequestRecord | null> {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute("SELECT * FROM leave_requests WHERE id = ? FOR UPDATE", [id]);
    const existing = (rows as Record<string, unknown>[])[0];
    if (!existing) { await connection.rollback(); return null; }
    if (existing.status !== "pending") throw new Error("INVALID_TRANSITION");

    const [empRows] = await connection.execute("SELECT user_id FROM employees WHERE id = ? LIMIT 1", [existing.employee_id as number]);
    const ownerId = (empRows as Array<{ user_id: number | null }>)[0]?.user_id ?? null;
    if (ownerId === actorUserId) throw new Error("SELF_APPROVAL_NOT_ALLOWED");

    await connection.execute(
      `UPDATE leave_requests
       SET status = ?, decision_by_user_id = ?, decision_note = ?, decided_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [decision, actorUserId, note || null, id]
    );
    await connection.execute(
      `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata)
       VALUES (?, ?, 'leave_request', ?, ?)`,
      [actorUserId, decision === "approved" ? "leave.approved" : "leave.rejected", id, JSON.stringify({ employeeId: existing.employee_id, decision })]
    );
    await notifyOwner(connection, id, existing.employee_id as number, decision, note || "");
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const [updatedRows] = await pool.execute("SELECT * FROM leave_requests WHERE id = ? LIMIT 1", [id]);
  const updatedRow = (updatedRows as Record<string, unknown>[])[0];
  return updatedRow ? mapLeave(updatedRow) : null;
}

export async function cancelLeaveRequest(
  id: number,
  actorUserId: number,
  note: string | undefined,
  canManageAll: boolean
): Promise<LeaveRequestRecord | null> {
  if (!canManageAll) throw new Error("FORBIDDEN");
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute("SELECT * FROM leave_requests WHERE id = ? FOR UPDATE", [id]);
    const existing = (rows as Record<string, unknown>[])[0];
    if (!existing) { await connection.rollback(); return null; }
    const status = existing.status as LeaveRequestRecord["status"];
    if (status !== "pending" && status !== "approved") throw new Error("INVALID_TRANSITION");

    await connection.execute(
      "UPDATE leave_requests SET status = 'withdrawn', withdrawn_at = CURRENT_TIMESTAMP WHERE id = ?",
      [id]
    );
    await connection.execute(
      `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata)
       VALUES (?, 'leave.cancelled', 'leave_request', ?, ?)`,
      [actorUserId, id, JSON.stringify({ employeeId: existing.employee_id, previousStatus: status, note: note || null })]
    );
    await notifyOwner(connection, id, existing.employee_id as number, "cancelled", note || "");
    if (status === "approved") {
      await notifyApprovers(connection, {
        id,
        employeeId: existing.employee_id as number,
        leaveType: existing.leave_type as string,
        startDate: String(existing.start_date),
        endDate: String(existing.end_date),
        status
      }, "cancelled");
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const [updatedRows] = await pool.execute("SELECT * FROM leave_requests WHERE id = ? LIMIT 1", [id]);
  const updatedRow = (updatedRows as Record<string, unknown>[])[0];
  return updatedRow ? mapLeave(updatedRow) : null;
}


