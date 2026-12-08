import { getPool } from "../../db/pool.js";
import { getEmployeeByUserId } from "../employees/employees.service.js";
import { listAssignments, type AssignmentRecord } from "./assignments.service.js";
import { getVisitById, listVisits, type VisitRecord } from "./visits.service.js";

export type ScheduleVisitStatus = VisitRecord["status"];
export type ScheduleSortBy = "plannedStart" | "plannedEnd" | "siteName" | "clientName" | "employeeName" | "status" | "id";
export type ScheduleSortDirection = "asc" | "desc";

export interface ScheduleWorkspaceQuery {
  q?: string;
  clientId?: number;
  siteId?: number;
  employeeId?: number;
  status?: ScheduleVisitStatus | "all";
  from?: string;
  to?: string;
  sortBy?: ScheduleSortBy;
  sortDir?: ScheduleSortDirection;
  page: number;
  pageSize: number;
}

export interface ScheduleWorkspaceContext {
  userId: number;
  canReadAllVisits: boolean;
  canReadOwnVisits: boolean;
  canReadAllAssignments: boolean;
  canReadOwnAssignments: boolean;
  canManageVisits: boolean;
  employeeId: number | null;
}

interface SiteLookup {
  id: number;
  name: string;
  siteCode: string | null;
  clientId: number | null;
  clientName: string | null;
  timeZone: string | null;
  address: string | null;
}

const STATUS_ORDER: ScheduleVisitStatus[] = ["scheduled", "in_progress", "completed", "cancelled", "no_show"];

const STATUS_TRANSITIONS: Record<ScheduleVisitStatus, ScheduleVisitStatus[]> = {
  scheduled: ["in_progress", "completed", "cancelled", "no_show"],
  in_progress: ["completed", "cancelled", "no_show"],
  completed: [],
  cancelled: [],
  no_show: []
};

const KPI_DEFINITIONS = [
  {
    label: "Total Assignments",
    description: "Active auditor-to-site assignment records. This is a separate entity from visits, so it does not have to equal the sum of visit status cards."
  },
  {
    label: "Upcoming Visits",
    description: "Scheduled or in-progress site visits whose planned start is at or after the current UTC time."
  },
  {
    label: "Completed Visits",
    description: "Site visits with status completed. Inspections are not counted as visits."
  },
  {
    label: "Pending Visits",
    description: "Site visits with status scheduled, including visits whose planned start has passed but have not been started."
  },
  {
    label: "In Progress Visits",
    description: "Site visits with status in_progress."
  },
  {
    label: "Cancelled Visits",
    description: "Site visits with status cancelled."
  }
];

export async function createScheduleWorkspaceContext(auth: { userId: number; permissions: string[] } | undefined): Promise<ScheduleWorkspaceContext> {
  if (!auth) {
    return {
      userId: 0,
      canReadAllVisits: false,
      canReadOwnVisits: false,
      canReadAllAssignments: false,
      canReadOwnAssignments: false,
      canManageVisits: false,
      employeeId: null
    };
  }
  const ownsEmployee = auth.permissions.includes("site_visits.read_self") || auth.permissions.includes("site_assignments.read_self");
  const employee = ownsEmployee ? await getEmployeeByUserId(auth.userId) : null;
  return {
    userId: auth.userId,
    canReadAllVisits: auth.permissions.includes("site_visits.read"),
    canReadOwnVisits: auth.permissions.includes("site_visits.read_self"),
    canReadAllAssignments: auth.permissions.includes("site_assignments.read"),
    canReadOwnAssignments: auth.permissions.includes("site_assignments.read_self"),
    canManageVisits: auth.permissions.includes("site_visits.manage"),
    employeeId: employee?.id ?? null
  };
}

async function listSiteLookups(): Promise<Map<number, SiteLookup>> {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT s.id, s.name, s.site_code, s.client_id, c.name AS client_name, s.time_zone, s.address
     FROM sites s
     LEFT JOIN clients c ON c.id = s.client_id`
  );
  const map = new Map<number, SiteLookup>();
  for (const row of rows as Array<Record<string, unknown>>) {
    const id = Number(row.id);
    map.set(id, {
      id,
      name: String(row.name),
      siteCode: row.site_code ? String(row.site_code) : null,
      clientId: row.client_id ? Number(row.client_id) : null,
      clientName: row.client_name ? String(row.client_name) : null,
      timeZone: row.time_zone ? String(row.time_zone) : null,
      address: row.address ? String(row.address) : null
    });
  }
  return map;
}

function matchesSearch(query: string, values: Array<string | number | null | undefined>): boolean {
  if (!query) return true;
  return values.some((value) => value !== null && value !== undefined && String(value).toLowerCase().includes(query));
}

function countByStatus(visits: VisitRecord[]): Record<ScheduleVisitStatus, number> {
  const counts = Object.fromEntries(STATUS_ORDER.map((status) => [status, 0])) as Record<ScheduleVisitStatus, number>;
  for (const visit of visits) counts[visit.status] += 1;
  return counts;
}

function sortVisits(visits: VisitRecord[], query: ScheduleWorkspaceQuery): VisitRecord[] {
  const direction = query.sortDir === "desc" ? -1 : 1;
  const value = (visit: VisitRecord): string | number => {
    switch (query.sortBy) {
      case "plannedEnd": return Date.parse(visit.plannedEnd) || 0;
      case "siteName": return (visit.siteName ?? "").toLowerCase();
      case "clientName": return (visit.clientName ?? "").toLowerCase();
      case "employeeName": return (visit.employeeName ?? "").toLowerCase();
      case "status": return visit.status;
      case "id": return visit.id;
      case "plannedStart":
      default: return Date.parse(visit.plannedStart) || 0;
    }
  };
  return [...visits].sort((a, b) => {
    const left = value(a);
    const right = value(b);
    if (left < right) return -1 * direction;
    if (left > right) return 1 * direction;
    return a.id - b.id;
  });
}

function assignmentMatchesQuery(assignment: AssignmentRecord, query: ScheduleWorkspaceQuery, sites: Map<number, SiteLookup>): boolean {
  if (query.employeeId && assignment.employeeId !== query.employeeId) return false;
  if (query.siteId && assignment.siteId !== query.siteId) return false;
  if (assignment.status !== "active") return false;
  if (query.clientId) {
    if (sites.get(assignment.siteId)?.clientId !== query.clientId) return false;
  }
  const site = sites.get(assignment.siteId);
  if (query.from && assignment.effectiveTo && assignment.effectiveTo < query.from) return false;
  if (query.to && assignment.effectiveFrom && assignment.effectiveFrom > query.to) return false;
  const search = query.q?.trim().toLowerCase() ?? "";
  return matchesSearch(search, [
    assignment.id,
    assignment.employeeId,
    assignment.siteId,
    site?.name,
    site?.siteCode,
    site?.clientName
  ]);
}

export async function getScheduleWorkspace(query: ScheduleWorkspaceQuery, context: ScheduleWorkspaceContext) {
  const sites = await listSiteLookups();
  const visitEmployeeId = !context.canReadAllVisits && context.canReadOwnVisits ? (query.employeeId ?? context.employeeId ?? -1) : query.employeeId;
  if (!context.canReadAllVisits && context.canReadOwnVisits && context.employeeId && visitEmployeeId !== context.employeeId) {
    return emptyWorkspace(query, context, sites, "You can only view your own visits.");
  }

  const assignmentEmployeeId = !context.canReadAllAssignments && context.canReadOwnAssignments
    ? (query.employeeId ?? context.employeeId ?? -1)
    : query.employeeId;
  if (!context.canReadAllAssignments && context.canReadOwnAssignments && context.employeeId && assignmentEmployeeId !== context.employeeId) {
    return emptyWorkspace(query, context, sites, "You can only view your own assignments.");
  }

  const visitResult = context.canReadAllVisits || context.canReadOwnVisits
    ? await listVisits({
        siteId: query.siteId,
        employeeId: visitEmployeeId,
        status: query.status && query.status !== "all" ? query.status : undefined,
        from: query.from,
        to: query.to,
        page: 1,
        pageSize: 10000
      })
    : { items: [] as VisitRecord[], total: 0 };

  const search = query.q?.trim().toLowerCase() ?? "";
  let visits = visitResult.items.filter((visit) => matchesSearch(search, [
    visit.id,
    visit.siteId,
    visit.siteName,
    visit.siteCode,
    visit.clientId,
    visit.clientName,
    visit.employeeId,
    visit.employeeName,
    visit.employeeCode,
    visit.status,
    visit.purpose,
    visit.notes
  ]));
  if (query.clientId) visits = visits.filter((visit) => visit.clientId === query.clientId);
  visits = sortVisits(visits, query);

  const assignmentResult = context.canReadAllAssignments || context.canReadOwnAssignments
    ? await listAssignments({ employeeId: assignmentEmployeeId, siteId: query.siteId, page: 1, pageSize: 10000 })
    : { items: [] as AssignmentRecord[], total: 0 };
  const assignments = assignmentResult.items.filter((assignment) => assignmentMatchesQuery(assignment, query, sites));

  const statusCounts = countByStatus(visits);
  const now = Date.now();
  const upcomingVisits = visits.filter((visit) => (
    (visit.status === "scheduled" || visit.status === "in_progress") && (Date.parse(visit.plannedStart) || 0) >= now
  )).length;
  const assignmentIds = new Set(assignments.map((assignment) => assignment.id));
  const assignmentsWithVisits = new Set(visits.map((visit) => visit.assignmentId).filter((id): id is number => id !== null)).size;
  const activeAssignmentIds = new Set(assignments.map((assignment) => assignment.id));
  const visitsWithoutAssignment = visits.filter((visit) => visit.assignmentId === null || !activeAssignmentIds.has(visit.assignmentId)).length;
  const statusTotal = STATUS_ORDER.reduce((total, status) => total + statusCounts[status], 0);

  const total = visits.length;
  const offset = (query.page - 1) * query.pageSize;
  const pageItems = visits.slice(offset, offset + query.pageSize);

  return {
    query: {
      q: query.q ?? "",
      clientId: query.clientId ?? null,
      siteId: query.siteId ?? null,
      employeeId: query.employeeId ?? null,
      status: query.status ?? "all",
      from: query.from ?? null,
      to: query.to ?? null,
      sortBy: query.sortBy ?? "plannedStart",
      sortDir: query.sortDir ?? "asc",
      page: query.page,
      pageSize: query.pageSize
    },
    kpis: {
      totalAssignments: assignments.length,
      upcomingVisits,
      completedVisits: statusCounts.completed,
      pendingVisits: statusCounts.scheduled,
      inProgressVisits: statusCounts.in_progress,
      cancelledVisits: statusCounts.cancelled
    },
    reconciliation: {
      totalVisits: statusTotal,
      statusBreakdown: statusCounts,
      assignmentsWithVisits: Math.min(assignmentsWithVisits, assignmentIds.size),
      assignmentsWithoutVisits: Math.max(0, assignments.length - assignmentsWithVisits),
      visitsWithoutAssignment,
      statusTotalMatchesVisitTotal: statusTotal === total,
      note: "Assignment and visit totals are separate entities. Status cards sum to total visits and never include inspections."
    },
    definitions: KPI_DEFINITIONS,
    allItems: visits,
    items: pageItems,
    assignments,
    sites: [...sites.values()],
    total,
    page: query.page,
    pageSize: query.pageSize,
    pageCount: Math.max(1, Math.ceil(total / query.pageSize)),
    capabilities: {
      canManageVisits: context.canManageVisits,
      canReadVisits: context.canReadAllVisits || context.canReadOwnVisits,
      canReadAssignments: context.canReadAllAssignments || context.canReadOwnAssignments
    },
    calendar: {
      timeZone: "UTC",
      statusTransitions: STATUS_TRANSITIONS
    },
    generatedAt: new Date().toISOString()
  };
}

function emptyWorkspace(query: ScheduleWorkspaceQuery, context: ScheduleWorkspaceContext, sites: Map<number, SiteLookup>, reason: string) {
  const statusCounts = countByStatus([]);
  return {
    query,
    kpis: {
      totalAssignments: 0,
      upcomingVisits: 0,
      completedVisits: 0,
      pendingVisits: 0,
      inProgressVisits: 0,
      cancelledVisits: 0
    },
    reconciliation: {
      totalVisits: 0,
      statusBreakdown: statusCounts,
      assignmentsWithVisits: 0,
      assignmentsWithoutVisits: 0,
      visitsWithoutAssignment: 0,
      statusTotalMatchesVisitTotal: true,
      note: reason
    },
    definitions: KPI_DEFINITIONS,
    allItems: [] as VisitRecord[],
    items: [] as VisitRecord[],
    assignments: [] as AssignmentRecord[],
    sites: [...sites.values()],
    total: 0,
    page: query.page,
    pageSize: query.pageSize,
    pageCount: 1,
    capabilities: {
      canManageVisits: context.canManageVisits,
      canReadVisits: context.canReadAllVisits || context.canReadOwnVisits,
      canReadAssignments: context.canReadAllAssignments || context.canReadOwnAssignments
    },
    calendar: { timeZone: "UTC", statusTransitions: STATUS_TRANSITIONS },
    generatedAt: new Date().toISOString(),
    notice: reason
  };
}

export async function getScheduleVisitDetails(id: number, context: ScheduleWorkspaceContext) {
  const visit = await getVisitById(id);
  if (!visit) return null;
  if (!context.canReadAllVisits && context.canReadOwnVisits) {
    if (!context.employeeId || visit.employeeId !== context.employeeId) return "forbidden" as const;
  }

  const pool = getPool();
  const [checkinRows] = await pool.execute(
    `SELECT event_type, server_recorded_at, latitude, longitude, accuracy_meters
     FROM checkin_events
     WHERE visit_id = ? AND event_type IN ('check_in','check_out')
     ORDER BY server_recorded_at ASC`,
    [id]
  );
  const checkins = checkinRows as Array<Record<string, unknown>>;
  const checkIn = checkins.find((row) => row.event_type === "check_in") ?? null;
  const checkOut = checkins.find((row) => row.event_type === "check_out") ?? null;
  const [inspectionRows] = await pool.execute(
    `SELECT id, status, inspection_date, summary, submitted_at, notes
     FROM inspections
     WHERE visit_id = ?
     ORDER BY id DESC
     LIMIT 1`,
    [id]
  );
  const inspection = (inspectionRows as Array<Record<string, unknown>>)[0];
  const [siteRows] = await pool.execute("SELECT address FROM sites WHERE id = ? LIMIT 1", [visit.siteId]);
  const siteAddress = String((siteRows as Array<Record<string, unknown>>)[0]?.address ?? "") || null;

  let report: { id: number; status: string; reportNumber: string | null } | null = null;
  let evidence: Array<{ id: number; evidenceType: string; fileName: string; capturedAt: string | null }> = [];
  if (inspection) {
    const inspectionId = Number(inspection.id);
    const [reportRows] = await pool.execute(
      `SELECT id, status, report_number FROM reports WHERE inspection_id = ? ORDER BY id DESC LIMIT 1`,
      [inspectionId]
    );
    const reportRow = (reportRows as Array<Record<string, unknown>>)[0];
    if (reportRow) report = { id: Number(reportRow.id), status: String(reportRow.status), reportNumber: reportRow.report_number ? String(reportRow.report_number) : null };
    const [evidenceRows] = await pool.execute(
      `SELECT id, evidence_type, file_name, captured_at FROM inspection_evidence WHERE inspection_id = ? ORDER BY captured_at ASC, id ASC LIMIT 20`,
      [inspectionId]
    );
    evidence = (evidenceRows as Array<Record<string, unknown>>).map((row) => ({
      id: Number(row.id),
      evidenceType: String(row.evidence_type ?? "evidence"),
      fileName: String(row.file_name ?? "Evidence"),
      capturedAt: row.captured_at ? (row.captured_at instanceof Date ? row.captured_at.toISOString() : String(row.captured_at)) : null
    }));
  }

  const [auditRows] = await pool.execute(
    `SELECT ae.event_type, ae.occurred_at, u.email AS actor_email
     FROM audit_events ae
     LEFT JOIN users u ON u.id = ae.actor_user_id
     WHERE ae.target_type = 'site_visit' AND ae.target_id = ?
     ORDER BY ae.occurred_at ASC
     LIMIT 20`,
    [id]
  );
  const timeline = (auditRows as Array<Record<string, unknown>>).map((row) => ({
    label: String(row.event_type ?? "event").replace(/[._]/g, " "),
    at: row.occurred_at instanceof Date ? row.occurred_at.toISOString() : String(row.occurred_at),
    actor: row.actor_email ? String(row.actor_email) : null
  }));
  if (checkIn) timeline.push({ label: "Check-in recorded", at: checkIn.server_recorded_at instanceof Date ? checkIn.server_recorded_at.toISOString() : (typeof checkIn.server_recorded_at === "string" ? checkIn.server_recorded_at : String(checkIn.server_recorded_at)), actor: null });
  if (checkOut) timeline.push({ label: "Check-out recorded", at: checkOut.server_recorded_at instanceof Date ? checkOut.server_recorded_at.toISOString() : (typeof checkOut.server_recorded_at === "string" ? checkOut.server_recorded_at : String(checkOut.server_recorded_at)), actor: null });
  if (inspection?.submitted_at) timeline.push({ label: "Inspection submitted", at: String(inspection.submitted_at), actor: null });
  timeline.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  return {
    visit: { ...visit, siteAddress },
    attendance: {
      checkInAt: checkIn ? String(checkIn.server_recorded_at) : null,
      checkInLatitude: checkIn?.latitude === null || checkIn?.latitude === undefined ? null : Number(checkIn.latitude),
      checkInLongitude: checkIn?.longitude === null || checkIn?.longitude === undefined ? null : Number(checkIn.longitude),
      checkOutAt: checkOut ? String(checkOut.server_recorded_at) : null,
      checkOutLatitude: checkOut?.latitude === null || checkOut?.latitude === undefined ? null : Number(checkOut.latitude),
      checkOutLongitude: checkOut?.longitude === null || checkOut?.longitude === undefined ? null : Number(checkOut.longitude)
    },
    inspection: inspection ? {
      id: Number(inspection.id),
      status: String(inspection.status),
      inspectionDate: inspection.inspection_date ? String(inspection.inspection_date) : null,
      summary: inspection.summary ? String(inspection.summary) : null,
      submittedAt: inspection.submitted_at ? String(inspection.submitted_at) : null
    } : null,
    report,
    evidence,
    timeline,
    allowedTransitions: STATUS_TRANSITIONS[visit.status]
  };
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function exportScheduleCsv(query: ScheduleWorkspaceQuery, context: ScheduleWorkspaceContext): Promise<string> {
  const workspace = await getScheduleWorkspace({ ...query, page: 1, pageSize: 10000 }, context);
  const header = [
    "Visit ID", "Site ID", "Site", "Site Code", "Client ID", "Client",
    "Auditor ID", "Auditor", "Assignment ID", "Planned Start (UTC)", "Planned End (UTC)",
    "Duration Minutes", "Status", "Purpose", "Instructions", "Created At", "Updated At"
  ];
  const rows = workspace.allItems.map((visit) => [
    visit.id,
    visit.siteId,
    visit.siteName,
    visit.siteCode,
    visit.clientId,
    visit.clientName,
    visit.employeeId,
    visit.employeeName,
    visit.assignmentId,
    visit.plannedStart,
    visit.plannedEnd,
    Math.max(0, Math.round((Date.parse(visit.plannedEnd) - Date.parse(visit.plannedStart)) / 60000)),
    visit.status,
    visit.purpose,
    visit.notes,
    visit.createdAt,
    visit.updatedAt
  ].map(csvCell).join(","));
  return [header.map(csvCell).join(","), ...rows].join("\r\n");
}

export function parseScheduleStatus(value: unknown): ScheduleWorkspaceQuery["status"] {
  if (typeof value !== "string" || value === "all") return "all";
  return STATUS_ORDER.includes(value as ScheduleVisitStatus) ? value as ScheduleVisitStatus : undefined;
}

export function parseSchedulePositiveInt(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export function parseScheduleDate(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  return value;
}

export function parseScheduleSortBy(value: unknown): ScheduleSortBy | undefined {
  const allowed: ScheduleSortBy[] = ["plannedStart", "plannedEnd", "siteName", "clientName", "employeeName", "status", "id"];
  return typeof value === "string" && allowed.includes(value as ScheduleSortBy) ? value as ScheduleSortBy : undefined;
}

export function parseScheduleSortDirection(value: unknown): ScheduleSortDirection | undefined {
  return value === "asc" || value === "desc" ? value : undefined;
}

export function parseScheduleQuery(query: Record<string, unknown>, overrides: Partial<ScheduleWorkspaceQuery> = {}): ScheduleWorkspaceQuery {
  return {
    q: typeof query.q === "string" && query.q.trim() ? query.q.trim() : undefined,
    clientId: parseSchedulePositiveInt(query.clientId),
    siteId: parseSchedulePositiveInt(query.siteId),
    employeeId: parseSchedulePositiveInt(query.employeeId),
    status: parseScheduleStatus(query.status),
    from: parseScheduleDate(query.from),
    to: parseScheduleDate(query.to),
    sortBy: parseScheduleSortBy(query.sortBy),
    sortDir: parseScheduleSortDirection(query.sortDir),
    page: parseSchedulePositiveInt(query.page) ?? 1,
    pageSize: Math.min(200, parseSchedulePositiveInt(query.pageSize) ?? 20),
    ...overrides
  };
}

export function scheduleValidationMessage(): string {
  return "Invalid schedule filter.";
}
