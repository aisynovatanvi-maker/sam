import { getPool } from "../../db/pool.js";
import {
  getEmployeeById,
  listEmployees,
  type EmployeeRecord,
  type ListEmployeesParams
} from "../employees/employees.service.js";
import {
  createAssignment,
  getAssignmentById,
  updateAssignment
} from "../scheduling/assignments.service.js";

type DbRow = Record<string, unknown>;

export interface WorkforceKpis {
  totalEmployees: number;
  activeEmployees: number;
  inactiveEmployees: number;
  auditors: number;
}

export interface WorkforceOverview {
  kpis: WorkforceKpis;
  filters: { departments: string[]; designations: string[]; roles: string[] };
  definitions: Array<{ label: string; description: string }>;
  items: EmployeeRecord[];
  total: number;
  page: number;
  pageSize: number;
  generatedAt: string;
}

export interface EmployeeProfileCapabilities {
  personal: boolean;
  account: boolean;
  assignments: boolean;
  visits: boolean;
  attendance: boolean;
  inspections: boolean;
  reports: boolean;
  activity: boolean;
  auditor: boolean;
  manageAssignments: boolean;
}

export interface EmployeeProfileKpis {
  clients: number;
  sites: number;
  upcomingVisits: number;
  inspections: number;
  attendanceRecords: number;
  openFindings: number;
  completionRate: number;
}

export interface EmployeeProfile {
  employee: EmployeeRecord;
  personalInformation: DbRow;
  employmentDetails: DbRow;
  accountInformation: DbRow;
  clientAssignments: DbRow[];
  siteAssignments: DbRow[];
  scheduledVisits: DbRow[];
  inspectionHistory: DbRow[];
  attendanceHistory: DbRow[];
  recentActivity: DbRow[];
  capabilities: EmployeeProfileCapabilities;
  kpis: EmployeeProfileKpis;
  auditor: {
    assignedClients: number;
    assignedSites: number;
    upcomingVisits: number;
    completedInspections: number;
    pendingInspections: number;
    performance: DbRow;
  } | null;
  generatedAt: string;
}

export interface ProfileViewer {
  userId: number;
  permissions: string[];
}

const ISO = "%Y-%m-%dT%H:%i:%sZ";

function asNumber(value: unknown): number {
  return Number(value ?? 0);
}

async function queryRows(sql: string, values: Array<string | number | null> = []): Promise<DbRow[]> {
  const pool = getPool();
  const [rows] = await pool.execute(sql, values);
  return rows as DbRow[];
}

export async function getWorkforceOverview(params: ListEmployeesParams): Promise<WorkforceOverview> {
  const pool = getPool();
  const activeSql = "e.employment_status = 'active' AND (e.user_id IS NULL OR u.account_status = 'active')";
  const [kpiRows] = await pool.execute(
    `SELECT COUNT(*) AS totalEmployees,
            SUM(CASE WHEN ${activeSql} THEN 1 ELSE 0 END) AS activeEmployees,
            SUM(CASE WHEN NOT (${activeSql}) THEN 1 ELSE 0 END) AS inactiveEmployees,
            SUM(CASE WHEN ${activeSql} AND EXISTS (
              SELECT 1 FROM user_roles ur
              JOIN roles r ON r.id = ur.role_id
              JOIN employees eu ON eu.user_id = ur.user_id
              WHERE eu.id = e.id AND r.role_key = 'auditor'
            ) THEN 1 ELSE 0 END) AS auditors
     FROM employees e
     LEFT JOIN users u ON u.id = e.user_id`
  );
  const kpiRow = (kpiRows as DbRow[])[0] ?? {};
  const [departments, designations, roles, directory] = await Promise.all([
    queryRows("SELECT DISTINCT department AS value FROM employees WHERE department IS NOT NULL AND department <> '' ORDER BY department"),
    queryRows("SELECT DISTINCT job_title AS value FROM employees WHERE job_title IS NOT NULL AND job_title <> '' ORDER BY job_title"),
    queryRows(
      `SELECT DISTINCT r.role_key AS value
       FROM roles r
       JOIN user_roles ur ON ur.role_id = r.id
       JOIN employees e ON e.user_id = ur.user_id
       WHERE r.is_active = 1
       ORDER BY r.role_key`
    ),
    listEmployees(params)
  ]);

  return {
    kpis: {
      totalEmployees: asNumber(kpiRow.totalEmployees),
      activeEmployees: asNumber(kpiRow.activeEmployees),
      inactiveEmployees: asNumber(kpiRow.inactiveEmployees),
      auditors: asNumber(kpiRow.auditors)
    },
    filters: {
      departments: departments.map((row) => String(row.value)).filter(Boolean),
      designations: designations.map((row) => String(row.value)).filter(Boolean),
      roles: roles.map((row) => String(row.value)).filter(Boolean)
    },
    definitions: [
      { label: "Total Employees", description: "All registered employee records." },
      { label: "Active Employees", description: "Employment status active and, when linked, an active login account." },
      { label: "Inactive Employees", description: "Employment inactive or a linked account that is disabled, locked, or awaiting activation." },
      { label: "Auditors", description: "Active employees assigned the Auditor role in the existing role model." }
    ],
    items: directory.items,
    total: directory.total,
    page: params.page,
    pageSize: params.pageSize,
    generatedAt: new Date().toISOString()
  };
}

function auditTitle(eventType: unknown): string {
  return String(eventType ?? "activity")
    .replace(/[._]/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function attendanceStatus(checkInAt: unknown, checkOutAt: unknown): string {
  if (checkOutAt) return "checked_out";
  if (checkInAt) return "checked_in";
  return "incomplete";
}

export async function getEmployeeProfile(id: number, viewer?: ProfileViewer): Promise<EmployeeProfile | null> {
  const employee = await getEmployeeById(id);
  if (!employee) return null;

  const permissions = new Set(viewer?.permissions ?? []);
  const isSelf = Boolean(viewer && employee.userId !== null && employee.userId === viewer.userId);
  const legacy = !viewer;
  const has = (permission: string) => legacy || permissions.has(permission);
  const hasScoped = (all: string, self: string) => has(all) || (isSelf && has(self));
  const actorUserId = employee.userId ?? 0;

  const capabilities: EmployeeProfileCapabilities = {
    personal: true,
    account: has("employees.read") || isSelf,
    assignments: hasScoped("site_assignments.read", "site_assignments.read_self") || has("auditor.admin.read"),
    visits: hasScoped("site_visits.read", "site_visits.read_self") || has("auditor.admin.read"),
    attendance: hasScoped("site_visits.read", "site_visits.read_self") || has("auditor.admin.read") || (isSelf && has("auditor.module.read")),
    inspections: hasScoped("inspections.read", "inspections.read_self") || has("auditor.admin.read"),
    reports: hasScoped("reports.read", "reports.read_own") || has("auditor.admin.read"),
    activity: has("employees.read") || isSelf,
    auditor: false,
    manageAssignments: has("site_assignments.manage")
  };
  capabilities.auditor = capabilities.assignments || capabilities.visits || capabilities.inspections;

  const [clients, sites, visits, inspections, attendance, activity, performanceRows, accountRows] = await Promise.all([
    queryRows(
      `SELECT DISTINCT c.id AS clientId, c.client_code AS clientCode, c.name AS clientName, c.is_active AS isActive
       FROM site_assignments a
       JOIN sites s ON s.id = a.site_id
       JOIN clients c ON c.id = s.client_id
       WHERE a.employee_id = ? AND a.status = 'active'
       ORDER BY c.name`,
      [id]
    ),
    queryRows(
      `SELECT a.id AS assignmentId, a.status AS assignmentStatus,
              a.effective_from AS effectiveFrom, a.effective_to AS effectiveTo,
              s.id AS siteId, s.site_code AS siteCode, s.name AS siteName,
              c.id AS clientId, c.client_code AS clientCode, c.name AS clientName
       FROM site_assignments a
       JOIN sites s ON s.id = a.site_id
       JOIN clients c ON c.id = s.client_id
       WHERE a.employee_id = ?
       ORDER BY a.status ASC, s.name ASC`,
      [id]
    ),
    queryRows(
      `SELECT v.id AS visitId, v.planned_start AS plannedStart, v.planned_end AS plannedEnd,
              v.status AS visitStatus, v.assignment_id AS assignmentId, v.purpose, v.notes,
              s.id AS siteId, s.site_code AS siteCode, s.name AS siteName, c.name AS clientName
       FROM site_visits v
       JOIN sites s ON s.id = v.site_id
       JOIN clients c ON c.id = s.client_id
       WHERE v.employee_id = ? AND v.planned_start >= NOW()
         AND v.status IN ('scheduled','in_progress')
       ORDER BY v.planned_start ASC
       LIMIT 100`,
      [id]
    ),
    queryRows(
      `SELECT i.id AS inspectionId, i.visit_id AS visitId, i.status AS inspectionStatus,
              i.review_status AS reviewStatus,
              DATE_FORMAT(i.inspection_date, '${ISO}') AS inspectionDate,
              DATE_FORMAT(i.submitted_at, '${ISO}') AS submittedAt,
              s.name AS siteName, c.name AS clientName,
              r.report_number AS reportNumber, r.status AS reportStatus,
              (SELECT COUNT(*) FROM findings f WHERE f.inspection_id = i.id) AS findingsCount,
              (SELECT COUNT(*) FROM findings f WHERE f.inspection_id = i.id
                 AND f.status IN ('open','in_progress','resolved_pending_verification')) AS openFindingsCount,
              (SELECT COUNT(*) FROM inspection_evidence ie WHERE ie.inspection_id = i.id) AS evidenceCount
       FROM inspections i
       JOIN sites s ON s.id = i.site_id
       JOIN clients c ON c.id = s.client_id
       LEFT JOIN reports r ON r.inspection_id = i.id
       WHERE i.employee_id = ?
       ORDER BY i.inspection_date DESC
       LIMIT 100`,
      [id]
    ),
    queryRows(
      `SELECT v.id AS visitId, v.status AS visitStatus, v.notes,
              s.id AS siteId, s.name AS siteName, c.name AS clientName,
              DATE_FORMAT(v.planned_start, '${ISO}') AS plannedStart,
              DATE_FORMAT(v.planned_end, '${ISO}') AS plannedEnd,
              ci.id AS checkinEventId, DATE_FORMAT(ci.server_recorded_at, '${ISO}') AS checkInAt,
              co.id AS checkoutEventId, DATE_FORMAT(co.server_recorded_at, '${ISO}') AS checkOutAt,
              TIMESTAMPDIFF(SECOND, ci.server_recorded_at, co.server_recorded_at) / 60.0 AS durationMinutes,
              ci.location_verified AS locationVerified, ci.geofence_status AS geofenceStatus,
              (SELECT ef.id FROM evidence_files ef WHERE ef.checkin_event_id = ci.id AND ef.evidence_type = 'check_in' LIMIT 1) AS checkInEvidenceId,
              (SELECT ef.id FROM evidence_files ef WHERE ef.checkin_event_id = co.id AND ef.evidence_type = 'check_out' LIMIT 1) AS checkOutEvidenceId
       FROM site_visits v
       JOIN sites s ON s.id = v.site_id
       JOIN clients c ON c.id = s.client_id
       LEFT JOIN checkin_events ci ON ci.visit_id = v.id AND ci.event_type = 'check_in'
       LEFT JOIN checkin_events co ON co.visit_id = v.id AND co.event_type = 'check_out'
       WHERE v.employee_id = ? AND v.status NOT IN ('cancelled','no_show')
       ORDER BY v.planned_start DESC
       LIMIT 100`,
      [id]
    ),
    queryRows(
      `SELECT DISTINCT ae.id AS eventId, ae.event_type AS eventType, ae.target_type AS targetType,
              ae.target_id AS targetId, ae.metadata, DATE_FORMAT(ae.occurred_at, '${ISO}') AS occurredAt,
              actor.email AS actorEmail
       FROM audit_events ae
       LEFT JOIN users actor ON actor.id = ae.actor_user_id
       WHERE ae.actor_user_id = ?
          OR (ae.target_type = 'employee' AND ae.target_id = ?)
          OR (ae.target_type = 'site_assignment' AND ae.target_id IN (SELECT a.id FROM site_assignments a WHERE a.employee_id = ?))
          OR (ae.target_type = 'site_visit' AND ae.target_id IN (SELECT v.id FROM site_visits v WHERE v.employee_id = ?))
          OR (ae.target_type = 'inspection' AND ae.target_id IN (SELECT i.id FROM inspections i WHERE i.employee_id = ?))
          OR (ae.target_type = 'finding' AND ae.target_id IN (SELECT f.id FROM findings f JOIN inspections i ON i.id = f.inspection_id WHERE i.employee_id = ?))
          OR (ae.target_type = 'corrective_action' AND ae.target_id IN (SELECT ca.id FROM corrective_actions ca JOIN findings f ON f.id = ca.finding_id JOIN inspections i ON i.id = f.inspection_id WHERE i.employee_id = ?))
          OR (ae.target_type = 'report' AND ae.target_id IN (SELECT r.id FROM reports r JOIN inspections i ON i.id = r.inspection_id WHERE i.employee_id = ?))
          OR (ae.target_type = 'report_revision' AND ae.target_id IN (SELECT rr.id FROM report_revisions rr JOIN reports r ON r.id = rr.report_id JOIN inspections i ON i.id = r.inspection_id WHERE i.employee_id = ?))
          OR (ae.target_type = 'user' AND ae.target_id = ?)
       ORDER BY ae.occurred_at DESC
       LIMIT 25`,
      [actorUserId, id, id, id, id, id, id, id, id, actorUserId]
    ),
    queryRows(
      `SELECT (SELECT COUNT(*) FROM inspections WHERE employee_id = ?) AS totalInspections,
              (SELECT COUNT(*) FROM inspections WHERE employee_id = ? AND status IN ('submitted','amended')) AS completedInspections,
              (SELECT COUNT(*) FROM inspections WHERE employee_id = ? AND (status = 'draft' OR review_status = 'under_review')) AS pendingInspections,
              (SELECT COUNT(*) FROM findings f JOIN inspections i ON i.id = f.inspection_id WHERE i.employee_id = ?) AS totalFindings,
              (SELECT COUNT(*) FROM findings f JOIN inspections i ON i.id = f.inspection_id WHERE i.employee_id = ? AND f.status IN ('open','in_progress','resolved_pending_verification')) AS openFindings,
              (SELECT COUNT(*) FROM site_visits WHERE employee_id = ? AND status = 'completed') AS completedVisits,
              (SELECT COUNT(*) FROM checkin_events WHERE employee_id = ? AND event_type = 'check_in') AS checkInCount,
              (SELECT COUNT(DISTINCT site_id) FROM site_assignments WHERE employee_id = ? AND status = 'active') AS activeAssignments`,
      [id, id, id, id, id, id, id, id]
    ),
    queryRows(
      `SELECT u.email AS loginEmail, u.account_status AS accountStatus,
              DATE_FORMAT(u.last_login_at, '${ISO}') AS lastLoginAt,
              DATE_FORMAT(u.locked_until, '${ISO}') AS lockedUntil,
              u.failed_login_count AS failedLoginCount,
              (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > NOW()) AS activeSessions
       FROM users u WHERE u.id = ?`,
      [actorUserId]
    )
  ]);

  const performance = performanceRows[0] ?? {};
  const account = accountRows[0] ?? {};
  const visibleClients = capabilities.assignments ? clients : [];
  const visibleSites = capabilities.assignments ? sites : [];
  const visibleVisits = capabilities.visits ? visits : [];
  const visibleInspections = capabilities.inspections ? inspections : [];
  const visibleAttendance = capabilities.attendance ? attendance : [];
  const visibleActivity = capabilities.activity ? activity : [];
  const isAuditor = employee.roleKeys.includes("auditor") || employee.auditorEligible;
  const totalInspections = asNumber(performance.totalInspections);
  const completedInspections = asNumber(performance.completedInspections);
  const completionRate = totalInspections ? Math.round((completedInspections / totalInspections) * 100) : 0;

  const inspectionHistory = visibleInspections.map((row) => capabilities.reports ? row : {
    ...row,
    reportNumber: null,
    reportStatus: null
  });
  const attendanceHistory = visibleAttendance.map((row) => {
    const checkInAt = row.checkInAt ?? null;
    const checkOutAt = row.checkOutAt ?? null;
    const checkInEvidenceId = asNumber(row.checkInEvidenceId) > 0;
    const checkOutEvidenceId = asNumber(row.checkOutEvidenceId) > 0;
    const status = attendanceStatus(checkInAt, checkOutAt);
    return {
      ...row,
      checkInAt,
      checkOutAt,
      checkInEvidenceId,
      checkOutEvidenceId,
      attendanceStatus: status,
      missingEvidence: !checkInEvidenceId || (status === "checked_out" && !checkOutEvidenceId),
      locationVerified: asNumber(row.locationVerified) > 0,
      durationMinutes: asNumber(row.durationMinutes)
    };
  });
  const recentActivity = visibleActivity.map((row) => ({
    ...row,
    type: row.targetType ?? "activity",
    title: auditTitle(row.eventType),
    status: row.eventType ?? "recorded"
  }));

  return {
    employee,
    personalInformation: {
      fullName: employee.fullName,
      firstName: employee.firstName,
      lastName: employee.lastName,
      workEmail: employee.workEmail,
      phone: employee.phone,
      address: employee.address
    },
    employmentDetails: {
      employeeId: employee.employeeCode,
      employeeRecordId: employee.id,
      designation: employee.designation,
      jobTitle: employee.jobTitle,
      department: employee.department,
      joiningDate: employee.joiningDate,
      employmentStatus: employee.employmentStatus,
      effectiveStatus: employee.effectiveStatus,
      auditorEligible: employee.auditorEligible
    },
    accountInformation: {
      userId: employee.userId,
      loginEmail: account.loginEmail ?? employee.workEmail,
      accountStatus: account.accountStatus ?? employee.accountStatus ?? (employee.userId ? null : "not_provisioned"),
      lastLoginAt: account.lastLoginAt ?? null,
      lockedUntil: account.lockedUntil ?? null,
      failedLoginCount: asNumber(account.failedLoginCount),
      activeSessions: asNumber(account.activeSessions),
      roles: employee.roleKeys
    },
    clientAssignments: visibleClients,
    siteAssignments: visibleSites,
    scheduledVisits: visibleVisits,
    inspectionHistory,
    attendanceHistory,
    recentActivity,
    capabilities,
    kpis: {
      clients: visibleClients.length,
      sites: visibleSites.filter((row) => row.assignmentStatus === "active").length,
      upcomingVisits: visibleVisits.length,
      inspections: capabilities.inspections ? totalInspections : 0,
      attendanceRecords: visibleAttendance.length,
      openFindings: capabilities.inspections ? asNumber(performance.openFindings) : 0,
      completionRate: capabilities.inspections ? completionRate : 0
    },
    auditor: isAuditor && capabilities.auditor ? {
      assignedClients: visibleClients.length,
      assignedSites: visibleSites.filter((row) => row.assignmentStatus === "active").length,
      upcomingVisits: visibleVisits.length,
      completedInspections,
      pendingInspections: asNumber(performance.pendingInspections),
      performance: {
        totalInspections,
        completedInspections,
        pendingInspections: asNumber(performance.pendingInspections),
        completionRate,
        totalFindings: asNumber(performance.totalFindings),
        openFindings: asNumber(performance.openFindings),
        completedVisits: asNumber(performance.completedVisits),
        checkInCount: asNumber(performance.checkInCount),
        activeAssignments: asNumber(performance.activeAssignments)
      }
    } : null,
    generatedAt: new Date().toISOString()
  };
}

function csvCell(value: string | number | null): string {
  return `"${(value === null ? "" : String(value)).replace(/"/g, '""')}"`;
}

export async function buildEmployeesCsv(params: ListEmployeesParams): Promise<string> {
  const { items } = await listEmployees({ ...params, page: 1, pageSize: 10000 });
  const header = ["Employee Name", "Employee ID", "Email", "Phone", "Designation", "Department", "Role", "Employment Status"];
  const rows = items.map((employee) => {
    const role = employee.roleKeys.join("|") || (employee.auditorEligible ? "auditor" : "");
    return [
      employee.fullName,
      employee.employeeCode,
      employee.workEmail,
      employee.phone,
      employee.designation,
      employee.department,
      role,
      employee.effectiveStatus
    ].map((value) => csvCell(value as string | number | null)).join(",");
  });
  return [header.map((value) => csvCell(value)).join(","), ...rows].join("\r\n");
}

export async function addEmployeeAssignment(
  employeeId: number,
  input: { siteId: number; effectiveFrom?: string; effectiveTo?: string },
  actorUserId: number
) {
  const [duplicateRows] = await getPool().execute(
    "SELECT id FROM site_assignments WHERE employee_id = ? AND site_id = ? AND status = 'active' LIMIT 1",
    [employeeId, input.siteId]
  );
  if ((duplicateRows as Array<{ id: number }>).length) throw new Error("DUPLICATE_ASSIGNMENT");
  return createAssignment({
    employeeId,
    siteId: input.siteId,
    effectiveFrom: input.effectiveFrom,
    effectiveTo: input.effectiveTo
  }, actorUserId);
}

export async function updateEmployeeAssignment(
  id: number,
  input: { status?: "active" | "inactive"; effectiveFrom?: string; effectiveTo?: string },
  actorUserId: number
) {
  const existing = await getAssignmentById(id);
  if (!existing) return null;
  if (input.status === "active") {
    const [duplicateRows] = await getPool().execute(
      "SELECT id FROM site_assignments WHERE employee_id = ? AND site_id = ? AND status = 'active' AND id <> ? LIMIT 1",
      [existing.employeeId, existing.siteId, id]
    );
    if ((duplicateRows as Array<{ id: number }>).length) throw new Error("DUPLICATE_ASSIGNMENT");
  }
  return updateAssignment(id, input, actorUserId);
}
