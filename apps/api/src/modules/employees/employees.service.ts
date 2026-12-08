import { z } from "zod";
import { getPool } from "../../db/pool.js";
import { recordAuditEvent } from "../../audit/audit.js";
import { hashPassword } from "../../auth/password.js";
import { randomBytes } from "node:crypto";
import { revokeAllUserSessions } from "../../auth/session.js";

type DbValue = string | number | boolean | Date | Buffer | null;

const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal(""));

const employeeCreateBase = z.object({
  employeeCode: z.string().trim().min(1).max(50),
  fullName: z.string().trim().min(1).max(200).optional(),
  firstName: z.string().trim().min(1).max(100).optional(),
  lastName: z.string().trim().min(1).max(100).optional(),
  workEmail: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
  phone: optionalText(30),
  address: optionalText(500),
  department: optionalText(100),
  jobTitle: optionalText(100),
  designation: optionalText(100),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  auditorEligible: z.boolean().default(false),
  employmentStatus: z.enum(["active", "inactive"]).default("active"),
  userId: z.number().int().positive().optional().nullable(),
  initialPassword: z.string().min(8).max(200).optional(),
  accountRole: z.string().trim().min(1).max(64).optional(),
  roleKey: z.string().trim().min(1).max(64).optional()
});

export const employeeCreateSchema = employeeCreateBase.superRefine((value, ctx) => {
  if (!value.fullName && !value.firstName && !value.lastName) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["fullName"], message: "Provide a full name or first and last name." });
  }
});

export const employeeUpdateSchema = employeeCreateBase.partial().extend({
  employmentStatus: z.enum(["active", "inactive"]).optional()
});

export interface EmployeeRecord {
  id: number;
  employeeCode: string;
  fullName: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  phone: string | null;
  address: string | null;
  department: string | null;
  jobTitle: string | null;
  designation: string | null;
  joiningDate: string | null;
  auditorEligible: boolean;
  employmentStatus: "active" | "inactive";
  effectiveStatus: "active" | "inactive";
  accountStatus: string | null;
  roleKeys: string[];
  userId: number | null;
  createdAt: string;
  updatedAt: string;
}

const EMPLOYEE_SELECT = `
SELECT e.id AS id,
       e.employee_code AS employeeCode,
       e.full_name AS fullName,
       e.work_email AS workEmail,
       e.phone AS phone,
       e.address AS address,
       e.department AS department,
       e.job_title AS jobTitle,
       e.job_title AS designation,
        DATE_FORMAT(e.joining_date, '%Y-%m-%d') AS joiningDate,
       e.auditor_eligible AS auditorEligible,
       e.employment_status AS employmentStatus,
       e.user_id AS userId,
       u.email AS loginEmail,
       u.account_status AS accountStatus,
       (SELECT GROUP_CONCAT(r.role_key ORDER BY r.role_key SEPARATOR ',')
          FROM user_roles ur
          JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = e.user_id) AS roleKeys,
       CASE WHEN e.employment_status = 'active'
                 AND (e.user_id IS NULL OR u.account_status = 'active')
            THEN 'active' ELSE 'inactive' END AS effectiveStatus,
        DATE_FORMAT(e.created_at, '%Y-%m-%dT%H:%i:%sZ') AS createdAt,
        DATE_FORMAT(e.updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updatedAt
FROM employees e
LEFT JOIN users u ON u.id = e.user_id`;

const ACTIVE_STATUS_SQL = "e.employment_status = 'active' AND (e.user_id IS NULL OR u.account_status = 'active')";
const INACTIVE_STATUS_SQL = "NOT (" + ACTIVE_STATUS_SQL + ")";

function nullableString(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  return String(value);
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

export function mapEmployee(row: Record<string, unknown>): EmployeeRecord {
  const fullName = String(row.fullName ?? "");
  const { firstName, lastName } = splitName(fullName);
  const roleKeys = typeof row.roleKeys === "string" && row.roleKeys
    ? row.roleKeys.split(",").map((key) => key.trim()).filter(Boolean)
    : [];
  return {
    id: Number(row.id),
    employeeCode: String(row.employeeCode),
    fullName,
    firstName,
    lastName,
    workEmail: String(row.workEmail),
    phone: nullableString(row.phone),
    address: nullableString(row.address),
    department: nullableString(row.department),
    jobTitle: nullableString(row.jobTitle),
    designation: nullableString(row.designation),
    joiningDate: row.joiningDate ? String(row.joiningDate).slice(0, 10) : null,
    auditorEligible: Boolean(row.auditorEligible),
    employmentStatus: row.employmentStatus === "inactive" ? "inactive" : "active",
    effectiveStatus: row.effectiveStatus === "active" ? "active" : "inactive",
    accountStatus: nullableString(row.accountStatus),
    roleKeys,
    userId: row.userId === null || row.userId === undefined ? null : Number(row.userId),
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt)
  };
}

function resolveFullName(input: { fullName?: string; firstName?: string; lastName?: string }): string {
  if (input.fullName) return input.fullName.trim();
  const fullName = `${input.firstName?.trim() ?? ""} ${input.lastName?.trim() ?? ""}`.trim();
  if (!fullName) throw new Error("NAME_REQUIRED");
  return fullName;
}

async function assertLinkableUser(connection: { execute: (sql: string, values?: DbValue[]) => Promise<[unknown, unknown]> }, userId: number): Promise<void> {
  const [userRows] = await connection.execute("SELECT id FROM users WHERE id = ? LIMIT 1", [userId]);
  if (!(userRows as Array<{ id: number }>).length) throw new Error("USER_NOT_FOUND");
  const [employeeRows] = await connection.execute("SELECT id FROM employees WHERE user_id = ? LIMIT 1", [userId]);
  if ((employeeRows as Array<{ id: number }>).length) throw new Error("USER_ALREADY_LINKED");
}

export async function createEmployee(input: z.infer<typeof employeeCreateSchema>, actorUserId: number): Promise<EmployeeRecord> {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const fullName = resolveFullName(input);
    let userId = input.userId ?? null;
    if (userId && input.initialPassword) throw new Error("USER_LINK_CONFLICT");
    if (userId) await assertLinkableUser(connection, userId);

    if (input.initialPassword) {
      const allowedRoles = new Set(["auditor", "hr", "site_coordinator", "audit_manager"]);
      const roleKey = input.roleKey ?? input.accountRole ?? "auditor";
      if (!allowedRoles.has(roleKey)) throw new Error("INVALID_ROLE");

      const [existing] = await connection.execute("SELECT id FROM users WHERE email = ? LIMIT 1", [input.workEmail]);
      if ((existing as Array<{ id: number }>).length > 0) throw new Error("DUPLICATE_EMAIL");
      const passwordHash = await hashPassword(input.initialPassword);
      const [userResult] = await connection.execute(
        "INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')",
        [input.workEmail, passwordHash]
      );
      userId = (userResult as { insertId: number }).insertId;

      const [roleRows] = await connection.execute("SELECT id FROM roles WHERE role_key = ? LIMIT 1", [roleKey]);
      const roleId = (roleRows as Array<{ id: number }>)[0]?.id;
      if (!roleId) throw new Error("ROLE_NOT_FOUND");
      await connection.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [userId, roleId]);
    }

    const [result] = await connection.execute(
      `INSERT INTO employees
         (employee_code, full_name, work_email, phone, address, department, job_title, joining_date,
          auditor_eligible, employment_status, user_id, created_by_user_id, updated_by_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.employeeCode,
        fullName,
        input.workEmail,
        input.phone || null,
        input.address || null,
        input.department || null,
        input.designation || input.jobTitle || null,
        input.joiningDate || null,
        input.auditorEligible ? 1 : 0,
        input.employmentStatus ?? "active",
        userId,
        actorUserId,
        actorUserId
      ]
    );

    const id = (result as { insertId: number }).insertId;
    await connection.execute(
      `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata)
       VALUES (?, 'employee.created', 'employee', ?, ?)`,
      [actorUserId, id, JSON.stringify({ employeeCode: input.employeeCode, workEmail: input.workEmail, accountCreated: Boolean(input.initialPassword) })]
    );

    await connection.commit();

    const employee = await getEmployeeById(id);
    if (!employee) throw new Error("Failed to load created employee.");
    return employee;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function getEmployeeById(id: number): Promise<EmployeeRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute(`${EMPLOYEE_SELECT} WHERE e.id = ? LIMIT 1`, [id]);
  const row = (rows as Record<string, unknown>[])[0];
  return row ? mapEmployee(row) : null;
}

export async function getEmployeeByUserId(userId: number): Promise<EmployeeRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute(`${EMPLOYEE_SELECT} WHERE e.user_id = ? LIMIT 1`, [userId]);
  const row = (rows as Record<string, unknown>[])[0];
  return row ? mapEmployee(row) : null;
}

export interface ListEmployeesParams {
  q?: string;
  status?: "all" | "active" | "inactive";
  department?: string;
  designation?: string;
  role?: string;
  page: number;
  pageSize: number;
}

export async function listEmployees(params: ListEmployeesParams): Promise<{ items: EmployeeRecord[]; total: number }> {
  const pool = getPool();
  const offset = (params.page - 1) * params.pageSize;
  const where: string[] = [];
  const values: DbValue[] = [];

  if (params.q) {
    const like = `%${params.q}%`;
    where.push("(e.employee_code LIKE ? OR e.full_name LIKE ? OR e.work_email LIKE ? OR e.phone LIKE ?)");
    values.push(like, like, like, like);
  }
  if (params.status === "active") where.push(ACTIVE_STATUS_SQL);
  if (params.status === "inactive") where.push(INACTIVE_STATUS_SQL);
  if (params.department) { where.push("e.department = ?"); values.push(params.department); }
  if (params.designation) { where.push("e.job_title = ?"); values.push(params.designation); }
  if (params.role) {
    where.push(`EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = e.user_id AND r.role_key = ?)`);
    values.push(params.role);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [countRows] = await pool.execute(`SELECT COUNT(*) AS total FROM employees e LEFT JOIN users u ON u.id = e.user_id ${whereSql}`, values);
  const countRow = (countRows as Array<{ total: number }>)[0];
  const total = countRow?.total ?? 0;

  const [rows] = await pool.execute(
    `${EMPLOYEE_SELECT} ${whereSql} ORDER BY e.full_name ASC, e.id ASC LIMIT ? OFFSET ?`,
    [...values, params.pageSize, offset]
  );

  return { items: (rows as Record<string, unknown>[]).map(mapEmployee), total };
}

export async function updateEmployee(id: number, input: z.infer<typeof employeeUpdateSchema>, actorUserId: number): Promise<EmployeeRecord | null> {
  const existing = await getEmployeeById(id);
  if (!existing) return null;

  const pool = getPool();
  const fields: string[] = [];
  const values: DbValue[] = [];

  if (input.employeeCode !== undefined) { fields.push("employee_code = ?"); values.push(input.employeeCode); }
  if (input.fullName !== undefined || input.firstName !== undefined || input.lastName !== undefined) {
    fields.push("full_name = ?");
    values.push(resolveFullName({
      fullName: input.fullName,
      firstName: input.firstName ?? existing.firstName,
      lastName: input.lastName ?? existing.lastName
    }));
  }
  if (input.workEmail !== undefined) { fields.push("work_email = ?"); values.push(input.workEmail); }
  if (input.phone !== undefined) { fields.push("phone = ?"); values.push(input.phone || null); }
  if (input.address !== undefined) { fields.push("address = ?"); values.push(input.address || null); }
  if (input.department !== undefined) { fields.push("department = ?"); values.push(input.department || null); }
  if (input.jobTitle !== undefined || input.designation !== undefined) {
    fields.push("job_title = ?");
    values.push(input.designation ?? input.jobTitle ?? null);
  }
  if (input.joiningDate !== undefined) { fields.push("joining_date = ?"); values.push(input.joiningDate || null); }
  if (input.auditorEligible !== undefined) { fields.push("auditor_eligible = ?"); values.push(input.auditorEligible ? 1 : 0); }
  if (input.employmentStatus !== undefined) { fields.push("employment_status = ?"); values.push(input.employmentStatus); }
  if (input.userId !== undefined) {
    if (input.userId) await assertLinkableUser(pool, input.userId);
    fields.push("user_id = ?");
    values.push(input.userId);
  }

  const roleKey = input.roleKey ?? input.accountRole;
  if (roleKey) {
    const [roleRows] = await pool.execute("SELECT id FROM roles WHERE role_key = ? LIMIT 1", [roleKey]);
    const roleId = (roleRows as Array<{ id: number }>)[0]?.id;
    if (!roleId) throw new Error("ROLE_NOT_FOUND");
    const targetUserId = input.userId ?? existing.userId;
    if (!targetUserId) throw new Error("USER_REQUIRED_FOR_ROLE");
    await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [targetUserId, roleId]);
  }

  fields.push("updated_by_user_id = ?");
  values.push(actorUserId);

  if (fields.length > 1) {
    await pool.execute(`UPDATE employees SET ${fields.join(", ")} WHERE id = ?`, [...values, id]);
  }

  await recordAuditEvent({
    actorUserId,
    eventType: "employee.updated",
    targetType: "employee",
    targetId: id,
    metadata: { employeeCode: input.employeeCode ?? existing.employeeCode }
  });

  return getEmployeeById(id);
}

export async function setEmployeeStatus(id: number, status: "active" | "inactive", actorUserId: number): Promise<EmployeeRecord | null> {
  const existing = await getEmployeeById(id);
  if (!existing) return null;

  const pool = getPool();
  if (status === "inactive") {
    const [activeRows] = await pool.execute(
      "SELECT COUNT(*) AS total FROM site_visits WHERE employee_id = ? AND status IN ('scheduled', 'in_progress') AND planned_start >= NOW()",
      [id]
    );
    const [draftRows] = await pool.execute(
      "SELECT COUNT(*) AS total FROM inspections WHERE employee_id = ? AND status = 'draft'",
      [id]
    );
    const activeVisits = (activeRows as Array<{ total: number }>)[0]?.total ?? 0;
    const draftInspections = (draftRows as Array<{ total: number }>)[0]?.total ?? 0;
    if (activeVisits > 0 || draftInspections > 0) {
      throw new Error(`CANNOT_DEACTIVATE: ${activeVisits} upcoming/in-progress visit(s) and ${draftInspections} draft inspection(s) are linked to this employee.`);
    }
  }

  await pool.execute("UPDATE employees SET employment_status = ?, updated_by_user_id = ? WHERE id = ?", [status, actorUserId, id]);

  if (existing.userId && status === "inactive") {
    await pool.execute("UPDATE users SET account_status = 'disabled' WHERE id = ? AND account_status <> 'locked'", [existing.userId]);
    await revokeAllUserSessions(existing.userId);
  }
  if (existing.userId && status === "active") {
    await pool.execute("UPDATE users SET account_status = 'active' WHERE id = ? AND account_status = 'disabled'", [existing.userId]);
  }

  await recordAuditEvent({
    actorUserId,
    eventType: status === "active" ? "employee.activated" : "employee.deactivated",
    targetType: "employee",
    targetId: id,
    metadata: { employeeCode: existing.employeeCode }
  });

  return getEmployeeById(id);
}


export function generateSecurePassword(length = 12): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  const bytes = randomBytes(length);
  let result = "";
  for (let i = 0; i < length; i += 1) result += chars[bytes[i]! % chars.length];
  return result;
}

export async function generateAuditorCredentials(employeeId: number, actorUserId: number): Promise<{ username: string; temporaryPassword: string }> {
  const pool = getPool();
  const employee = await getEmployeeById(employeeId);
  if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");
  const isAuditor = employee.roleKeys.includes("auditor") || employee.auditorEligible;
  if (!isAuditor) throw new Error("NOT_AUDITOR");
  if (!employee.workEmail) throw new Error("INVALID_EMAIL");

  if (employee.userId) {
    const [userRows] = await pool.execute("SELECT id FROM users WHERE id = ? LIMIT 1", [employee.userId]);
    if ((userRows as Array<{ id: number }>).length > 0) throw new Error("ACCOUNT_ALREADY_EXISTS");
  }

  // Check for existing user with same email
  const [existingUser] = await pool.execute("SELECT id FROM users WHERE email = ? LIMIT 1", [employee.workEmail]);
  if ((existingUser as Array<{ id: number }>).length > 0) throw new Error("ACCOUNT_ALREADY_EXISTS");

  const temporaryPassword = generateSecurePassword(12);
  const passwordHash = await hashPassword(temporaryPassword);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [userResult] = await connection.execute(
      "INSERT INTO users (email, password_hash, account_status, must_change_password, credentials_generated_at, credentials_generated_by_user_id) VALUES (?, ?, 'active', 1, NOW(), ?)",
      [employee.workEmail, passwordHash, actorUserId]
    );
    const userId = (userResult as { insertId: number }).insertId;

    const [roleRows] = await connection.execute("SELECT id FROM roles WHERE role_key = 'auditor' LIMIT 1");
    const roleId = (roleRows as Array<{ id: number }>)[0]?.id;
    if (!roleId) throw new Error("ROLE_NOT_FOUND");
    await connection.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [userId, roleId]);

    await connection.execute("UPDATE employees SET user_id = ?, updated_by_user_id = ? WHERE id = ?", [userId, actorUserId, employeeId]);
    await connection.commit();

    await recordAuditEvent({ actorUserId, eventType: "auditor.credentials_generated", targetType: "employee", targetId: employeeId, metadata: { username: employee.workEmail } });

    return { username: employee.workEmail, temporaryPassword };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function resetAuditorPassword(employeeId: number, actorUserId: number): Promise<{ username: string; temporaryPassword: string }> {
  const pool = getPool();
  const employee = await getEmployeeById(employeeId);
  if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");
  if (!employee.userId) throw new Error("NO_ACCOUNT");

  const temporaryPassword = generateSecurePassword(12);
  const passwordHash = await hashPassword(temporaryPassword);
  await pool.execute("UPDATE users SET password_hash = ?, must_change_password = 1, credentials_generated_at = NOW(), credentials_generated_by_user_id = ? WHERE id = ?", [passwordHash, actorUserId, employee.userId]);
  await revokeAllUserSessions(employee.userId);
  await recordAuditEvent({ actorUserId, eventType: "auditor.password_reset", targetType: "employee", targetId: employeeId, metadata: {} });
  return { username: employee.workEmail, temporaryPassword };
}

export async function setAuditorAccountStatus(employeeId: number, status: "active" | "disabled", actorUserId: number): Promise<void> {
  const pool = getPool();
  const employee = await getEmployeeById(employeeId);
  if (!employee || !employee.userId) throw new Error("NO_ACCOUNT");
  await pool.execute("UPDATE users SET account_status = ? WHERE id = ?", [status, employee.userId]);
  if (status === "disabled") await revokeAllUserSessions(employee.userId);
  await recordAuditEvent({ actorUserId, eventType: status === "active" ? "auditor.account_activated" : "auditor.account_deactivated", targetType: "employee", targetId: employeeId, metadata: {} });
}

export async function getAuditorCredentialStatus(employeeId: number): Promise<{ status: "not_generated" | "active" | "password_change_required" | "deactivated"; lastLoginAt: string | null }> {
  const pool = getPool();
  const employee = await getEmployeeById(employeeId);
  if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");
  if (!employee.userId) return { status: "not_generated", lastLoginAt: null };
  const [rows] = await pool.execute("SELECT account_status, must_change_password, last_login_at FROM users WHERE id = ? LIMIT 1", [employee.userId]);
  const row = (rows as Array<{ account_status: string; must_change_password: number; last_login_at: string | null }>)[0];
  if (!row) return { status: "not_generated", lastLoginAt: null };
  if (row.account_status !== "active") return { status: "deactivated", lastLoginAt: row.last_login_at };
  if (row.must_change_password) return { status: "password_change_required", lastLoginAt: row.last_login_at };
  return { status: "active", lastLoginAt: row.last_login_at };
}


export async function deleteAuditor(employeeId: number, actorUserId: number): Promise<void> {
  const pool = getPool();
  const employee = await getEmployeeById(employeeId);
  if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");
  const isAuditor = employee.roleKeys.includes("auditor") || employee.auditorEligible;
  if (!isAuditor) throw new Error("NOT_AUDITOR");

  // Check historical references
  const checks = await Promise.all([
    pool.execute("SELECT COUNT(*) AS c FROM site_visits WHERE employee_id = ?", [employeeId]),
    pool.execute("SELECT COUNT(*) AS c FROM site_assignments WHERE employee_id = ?", [employeeId]),
    pool.execute("SELECT COUNT(*) AS c FROM inspections WHERE employee_id = ?", [employeeId]),
    pool.execute("SELECT COUNT(*) AS c FROM checkin_events WHERE employee_id = ?", [employeeId]),
    pool.execute("SELECT COUNT(*) AS c FROM leave_requests WHERE employee_id = ?", [employeeId]),
    pool.execute("SELECT COUNT(*) AS c FROM employee_availability WHERE employee_id = ?", [employeeId])
  ]);
  const counts = checks.map((r) => Number((r[0] as Array<{ c: number }>)[0]?.c ?? 0));
  if (counts.some((c) => c > 0)) throw new Error("HAS_HISTORICAL_RECORDS");

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    if (employee.userId) {
      await revokeAllUserSessions(employee.userId);
      await connection.execute("DELETE FROM user_roles WHERE user_id = ?", [employee.userId]);
      await connection.execute("DELETE FROM users WHERE id = ?", [employee.userId]);
    }
    await connection.execute("DELETE FROM employees WHERE id = ?", [employeeId]);
    await connection.commit();
    await recordAuditEvent({ actorUserId, eventType: "auditor.deleted", targetType: "employee", targetId: employeeId, metadata: { employeeCode: employee.employeeCode } });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
