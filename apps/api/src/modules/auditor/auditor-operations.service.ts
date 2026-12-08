import { getPool } from "../../db/pool.js";
import { getEmployeeByUserId } from "../employees/employees.service.js";

type DbRow = Record<string, unknown>;
type DbValue = string | number | boolean | Date | null;

export type AuditorDirectoryStatus = "Active" | "Pending Activation" | "Inactive" | "Suspended";
export type AttendanceStatus = "Checked In" | "Checked Out" | "Incomplete";

export interface OperationsScope {
  canViewAll: boolean;
  employeeId: number | null;
  permissions: string[];
}

export interface OperationsFilters {
  month: string;
  search?: string;
  status?: string;
  attendanceStatus?: string;
  clientId?: number;
  siteId?: number;
  employeeId?: number;
  page: number;
  pageSize: number;
  sort: string;
  direction: "asc" | "desc";
}

export interface DirectoryEntry {
  id: number;
  employeeCode: string | null;
  fullName: string;
  workEmail: string;
  phone: string | null;
  status: AuditorDirectoryStatus;
  accountStatus: string | null;
  employmentStatus: string;
  joiningDate: string | null;
  isEligible: boolean;
  isAssignable: boolean;
  assignedSites: number;
  assignedInspections: number;
  completedInspections: number;
  pendingInspections: number;
  ongoingInspections: number;
  totalVisits: number;
  lastActivityAt: string | null;
  dataIssue: string | null;
}

export interface AttendanceRow {
  checkinEventId: number;
  visitId: number;
  employeeId: number;
  auditorName: string;
  clientId: number;
  clientName: string;
  siteId: number;
  siteName: string;
  plannedStart: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  durationMinutes: number;
  attendanceStatus: AttendanceStatus;
  visitStatus: string;
  notes: string | null;
  checkInEvidenceId: number | null;
  checkOutEvidenceId: number | null;
  missingEvidence: boolean;
  locationVerified: boolean;
  geofenceStatus: string | null;
  dataIssue: string | null;
}

export interface VisitRow {
  id: number;
  employeeId: number;
  auditorName: string;
  clientId: number;
  clientName: string;
  siteId: number;
  siteName: string;
  plannedStart: string;
  plannedEnd: string;
  actualStart: string | null;
  actualEnd: string | null;
  visitStatus: string;
  displayStatus: string;
  purpose: string | null;
  notes: string | null;
  inspectionId: number | null;
  inspectionStatus: string | null;
  reportId: number | null;
  reportNumber: string | null;
  reportStatus: string | null;
  reportDisplayStatus: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  canView: boolean;
  canEdit: boolean;
  canReassign: boolean;
  canCancel: boolean;
  canOpenInspection: boolean;
  dataIssue: string | null;
}

export interface InspectionRow {
  id: number;
  visitId: number | null;
  employeeId: number;
  auditorName: string;
  clientId: number;
  clientName: string;
  siteId: number;
  siteName: string;
  inspectionDate: string;
  inspectionStatus: string;
  inspectionDisplayStatus: string;
  submittedAt: string | null;
  reportId: number | null;
  reportNumber: string | null;
  reportRevisionId: number | null;
  reportStatus: string | null;
  reportDisplayStatus: string;
  reportGenerated: boolean;
  canGenerateReport: boolean;
  canViewReport: boolean;
  summary: string | null;
}

export interface AttendanceSummary {
  totalScheduledVisits: number;
  completedAttendances: number;
  currentlyCheckedIn: number;
  incompleteVisits: number;
  cancelledVisits: number;
  missedVisits: number;
  offCycleAttendanceRecords: number;
  auditorsWithAttendance: number;
}

function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}

function number(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function localDate(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  return raw.includes("T") ? raw : raw.replace(" ", "T");
}

function monthBounds(month: string): { from: string; to: string } {
  const [year, monthPart] = month.split("-").map(Number);
  const from = new Date(Date.UTC(year ?? 1970, (monthPart ?? 1) - 1, 1));
  const to = new Date(Date.UTC(year ?? 1970, monthPart ?? 1, 1));
  return {
    from: `${from.toISOString().slice(0, 10)} 00:00:00`,
    to: `${to.toISOString().slice(0, 10)} 00:00:00`
  };
}

function monthKeys(month: string, count: number): string[] {
  const [year, monthPart] = month.split("-").map(Number);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(year ?? 1970, (monthPart ?? 1) - 1 - (count - 1 - index), 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

function rate(numerator: number, denominator: number): number | null {
  return denominator > 0 ? Math.round((numerator / denominator) * 1000) / 10 : null;
}

function normalizeStatus(row: DbRow): AuditorDirectoryStatus {
  const account = text(row.accountStatus);
  if (account === "pending_activation") return "Pending Activation";
  if (account === "locked" || account === "disabled") return "Suspended";
  if (text(row.employmentStatus) !== "active") return "Inactive";
  if (!number(row.auditorEligible) && !number(row.hasAuditorRole)) return "Inactive";
  if (account && account !== "active") return "Suspended";
  return "Active";
}

function scopeAndFilters(scope: OperationsScope, filters: OperationsFilters, employeeColumn: string, clientColumn: string, siteColumn: string): { sql: string; values: DbValue[] } {
  const clauses: string[] = [];
  const values: DbValue[] = [];
  if (!scope.canViewAll && scope.employeeId !== null) {
    clauses.push(`${employeeColumn} = ?`);
    values.push(scope.employeeId);
  }
  if (filters.employeeId) {
    clauses.push(`${employeeColumn} = ?`);
    values.push(filters.employeeId);
  }
  if (filters.clientId) {
    clauses.push(`${clientColumn} = ?`);
    values.push(filters.clientId);
  }
  if (filters.siteId) {
    clauses.push(`${siteColumn} = ?`);
    values.push(filters.siteId);
  }
  return { sql: clauses.length ? ` AND ${clauses.join(" AND ")}` : "", values };
}

function monthClause(column: string, bounds: { from: string; to: string }): { sql: string; values: string[] } {
  return { sql: ` AND ${column} >= ? AND ${column} < ?`, values: [bounds.from, bounds.to] };
}

function attendanceCase(checkInColumn: string, checkOutColumn: string): string {
  return `CASE WHEN ${checkOutColumn} IS NOT NULL THEN 'Checked Out' WHEN ${checkInColumn} IS NOT NULL THEN 'Checked In' ELSE 'Incomplete' END`;
}

function dateIssue(plannedStart: string | null, checkInAt: string | null, checkOutAt: string | null): string | null {
  if (plannedStart && checkOutAt && checkOutAt.slice(0, 10) < plannedStart.slice(0, 10)) return "Checked out before the scheduled visit date.";
  if (plannedStart && checkInAt && checkInAt.slice(0, 10) < plannedStart.slice(0, 10)) return "Checked in before the scheduled visit date.";
  return null;
}

async function auditorRows(filters: OperationsFilters, scope: OperationsScope): Promise<DbRow[]> {
  const pool = getPool();
  const bounds = monthBounds(filters.month);
  const visitScope = scopeAndFilters(scope, filters, "v.employee_id", "c.id", "s.id");
  const inspectionScope = scopeAndFilters(scope, filters, "i.employee_id", "c.id", "s.id");
  const assignmentScope = scopeAndFilters(scope, filters, "a.employee_id", "c.id", "s.id");
  const scopeClause = scope.canViewAll || scope.employeeId === null ? "" : " AND e.id = ?";
  const scopeValues = scope.canViewAll || scope.employeeId === null ? [] : [scope.employeeId];
  const employeeFilter = filters.employeeId ? " AND e.id = ?" : "";
  if (filters.employeeId) scopeValues.push(filters.employeeId);
  const [rows] = await pool.execute(
    `SELECT e.id, e.employee_code AS employeeCode, e.full_name AS fullName, e.work_email AS workEmail,
            e.phone, e.joining_date AS joiningDate, e.auditor_eligible AS auditorEligible,
            e.employment_status AS employmentStatus, u.account_status AS accountStatus,
            EXISTS (
              SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
              WHERE ur.user_id = e.user_id AND r.role_key = 'auditor' AND r.is_active = 1
            ) AS hasAuditorRole,
            (SELECT COUNT(*) FROM site_assignments a JOIN sites s ON s.id = a.site_id JOIN clients c ON c.id = s.client_id
             WHERE a.employee_id = e.id AND a.status = 'active'${assignmentScope.sql}) AS assignedSites,
            (SELECT COUNT(*) FROM inspections i JOIN sites s ON s.id = i.site_id JOIN clients c ON c.id = s.client_id
             WHERE i.employee_id = e.id AND i.inspection_date >= ? AND i.inspection_date < ?${inspectionScope.sql}) AS assignedInspections,
            (SELECT COUNT(*) FROM inspections i JOIN sites s ON s.id = i.site_id JOIN clients c ON c.id = s.client_id
             WHERE i.employee_id = e.id AND i.inspection_date >= ? AND i.inspection_date < ? AND i.status IN ('submitted','amended')${inspectionScope.sql}) AS completedInspections,
            (SELECT COUNT(*) FROM inspections i JOIN sites s ON s.id = i.site_id JOIN clients c ON c.id = s.client_id
             WHERE i.employee_id = e.id AND i.inspection_date >= ? AND i.inspection_date < ? AND i.status = 'draft'${inspectionScope.sql}) AS pendingInspections,
            (SELECT COUNT(*) FROM inspections i JOIN sites s ON s.id = i.site_id JOIN clients c ON c.id = s.client_id
             WHERE i.employee_id = e.id AND i.inspection_date >= ? AND i.inspection_date < ? AND i.status = 'draft'
               AND EXISTS (SELECT 1 FROM checkin_events ce WHERE ce.visit_id = i.visit_id AND ce.event_type = 'check_in')${inspectionScope.sql}) AS ongoingInspections,
            (SELECT COUNT(*) FROM site_visits v JOIN sites s ON s.id = v.site_id JOIN clients c ON c.id = s.client_id
             WHERE v.employee_id = e.id AND v.planned_start >= ? AND v.planned_start < ?${visitScope.sql}) AS totalVisits,
            GREATEST(
              COALESCE((SELECT MAX(ce.server_recorded_at) FROM checkin_events ce WHERE ce.employee_id = e.id AND ce.server_recorded_at < ?), '1970-01-01'),
              COALESCE((SELECT MAX(i.submitted_at) FROM inspections i WHERE i.employee_id = e.id AND i.submitted_at < ?), '1970-01-01'),
              COALESCE((SELECT MAX(ae.occurred_at) FROM audit_events ae JOIN users u ON u.id = ae.actor_user_id WHERE u.id = e.user_id AND ae.occurred_at < ?), '1970-01-01')
            ) AS lastActivityAt,
            CASE WHEN EXISTS (
              SELECT 1 FROM site_visits v JOIN sites s ON s.id = v.site_id JOIN clients c ON c.id = s.client_id
              WHERE v.employee_id = e.id AND v.planned_start >= ?${visitScope.sql}
            ) OR EXISTS (
              SELECT 1 FROM inspections i JOIN sites s ON s.id = i.site_id JOIN clients c ON c.id = s.client_id
              WHERE i.employee_id = e.id AND i.inspection_date >= ?${inspectionScope.sql}
            ) THEN 'Future-dated records are excluded from last activity.' ELSE NULL END AS dataIssue
     FROM employees e
     LEFT JOIN users u ON u.id = e.user_id
     WHERE (e.auditor_eligible = 1 OR EXISTS (
       SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
       WHERE ur.user_id = e.user_id AND r.role_key = 'auditor' AND r.is_active = 1
     ))${scopeClause}${employeeFilter}
     ORDER BY e.full_name`,
    [
      ...assignmentScope.values,
      bounds.from, bounds.to, ...inspectionScope.values,
      bounds.from, bounds.to, ...inspectionScope.values,
      bounds.from, bounds.to, ...inspectionScope.values,
      bounds.from, bounds.to, ...inspectionScope.values,
      bounds.from, bounds.to, ...visitScope.values,
      bounds.to, bounds.to, bounds.to,
      bounds.to, ...visitScope.values,
      bounds.to, ...inspectionScope.values,
      ...scopeValues
    ]
  );
  return rows as DbRow[];
}

function mapDirectory(row: DbRow): DirectoryEntry {
  const status = normalizeStatus(row);
  const last = localDate(row.lastActivityAt);
  return {
    id: number(row.id),
    employeeCode: text(row.employeeCode),
    fullName: String(row.fullName ?? ""),
    workEmail: String(row.workEmail ?? ""),
    phone: text(row.phone),
    status,
    accountStatus: text(row.accountStatus),
    employmentStatus: String(row.employmentStatus ?? "inactive"),
    joiningDate: text(row.joiningDate),
    isEligible: Boolean(number(row.auditorEligible) || number(row.hasAuditorRole)),
    isAssignable: status === "Active",
    assignedSites: number(row.assignedSites),
    assignedInspections: number(row.assignedInspections),
    completedInspections: number(row.completedInspections),
    pendingInspections: number(row.pendingInspections),
    ongoingInspections: number(row.ongoingInspections),
    totalVisits: number(row.totalVisits),
    lastActivityAt: last && !last.startsWith("1970-01-01") ? last : null,
    dataIssue: text(row.dataIssue)
  };
}

function statusRank(status: AuditorDirectoryStatus): number {
  if (status === "Active") return 0;
  if (status === "Pending Activation") return 1;
  if (status === "Suspended") return 2;
  return 3;
}

function compareValue(left: unknown, right: unknown): number {
  const a = left === null || left === undefined ? "" : String(left);
  const b = right === null || right === undefined ? "" : String(right);
  const numericA = Number(a);
  const numericB = Number(b);
  if (a && b && Number.isFinite(numericA) && Number.isFinite(numericB)) return numericA - numericB;
  return a.localeCompare(b);
}

export async function getAuditorDirectory(filters: OperationsFilters, scope: OperationsScope): Promise<{ items: DirectoryEntry[]; total: number; page: number; pageSize: number }> {
  const query = filters.search?.trim().toLowerCase() ?? "";
  let items = (await auditorRows(filters, scope)).map(mapDirectory).filter((item) => {
    if (filters.status && filters.status !== "all" && item.status.toLowerCase() !== filters.status.toLowerCase()) return false;
    if (!query) return true;
    return `${item.fullName} ${item.workEmail} ${item.phone ?? ""} ${item.employeeCode ?? ""}`.toLowerCase().includes(query);
  });
  const sortKey = filters.sort;
  items = items.sort((a, b) => {
    let result: number;
    if (sortKey === "status") result = statusRank(a.status) - statusRank(b.status) || a.fullName.localeCompare(b.fullName);
    else if (sortKey === "name") result = a.fullName.localeCompare(b.fullName);
    else result = compareValue((a as unknown as DbRow)[sortKey], (b as unknown as DbRow)[sortKey]);
    return filters.direction === "desc" ? -result : result;
  });
  const total = items.length;
  const start = (filters.page - 1) * filters.pageSize;
  return { items: items.slice(start, start + filters.pageSize), total, page: filters.page, pageSize: filters.pageSize };
}

export async function getOperationsOverview(filters: OperationsFilters, scope: OperationsScope) {
  const pool = getPool();
  const bounds = monthBounds(filters.month);
  const auditors = (await auditorRows(filters, scope)).map(mapDirectory);
  const inspectionFilter = scopeAndFilters(scope, filters, "i.employee_id", "c.id", "s.id");
  const inspectionMonth = monthClause("i.inspection_date", bounds);
  const [inspectionRows] = await pool.execute(
    `SELECT COUNT(*) AS assignedInspections,
            SUM(CASE WHEN i.status = 'draft' AND EXISTS (
              SELECT 1 FROM checkin_events ce WHERE ce.visit_id = i.visit_id AND ce.event_type = 'check_in'
            ) THEN 1 ELSE 0 END) AS ongoingInspections,
            SUM(CASE WHEN i.status IN ('submitted','amended') THEN 1 ELSE 0 END) AS completedInspections,
            SUM(CASE WHEN i.status = 'draft' THEN 1 ELSE 0 END) AS pendingSubmissions
     FROM inspections i
     JOIN sites s ON s.id = i.site_id
     JOIN clients c ON c.id = s.client_id
     WHERE 1 = 1${inspectionMonth.sql}${inspectionFilter.sql}`,
    [...inspectionMonth.values, ...inspectionFilter.values]
  );
  const visitFilter = scopeAndFilters(scope, filters, "v.employee_id", "c.id", "s.id");
  const visitMonth = monthClause("v.planned_start", bounds);
  const [visitRows] = await pool.execute(
    `SELECT COUNT(*) AS totalVisits,
            SUM(CASE WHEN v.status = 'scheduled' THEN 1 ELSE 0 END) AS scheduledVisits,
            SUM(CASE WHEN v.status = 'in_progress' THEN 1 ELSE 0 END) AS inProgressVisits,
            SUM(CASE WHEN v.status = 'completed' THEN 1 ELSE 0 END) AS completedVisits,
            SUM(CASE WHEN v.status IN ('cancelled','no_show') THEN 1 ELSE 0 END) AS closedVisits
     FROM site_visits v
     JOIN sites s ON s.id = v.site_id
     JOIN clients c ON c.id = s.client_id
     WHERE 1 = 1${visitMonth.sql}${visitFilter.sql}`,
    [...visitMonth.values, ...visitFilter.values]
  );
  const inspection = (inspectionRows as DbRow[])[0] ?? {};
  const visits = (visitRows as DbRow[])[0] ?? {};
  return {
    kpis: {
      totalAuditors: auditors.length,
      activeAuditors: auditors.filter((item) => item.status === "Active").length,
      assignedInspections: number(inspection.assignedInspections),
      ongoingInspections: number(inspection.ongoingInspections),
      completedInspections: number(inspection.completedInspections),
      pendingSubmissions: number(inspection.pendingSubmissions)
    },
    definitions: {
      totalAuditors: "Employees with an auditor role or auditor eligibility, scoped by client and site when selected.",
      activeAuditors: "Auditor records with an active account, active employment and active auditor role or eligibility.",
      assignedInspections: "Inspection records dated in the selected month for in-scope auditors.",
      ongoingInspections: "Draft inspections with a recorded check-in. This is a subset of pending submissions, not an additional submission category.",
      completedInspections: "Inspections submitted or amended in the selected month; report generation is reported separately.",
      pendingSubmissions: "Draft inspections not yet submitted in the selected month."
    },
    visitSummary: {
      totalVisits: number(visits.totalVisits),
      scheduledVisits: number(visits.scheduledVisits),
      inProgressVisits: number(visits.inProgressVisits),
      completedVisits: number(visits.completedVisits),
      closedVisits: number(visits.closedVisits)
    },
    capabilities: {
      canViewAll: scope.canViewAll,
      month: filters.month
    }
  };
}

export async function getOperationsAttendance(filters: OperationsFilters, scope: OperationsScope): Promise<{ items: AttendanceRow[]; total: number; page: number; pageSize: number; summary: AttendanceSummary }> {
  const pool = getPool();
  const bounds = monthBounds(filters.month);
  const filter = scopeAndFilters(scope, filters, "v.employee_id", "c.id", "s.id");
  const month = monthClause("v.planned_start", bounds);
  const status = attendanceCase("ci.id", "co.id");
  const statusFilter = filters.attendanceStatus ? ` AND ${status} = ?` : "";
  const statusValue = filters.attendanceStatus ? [filters.attendanceStatus] : [];
  const where = `WHERE v.status NOT IN ('cancelled','no_show')${month.sql}${filter.sql}${statusFilter}`;
  const values = [...month.values, ...filter.values, ...statusValue];
  const [countRows] = await pool.execute(`SELECT COUNT(*) AS total FROM site_visits v JOIN sites s ON s.id = v.site_id JOIN clients c ON c.id = s.client_id LEFT JOIN checkin_events ci ON ci.visit_id = v.id AND ci.event_type = 'check_in' LEFT JOIN checkin_events co ON co.visit_id = v.id AND co.event_type = 'check_out' ${where}`, values);
  const total = number((countRows as DbRow[])[0]?.total);
  const offset = (filters.page - 1) * filters.pageSize;
  const [rows] = await pool.execute(
    `SELECT v.id AS visitId, v.employee_id AS employeeId, v.status AS visitStatus, v.notes,
            e.full_name AS auditorName, c.id AS clientId, c.name AS clientName,
            s.id AS siteId, s.name AS siteName,
            DATE_FORMAT(v.planned_start, '%Y-%m-%dT%H:%i:%sZ') AS plannedStart,
            ci.id AS checkinEventId, DATE_FORMAT(ci.server_recorded_at, '%Y-%m-%dT%H:%i:%sZ') AS checkInAt,
            DATE_FORMAT(co.server_recorded_at, '%Y-%m-%dT%H:%i:%sZ') AS checkOutAt,
            TIMESTAMPDIFF(SECOND, ci.server_recorded_at, co.server_recorded_at) / 60.0 AS durationMinutes,
            ci.location_verified AS locationVerified, ci.geofence_status AS geofenceStatus,
            (SELECT ef.id FROM evidence_files ef WHERE ef.checkin_event_id = ci.id AND ef.evidence_type = 'check_in' LIMIT 1) AS checkInEvidenceId,
            (SELECT ef.id FROM evidence_files ef WHERE ef.checkin_event_id = co.id AND ef.evidence_type = 'check_out' LIMIT 1) AS checkOutEvidenceId
     FROM site_visits v
     JOIN sites s ON s.id = v.site_id
     JOIN clients c ON c.id = s.client_id
     JOIN employees e ON e.id = v.employee_id
     LEFT JOIN checkin_events ci ON ci.visit_id = v.id AND ci.event_type = 'check_in'
     LEFT JOIN checkin_events co ON co.visit_id = v.id AND co.event_type = 'check_out'
     ${where}
     ORDER BY v.planned_start DESC, v.id DESC
     LIMIT ? OFFSET ?`,
    [...values, filters.pageSize, offset]
  );
  const items: AttendanceRow[] = (rows as DbRow[]).map((row) => {
    const checkInAt = localDate(row.checkInAt);
    const checkOutAt = localDate(row.checkOutAt);
    const attendanceStatus = (checkOutAt ? "Checked Out" : checkInAt ? "Checked In" : "Incomplete") as AttendanceStatus;
    const checkInEvidenceId = nullableNumber(row.checkInEvidenceId);
    const checkOutEvidenceId = nullableNumber(row.checkOutEvidenceId);
    return {
      checkinEventId: number(row.checkinEventId),
      visitId: number(row.visitId),
      employeeId: number(row.employeeId),
      auditorName: String(row.auditorName ?? ""),
      clientId: number(row.clientId),
      clientName: String(row.clientName ?? ""),
      siteId: number(row.siteId),
      siteName: String(row.siteName ?? ""),
      plannedStart: localDate(row.plannedStart) ?? "",
      checkInAt,
      checkOutAt,
      durationMinutes: number(row.durationMinutes),
      attendanceStatus,
      visitStatus: String(row.visitStatus ?? ""),
      notes: text(row.notes),
      checkInEvidenceId,
      checkOutEvidenceId,
      missingEvidence: !checkInEvidenceId || (attendanceStatus === "Checked Out" && !checkOutEvidenceId),
      locationVerified: Boolean(number(row.locationVerified)),
      geofenceStatus: text(row.geofenceStatus),
      dataIssue: dateIssue(localDate(row.plannedStart), checkInAt, checkOutAt)
    };
  });
  const [summaryDataRows] = await pool.execute(
    `SELECT
       SUM(CASE WHEN v.status NOT IN ('cancelled','no_show') THEN 1 ELSE 0 END) AS totalScheduledVisits,
       SUM(CASE WHEN v.status NOT IN ('cancelled','no_show') AND co.id IS NOT NULL THEN 1 ELSE 0 END) AS completedAttendances,
       SUM(CASE WHEN v.status NOT IN ('cancelled','no_show') AND co.id IS NULL AND ci.id IS NOT NULL THEN 1 ELSE 0 END) AS currentlyCheckedIn,
       SUM(CASE WHEN v.status NOT IN ('cancelled','no_show') AND ci.id IS NULL THEN 1 ELSE 0 END) AS incompleteVisits,
       SUM(CASE WHEN v.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelledVisits,
       SUM(CASE WHEN v.status = 'no_show' THEN 1 ELSE 0 END) AS missedVisits,
       COUNT(DISTINCT CASE WHEN ci.id IS NOT NULL AND v.status NOT IN ('cancelled','no_show') THEN v.employee_id END) AS auditorsWithAttendance
     FROM site_visits v
     JOIN sites s ON s.id = v.site_id
     JOIN clients c ON c.id = s.client_id
     LEFT JOIN checkin_events ci ON ci.visit_id = v.id AND ci.event_type = 'check_in'
     LEFT JOIN checkin_events co ON co.visit_id = v.id AND co.event_type = 'check_out'
     WHERE 1 = 1${month.sql}${filter.sql}`,
    [...month.values, ...filter.values]
  );
  const aggregate = (summaryDataRows as DbRow[])[0] ?? {};
  const [offCycleRows] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM checkin_events ci
     JOIN site_visits v ON v.id = ci.visit_id
     JOIN sites s ON s.id = v.site_id
     JOIN clients c ON c.id = s.client_id
     WHERE ci.event_type = 'check_in' AND ci.server_recorded_at >= ? AND ci.server_recorded_at < ?
       AND (v.planned_start < ? OR v.planned_start >= ?)${filter.sql.replaceAll("v.employee_id", "v.employee_id")}`,
    [bounds.from, bounds.to, bounds.from, bounds.to, ...filter.values]
  );
  const summary: AttendanceSummary = {
    totalScheduledVisits: number(aggregate.totalScheduledVisits),
    completedAttendances: number(aggregate.completedAttendances),
    currentlyCheckedIn: number(aggregate.currentlyCheckedIn),
    incompleteVisits: number(aggregate.incompleteVisits),
    cancelledVisits: number(aggregate.cancelledVisits),
    missedVisits: number(aggregate.missedVisits),
    offCycleAttendanceRecords: number((offCycleRows as DbRow[])[0]?.total),
    auditorsWithAttendance: number(aggregate.auditorsWithAttendance)
  };
  return { items, total, page: filters.page, pageSize: filters.pageSize, summary };
}

function visitDisplayStatus(row: DbRow, now: string): { displayStatus: string; dataIssue: string | null } {
  const status = text(row.visitStatus) ?? "";
  const checkInAt = localDate(row.checkInAt);
  const checkOutAt = localDate(row.checkOutAt);
  const plannedEnd = localDate(row.plannedEnd);
  const plannedStart = localDate(row.plannedStart);
  const inspectionStatus = text(row.inspectionStatus);
  let displayStatus: string;
  if (status === "cancelled") displayStatus = "Cancelled";
  else if (status === "no_show") displayStatus = "Missed";
  else if (status === "completed" || checkOutAt) displayStatus = "Completed";
  else if (status === "in_progress" || checkInAt) displayStatus = "In Progress";
  else if (plannedEnd && plannedEnd < now) displayStatus = "Missed";
  else displayStatus = "Scheduled";
  let dataIssue = dateIssue(plannedStart, checkInAt, checkOutAt);
  if (checkInAt && !checkOutAt && inspectionStatus && ["submitted", "amended"].includes(inspectionStatus)) {
    dataIssue = dataIssue ? `${dataIssue} Inspection submitted without a recorded check-out.` : "Inspection submitted without a recorded check-out.";
  }
  return { displayStatus, dataIssue };
}

export async function getOperationsVisits(filters: OperationsFilters, scope: OperationsScope): Promise<{ items: VisitRow[]; total: number; page: number; pageSize: number }> {
  const pool = getPool();
  const bounds = monthBounds(filters.month);
  const filter = scopeAndFilters(scope, filters, "v.employee_id", "c.id", "s.id");
  const month = monthClause("v.planned_start", bounds);
  const [allRows] = await pool.execute(
    `SELECT v.id, v.employee_id AS employeeId, e.full_name AS auditorName,
            c.id AS clientId, c.name AS clientName, s.id AS siteId, s.name AS siteName,
            DATE_FORMAT(v.planned_start, '%Y-%m-%dT%H:%i:%sZ') AS plannedStart,
            DATE_FORMAT(v.planned_end, '%Y-%m-%dT%H:%i:%sZ') AS plannedEnd,
            DATE_FORMAT(v.actual_start, '%Y-%m-%dT%H:%i:%sZ') AS actualStart,
            DATE_FORMAT(v.actual_end, '%Y-%m-%dT%H:%i:%sZ') AS actualEnd,
            v.status AS visitStatus, v.purpose, v.notes,
            (SELECT i.id FROM inspections i WHERE i.visit_id = v.id ORDER BY i.id DESC LIMIT 1) AS inspectionId,
            (SELECT i.status FROM inspections i WHERE i.visit_id = v.id ORDER BY i.id DESC LIMIT 1) AS inspectionStatus,
            (SELECT r.id FROM reports r WHERE r.inspection_id IN (SELECT i.id FROM inspections i WHERE i.visit_id = v.id) ORDER BY r.id DESC LIMIT 1) AS reportId,
            (SELECT r.report_number FROM reports r WHERE r.inspection_id IN (SELECT i.id FROM inspections i WHERE i.visit_id = v.id) ORDER BY r.id DESC LIMIT 1) AS reportNumber,
            (SELECT r.status FROM reports r WHERE r.inspection_id IN (SELECT i.id FROM inspections i WHERE i.visit_id = v.id) ORDER BY r.id DESC LIMIT 1) AS reportStatus,
            DATE_FORMAT(ci.server_recorded_at, '%Y-%m-%dT%H:%i:%sZ') AS checkInAt,
            DATE_FORMAT(co.server_recorded_at, '%Y-%m-%dT%H:%i:%sZ') AS checkOutAt,
            DATE_FORMAT(NOW(), '%Y-%m-%dT%H:%i:%sZ') AS nowLocal
     FROM site_visits v
     JOIN sites s ON s.id = v.site_id
     JOIN clients c ON c.id = s.client_id
     JOIN employees e ON e.id = v.employee_id
     LEFT JOIN checkin_events ci ON ci.visit_id = v.id AND ci.event_type = 'check_in'
     LEFT JOIN checkin_events co ON co.visit_id = v.id AND co.event_type = 'check_out'
     WHERE 1 = 1${month.sql}${filter.sql}
     ORDER BY v.planned_start DESC, v.id DESC`,
    [...month.values, ...filter.values]
  );
  const canManage = scope.permissions.includes("site_visits.manage");
  const items: VisitRow[] = (allRows as DbRow[]).map((row) => {
    const state = visitDisplayStatus(row, localDate(row.nowLocal) ?? "");
    const reportStatus = text(row.reportStatus);
    return {
      id: number(row.id),
      employeeId: number(row.employeeId),
      auditorName: String(row.auditorName ?? ""),
      clientId: number(row.clientId),
      clientName: String(row.clientName ?? ""),
      siteId: number(row.siteId),
      siteName: String(row.siteName ?? ""),
      plannedStart: localDate(row.plannedStart) ?? "",
      plannedEnd: localDate(row.plannedEnd) ?? "",
      actualStart: localDate(row.actualStart),
      actualEnd: localDate(row.actualEnd),
      visitStatus: String(row.visitStatus ?? ""),
      displayStatus: state.displayStatus,
      purpose: text(row.purpose),
      notes: text(row.notes),
      inspectionId: nullableNumber(row.inspectionId),
      inspectionStatus: text(row.inspectionStatus),
      reportId: nullableNumber(row.reportId),
      reportNumber: text(row.reportNumber),
      reportStatus,
      reportDisplayStatus: reportDisplayStatus(reportStatus),
      checkInAt: localDate(row.checkInAt),
      checkOutAt: localDate(row.checkOutAt),
      canView: scope.canViewAll || scope.permissions.includes("site_visits.read"),
      canEdit: canManage && !["completed", "cancelled", "no_show"].includes(text(row.visitStatus) ?? ""),
      canReassign: canManage && ["scheduled", "in_progress"].includes(text(row.visitStatus) ?? ""),
      canCancel: canManage && ["scheduled", "in_progress"].includes(text(row.visitStatus) ?? ""),
      canOpenInspection: nullableNumber(row.inspectionId) !== null && (scope.permissions.includes("inspections.read") || scope.permissions.includes("inspections.read_self")),
      dataIssue: state.dataIssue
    };
  }).filter((item) => !filters.status || filters.status === "all" || item.displayStatus.toLowerCase() === filters.status.toLowerCase());
  const start = (filters.page - 1) * filters.pageSize;
  return { items: items.slice(start, start + filters.pageSize), total: items.length, page: filters.page, pageSize: filters.pageSize };
}

function reportDisplayStatus(reportStatus: string | null): string {
  if (!reportStatus) return "Not Generated";
  if (reportStatus === "issued") return "Issued";
  if (reportStatus === "approved") return "Approved";
  if (reportStatus === "submitted") return "Under Review";
  if (reportStatus === "changes_requested") return "Changes Requested";
  return "Draft";
}

function inspectionDisplayStatus(status: string, checkInAt: string | null): string {
  if (status === "submitted") return "Submitted";
  if (status === "amended") return "Amended";
  return checkInAt ? "In Progress" : "Draft";
}

export async function getOperationsInspections(filters: OperationsFilters, scope: OperationsScope): Promise<{ items: InspectionRow[]; total: number; page: number; pageSize: number; summary: Record<string, number> }> {
  const pool = getPool();
  const bounds = monthBounds(filters.month);
  const filter = scopeAndFilters(scope, filters, "i.employee_id", "c.id", "s.id");
  const month = monthClause("i.inspection_date", bounds);
  const [rows] = await pool.execute(
    `SELECT i.id, i.visit_id AS visitId, i.employee_id AS employeeId, e.full_name AS auditorName,
            c.id AS clientId, c.name AS clientName, s.id AS siteId, s.name AS siteName,
            DATE_FORMAT(i.inspection_date, '%Y-%m-%dT%H:%i:%sZ') AS inspectionDate,
            i.status AS inspectionStatus, DATE_FORMAT(i.submitted_at, '%Y-%m-%dT%H:%i:%sZ') AS submittedAt,
            r.id AS reportId, r.report_number AS reportNumber, r.current_revision_id AS reportRevisionId, r.status AS reportStatus, i.summary,
            DATE_FORMAT(ci.server_recorded_at, '%Y-%m-%dT%H:%i:%sZ') AS checkInAt
     FROM inspections i
     JOIN sites s ON s.id = i.site_id
     JOIN clients c ON c.id = s.client_id
     JOIN employees e ON e.id = i.employee_id
     LEFT JOIN reports r ON r.inspection_id = i.id AND r.id = (SELECT MAX(r2.id) FROM reports r2 WHERE r2.inspection_id = i.id)
     LEFT JOIN site_visits v ON v.id = i.visit_id
     LEFT JOIN checkin_events ci ON ci.visit_id = v.id AND ci.event_type = 'check_in'
     WHERE 1 = 1${month.sql}${filter.sql}
     ORDER BY i.inspection_date DESC, i.id DESC`,
    [...month.values, ...filter.values]
  );
  const canGenerate = scope.permissions.includes("reports.create");
  const canViewReport = scope.permissions.includes("reports.read") || scope.permissions.includes("reports.download");
  const allItems: InspectionRow[] = (rows as DbRow[]).map((row) => {
    const inspectionStatus = String(row.inspectionStatus ?? "draft");
    const reportStatus = text(row.reportStatus);
    const reportId = nullableNumber(row.reportId);
    return {
      id: number(row.id),
      visitId: nullableNumber(row.visitId),
      employeeId: number(row.employeeId),
      auditorName: String(row.auditorName ?? ""),
      clientId: number(row.clientId),
      clientName: String(row.clientName ?? ""),
      siteId: number(row.siteId),
      siteName: String(row.siteName ?? ""),
      inspectionDate: localDate(row.inspectionDate) ?? "",
      inspectionStatus,
      inspectionDisplayStatus: inspectionDisplayStatus(inspectionStatus, localDate(row.checkInAt)),
      submittedAt: localDate(row.submittedAt),
      reportId,
      reportNumber: text(row.reportNumber),
      reportRevisionId: nullableNumber(row.reportRevisionId),
      reportStatus,
      reportDisplayStatus: reportDisplayStatus(reportStatus),
      reportGenerated: reportId !== null,
      canGenerateReport: canGenerate && reportId === null && ["submitted", "amended"].includes(inspectionStatus),
      canViewReport: canViewReport && reportId !== null && nullableNumber(row.reportRevisionId) !== null,
      summary: text(row.summary)
    };
  });
  const summary = {
    total: allItems.length,
    draft: allItems.filter((item) => item.inspectionDisplayStatus === "Draft").length,
    inProgress: allItems.filter((item) => item.inspectionDisplayStatus === "In Progress").length,
    submitted: allItems.filter((item) => item.inspectionDisplayStatus === "Submitted").length,
    amended: allItems.filter((item) => item.inspectionDisplayStatus === "Amended").length,
    reportsGenerated: allItems.filter((item) => item.reportGenerated).length,
    reportsPending: allItems.filter((item) => !item.reportGenerated && ["submitted", "amended"].includes(item.inspectionStatus)).length,
    reportsIssued: allItems.filter((item) => item.reportDisplayStatus === "Issued").length
  };
  const items = allItems.filter((item) => !filters.status || filters.status === "all" || item.inspectionDisplayStatus.toLowerCase() === filters.status.toLowerCase());
  const start = (filters.page - 1) * filters.pageSize;
  return { items: items.slice(start, start + filters.pageSize), total: items.length, page: filters.page, pageSize: filters.pageSize, summary };
}

export async function getOperationsOptions(scope: OperationsScope) {
  const pool = getPool();
  const [clientRows] = await pool.execute("SELECT id, name FROM clients WHERE is_active = 1 ORDER BY name");
  const [siteRows] = await pool.execute(
    `SELECT s.id, s.name, s.client_id AS clientId
     FROM sites s JOIN clients c ON c.id = s.client_id
     WHERE s.is_active = 1 AND c.is_active = 1 ORDER BY c.name, s.name`
  );
  const currentMonth = new Date().toISOString().slice(0, 7);
  const auditors = (await auditorRows({ month: currentMonth, page: 1, pageSize: 200, sort: "name", direction: "asc" }, scope)).map(mapDirectory).filter((item) => item.isAssignable);
  return {
    clients: (clientRows as DbRow[]).map((row) => ({ id: number(row.id), name: String(row.name ?? "") })),
    sites: (siteRows as DbRow[]).map((row) => ({ id: number(row.id), name: String(row.name ?? ""), clientId: number(row.clientId) })),
    auditors
  };
}

export async function getOperationsAnalytics(filters: OperationsFilters, scope: OperationsScope) {
  const pool = getPool();
  const bounds = monthBounds(filters.month);
  const inspectionFilter = scopeAndFilters(scope, filters, "i.employee_id", "c.id", "s.id");
  const inspectionMonth = monthClause("i.inspection_date", bounds);
  const visitFilter = scopeAndFilters(scope, filters, "v.employee_id", "c.id", "s.id");
  const visitMonth = monthClause("v.planned_start", bounds);
  const employeeScope = scope.canViewAll || scope.employeeId === null ? "" : " AND e.id = ?";
  const employeeScopeValues: DbValue[] = scope.canViewAll || scope.employeeId === null ? [] : [scope.employeeId];
  if (filters.employeeId) {
    employeeScopeValues.push(filters.employeeId);
  }
  const employeeFilter = filters.employeeId ? " AND e.id = ?" : "";
  const [inspectionRows] = await pool.execute(
    `SELECT
       COUNT(*) AS assigned,
       SUM(CASE WHEN i.status IN ('submitted','amended') THEN 1 ELSE 0 END) AS completed,
       SUM(CASE WHEN i.status = 'draft' THEN 1 ELSE 0 END) AS pending,
       SUM(CASE WHEN i.status = 'draft' AND EXISTS (SELECT 1 FROM checkin_events ce WHERE ce.visit_id = i.visit_id AND ce.event_type = 'check_in') THEN 1 ELSE 0 END) AS ongoing
     FROM inspections i JOIN sites s ON s.id = i.site_id JOIN clients c ON c.id = s.client_id
     WHERE 1 = 1${inspectionMonth.sql}${inspectionFilter.sql}`,
    [...inspectionMonth.values, ...inspectionFilter.values]
  );
  const [visitRows] = await pool.execute(
    `SELECT
       SUM(CASE WHEN v.status NOT IN ('cancelled','no_show') THEN 1 ELSE 0 END) AS scheduled,
       SUM(CASE WHEN co.id IS NOT NULL THEN 1 ELSE 0 END) AS attended,
       SUM(CASE WHEN ci.id IS NOT NULL AND co.id IS NULL AND v.status NOT IN ('cancelled','no_show') THEN 1 ELSE 0 END) AS checkedIn,
       SUM(CASE WHEN ci.id IS NULL AND v.status NOT IN ('cancelled','no_show') THEN 1 ELSE 0 END) AS incomplete,
       SUM(CASE WHEN v.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
       SUM(CASE WHEN v.status = 'no_show' THEN 1 ELSE 0 END) AS missed
     FROM site_visits v
     JOIN sites s ON s.id = v.site_id JOIN clients c ON c.id = s.client_id
     LEFT JOIN checkin_events ci ON ci.visit_id = v.id AND ci.event_type = 'check_in'
     LEFT JOIN checkin_events co ON co.visit_id = v.id AND co.event_type = 'check_out'
     WHERE 1 = 1${visitMonth.sql}${visitFilter.sql}`,
    [...visitMonth.values, ...visitFilter.values]
  );
  const [auditorRowsData] = await pool.execute(
    `SELECT e.id AS employeeId, e.full_name AS auditorName,
            (SELECT COUNT(*) FROM inspections i JOIN sites s ON s.id = i.site_id JOIN clients c ON c.id = s.client_id
             WHERE i.employee_id = e.id AND i.inspection_date >= ? AND i.inspection_date < ?${inspectionFilter.sql}) AS assigned,
            (SELECT COUNT(*) FROM inspections i JOIN sites s ON s.id = i.site_id JOIN clients c ON c.id = s.client_id
             WHERE i.employee_id = e.id AND i.inspection_date >= ? AND i.inspection_date < ? AND i.status IN ('submitted','amended')${inspectionFilter.sql}) AS completed,
            (SELECT COUNT(*) FROM inspections i JOIN sites s ON s.id = i.site_id JOIN clients c ON c.id = s.client_id
             WHERE i.employee_id = e.id AND i.inspection_date >= ? AND i.inspection_date < ? AND i.status = 'draft'${inspectionFilter.sql}) AS pending,
            (SELECT COUNT(*) FROM site_visits v JOIN sites s ON s.id = v.site_id JOIN clients c ON c.id = s.client_id
             WHERE v.employee_id = e.id AND v.planned_start >= ? AND v.planned_start < ? AND v.status NOT IN ('cancelled','no_show')${visitFilter.sql}) AS scheduled,
            (SELECT COUNT(*) FROM site_visits v JOIN sites s ON s.id = v.site_id JOIN clients c ON c.id = s.client_id
             JOIN checkin_events ci ON ci.visit_id = v.id AND ci.event_type = 'check_in'
             WHERE v.employee_id = e.id AND v.planned_start >= ? AND v.planned_start < ?${visitFilter.sql}) AS attended
      FROM employees e
      WHERE (e.auditor_eligible = 1 OR EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = e.user_id AND r.role_key = 'auditor' AND r.is_active = 1))${employeeScope}${employeeFilter}`,
     [
       bounds.from, bounds.to, ...inspectionFilter.values,
       bounds.from, bounds.to, ...inspectionFilter.values,
       bounds.from, bounds.to, ...inspectionFilter.values,
       bounds.from, bounds.to, ...visitFilter.values,
       bounds.from, bounds.to, ...visitFilter.values,
       ...employeeScopeValues
     ]
  );
  const keys = monthKeys(filters.month, 6);
  const trend: Array<{ month: string; assigned: number; completed: number }> = [];
  for (const key of keys) {
    const range = monthBounds(key);
    const [trendRows] = await pool.execute(
      `SELECT COUNT(*) AS assigned, SUM(CASE WHEN i.status IN ('submitted','amended') THEN 1 ELSE 0 END) AS completed
       FROM inspections i JOIN sites s ON s.id = i.site_id JOIN clients c ON c.id = s.client_id
       WHERE i.inspection_date >= ? AND i.inspection_date < ?${inspectionFilter.sql}`,
      [range.from, range.to, ...inspectionFilter.values]
    );
    const row = (trendRows as DbRow[])[0] ?? {};
    trend.push({ month: key, assigned: number(row.assigned), completed: number(row.completed) });
  }
  const inspection = (inspectionRows as DbRow[])[0] ?? {};
  const visit = (visitRows as DbRow[])[0] ?? {};
  const [reportRows] = await pool.execute(
    `SELECT
       SUM(CASE WHEN r.id IS NOT NULL THEN 1 ELSE 0 END) AS generated,
       SUM(CASE WHEN r.status = 'issued' THEN 1 ELSE 0 END) AS issued,
       SUM(CASE WHEN r.id IS NULL AND i.status IN ('submitted','amended') THEN 1 ELSE 0 END) AS pending
     FROM inspections i
     JOIN sites s ON s.id = i.site_id JOIN clients c ON c.id = s.client_id
     LEFT JOIN reports r ON r.inspection_id = i.id AND r.id = (SELECT MAX(r2.id) FROM reports r2 WHERE r2.inspection_id = i.id)
     WHERE 1 = 1${inspectionMonth.sql}${inspectionFilter.sql}`,
    [...inspectionMonth.values, ...inspectionFilter.values]
  );
  const report = (reportRows as DbRow[])[0] ?? {};
  return {
    inspection: {
      assigned: number(inspection.assigned),
      completed: number(inspection.completed),
      pending: number(inspection.pending),
      ongoing: number(inspection.ongoing),
      completionRate: rate(number(inspection.completed), number(inspection.assigned)),
      monthlyTrend: trend
    },
    attendance: {
      scheduled: number(visit.scheduled),
      attended: number(visit.attended),
      checkedIn: number(visit.checkedIn),
      incomplete: number(visit.incomplete),
      cancelled: number(visit.cancelled),
      missed: number(visit.missed),
      completionRate: rate(number(visit.attended), number(visit.scheduled))
    },
    auditors: (auditorRowsData as DbRow[]).map((row) => ({
      employeeId: number(row.employeeId),
      auditorName: String(row.auditorName ?? ""),
      assigned: number(row.assigned),
      completed: number(row.completed),
      pending: number(row.pending),
      scheduled: number(row.scheduled),
      attended: number(row.attended)
    })),
    reporting: {
      generated: number(report.generated),
      issued: number(report.issued),
      pending: number(report.pending),
      generationRate: rate(number(report.generated), number(inspection.completed))
    }
  };
}

export async function getAuditorOperationsProfile(employeeId: number, scope: OperationsScope, filters?: OperationsFilters) {
  if (!scope.canViewAll && scope.employeeId !== employeeId) throw new Error("FORBIDDEN");
  const effectiveFilters: OperationsFilters = filters ?? {
    month: new Date().toISOString().slice(0, 7),
    page: 1,
    pageSize: 50,
    sort: "name",
    direction: "asc"
  };
  const auditor = (await auditorRows(effectiveFilters, scope)).map(mapDirectory).find((item) => item.id === employeeId);
  if (!auditor) throw new Error("AUDITOR_NOT_FOUND");
  const pool = getPool();
  const bounds = monthBounds(effectiveFilters.month);
  const [assignmentRows] = await pool.execute(
    `SELECT a.id, a.status, a.effective_from AS effectiveFrom, a.effective_to AS effectiveTo,
            s.id AS siteId, s.name AS siteName, c.id AS clientId, c.name AS clientName
     FROM site_assignments a
     JOIN sites s ON s.id = a.site_id
     JOIN clients c ON c.id = s.client_id
     WHERE a.employee_id = ? ORDER BY a.status, c.name, s.name`,
    [employeeId]
  );
  const [attendanceRows] = await pool.execute(
    `SELECT ci.id AS checkinEventId, ci.visit_id AS visitId,
            DATE_FORMAT(v.planned_start, '%Y-%m-%dT%H:%i:%sZ') AS plannedStart,
            DATE_FORMAT(ci.server_recorded_at, '%Y-%m-%dT%H:%i:%sZ') AS checkInAt,
            DATE_FORMAT(co.server_recorded_at, '%Y-%m-%dT%H:%i:%sZ') AS checkOutAt,
            c.name AS clientName, s.name AS siteName, v.status AS visitStatus, v.notes,
            (SELECT ef.id FROM evidence_files ef WHERE ef.checkin_event_id = ci.id AND ef.evidence_type = 'check_in' LIMIT 1) AS checkInEvidenceId,
            (SELECT ef.id FROM evidence_files ef WHERE ef.checkin_event_id = co.id AND ef.evidence_type = 'check_out' LIMIT 1) AS checkOutEvidenceId
     FROM checkin_events ci
     JOIN site_visits v ON v.id = ci.visit_id
     JOIN sites s ON s.id = v.site_id
     JOIN clients c ON c.id = s.client_id
     LEFT JOIN checkin_events co ON co.visit_id = v.id AND co.event_type = 'check_out'
     WHERE ci.event_type = 'check_in' AND ci.employee_id = ? AND ci.server_recorded_at >= ? AND ci.server_recorded_at < ?
     ORDER BY ci.server_recorded_at DESC LIMIT 100`,
    [employeeId, bounds.from, bounds.to]
  );
  const [visitRows] = await pool.execute(
    `SELECT v.id, DATE_FORMAT(v.planned_start, '%Y-%m-%dT%H:%i:%sZ') AS plannedStart,
            v.status, v.purpose, c.name AS clientName, s.name AS siteName
     FROM site_visits v JOIN sites s ON s.id = v.site_id JOIN clients c ON c.id = s.client_id
     WHERE v.employee_id = ? AND v.planned_start >= ? AND v.planned_start < ?
     ORDER BY v.planned_start DESC LIMIT 100`,
    [employeeId, bounds.from, bounds.to]
  );
  const [inspectionRows] = await pool.execute(
    `SELECT i.id, i.visit_id AS visitId, DATE_FORMAT(i.inspection_date, '%Y-%m-%dT%H:%i:%sZ') AS inspectionDate,
            i.status AS inspectionStatus, DATE_FORMAT(i.submitted_at, '%Y-%m-%dT%H:%i:%sZ') AS submittedAt,
            c.name AS clientName, s.name AS siteName, r.id AS reportId, r.report_number AS reportNumber,
            r.status AS reportStatus, r.current_revision_id AS reportRevisionId
     FROM inspections i
     JOIN sites s ON s.id = i.site_id
     JOIN clients c ON c.id = s.client_id
     LEFT JOIN reports r ON r.inspection_id = i.id AND r.id = (SELECT MAX(r2.id) FROM reports r2 WHERE r2.inspection_id = i.id)
     WHERE i.employee_id = ? AND i.inspection_date >= ? AND i.inspection_date < ?
     ORDER BY i.inspection_date DESC LIMIT 100`,
    [employeeId, bounds.from, bounds.to]
  );
  const [userRows] = await pool.execute("SELECT id FROM users WHERE id = (SELECT user_id FROM employees WHERE id = ? LIMIT 1)", [employeeId]);
  const userId = number((userRows as DbRow[])[0]?.id);
  const [activityRows] = await pool.execute(
    `SELECT ae.id, ae.event_type AS eventType, ae.target_type AS targetType, ae.target_id AS targetId,
            DATE_FORMAT(ae.occurred_at, '%Y-%m-%dT%H:%i:%sZ') AS occurredAt, ae.metadata
     FROM audit_events ae
     LEFT JOIN users u ON u.id = ae.actor_user_id
     WHERE u.id = ? OR (ae.target_type = 'site_visit' AND ae.target_id IN (SELECT id FROM site_visits WHERE employee_id = ?))
     ORDER BY ae.occurred_at DESC LIMIT 50`,
    [userId || -1, employeeId]
  );
  const inspections = (inspectionRows as DbRow[]).map((row) => {
    const reportStatus = text(row.reportStatus);
    return {
      id: number(row.id),
      visitId: nullableNumber(row.visitId),
      inspectionDate: localDate(row.inspectionDate) ?? "",
      inspectionStatus: String(row.inspectionStatus ?? ""),
      inspectionDisplayStatus: inspectionDisplayStatus(String(row.inspectionStatus ?? "draft"), null),
      submittedAt: localDate(row.submittedAt),
      clientName: String(row.clientName ?? ""),
      siteName: String(row.siteName ?? ""),
      reportId: nullableNumber(row.reportId),
      reportNumber: text(row.reportNumber),
      reportRevisionId: nullableNumber(row.reportRevisionId),
      reportStatus,
      reportDisplayStatus: reportDisplayStatus(reportStatus)
    };
  });
  return {
    auditor,
    assignments: (assignmentRows as DbRow[]).map((row) => ({
      id: number(row.id),
      status: String(row.status ?? ""),
      effectiveFrom: text(row.effectiveFrom),
      effectiveTo: text(row.effectiveTo),
      siteId: number(row.siteId),
      siteName: String(row.siteName ?? ""),
      clientId: number(row.clientId),
      clientName: String(row.clientName ?? "")
    })),
    attendance: (attendanceRows as DbRow[]).map((row) => ({
      checkinEventId: number(row.checkinEventId),
      visitId: number(row.visitId),
      plannedStart: localDate(row.plannedStart) ?? "",
      checkInAt: localDate(row.checkInAt) ?? "",
      checkOutAt: localDate(row.checkOutAt),
      clientName: String(row.clientName ?? ""),
      siteName: String(row.siteName ?? ""),
      visitStatus: String(row.visitStatus ?? ""),
      notes: text(row.notes),
      checkInEvidenceId: nullableNumber(row.checkInEvidenceId),
      checkOutEvidenceId: nullableNumber(row.checkOutEvidenceId)
    })),
    scheduledVisits: (visitRows as DbRow[]).map((row) => ({
      id: number(row.id),
      plannedStart: localDate(row.plannedStart) ?? "",
      status: String(row.status ?? ""),
      purpose: text(row.purpose),
      clientName: String(row.clientName ?? ""),
      siteName: String(row.siteName ?? "")
    })),
    inspections,
    reports: inspections.filter((item) => item.reportId !== null),
    activity: (activityRows as DbRow[]).map((row) => ({
      id: number(row.id),
      eventType: String(row.eventType ?? ""),
      targetType: text(row.targetType),
      targetId: nullableNumber(row.targetId),
      occurredAt: localDate(row.occurredAt) ?? "",
      metadata: text(row.metadata)
    }))
  };
}

export async function resolveOperationsScope(userId: number, permissions: string[]): Promise<OperationsScope | null> {
  if (permissions.includes("auditor.admin.read") || (permissions.includes("site_visits.read") && permissions.includes("inspections.read"))) {
    return { canViewAll: true, employeeId: null, permissions };
  }
  if (permissions.includes("auditor.module.read") || permissions.includes("site_visits.read_self") || permissions.includes("inspections.read_self")) {
    const employee = await getEmployeeByUserId(userId);
    return { canViewAll: false, employeeId: employee?.id ?? null, permissions };
  }
  return null;
}
