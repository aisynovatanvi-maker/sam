import { getPool } from "../../db/pool.js";

type Row = Record<string, unknown>;
type Permissions = string[];

export interface DashboardKpis {
  totalClients: number;
  totalSites: number;
  totalEmployees: number;
  totalSiteVisits: number;
  totalInspectionReports: number;
  pendingRecoveryRequests: number;
}

export interface DashboardOperational {
  upcomingVisits: number;
  ongoingInspections: number;
  completedInspections: number;
  pendingReports: number;
  openFindings: number;
  overdueCorrectiveActions: number;
}

export interface ActivityEvent {
  id: string;
  type: string;
  title: string;
  detail: string | null;
  entityName: string | null;
  status: string | null;
  entityId: number;
  occurredAt: string | null;
}

export interface DashboardAnalytics {
  period: { from: string; to: string };
  monthlyInspectionCompletions: Array<{ month: string; completed: number }>;
  inspectionStatus: Array<{ label: string; total: number }>;
  reportGeneration: Array<{ month: string; reports: number }>;
  findingResolution: Array<{ status: string; total: number }>;
  clientDistribution: Array<{ clientId: number; client: string; inspections: number }>;
  auditorWorkload: Array<{ employeeId: number; auditor: string; inspections: number }>;
  resolutionRate: number;
}

export interface DashboardRecovery {
  counts: { pending: number; approved: number; rejected: number; total: number };
  pendingRequests: Array<{ id: number; email: string; requestStatus: string; outcome: string | null; createdAt: string | null; expiresAt: string | null }>;
  recentDecisions: Array<{ id: number; email: string; requestStatus: string; outcome: string | null; occurredAt: string | null }>;
}

export interface DashboardOverview {
  kpis: DashboardKpis;
  operational: DashboardOperational;
  recentActivity: ActivityEvent[];
  activity: { items: ActivityEvent[]; total: number; limit: number; offset: number; hasMore: boolean; type: string };
  analytics: DashboardAnalytics;
  recovery: DashboardRecovery | null;
  workspaceCounts: { clients: number; sites: number; employees: number; visits: number; inspections: number; findings: number; reports: number };
  systemHealth: { database: "ok"; checkedAt: string } | null;
  definitions: Record<string, string>;
  generatedAt: string;
}

export interface DashboardQuery {
  activityType?: string;
  activityLimit?: number;
  activityOffset?: number;
  from?: string;
  to?: string;
}

export interface DashboardRequestContext {
  permissions: Permissions;
  roles: string[];
}

class DashboardValidationError extends Error {
  readonly statusCode = 400;
  readonly code = "VALIDATION_ERROR";
}

const ACTIVITY_TYPES = ["client", "site", "employee", "visit", "inspection", "report"] as const;

const TYPE_ALIASES: Record<string, string> = {
  all: "all",
  client: "client", clients: "client",
  site: "site", sites: "site",
  employee: "employee", employees: "employee",
  visit: "visit", visits: "visit", "site_visit": "visit", site_visits: "visit",
  inspection: "inspection", inspections: "inspection",
  report: "report", reports: "report"
};

const DEFINITIONS: Record<string, string> = {
  totalClients: "All registered client organisations.",
  totalSites: "All registered site records, including inactive sites.",
  totalEmployees: "Employees whose employment status is active.",
  totalSiteVisits: "All recorded site visits, including completed and cancelled visits.",
  totalInspectionReports: "One current inspection report per inspection; the latest report is used where legacy duplicates exist.",
  pendingRecoveryRequests: "Recovery requests awaiting administrator action: pending, unused, unexpired and not yet fulfilled.",
  upcomingVisits: "Scheduled or in-progress visits with a planned start from now onwards; cancelled and no-show visits are excluded.",
  ongoingInspections: "Draft inspections linked to an in-progress visit or a recorded check-in.",
  completedInspections: "Inspections submitted or amended with a submission timestamp.",
  pendingReports: "Current report records awaiting completion or approval, plus submitted inspections that have no report yet.",
  openFindings: "Findings that are open, in progress, or resolved but awaiting verification.",
  overdueCorrectiveActions: "Corrective actions that are open or in progress with a target date before today."
};

function hasAny(permissions: Permissions, ...keys: string[]): boolean {
  return keys.some((key) => permissions.includes(key));
}

function normaliseActivityType(value: string | undefined): string {
  const key = String(value ?? "all").toLowerCase();
  const mapped = TYPE_ALIASES[key] ?? "all";
  return (ACTIVITY_TYPES as readonly string[]).includes(mapped) ? mapped : "all";
}

function allowedActivityTypes(context: DashboardRequestContext): string[] {
  const p = context.permissions;
  return ACTIVITY_TYPES.filter((type) => {
    if (type === "client") return hasAny(p, "clients.read", "clients.manage", "clients.read_own");
    if (type === "site") return hasAny(p, "sites.read", "sites.manage", "sites.read_own");
    if (type === "employee") return hasAny(p, "employees.read", "employees.read_self");
    if (type === "visit") return hasAny(p, "site_visits.read", "site_visits.read_self");
    if (type === "inspection") return hasAny(p, "inspections.read", "inspections.read_self", "auditor.module.read");
    if (type === "report") return hasAny(p, "reports.read", "reports.read_own", "reports.create");
    return false;
  });
}

function validateDate(value: string | undefined, label: string): string {
  if (!value) throw new DashboardValidationError(`${label} is required.`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new DashboardValidationError(`${label} must be YYYY-MM-DD.`);
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new DashboardValidationError(`${label} is not a valid date.`);
  }
  return value;
}

function resolvePeriod(query: DashboardQuery): { from: string; to: string; fromTs: string; toTs: string } {
  const now = new Date();
  const defaultTo = now.toISOString().slice(0, 10);
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  const from = validateDate(query.from ?? start.toISOString().slice(0, 10), "from");
  const to = validateDate(query.to ?? defaultTo, "to");
  if (from > to) throw new DashboardValidationError("from must be on or before to.");
  const months = (new Date(`${to}T00:00:00Z`).getUTCFullYear() - new Date(`${from}T00:00:00Z`).getUTCFullYear()) * 12
    + (new Date(`${to}T00:00:00Z`).getUTCMonth() - new Date(`${from}T00:00:00Z`).getUTCMonth()) + 1;
  if (months > 24) throw new DashboardValidationError("The reporting period cannot exceed 24 months.");
  return { from, to, fromTs: `${from} 00:00:00`, toTs: `${to} 23:59:59` };
}

function monthSeries(from: string, to: string): string[] {
  const months: string[] = [];
  const cursor = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
  const end = new Date(`${to.slice(0, 7)}-01T00:00:00Z`);
  while (cursor <= end) {
    months.push(cursor.toISOString().slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return months;
}

const iso = (expression: string) => `DATE_FORMAT(${expression}, '%Y-%m-%dT%H:%i:%sZ')`;

const LATEST_REPORTS = `(SELECT r.* FROM reports r
  JOIN (SELECT inspection_id, MAX(id) AS max_id FROM reports GROUP BY inspection_id) latest
    ON latest.inspection_id = r.inspection_id AND latest.max_id = r.id)`;

function count(rows: unknown): number {
  return Number((rows as Row[])[0]?.total ?? 0);
}

const ACTIVITY_UNION = `SELECT * FROM (
  SELECT CONCAT('client-', c.id) AS id, 'client' AS type, CONCAT('New client: ', c.name) AS title,
         c.client_code AS detail, c.name AS entityName, 'created' AS status, c.id AS entityId,
         ${iso('c.created_at')} AS occurredAt FROM clients c
  UNION ALL
  SELECT CONCAT('site-', s2.id), 'site', CONCAT('New site: ', s2.name), s2.site_code, s2.name, 'created', s2.id, ${iso('s2.created_at')} FROM sites s2
  UNION ALL
  SELECT CONCAT('employee-', e2.id), 'employee', CONCAT('Employee added: ', e2.full_name), e2.employee_code, e2.full_name, 'created', e2.id, ${iso('e2.created_at')} FROM employees e2
  UNION ALL
  SELECT CONCAT('visit-', v2.id), 'visit', CONCAT('Site visit: ', s3.name), v2.status, s3.name, v2.status, v2.id, ${iso('v2.created_at')} FROM site_visits v2 JOIN sites s3 ON s3.id = v2.site_id
  UNION ALL
  SELECT CONCAT('inspection-', i2.id), 'inspection', CONCAT('Inspection: ', s4.name), i2.status, s4.name, i2.status, i2.id, ${iso('COALESCE(i2.submitted_at, i2.updated_at)')} FROM inspections i2 JOIN sites s4 ON s4.id = i2.site_id
  UNION ALL
  SELECT CONCAT('report-', r2.id), 'report', CONCAT('Report ', r2.report_number), r2.status, r2.report_number, r2.status, r2.id, ${iso('r2.created_at')} FROM ${LATEST_REPORTS} r2
) a`;

export async function getDashboardOverview(
  query: DashboardQuery = {},
  context: DashboardRequestContext = { permissions: [], roles: [] }
): Promise<DashboardOverview> {
  const period = resolvePeriod(query);
  const activityType = normaliseActivityType(query.activityType);
  const limit = Math.min(Math.max(Math.trunc(query.activityLimit ?? 12), 1), 50);
  const offset = Math.max(Math.trunc(query.activityOffset ?? 0), 0);
  const types = allowedActivityTypes(context);
  const typePlaceholders = types.length ? types.map(() => "?").join(",") : "''";
  const activityWhere = `WHERE a.type IN (${typePlaceholders})${activityType !== "all" ? " AND a.type = ?" : ""}`;
  const activityParams: (string | number)[] = [...types, ...(activityType !== "all" ? [activityType] : [])];

  const pool = getPool();
  const results: unknown[] = await Promise.all([
    pool.execute("SELECT COUNT(*) AS total FROM clients"),
    pool.execute("SELECT COUNT(*) AS total FROM sites"),
    pool.execute("SELECT COUNT(*) AS total FROM employees WHERE employment_status = 'active'"),
    pool.execute("SELECT COUNT(*) AS total FROM site_visits"),
    pool.execute(`SELECT COUNT(*) AS total FROM ${LATEST_REPORTS} latest_reports`),
    pool.execute("SELECT COUNT(*) AS total FROM inspections"),
    pool.execute("SELECT COUNT(*) AS total FROM findings"),
    pool.execute("SELECT 1 AS ok"),
    pool.execute(`SELECT
      SUM(CASE WHEN request_status = 'pending' AND consumed_at IS NULL AND expires_at > NOW() AND outcome IS NULL THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN request_status IN ('approved','completed') OR (outcome = 'reset_link_generated' AND request_status NOT IN ('rejected','expired')) THEN 1 ELSE 0 END) AS approved,
      SUM(CASE WHEN request_status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
      COUNT(*) AS total
      FROM password_reset_tokens`),
    pool.execute("SELECT COUNT(*) AS total FROM site_visits WHERE planned_start >= NOW() AND status IN ('scheduled','in_progress')"),
    pool.execute(`SELECT COUNT(*) AS total FROM inspections i WHERE i.status = 'draft' AND (
      EXISTS (SELECT 1 FROM checkin_events ce WHERE ce.visit_id = i.visit_id AND ce.event_type = 'check_in')
      OR EXISTS (SELECT 1 FROM site_visits v WHERE v.id = i.visit_id AND v.status = 'in_progress'))`),
    pool.execute("SELECT COUNT(*) AS total FROM inspections WHERE status IN ('submitted','amended') AND submitted_at IS NOT NULL"),
    pool.execute(`SELECT
      (SELECT COUNT(*) FROM ${LATEST_REPORTS} latest_reports WHERE status IN ('draft','submitted','changes_requested')) +
      (SELECT COUNT(*) FROM inspections i WHERE i.status IN ('submitted','amended') AND NOT EXISTS (SELECT 1 FROM ${LATEST_REPORTS} latest_report WHERE latest_report.inspection_id = i.id)) AS total`),
    pool.execute("SELECT COUNT(*) AS total FROM findings WHERE status IN ('open','in_progress','resolved_pending_verification')"),
    pool.execute("SELECT COUNT(*) AS total FROM corrective_actions WHERE status IN ('open','in_progress') AND target_date IS NOT NULL AND target_date < CURDATE()"),
    pool.execute(`SELECT * FROM (${ACTIVITY_UNION}) a ${activityWhere} ORDER BY occurredAt DESC LIMIT ? OFFSET ?`, [...activityParams, limit, offset]),
    pool.execute(`SELECT COUNT(*) AS total FROM (${ACTIVITY_UNION}) a ${activityWhere}`, activityParams),
    pool.execute(`SELECT prt.id, u.email, prt.request_status, prt.outcome, ${iso('COALESCE(prt.processed_at, prt.created_at)')} AS occurredAt
      FROM password_reset_tokens prt JOIN users u ON u.id = prt.user_id
      WHERE prt.request_status <> 'pending' OR prt.processed_at IS NOT NULL OR prt.outcome IS NOT NULL
      ORDER BY COALESCE(prt.processed_at, prt.created_at) DESC LIMIT 6`),
    pool.execute(`SELECT DATE_FORMAT(COALESCE(submitted_at, inspection_date), '%Y-%m') AS month, COUNT(*) AS total
      FROM inspections WHERE status IN ('submitted','amended') AND COALESCE(submitted_at, inspection_date) BETWEEN ? AND ?
      GROUP BY month ORDER BY month`, [period.fromTs, period.toTs]),
    pool.execute(`SELECT CASE
        WHEN i.status IN ('submitted','amended') THEN 'completed'
        WHEN i.status = 'draft' AND (EXISTS (SELECT 1 FROM checkin_events ce WHERE ce.visit_id = i.visit_id AND ce.event_type = 'check_in') OR EXISTS (SELECT 1 FROM site_visits v WHERE v.id = i.visit_id AND v.status = 'in_progress')) THEN 'in_progress'
        ELSE 'pending' END AS label, COUNT(*) AS total
      FROM inspections i WHERE i.created_at BETWEEN ? AND ? GROUP BY label`, [period.fromTs, period.toTs]),
    pool.execute(`SELECT DATE_FORMAT(created_at, '%Y-%m') AS month, COUNT(*) AS total FROM ${LATEST_REPORTS} latest_reports
      WHERE created_at BETWEEN ? AND ? GROUP BY month ORDER BY month`, [period.fromTs, period.toTs]),
    pool.execute(`SELECT status, COUNT(*) AS total FROM findings WHERE created_at BETWEEN ? AND ? GROUP BY status`, [period.fromTs, period.toTs]),
    pool.execute(`SELECT c.id AS clientId, c.name AS client, COUNT(*) AS total FROM inspections i
      JOIN sites s ON s.id = i.site_id JOIN clients c ON c.id = s.client_id
      WHERE i.created_at BETWEEN ? AND ? GROUP BY c.id, c.name ORDER BY total DESC, c.name LIMIT 10`, [period.fromTs, period.toTs]),
    pool.execute(`SELECT e.id AS employeeId, e.full_name AS auditor, COUNT(*) AS total FROM inspections i
      JOIN employees e ON e.id = i.employee_id WHERE i.created_at BETWEEN ? AND ?
      GROUP BY e.id, e.full_name ORDER BY total DESC, e.full_name LIMIT 10`, [period.fromTs, period.toTs]),
    pool.execute(`SELECT prt.id, u.email, prt.request_status, prt.outcome, ${iso('prt.created_at')} AS createdAt, ${iso('prt.expires_at')} AS expiresAt
      FROM password_reset_tokens prt JOIN users u ON u.id = prt.user_id
      WHERE prt.request_status = 'pending' AND prt.consumed_at IS NULL AND prt.expires_at > NOW() AND prt.outcome IS NULL
      ORDER BY prt.created_at DESC LIMIT 20`)
  ]);
  const at = (index: number): Row[] => ((results[index] as [unknown, unknown])[0] ?? []) as Row[];
  const clientRows = at(0);
  const siteRows = at(1);
  const employeeRows = at(2);
  const visitRows = at(3);
  const reportRows = at(4);
  const inspectionRows = at(5);
  const findingRows = at(6);
  const healthRows = at(7);
  const recoveryRows = at(8);
  const upcomingRows = at(9);
  const ongoingRows = at(10);
  const completedRows = at(11);
  const pendingReportRows = at(12);
  const openFindingRows = at(13);
  const overdueRows = at(14);
  const activityRows = at(15);
  const activityTotalRows = at(16);
  const decisionRows = at(17);
  const completionRows = at(18);
  const inspectionStatusRows = at(19);
  const reportTrendRows = at(20);
  const findingRowsByStatus = at(21);
  const clientRowsByClient = at(22);
  const auditorRows = at(23);
  const pendingRecoveryRows = at(24);

  const p = context.permissions;
  const canClients = hasAny(p, "clients.read", "clients.manage", "clients.read_own");
  const canSites = hasAny(p, "sites.read", "sites.manage", "sites.read_own");
  const canEmployees = hasAny(p, "employees.read", "employees.read_self");
  const canVisits = hasAny(p, "site_visits.read", "site_visits.read_self", "site_assignments.read");
  const canInspections = hasAny(p, "inspections.read", "inspections.read_self", "auditor.module.read");
  const canReports = hasAny(p, "reports.read", "reports.read_own", "reports.create");
  const canFindings = hasAny(p, "findings.read", "corrective_actions.read", "inspections.read");
  const canRecovery = hasAny(p, "recovery.requests.read");

  const kpis: DashboardKpis = {
    totalClients: canClients ? count(clientRows) : 0,
    totalSites: canSites ? count(siteRows) : 0,
    totalEmployees: canEmployees ? count(employeeRows) : 0,
    totalSiteVisits: canVisits ? count(visitRows) : 0,
    totalInspectionReports: canReports ? count(reportRows) : 0,
    pendingRecoveryRequests: canRecovery ? Number(recoveryRows[0]?.pending ?? 0) : 0
  };

  const operational: DashboardOperational = {
    upcomingVisits: hasAny(p, "site_visits.read", "site_visits.read_self") ? count(upcomingRows) : 0,
    ongoingInspections: canInspections ? count(ongoingRows) : 0,
    completedInspections: canInspections ? count(completedRows) : 0,
    pendingReports: canReports ? count(pendingReportRows) : 0,
    openFindings: canFindings ? count(openFindingRows) : 0,
    overdueCorrectiveActions: canFindings ? count(overdueRows) : 0
  };

  const mapActivity = (rows: unknown): ActivityEvent[] => (rows as Row[]).map((row) => ({
    id: String(row.id),
    type: String(row.type),
    title: String(row.title),
    detail: row.detail == null ? null : String(row.detail),
    entityName: row.entityName == null ? null : String(row.entityName),
    status: row.status == null ? null : String(row.status),
    entityId: Number(row.entityId),
    occurredAt: row.occurredAt == null ? null : String(row.occurredAt)
  }));

  const activityItems = mapActivity(activityRows);
  const activityTotal = count(activityTotalRows);
  const completionValues = (completionRows as Row[]).map((row) => ({ month: String(row.month), total: Number(row.total) }));
  const reportValues = (reportTrendRows as Row[]).map((row) => ({ month: String(row.month), total: Number(row.total) }));
  const completionMonths = monthSeries(period.from, period.to);
  const reportMonths = monthSeries(period.from, period.to);
  const completionMap = new Map(completionValues.map((row) => [row.month, row.total]));
  const reportMap = new Map(reportValues.map((row) => [row.month, row.total]));
  const findingCounts = (findingRowsByStatus as Row[]).map((row) => ({ status: String(row.status), total: Number(row.total) }));
  const resolved = findingCounts.filter((row) => row.status === "verified" || row.status === "closed").reduce((sum, row) => sum + row.total, 0);
  const findingTotal = findingCounts.reduce((sum, row) => sum + row.total, 0);

  const analytics: DashboardAnalytics = {
    period: { from: period.from, to: period.to },
    monthlyInspectionCompletions: canInspections ? completionMonths.map((month) => ({ month, completed: completionMap.get(month) ?? 0 })) : [],
    inspectionStatus: canInspections ? (inspectionStatusRows as Row[]).map((row) => ({ label: String(row.label), total: Number(row.total) })) : [],
    reportGeneration: canReports ? reportMonths.map((month) => ({ month, reports: reportMap.get(month) ?? 0 })) : [],
    findingResolution: canFindings ? findingCounts : [],
    clientDistribution: canClients ? (clientRowsByClient as Row[]).map((row) => ({ clientId: Number(row.clientId), client: String(row.client), inspections: Number(row.total) })) : [],
    auditorWorkload: canInspections ? (auditorRows as Row[]).map((row) => ({ employeeId: Number(row.employeeId), auditor: String(row.auditor), inspections: Number(row.total) })) : [],
    resolutionRate: canFindings && findingTotal > 0 ? Math.round((resolved / findingTotal) * 1000) / 10 : 0
  };

  const recoveryRow = (recoveryRows as Row[])[0] ?? {};
  const recovery: DashboardRecovery | null = canRecovery ? {
    counts: {
      pending: Number(recoveryRow.pending ?? 0),
      approved: Number(recoveryRow.approved ?? 0),
      rejected: Number(recoveryRow.rejected ?? 0),
      total: Number(recoveryRow.total ?? 0)
    },
    pendingRequests: pendingRecoveryRows.map((row) => ({
      id: Number(row.id),
      email: String(row.email),
      requestStatus: String(row.request_status),
      outcome: row.outcome == null ? null : String(row.outcome),
      createdAt: row.createdAt == null ? null : String(row.createdAt),
      expiresAt: row.expiresAt == null ? null : String(row.expiresAt)
    })),
    recentDecisions: (decisionRows as Row[]).map((row) => ({
      id: Number(row.id),
      email: String(row.email),
      requestStatus: String(row.request_status),
      outcome: row.outcome == null ? null : String(row.outcome),
      occurredAt: row.occurredAt == null ? null : String(row.occurredAt)
    }))
  } : null;

  return {
    kpis,
    operational,
    recentActivity: activityItems.slice(0, 12),
    activity: { items: activityItems, total: activityTotal, limit, offset, hasMore: offset + activityItems.length < activityTotal, type: activityType },
    analytics,
    recovery,
    workspaceCounts: {
      clients: canClients ? count(clientRows) : 0,
      sites: canSites ? count(siteRows) : 0,
      employees: canEmployees ? count(employeeRows) : 0,
      visits: canVisits ? count(visitRows) : 0,
      inspections: canInspections ? count(inspectionRows) : 0,
      findings: canFindings ? count(findingRows) : 0,
      reports: canReports ? count(reportRows) : 0
    },
    systemHealth: (healthRows as Row[])[0]?.ok ? { database: "ok", checkedAt: new Date().toISOString() } : null,
    definitions: DEFINITIONS,
    generatedAt: new Date().toISOString()
  };
}
