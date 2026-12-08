import { getPool } from "../../db/pool.js";
import { getEmployeeByUserId } from "../employees/employees.service.js";

type DbRow = Record<string, unknown>;

export interface AuditorVisit {
  id: number;
  employeeId?: number;
  auditorName?: string;
  clientId: number;
  clientName: string;
  siteId: number;
  siteName: string;
  siteLocation: string;
  plannedStart: string;
  plannedEnd: string;
  purpose: string | null;
  visitStatus: string;
  calendarStatus: "scheduled" | "completed" | "pending" | "in_progress" | "missed" | "cancelled";
  inspectionId: number | null;
  inspectionStatus: string | null;
  checkInAt: string | null;
  checkOutAt: string | null;
  checkInEvidenceId: number | null;
  checkOutEvidenceId: number | null;
  latitude: number | null;
  longitude: number | null;
  geofenceStatus: string | null;
  distanceFromSiteMeters: number | null;
}

export interface AuditorActivity {
  type: "check_in" | "check_out" | "inspection_started" | "inspection_completed" | "inspection_pending" | "finding" | "corrective_action";
  title: string;
  detail: string;
  at: string;
  status?: string | null;
}

export interface AuditorDashboard {
  auditorName: string;
  todayKey: string;
  totalAssignedSites: number;
  todayScheduledVisits: number;
  completedInspections: number;
  pendingInspections: number;
  inProgressInspections: number;
  completedVisits: number;
  checkedIn: number;
  notCheckedIn: number;
  totalWorkingHours: number;
  todaySchedule: AuditorVisit[];
  recentActivity: AuditorActivity[];
  quickActions: Array<{ key: string; label: string }>;
}

export interface AuditorClientSite {
  clientId: number;
  clientName: string;
  clientEmail: string | null;
  clientPhone: string | null;
  clientAddress: string | null;
  clientStatus: string;
  siteCount: number;
  assignedInspectionType: string | null;
  sites: Array<{
    siteId: number;
    siteName: string;
    siteAddress: string | null;
    siteContactName: string | null;
    siteContactPhone: string | null;
    latitude: number | null;
    longitude: number | null;
    geofenceRadiusMeters: number;
    nextVisitAt: string | null;
    scheduledVisitDates: string[];
    previousInspections: Array<{ id: number; date: string; status: string; summary: string | null }>;
  }>;
}

export interface AuditorInspection {
  id: number;
  visitId: number | null;
  siteId: number;
  clientId: number;
  clientName: string;
  siteName: string;
  inspectionDate: string;
  inspectionType: string | null;
  auditorName: string;
  status: string;
  displayStatus: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  submittedAt: string | null;
  submittedByName: string | null;
  reportStatus: string | null;
  summary: string | null;
}

export interface AuditorAttendance {
  checkinEventId: number;
  visitId: number;
  clientName: string;
  siteName: string;
  checkInAt: string;
  checkOutAt: string | null;
  durationMinutes: number;
  attendanceStatus: "Checked In" | "Checked Out" | "Incomplete";
  checkInEvidenceId: number | null;
  checkOutEvidenceId: number | null;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  geofenceStatus: string | null;
  distanceFromSiteMeters: number | null;
  locationVerified: boolean;
  plannedStart: string;
}

export interface AdminAuditor {
  id: number;
  fullName: string;
  workEmail: string;
  phone: string | null;
  employmentStatus: string;
  accountStatus: string | null;
  assignedSites: number;
  assignedInspections: number;
  completedInspections: number;
  pendingInspections: number;
  totalVisits: number;
  lastActivityAt: string | null;
}

export interface AdminOverview {
  totalAuditors: number;
  activeAuditors: number;
  assignedInspections: number;
  ongoingInspections: number;
  completedInspections: number;
  pendingSubmissions: number;
  todayScheduledVisits: number;
  checkedIn: number;
  checkedOut: number;
  missedVisits: number;
  pendingInspections: number;
  auditors: AdminAuditor[];
  attendance: Array<AuditorAttendance & { auditorName: string }>;
  visits: Array<AuditorVisit & { auditorName?: string }>;
  inspectionProgress: AuditorInspection[];
}

function asString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function asNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function dbDate(value: unknown): string | null {
  const raw = value instanceof Date ? value.toISOString() : asString(value);
  if (!raw) return null;
  return raw.includes("T") ? raw : raw.replace(" ", "T");
}

const IST_OFFSET_MS = 330 * 60 * 1000;

// The database stores timestamps as UTC ("Z") and the UI renders them in IST.
// Naive date strings coming back from MySQL are treated as UTC before the offset
// is applied so that day boundaries match the web client.
function istDayKey(value: string | Date | null | undefined): string {
  if (!value) return "";
  const date = typeof value === "string"
    ? new Date(/(?:Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value}Z`)
    : value;
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function shiftDayKey(dayKey: string, delta: number): string {
  const date = new Date(`${dayKey}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return dayKey;
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

function istMonthRange(now: Date): { from: Date; to: Date } {
  const nowIst = new Date(now.getTime() + IST_OFFSET_MS);
  const year = nowIst.getUTCFullYear();
  const month = nowIst.getUTCMonth();
  return {
    from: new Date(Date.UTC(year, month, 1) - IST_OFFSET_MS),
    to: new Date(Date.UTC(year, month + 1, 1) - IST_OFFSET_MS)
  };
}

function mysqlUtc(value: Date): string {
  return value.toISOString().slice(0, 19).replace("T", " ");
}

function calendarStatus(row: AuditorVisit): AuditorVisit["calendarStatus"] {
  const now = Date.now();
  const end = new Date(row.plannedEnd).getTime();
  if (row.visitStatus === "cancelled") {
    return "cancelled";
  }
  if (row.visitStatus === "no_show" || (!Number.isNaN(end) && end < now && row.visitStatus !== "completed" && !row.checkOutAt && row.visitStatus !== "in_progress")) {
    return "missed";
  }
  if (row.visitStatus === "completed" || row.checkOutAt || ["submitted", "amended"].includes(row.inspectionStatus ?? "")) {
    return "completed";
  }
  if (row.checkInAt || row.visitStatus === "in_progress" || row.inspectionStatus === "draft") {
    return "in_progress";
  }
  return "scheduled";
}

function displayInspectionStatus(status: string | null, reportStatus: string | null, checkInAt: string | null): string {
  if (!status) return "Scheduled";
  if (status === "submitted") {
    if (reportStatus === "issued") return "Completed";
    if (reportStatus === "approved") return "Approved";
    if (["submitted", "changes_requested"].includes(reportStatus ?? "")) return "Under Review";
    return "Submitted";
  }
  if (status === "draft") return checkInAt ? "In Progress" : "Draft";
  if (status === "amended") return "Amended";
  return "Draft";
}

async function employeeIdForUser(userId: number): Promise<number> {
  const employee = await getEmployeeByUserId(userId);
  if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");
  return employee.id;
}

async function employeeName(employeeId: number): Promise<string> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT full_name FROM employees WHERE id = ? LIMIT 1", [employeeId]);
  const row = (rows as DbRow[])[0];
  return row?.full_name ? String(row.full_name) : `Employee ${employeeId}`;
}

function visitSelect(): string {
  return `
    SELECT v.id,
           v.employee_id AS employeeId,
           v.site_id AS siteId,
           DATE_FORMAT(v.planned_start, '%Y-%m-%dT%H:%i:%sZ') AS plannedStart,
           DATE_FORMAT(v.planned_end, '%Y-%m-%dT%H:%i:%sZ') AS plannedEnd,
           v.status AS visitStatus,
           v.purpose,
           c.id AS clientId,
           c.name AS clientName,
           s.id AS siteId,
           s.name AS siteName,
           TRIM(CONCAT_WS(', ', s.address, s.city, s.state, s.postal_code, s.country)) AS siteLocation,
           (SELECT i.id FROM inspections i WHERE i.visit_id = v.id ORDER BY i.id DESC LIMIT 1) AS inspectionId,
           (SELECT i.status FROM inspections i WHERE i.visit_id = v.id ORDER BY i.id DESC LIMIT 1) AS inspectionStatus,
           DATE_FORMAT(ci.server_recorded_at, '%Y-%m-%dT%H:%i:%sZ') AS checkInAt,
           DATE_FORMAT(co.server_recorded_at, '%Y-%m-%dT%H:%i:%sZ') AS checkOutAt,
            (SELECT ef.id FROM evidence_files ef WHERE ef.checkin_event_id = ci.id LIMIT 1) AS checkInEvidenceId,
            (SELECT ef.id FROM evidence_files ef WHERE ef.checkin_event_id = co.id LIMIT 1) AS checkOutEvidenceId,
            ci.latitude,
           ci.longitude,
           ci.geofence_status AS geofenceStatus,
           ci.distance_from_site_meters AS distanceFromSiteMeters,
           e.full_name AS auditorName
    FROM site_visits v
    JOIN sites s ON s.id = v.site_id
    JOIN clients c ON c.id = s.client_id
    JOIN employees e ON e.id = v.employee_id
    LEFT JOIN checkin_events ci ON ci.visit_id = v.id AND ci.event_type = 'check_in'
    LEFT JOIN checkin_events co ON co.visit_id = v.id AND co.event_type = 'check_out'`;
}

function mapVisit(row: DbRow): AuditorVisit {
  const base: AuditorVisit = {
    id: Number(row.id),
    employeeId: asNumber(row.employeeId) ?? undefined,
    clientId: Number(row.clientId),
    clientName: String(row.clientName),
    siteId: Number(row.siteId),
    siteName: String(row.siteName),
    siteLocation: asString(row.siteLocation) ?? "",
    plannedStart: dbDate(row.plannedStart) ?? "",
    plannedEnd: dbDate(row.plannedEnd) ?? "",
    purpose: asString(row.purpose),
    visitStatus: String(row.visitStatus),
    calendarStatus: "scheduled",
    inspectionId: asNumber(row.inspectionId),
    inspectionStatus: asString(row.inspectionStatus),
    checkInAt: dbDate(row.checkInAt),
    checkOutAt: dbDate(row.checkOutAt),
    checkInEvidenceId: asNumber(row.checkInEvidenceId),
    checkOutEvidenceId: asNumber(row.checkOutEvidenceId),
    latitude: asNumber(row.latitude),
    longitude: asNumber(row.longitude),
    geofenceStatus: asString(row.geofenceStatus),
    distanceFromSiteMeters: asNumber(row.distanceFromSiteMeters),
    auditorName: asString(row.auditorName) ?? undefined
  };
  base.calendarStatus = calendarStatus(base);
  return base;
}

function istDateToUtcBoundary(dayKey: string, endOfDay: boolean): string {
  const [year, month, day] = dayKey.split("-").map(Number);
  const date = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + (endOfDay ? 1 : 0)) - IST_OFFSET_MS);
  return date.toISOString().slice(0, 19).replace("T", " ");
}

export async function getAssignedVisits(
  employeeId: number,
  options: { from?: string; to?: string; filter?: string } = {}
): Promise<AuditorVisit[]> {
  const pool = getPool();
  const where = ["v.employee_id = ?"];
  const params: Array<string | number> = [employeeId];
  if (options.from) { where.push("v.planned_start >= ?"); params.push(istDateToUtcBoundary(options.from, false)); }
  if (options.to) { where.push("v.planned_start < ?"); params.push(istDateToUtcBoundary(options.to, true)); }
  const [rows] = await pool.execute(`${visitSelect()} WHERE ${where.join(" AND ")} ORDER BY v.planned_start ASC`, params);
  let visits = (rows as DbRow[]).map(mapVisit);
  const filter = options.filter ?? "all";
  if (filter === "upcoming") visits = visits.filter((v) => v.calendarStatus === "scheduled" && new Date(v.plannedStart).getTime() >= Date.now());
  if (filter === "completed") visits = visits.filter((v) => v.calendarStatus === "completed");
  if (filter === "pending" || filter === "in_progress") visits = visits.filter((v) => v.calendarStatus === "in_progress" || v.calendarStatus === "pending");
  if (filter === "missed") visits = visits.filter((v) => v.calendarStatus === "missed");
  if (filter === "cancelled") visits = visits.filter((v) => v.calendarStatus === "cancelled");
  return visits;
}

export async function getAuditorDashboard(userId: number): Promise<AuditorDashboard> {
  const employeeId = await employeeIdForUser(userId);
  const name = await employeeName(employeeId);
  const pool = getPool();
  const today = new Date();
  const todayKey = istDayKey(today);
  const month = istMonthRange(today);

  const [siteRows] = await pool.execute(
    "SELECT COUNT(DISTINCT site_id) AS total FROM site_assignments WHERE employee_id = ? AND status = 'active'",
    [employeeId]
  );
  const [inspectionRows] = await pool.execute(
    `SELECT
       SUM(CASE WHEN status IN ('submitted','amended') THEN 1 ELSE 0 END) AS completed,
       SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS pending,
       SUM(CASE WHEN status = 'draft' AND EXISTS (
         SELECT 1 FROM checkin_events ce
         WHERE ce.visit_id = inspections.visit_id AND ce.event_type = 'check_in'
       ) THEN 1 ELSE 0 END) AS inProgress
     FROM inspections WHERE employee_id = ?`,
    [employeeId]
  );
  const [completedVisitRows] = await pool.execute(
    `SELECT COUNT(*) AS total FROM site_visits v
     JOIN checkin_events co ON co.visit_id = v.id AND co.event_type = 'check_out'
     WHERE v.employee_id = ?`,
    [employeeId]
  );
  const [hoursRows] = await pool.execute(
    `SELECT COALESCE(SUM(TIMESTAMPDIFF(SECOND, ci.server_recorded_at, co.server_recorded_at)), 0) AS seconds
     FROM checkin_events ci
     JOIN checkin_events co ON co.visit_id = ci.visit_id AND co.event_type = 'check_out'
     WHERE ci.employee_id = ? AND ci.event_type = 'check_in'
       AND ci.server_recorded_at >= ? AND ci.server_recorded_at < ?`,
    [employeeId, mysqlUtc(month.from), mysqlUtc(month.to)]
  );

  // Planned visit datetimes are stored as naive wall-clock values. The web
  // client interprets them as UTC and renders them in IST, so we fetch a small
  // buffer around today and then filter by the IST day key.
  const rangeVisits = await getAssignedVisits(employeeId, {
    from: shiftDayKey(todayKey, -1),
    to: shiftDayKey(todayKey, 2)
  });
  const scheduledToday = rangeVisits.filter((visit) => istDayKey(visit.plannedStart) === todayKey);
  const attendanceToday = rangeVisits.filter((visit) => istDayKey(visit.checkInAt) === todayKey || istDayKey(visit.checkOutAt) === todayKey);
  const todaySchedule = rangeVisits.filter((visit) => scheduledToday.some((item) => item.id === visit.id) || attendanceToday.some((item) => item.id === visit.id));
  const countableToday = scheduledToday.filter((visit) => visit.visitStatus !== "cancelled");
  const checkedIn = todaySchedule.filter((visit) => visit.visitStatus !== "cancelled" && visit.checkInAt && !visit.checkOutAt && istDayKey(visit.checkInAt) === todayKey).length;

  const activityVisits = await getAssignedVisits(employeeId, {
    from: shiftDayKey(todayKey, -90),
    to: shiftDayKey(todayKey, 2)
  });

  const recentActivity: AuditorActivity[] = [];
  for (const visit of activityVisits) {
    if (visit.checkInAt) recentActivity.push({
      type: "check_in",
      title: `Checked in at ${visit.siteName}`,
      detail: `${visit.clientName} · ${visit.siteLocation || "Site location not recorded"}`,
      at: visit.checkInAt,
      status: "Checked In"
    });
    if (visit.checkOutAt) recentActivity.push({
      type: "check_out",
      title: `Checked out from ${visit.siteName}`,
      detail: `${visit.clientName} · Visit attendance completed`,
      at: visit.checkOutAt,
      status: "Completed"
    });
    if (["submitted", "amended"].includes(visit.inspectionStatus ?? "")) recentActivity.push({
      type: "inspection_completed",
      title: `Inspection submitted for ${visit.siteName}`,
      detail: `${visit.clientName} · ${visit.purpose ?? "Inspection"}`,
      at: visit.checkOutAt ?? visit.plannedStart,
      status: visit.inspectionStatus === "amended" ? "Amended" : "Submitted"
    });
    if (visit.inspectionStatus === "draft" && visit.checkInAt) recentActivity.push({
      type: "inspection_started",
      title: `Inspection started for ${visit.siteName}`,
      detail: `${visit.clientName} · ${visit.purpose ?? "Inspection"}`,
      at: visit.checkInAt,
      status: "In Progress"
    });
    if (visit.inspectionStatus === "draft" && !visit.checkInAt) recentActivity.push({
      type: "inspection_pending",
      title: `Inspection awaiting start`,
      detail: `${visit.clientName} · ${visit.siteName}`,
      at: visit.plannedStart,
      status: "Pending"
    });
  }

  const [findingRows] = await pool.execute(
    `SELECT f.id, f.title, f.status, DATE_FORMAT(f.created_at, '%Y-%m-%dT%H:%i:%sZ') AS createdAt,
            c.name AS clientName, s.name AS siteName
     FROM findings f
     JOIN inspections i ON i.id = f.inspection_id
     JOIN sites s ON s.id = i.site_id
     JOIN clients c ON c.id = s.client_id
     WHERE i.employee_id = ?
     ORDER BY f.created_at DESC LIMIT 10`,
    [employeeId]
  );
  for (const row of findingRows as DbRow[]) {
    const at = dbDate(row.createdAt);
    if (!at) continue;
    recentActivity.push({
      type: "finding",
      title: `Finding recorded: ${String(row.title)}`,
      detail: `${String(row.clientName)} · ${String(row.siteName)}`,
      at,
      status: statusLabel(String(row.status))
    });
  }

  const [correctiveRows] = await pool.execute(
    `SELECT ca.id, ca.action_text AS actionText, ca.status, DATE_FORMAT(ca.updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updatedAt,
            c.name AS clientName, s.name AS siteName
     FROM corrective_actions ca
     JOIN findings f ON f.id = ca.finding_id
     JOIN inspections i ON i.id = f.inspection_id
     JOIN sites s ON s.id = i.site_id
     JOIN clients c ON c.id = s.client_id
     WHERE i.employee_id = ?
     ORDER BY ca.updated_at DESC LIMIT 10`,
    [employeeId]
  );
  for (const row of correctiveRows as DbRow[]) {
    const at = dbDate(row.updatedAt);
    if (!at) continue;
    recentActivity.push({
      type: "corrective_action",
      title: `Corrective action updated`,
      detail: `${String(row.clientName)} · ${String(row.actionText ?? row.siteName)}`,
      at,
      status: statusLabel(String(row.status))
    });
  }

  recentActivity.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  const inspectionSummary = (inspectionRows as DbRow[])[0] ?? {};
  return {
    auditorName: name,
    todayKey,
    totalAssignedSites: Number((siteRows as DbRow[])[0]?.total ?? 0),
    todayScheduledVisits: countableToday.length,
    completedInspections: Number(inspectionSummary.completed ?? 0),
    pendingInspections: Number(inspectionSummary.pending ?? 0),
    inProgressInspections: Number(inspectionSummary.inProgress ?? 0),
    completedVisits: Number((completedVisitRows as DbRow[])[0]?.total ?? 0),
    checkedIn,
    notCheckedIn: Math.max(countableToday.length - checkedIn, 0),
    totalWorkingHours: Math.round((Number((hoursRows as DbRow[])[0]?.seconds ?? 0) / 3600) * 100) / 100,
    todaySchedule,
    recentActivity: recentActivity.slice(0, 12),
    quickActions: [
      { key: "calendar", label: "View Calendar" },
      { key: "attendance", label: "Site Attendance" },
      { key: "inspections", label: "My Inspections" },
      { key: "clients", label: "My Assigned Sites" },
      { key: "notifications", label: "Notifications" }
    ]
  };
}

function statusLabel(value: string): string {
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export async function getAssignedClientsSites(userId: number): Promise<AuditorClientSite[]> {
  const employeeId = await employeeIdForUser(userId);
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT c.id AS clientId, c.name AS clientName, c.email AS clientEmail, c.phone AS clientPhone,
            c.address AS clientAddress, c.is_active AS clientIsActive,
            s.id AS siteId, s.name AS siteName, s.address AS siteAddress,
            s.contact_name AS siteContactName, s.contact_phone AS siteContactPhone,
            s.latitude, s.longitude, s.geofence_radius_meters AS geofenceRadiusMeters,
            (SELECT COUNT(*) FROM sites sx WHERE sx.client_id = c.id) AS siteCount,
            (SELECT v.purpose FROM site_visits v WHERE v.site_id = s.id AND v.employee_id = a.employee_id ORDER BY v.planned_start DESC LIMIT 1) AS assignedInspectionType
     FROM site_assignments a
     JOIN sites s ON s.id = a.site_id
     JOIN clients c ON c.id = s.client_id
     WHERE a.employee_id = ? AND a.status = 'active'
     ORDER BY c.name, s.name`,
    [employeeId]
  );

  const typedRows = rows as DbRow[];
  const siteIds = typedRows.map((r) => Number(r.siteId));
  const inspectionsBySite = new Map<number, Array<{ id: number; date: string; status: string; summary: string | null }>>();
  const visitsBySite = new Map<number, string[]>();
  if (siteIds.length > 0) {
    const placeholders = siteIds.map(() => "?").join(",");
    const [inspectionRows] = await pool.execute(
      `SELECT id, site_id AS siteId, DATE_FORMAT(inspection_date, '%Y-%m-%dT%H:%i:%sZ') AS inspectionDate, status, summary
       FROM inspections WHERE site_id IN (${placeholders}) ORDER BY inspection_date DESC`,
      siteIds
    );
    for (const row of inspectionRows as DbRow[]) {
      const siteId = Number(row.siteId);
      const list = inspectionsBySite.get(siteId) ?? [];
      list.push({ id: Number(row.id), date: dbDate(row.inspectionDate) ?? "", status: String(row.status), summary: asString(row.summary) });
      inspectionsBySite.set(siteId, list);
    }
    const [visitRows] = await pool.execute(
      `SELECT site_id AS siteId, DATE_FORMAT(planned_start, '%Y-%m-%dT%H:%i:%sZ') AS plannedStart
       FROM site_visits WHERE site_id IN (${placeholders}) AND planned_start >= NOW() ORDER BY planned_start ASC`,
      siteIds
    );
    for (const row of visitRows as DbRow[]) {
      const siteId = Number(row.siteId);
      const list = visitsBySite.get(siteId) ?? [];
      const value = dbDate(row.plannedStart);
      if (value) list.push(value);
      visitsBySite.set(siteId, list);
    }
  }

  const clients = new Map<number, AuditorClientSite>();
  for (const row of typedRows) {
    const clientId = Number(row.clientId);
    let client = clients.get(clientId);
    if (!client) {
      client = {
        clientId,
        clientName: String(row.clientName),
        clientEmail: asString(row.clientEmail),
        clientPhone: asString(row.clientPhone),
        clientAddress: asString(row.clientAddress),
        clientStatus: Number(row.clientIsActive) === 1 ? "Active" : "Inactive",
        siteCount: Number(row.siteCount ?? 0),
        assignedInspectionType: asString(row.assignedInspectionType),
        sites: []
      };
      clients.set(clientId, client);
    }
    const siteId = Number(row.siteId);
    client.sites.push({
      siteId,
      siteName: String(row.siteName),
      siteAddress: asString(row.siteAddress),
      siteContactName: asString(row.siteContactName),
      siteContactPhone: asString(row.siteContactPhone),
      latitude: asNumber(row.latitude),
      longitude: asNumber(row.longitude),
      geofenceRadiusMeters: Number(row.geofenceRadiusMeters ?? 100),
      nextVisitAt: visitsBySite.get(siteId)?.[0] ?? null,
      scheduledVisitDates: visitsBySite.get(siteId) ?? [],
      previousInspections: inspectionsBySite.get(siteId) ?? []
    });
  }
  return Array.from(clients.values());
}

function inspectionSelect(): string {
  return `
    SELECT i.id, i.visit_id AS visitId, i.site_id AS siteId, i.status, i.summary,
           DATE_FORMAT(i.inspection_date, '%Y-%m-%dT%H:%i:%sZ') AS inspectionDate,
           DATE_FORMAT(i.submitted_at, '%Y-%m-%dT%H:%i:%sZ') AS submittedAt,
           c.id AS clientId, c.name AS clientName, s.name AS siteName,
           e.full_name AS auditorName,
           COALESCE(
             (SELECT se.full_name FROM employees se WHERE se.user_id = i.submitted_by_user_id ORDER BY se.id LIMIT 1),
             (SELECT su.email FROM users su WHERE su.id = i.submitted_by_user_id)
           ) AS submittedByName,
           (SELECT v.purpose FROM site_visits v WHERE v.id = i.visit_id LIMIT 1) AS inspectionType,
           (SELECT r.status FROM reports r WHERE r.inspection_id = i.id ORDER BY r.id DESC LIMIT 1) AS reportStatus,
           (SELECT DATE_FORMAT(ci.server_recorded_at, '%Y-%m-%dT%H:%i:%sZ')
              FROM checkin_events ci
             WHERE ci.visit_id = i.visit_id AND ci.event_type = 'check_in'
             ORDER BY ci.server_recorded_at ASC LIMIT 1) AS checkInAt,
           (SELECT DATE_FORMAT(co.server_recorded_at, '%Y-%m-%dT%H:%i:%sZ')
              FROM checkin_events co
             WHERE co.visit_id = i.visit_id AND co.event_type = 'check_out'
             ORDER BY co.server_recorded_at DESC LIMIT 1) AS checkOutAt
      FROM inspections i
      JOIN sites s ON s.id = i.site_id
      JOIN clients c ON c.id = s.client_id
      JOIN employees e ON e.id = i.employee_id`;
}

export async function getMyInspections(userId: number): Promise<AuditorInspection[]> {
  const employeeId = await employeeIdForUser(userId);
  const pool = getPool();
  const [rows] = await pool.execute(
    `${inspectionSelect()}
      WHERE i.employee_id = ?
      ORDER BY i.inspection_date DESC`,
    [employeeId]
  );
  return (rows as DbRow[]).map((row) => {
    const status = String(row.status);
    const reportStatus = asString(row.reportStatus);
    const checkInAt = dbDate(row.checkInAt);
    return {
      id: Number(row.id),
      visitId: asNumber(row.visitId),
      siteId: Number(row.siteId),
      clientId: Number(row.clientId),
      clientName: String(row.clientName),
      siteName: String(row.siteName),
      inspectionDate: dbDate(row.inspectionDate) ?? "",
      inspectionType: asString(row.inspectionType),
      auditorName: String(row.auditorName),
      status,
      displayStatus: displayInspectionStatus(status, reportStatus, checkInAt),
      checkInAt,
      checkOutAt: dbDate(row.checkOutAt),
      submittedAt: dbDate(row.submittedAt),
      submittedByName: asString(row.submittedByName),
      reportStatus,
      summary: asString(row.summary)
    };
  });
}

function attendanceSelect(): string {
  return `
    SELECT ci.id AS checkinEventId, ci.visit_id AS visitId,
           DATE_FORMAT(ci.server_recorded_at, '%Y-%m-%dT%H:%i:%sZ') AS checkInAt,
           DATE_FORMAT(co.server_recorded_at, '%Y-%m-%dT%H:%i:%sZ') AS checkOutAt,
           (TIMESTAMPDIFF(SECOND, ci.server_recorded_at, co.server_recorded_at) / 60.0) AS durationMinutes,
           ci.latitude, ci.longitude, ci.accuracy_meters AS accuracyMeters,
           ci.geofence_status AS geofenceStatus,
           ci.distance_from_site_meters AS distanceFromSiteMeters,
           ci.location_verified AS locationVerified,
            (SELECT ef.id FROM evidence_files ef WHERE ef.checkin_event_id = ci.id LIMIT 1) AS checkInEvidenceId,
            (SELECT ef.id FROM evidence_files ef WHERE ef.checkin_event_id = co.id LIMIT 1) AS checkOutEvidenceId,
            DATE_FORMAT(v.planned_start, '%Y-%m-%dT%H:%i:%sZ') AS plannedStart,
           v.status AS visitStatus,
           c.name AS clientName, s.name AS siteName,
           e.full_name AS auditorName
    FROM checkin_events ci
    JOIN site_visits v ON v.id = ci.visit_id
    JOIN sites s ON s.id = v.site_id
    JOIN clients c ON c.id = s.client_id
    JOIN employees e ON e.id = ci.employee_id
    LEFT JOIN checkin_events co ON co.visit_id = v.id AND co.event_type = 'check_out'
    WHERE ci.event_type = 'check_in'`;
}

function mapAttendance(row: DbRow): AuditorAttendance & { auditorName: string } {
  const checkOutAt = dbDate(row.checkOutAt);
  const attendanceStatus: AuditorAttendance["attendanceStatus"] = checkOutAt
    ? "Checked Out"
    : String(row.visitStatus) === "in_progress" ? "Checked In" : "Incomplete";
  return {
    checkinEventId: Number(row.checkinEventId),
    visitId: Number(row.visitId),
    clientName: String(row.clientName),
    siteName: String(row.siteName),
    auditorName: String(row.auditorName),
    checkInAt: dbDate(row.checkInAt) ?? "",
    checkOutAt,
    durationMinutes: Number(row.durationMinutes ?? 0),
    attendanceStatus,
    checkInEvidenceId: asNumber(row.checkInEvidenceId),
    checkOutEvidenceId: asNumber(row.checkOutEvidenceId),
    latitude: asNumber(row.latitude),
    longitude: asNumber(row.longitude),
    accuracyMeters: asNumber(row.accuracyMeters),
    geofenceStatus: asString(row.geofenceStatus),
    distanceFromSiteMeters: asNumber(row.distanceFromSiteMeters),
    locationVerified: Number(row.locationVerified ?? 0) === 1,
    plannedStart: dbDate(row.plannedStart) ?? ""
  };
}

async function queryAttendance(options: {
  employeeId?: number;
  clientId?: number;
  siteId?: number;
  from?: string;
  to?: string;
  status?: string;
}): Promise<Array<AuditorAttendance & { auditorName: string }>> {
  const pool = getPool();
  const where: string[] = [];
  const params: Array<string | number> = [];
  if (options.employeeId) { where.push("ci.employee_id = ?"); params.push(options.employeeId); }
  if (options.clientId) { where.push("c.id = ?"); params.push(options.clientId); }
  if (options.siteId) { where.push("s.id = ?"); params.push(options.siteId); }
  if (options.from) { where.push("ci.server_recorded_at >= ?"); params.push(istDateToUtcBoundary(options.from, false)); }
  if (options.to) { where.push("ci.server_recorded_at < ?"); params.push(istDateToUtcBoundary(options.to, true)); }
  const sql = `${attendanceSelect()}${where.length ? ` AND ${where.join(" AND ")}` : ""} ORDER BY ci.server_recorded_at DESC`;
  const [rows] = await pool.execute(sql, params);
  let items = (rows as DbRow[]).map(mapAttendance);
  if (options.status) items = items.filter((item) => item.attendanceStatus === options.status);
  return items;
}

export function getMyAttendance(userId: number, options: { clientId?: number; siteId?: number; from?: string; to?: string; status?: string }): Promise<Array<AuditorAttendance & { auditorName: string }>> {
  return employeeIdForUser(userId).then((employeeId) => queryAttendance({ ...options, employeeId }));
}

export async function getAdminOverview(): Promise<AdminOverview> {
  const pool = getPool();
  const [auditorRows] = await pool.execute(
    `SELECT e.id, e.full_name AS fullName, e.work_email AS workEmail, e.phone AS phone,
            e.employment_status AS employmentStatus,
            (SELECT u.account_status FROM users u WHERE u.id = e.user_id LIMIT 1) AS accountStatus,
            (SELECT COUNT(*) FROM site_assignments a WHERE a.employee_id = e.id AND a.status = 'active') AS assignedSites,
            (SELECT COUNT(*) FROM inspections i WHERE i.employee_id = e.id) AS assignedInspections,
            (SELECT COUNT(*) FROM inspections i WHERE i.employee_id = e.id AND i.status IN ('submitted','amended')) AS completedInspections,
            (SELECT COUNT(*) FROM inspections i WHERE i.employee_id = e.id AND i.status = 'draft') AS pendingInspections,
            (SELECT COUNT(*) FROM site_visits v WHERE v.employee_id = e.id) AS totalVisits,
            GREATEST(
              COALESCE((SELECT MAX(v.planned_start) FROM site_visits v WHERE v.employee_id = e.id), '1970-01-01'),
              COALESCE((SELECT MAX(ce.server_recorded_at) FROM checkin_events ce WHERE ce.employee_id = e.id), '1970-01-01'),
              COALESCE((SELECT MAX(i.submitted_at) FROM inspections i WHERE i.employee_id = e.id), '1970-01-01'),
              COALESCE((SELECT MAX(i.inspection_date) FROM inspections i WHERE i.employee_id = e.id), '1970-01-01')
            ) AS lastActivityAt
     FROM employees e
     WHERE e.auditor_eligible = 1
        OR EXISTS (
          SELECT 1 FROM user_roles ur
          JOIN roles r ON r.id = ur.role_id
          JOIN users u ON u.id = ur.user_id
          WHERE u.id = e.user_id AND r.role_key = 'auditor'
        )
     ORDER BY e.full_name`
  );
  const auditors: AdminAuditor[] = (auditorRows as DbRow[]).map((row) => {
    const last = dbDate(row.lastActivityAt);
    return {
      id: Number(row.id),
      fullName: String(row.fullName),
      workEmail: String(row.workEmail),
      phone: asString(row.phone),
      employmentStatus: String(row.employmentStatus),
      accountStatus: asString(row.accountStatus),
      assignedSites: Number(row.assignedSites ?? 0),
      assignedInspections: Number(row.assignedInspections ?? 0),
      completedInspections: Number(row.completedInspections ?? 0),
      pendingInspections: Number(row.pendingInspections ?? 0),
      totalVisits: Number(row.totalVisits ?? 0),
      lastActivityAt: last && !last.startsWith("1970-01-01") ? last : null
    };
  });

  const [visitRows] = await pool.execute(
    `${visitSelect()} ORDER BY v.planned_start DESC LIMIT 200`
  );
  const allVisits = (visitRows as DbRow[]).map(mapVisit);
  const [todayCountRows] = await pool.execute(
    "SELECT COUNT(*) AS total FROM site_visits WHERE DATE(planned_start) = CURDATE()"
  );
  const [todayCheckinRows] = await pool.execute(
    "SELECT COUNT(*) AS total FROM checkin_events WHERE event_type = 'check_in' AND DATE(server_recorded_at) = CURDATE()"
  );
  const [todayCheckoutRows] = await pool.execute(
    "SELECT COUNT(*) AS total FROM checkin_events WHERE event_type = 'check_out' AND DATE(server_recorded_at) = CURDATE()"
  );
  const [inspectionSummaryRows] = await pool.execute(
    `SELECT
       COUNT(*) AS assignedInspections,
       SUM(CASE WHEN status = 'draft' AND EXISTS (
         SELECT 1 FROM checkin_events ce
         WHERE ce.visit_id = inspections.visit_id AND ce.event_type = 'check_in'
       ) THEN 1 ELSE 0 END) AS ongoingInspections,
       SUM(CASE WHEN status IN ('submitted','amended') THEN 1 ELSE 0 END) AS completedInspections,
       SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS pendingSubmissions
     FROM inspections`
  );

  const attendance = await queryAttendance({});

  const [inspectionRows] = await pool.execute(
    `${inspectionSelect()}
      ORDER BY i.inspection_date DESC LIMIT 200`
  );
  const inspectionProgress: AuditorInspection[] = (inspectionRows as DbRow[]).map((row) => {
    const status = String(row.status);
    const reportStatus = asString(row.reportStatus);
    const checkInAt = dbDate(row.checkInAt);
    return {
      id: Number(row.id),
      visitId: asNumber(row.visitId),
      siteId: Number(row.siteId),
      clientId: Number(row.clientId),
      clientName: String(row.clientName),
      siteName: String(row.siteName),
      inspectionDate: dbDate(row.inspectionDate) ?? "",
      inspectionType: asString(row.inspectionType),
      auditorName: String(row.auditorName),
      status,
      displayStatus: displayInspectionStatus(status, reportStatus, checkInAt),
      checkInAt,
      checkOutAt: dbDate(row.checkOutAt),
      submittedAt: dbDate(row.submittedAt),
      submittedByName: asString(row.submittedByName),
      reportStatus,
      summary: asString(row.summary)
    };
  });

  const summary = (inspectionSummaryRows as DbRow[])[0] ?? {};
  return {
    totalAuditors: auditors.length,
    activeAuditors: auditors.filter((a) => a.employmentStatus === "active").length,
    assignedInspections: Number(summary.assignedInspections ?? 0),
    ongoingInspections: Number(summary.ongoingInspections ?? 0),
    completedInspections: Number(summary.completedInspections ?? 0),
    pendingSubmissions: Number(summary.pendingSubmissions ?? 0),
    todayScheduledVisits: Number((todayCountRows as DbRow[])[0]?.total ?? 0),
    checkedIn: Number((todayCheckinRows as DbRow[])[0]?.total ?? 0),
    checkedOut: Number((todayCheckoutRows as DbRow[])[0]?.total ?? 0),
    missedVisits: allVisits.filter((v) => v.calendarStatus === "missed").length,
    pendingInspections: Number(summary.pendingSubmissions ?? 0),
    auditors,
    attendance,
    visits: allVisits,
    inspectionProgress
  };
}

export async function getAdminAuditorCalendar(employeeId: number, from?: string, to?: string): Promise<AuditorVisit[]> {
  return getAssignedVisits(employeeId, { from, to });
}

export function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}
