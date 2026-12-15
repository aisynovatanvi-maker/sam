import { getPool } from "../../db/pool.js";
import type { LeaveRequestRecord } from "./leave.service.js";

type DbRow = Record<string, unknown>;
type DbValue = string | number | boolean | Date | Buffer | null;

export type LeaveScope = "self" | "all";
export type LeaveSortBy = "createdAt" | "startDate" | "endDate" | "employeeName" | "leaveType" | "status" | "id";
export type LeaveSortDirection = "asc" | "desc";
export type LeaveStatus = "all" | "pending" | "approved" | "rejected" | "withdrawn";
export type LeaveCalendarGroup = "day" | "week" | "month";

export interface LeaveWorkspaceQuery {
  scope?: LeaveScope;
  q?: string;
  employeeId?: number;
  status?: LeaveStatus;
  leaveType?: string;
  from?: string;
  to?: string;
  sortBy?: LeaveSortBy;
  sortDir?: LeaveSortDirection;
  page?: number;
  pageSize?: number;
}

export interface LeaveCalendarQuery extends LeaveWorkspaceQuery {
  groupBy?: LeaveCalendarGroup;
}

export interface LeaveWorkspaceContext {
  userId: number;
  employeeId: number | null;
  canReadAll: boolean;
  canReadSelf: boolean;
  canCreate: boolean;
  canDecide: boolean;
  canManageAvailability: boolean;
}

export interface LeaveListItem extends LeaveRequestRecord {
  employeeCode: string;
  employeeName: string;
  department: string | null;
  jobTitle: string | null;
  durationDays: number;
}

export interface LeaveKpis {
  totalRequests: number;
  pendingRequests: number;
  approvedRequests: number;
  rejectedRequests: number;
  withdrawnRequests: number;
  employeesOnLeaveToday: number;
  upcomingApproved: number;
}

export interface LeaveCapabilities {
  canSubmit: boolean;
  canDecide: boolean;
  canCancelApproved: boolean;
  canManageAvailability: boolean;
  balances: boolean;
  halfDay: boolean;
  workingDayPolicy: boolean;
  supportingDocuments: boolean;
}

export interface LeaveWorkspaceOverview {
  kpis: LeaveKpis;
  definitions: Array<{ label: string; description: string }>;
  items: LeaveListItem[];
  total: number;
  page: number;
  pageSize: number;
  capabilities: LeaveCapabilities;
  generatedAt: string;
}

export interface LeaveCalendarBucket {
  key: string;
  label: string;
  from: string;
  to: string;
  count: number;
  items: LeaveListItem[];
}

export interface LeaveCalendarResult {
  from: string;
  to: string;
  groupBy: LeaveCalendarGroup;
  buckets: LeaveCalendarBucket[];
  items: LeaveListItem[];
  total: number;
  generatedAt: string;
}

export interface LeaveAvailabilityBlock {
  id: number;
  employeeId: number;
  employeeName: string | null;
  employeeCode: string | null;
  from: string;
  to: string;
  status: "unavailable";
  source: "approved_leave";
  notes: string;
}

export interface LeaveManualAvailability {
  id: number;
  employeeId: number;
  employeeName: string | null;
  from: string;
  to: string;
  status: "available" | "unavailable" | "tentative";
  notes: string | null;
}

export interface LeaveAvailabilityResult {
  manual: LeaveManualAvailability[];
  leaveBlocks: LeaveAvailabilityBlock[];
  generatedAt: string;
}

export interface LeaveConflictResult {
  employeeId: number;
  startDate: string;
  endDate: string;
  hasApprovedLeaveConflict: boolean;
  hasPendingLeave: boolean;
  hasAvailabilityConflict: boolean;
  hasVisitConflict: boolean;
  approvedLeaves: LeaveListItem[];
  pendingLeaves: LeaveListItem[];
  availability: LeaveManualAvailability[];
  visits: Array<{ id: number; plannedStart: string; plannedEnd: string; status: string }>;
  generatedAt: string;
}

const statusValues: LeaveStatus[] = ["all", "pending", "approved", "rejected", "withdrawn"];

function display(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function asNumber(value: unknown): number {
  return Number(value ?? 0);
}

function dateOnly(value: string | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function addDays(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function currentMonthRange(): { from: string; to: string } {
  const now = new Date();
  const from = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  return { from, to: `${from.slice(0, 7)}-${String(lastDay).padStart(2, "0")}` };
}

function overlaps(startA: string, endA: string, startB: string, endB: string): boolean {
  return startA <= endB && endA >= startB;
}

function mapLeaveRow(row: DbRow): LeaveListItem {
  return {
    id: asNumber(row.id),
    employeeId: asNumber(row.employee_id),
    leaveType: display(row.leave_type),
    startDate: String(row.start_date),
    endDate: String(row.end_date),
    reason: display(row.reason),
    status: row.status as LeaveRequestRecord["status"],
    decisionByUserId: row.decision_by_user_id === null || row.decision_by_user_id === undefined ? null : Number(row.decision_by_user_id),
    decisionNote: nullableText(row.decision_note),
    decidedAt: row.decided_at ? String(row.decided_at) : null,
    withdrawnAt: row.withdrawn_at ? String(row.withdrawn_at) : null,
    createdAt: String(row.created_at),
    employeeCode: display(row.employee_code),
    employeeName: display(row.full_name),
    department: nullableText(row.department),
    jobTitle: nullableText(row.job_title),
    durationDays: asNumber(row.duration_days)
  };
}

function capabilitiesOf(context: LeaveWorkspaceContext): LeaveCapabilities {
  return {
    canSubmit: context.canCreate,
    canDecide: context.canDecide,
    canCancelApproved: context.canDecide,
    canManageAvailability: context.canManageAvailability,
    balances: false,
    halfDay: false,
    workingDayPolicy: false,
    supportingDocuments: false
  };
}

function definitions(): Array<{ label: string; description: string }> {
  return [
    { label: "Total Requests", description: "Leave records matching the active filters." },
    { label: "Pending", description: "Requests awaiting an authorised decision." },
    { label: "Approved", description: "Requests approved by an authorised reviewer." },
    { label: "Rejected", description: "Requests declined by an authorised reviewer." },
    { label: "Withdrawn", description: "Requests withdrawn or cancelled; original decision history is retained." },
    { label: "On Leave Today", description: "Approved requests covering today's date." },
    { label: "Upcoming Approved", description: "Approved requests starting after today." }
  ];
}

function forcedEmployeeId(query: LeaveWorkspaceQuery, context: LeaveWorkspaceContext): number | null {
  return context.canReadAll ? query.employeeId ?? null : context.employeeId ?? -1;
}

function buildWhere(query: LeaveWorkspaceQuery, context: LeaveWorkspaceContext): { sql: string; values: DbValue[] } {
  const where: string[] = [];
  const values: DbValue[] = [];
  const employeeId = forcedEmployeeId(query, context);
  if (employeeId !== null) {
    where.push("lr.employee_id = ?");
    values.push(employeeId);
  }
  if (query.status && statusValues.includes(query.status) && query.status !== "all") {
    where.push("lr.status = ?");
    values.push(query.status);
  }
  if (query.leaveType) {
    where.push("lr.leave_type = ?");
    values.push(query.leaveType);
  }
  const from = dateOnly(query.from);
  const to = dateOnly(query.to);
  if (from) { where.push("lr.end_date >= ?"); values.push(from); }
  if (to) { where.push("lr.start_date <= ?"); values.push(to); }
  if (query.q) {
    const like = `%${query.q}%`;
    where.push("(e.full_name LIKE ? OR e.employee_code LIKE ? OR lr.leave_type LIKE ? OR lr.reason LIKE ?)");
    values.push(like, like, like, like);
  }
  return { sql: where.length ? `WHERE ${where.join(" AND ")}` : "", values };
}

function orderBy(query: LeaveWorkspaceQuery): string {
  const columns: Record<LeaveSortBy, string> = {
    createdAt: "lr.created_at",
    startDate: "lr.start_date",
    endDate: "lr.end_date",
    employeeName: "e.full_name",
    leaveType: "lr.leave_type",
    status: "lr.status",
    id: "lr.id"
  };
  const column = query.sortBy && columns[query.sortBy] ? columns[query.sortBy] : "lr.created_at";
  const direction = query.sortDir === "asc" ? "ASC" : "DESC";
  return `ORDER BY ${column} ${direction}, lr.id DESC`;
}

const leaveFromSql = `
  FROM leave_requests lr
  JOIN employees e ON e.id = lr.employee_id`;

const leaveSelectSql = `
  SELECT lr.*, e.employee_code, e.full_name, e.department, e.job_title,
         (DATEDIFF(lr.end_date, lr.start_date) + 1) AS duration_days
  ${leaveFromSql}`;

async function queryRows(sql: string, values: DbValue[] = []): Promise<DbRow[]> {
  const [rows] = await getPool().execute(sql, values);
  return rows as DbRow[];
}

async function listMatchingLeaves(query: LeaveWorkspaceQuery, context: LeaveWorkspaceContext): Promise<LeaveListItem[]> {
  const { sql, values } = buildWhere(query, context);
  const rows = await queryRows(`${leaveSelectSql} ${sql} ${orderBy(query)}`, values);
  return rows.map(mapLeaveRow);
}

export async function getLeaveWorkspaceOverview(
  query: LeaveWorkspaceQuery,
  context: LeaveWorkspaceContext
): Promise<LeaveWorkspaceOverview> {
  const { sql, values } = buildWhere(query, context);
  const [countRows, kpiRows] = await Promise.all([
    queryRows(`SELECT COUNT(*) AS total ${leaveFromSql} ${sql}`, values),
    queryRows(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN lr.status = 'pending' THEN 1 ELSE 0 END) AS pending,
              SUM(CASE WHEN lr.status = 'approved' THEN 1 ELSE 0 END) AS approved,
              SUM(CASE WHEN lr.status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
              SUM(CASE WHEN lr.status = 'withdrawn' THEN 1 ELSE 0 END) AS withdrawn,
              SUM(CASE WHEN lr.status = 'approved' AND CURDATE() BETWEEN lr.start_date AND lr.end_date THEN 1 ELSE 0 END) AS on_leave_today,
              SUM(CASE WHEN lr.status = 'approved' AND lr.start_date > CURDATE() THEN 1 ELSE 0 END) AS upcoming,
              COUNT(DISTINCT CASE WHEN lr.status = 'approved' AND CURDATE() BETWEEN lr.start_date AND lr.end_date THEN lr.employee_id END) AS employees_on_leave
       ${leaveFromSql} ${sql}`,
      values
    )
  ]);
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 10));
  const items = await queryRows(
    `${leaveSelectSql} ${sql} ${orderBy(query)} LIMIT ? OFFSET ?`,
    [...values, pageSize, (page - 1) * pageSize]
  );
  const kpi = kpiRows[0] ?? {};
  return {
    kpis: {
      totalRequests: asNumber(countRows[0]?.total ?? kpi.total),
      pendingRequests: asNumber(kpi.pending),
      approvedRequests: asNumber(kpi.approved),
      rejectedRequests: asNumber(kpi.rejected),
      withdrawnRequests: asNumber(kpi.withdrawn),
      employeesOnLeaveToday: asNumber(kpi.employees_on_leave),
      upcomingApproved: asNumber(kpi.upcoming)
    },
    definitions: definitions(),
    items: items.map(mapLeaveRow),
    total: asNumber(countRows[0]?.total),
    page,
    pageSize,
    capabilities: capabilitiesOf(context),
    generatedAt: new Date().toISOString()
  };
}

export async function getLeaveDirectory(
  query: LeaveWorkspaceQuery,
  context: LeaveWorkspaceContext
): Promise<{ items: LeaveListItem[]; total: number; page: number; pageSize: number }> {
  const { sql, values } = buildWhere(query, context);
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 10));
  const [countRows, rows] = await Promise.all([
    queryRows(`SELECT COUNT(*) AS total ${leaveFromSql} ${sql}`, values),
    queryRows(`${leaveSelectSql} ${sql} ${orderBy(query)} LIMIT ? OFFSET ?`, [...values, pageSize, (page - 1) * pageSize])
  ]);
  return { items: rows.map(mapLeaveRow), total: asNumber(countRows[0]?.total), page, pageSize };
}

export async function getLeaveApprovals(
  query: LeaveWorkspaceQuery,
  context: LeaveWorkspaceContext
): Promise<{ items: LeaveListItem[]; total: number }> {
  const items = await listMatchingLeaves({ ...query, status: "pending" }, context);
  return { items, total: items.length };
}

export async function getLeaveCalendar(
  query: LeaveCalendarQuery,
  context: LeaveWorkspaceContext
): Promise<LeaveCalendarResult> {
  const month = currentMonthRange();
  const from = dateOnly(query.from) ?? month.from;
  const to = dateOnly(query.to) ?? month.to;
  const groupBy = query.groupBy === "day" || query.groupBy === "week" ? query.groupBy : "month";
  const items = await listMatchingLeaves({ ...query, from, to, page: 1, pageSize: 100 }, context);
  const buckets: LeaveCalendarBucket[] = [];

  if (groupBy === "day") {
    let cursor = from;
    let safety = 0;
    while (cursor <= to && safety < 366) {
      const bucketItems = items.filter((item) => overlaps(item.startDate, item.endDate, cursor, cursor));
      buckets.push({
        key: cursor,
        label: new Date(`${cursor}T00:00:00.000Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }),
        from: cursor,
        to: cursor,
        count: bucketItems.length,
        items: bucketItems
      });
      cursor = addDays(cursor, 1);
      safety += 1;
    }
  } else {
    const starts = new Set<string>();
    if (groupBy === "month") {
      for (const item of items) starts.add(item.startDate.slice(0, 7));
      if (!starts.size) starts.add(from.slice(0, 7));
    } else {
      let cursor = from;
      let safety = 0;
      while (cursor <= to && safety < 366) {
        starts.add(cursor);
        cursor = addDays(cursor, 7);
        safety += 1;
      }
    }
    for (const start of [...starts].sort()) {
      const bucketFrom = groupBy === "month" ? `${start}-01` : start;
      const lastDay = groupBy === "month"
        ? new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0)).getUTCDate()
        : 6;
      const bucketTo = groupBy === "month"
        ? `${start}-${String(lastDay).padStart(2, "0")}`
        : addDays(start, lastDay);
      const effectiveFrom = bucketFrom < from ? from : bucketFrom;
      const effectiveTo = bucketTo > to ? to : bucketTo;
      if (effectiveFrom > effectiveTo) continue;
      const bucketItems = items.filter((item) => overlaps(item.startDate, item.endDate, effectiveFrom, effectiveTo));
      buckets.push({
        key: start,
        label: groupBy === "month"
          ? new Date(`${bucketFrom}T00:00:00.000Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
          : `Week of ${new Date(`${start}T00:00:00.000Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`,
        from: effectiveFrom,
        to: effectiveTo,
        count: bucketItems.length,
        items: bucketItems
      });
    }
  }

  return { from, to, groupBy, buckets, items, total: items.length, generatedAt: new Date().toISOString() };
}

export async function listLeaveTypes(context: LeaveWorkspaceContext): Promise<string[]> {
  const employeeId = context.canReadAll ? null : context.employeeId ?? -1;
  const values: DbValue[] = [];
  const where = employeeId === null ? "" : "WHERE employee_id = ?";
  if (employeeId !== null) values.push(employeeId);
  const rows = await queryRows(`SELECT DISTINCT leave_type FROM leave_requests ${where} ORDER BY leave_type ASC`, values);
  return rows.map((row) => display(row.leave_type)).filter(Boolean);
}

export async function getLeaveAvailability(
  query: LeaveWorkspaceQuery,
  context: LeaveWorkspaceContext
): Promise<LeaveAvailabilityResult> {
  const employeeId = forcedEmployeeId(query, context);
  const filterByEmployee = employeeId !== null;
  const from = dateOnly(query.from);
  const to = dateOnly(query.to);
  const values: DbValue[] = [];
  let whereSql = "WHERE 1 = 1";
  if (filterByEmployee) { whereSql += " AND a.employee_id = ?"; values.push(employeeId as number); }
  let dateSql = "";
  if (from) { dateSql += " AND a.available_to >= ?"; values.push(from); }
  if (to) { dateSql += " AND a.available_from <= ?"; values.push(to); }
  const manualRows = await queryRows(
    `SELECT a.*, e.full_name, e.employee_code
     FROM employee_availability a
     JOIN employees e ON e.id = a.employee_id
     ${whereSql}${dateSql}
     ORDER BY a.available_from ASC`,
    values
  );
  const leaveValues: DbValue[] = [];
  let leaveWhereSql = "WHERE lr.status = 'approved'";
  if (filterByEmployee) { leaveWhereSql += " AND lr.employee_id = ?"; leaveValues.push(employeeId as number); }
  let leaveDateSql = "";
  if (from) { leaveDateSql += " AND lr.end_date >= ?"; leaveValues.push(from); }
  if (to) { leaveDateSql += " AND lr.start_date <= ?"; leaveValues.push(to); }
  const leaveRows = await queryRows(
    `SELECT lr.*, e.employee_code, e.full_name, e.department, e.job_title,
            (DATEDIFF(lr.end_date, lr.start_date) + 1) AS duration_days
     FROM leave_requests lr
     JOIN employees e ON e.id = lr.employee_id
     ${leaveWhereSql}${leaveDateSql}
     ORDER BY lr.start_date ASC`,
    leaveValues
  );
  return {
    manual: manualRows.map((row) => ({
      id: asNumber(row.id),
      employeeId: asNumber(row.employee_id),
      employeeName: nullableText(row.full_name),
      from: String(row.available_from),
      to: String(row.available_to),
      status: row.availability_status as LeaveManualAvailability["status"],
      notes: nullableText(row.notes)
    })),
    leaveBlocks: leaveRows.map(mapLeaveRow).map((item) => ({
      id: item.id,
      employeeId: item.employeeId,
      employeeName: item.employeeName || null,
      employeeCode: item.employeeCode || null,
      from: item.startDate,
      to: item.endDate,
      status: "unavailable" as const,
      source: "approved_leave" as const,
      notes: `${item.leaveType} leave: ${item.reason}`
    })),
    generatedAt: new Date().toISOString()
  };
}

export async function getSchedulingConflicts(input: {
  employeeId: number;
  startDate: string;
  endDate: string;
  startTime?: string;
  endTime?: string;
  excludeVisitId?: number;
}): Promise<LeaveConflictResult> {
  const leaveValues: DbValue[] = [input.employeeId, input.endDate, input.startDate];
  const leaveRows = await queryRows(
    `${leaveSelectSql}
     WHERE lr.employee_id = ? AND lr.start_date <= ? AND lr.end_date >= ? AND lr.status IN ('approved','pending')
     ORDER BY lr.start_date ASC`,
    leaveValues
  );
  const leaves = leaveRows.map(mapLeaveRow);
  const approvedLeaves = leaves.filter((item) => item.status === "approved");
  const pendingLeaves = leaves.filter((item) => item.status === "pending");
  const availabilityRows = await queryRows(
    `SELECT a.*, e.full_name, e.employee_code
     FROM employee_availability a
     JOIN employees e ON e.id = a.employee_id
     WHERE a.employee_id = ? AND a.availability_status = 'unavailable' AND a.available_from <= ? AND a.available_to >= ?
     ORDER BY a.available_from ASC`,
    [input.employeeId, input.endDate, input.startDate]
  );
  const visitValues: DbValue[] = [input.employeeId, input.startTime ?? `${input.startDate}T00:00:00`, input.endTime ?? `${input.endDate}T23:59:59`];
  let excludeSql = "";
  if (input.excludeVisitId) { excludeSql = " AND sv.id <> ?"; visitValues.push(input.excludeVisitId); }
  const visitRows = await queryRows(
    `SELECT sv.id, sv.planned_start, sv.planned_end, sv.status
     FROM site_visits sv
     WHERE sv.employee_id = ? AND sv.status IN ('scheduled','in_progress')
       AND sv.planned_start < ? AND sv.planned_end > ?${excludeSql}
     ORDER BY sv.planned_start ASC`,
    visitValues
  );
  return {
    employeeId: input.employeeId,
    startDate: input.startDate,
    endDate: input.endDate,
    hasApprovedLeaveConflict: approvedLeaves.length > 0,
    hasPendingLeave: pendingLeaves.length > 0,
    hasAvailabilityConflict: availabilityRows.length > 0,
    hasVisitConflict: visitRows.length > 0,
    approvedLeaves,
    pendingLeaves,
    availability: availabilityRows.map((row) => ({
      id: asNumber(row.id),
      employeeId: asNumber(row.employee_id),
      employeeName: nullableText(row.full_name),
      from: String(row.available_from),
      to: String(row.available_to),
      status: "unavailable" as const,
      notes: nullableText(row.notes)
    })),
    visits: visitRows.map((row) => ({
      id: asNumber(row.id),
      plannedStart: String(row.planned_start),
      plannedEnd: String(row.planned_end),
      status: String(row.status)
    })),
    generatedAt: new Date().toISOString()
  };
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function exportLeavesCsv(
  query: LeaveWorkspaceQuery,
  context: LeaveWorkspaceContext
): Promise<string> {
  const { sql, values } = buildWhere(query, context);
  const rows = await queryRows(`${leaveSelectSql} ${sql} ${orderBy(query)} LIMIT 10000`, values);
  const header = [
    "Request ID", "Employee ID", "Employee Code", "Employee Name", "Department", "Job Title",
    "Leave Type", "Start Date", "End Date", "Duration Days", "Status", "Reason",
    "Decision Note", "Decided At", "Withdrawn At", "Created At"
  ];
  const lines = rows.map(mapLeaveRow).map((item) => [
    item.id, item.employeeId, item.employeeCode, item.employeeName, item.department, item.jobTitle,
    item.leaveType, item.startDate, item.endDate, item.durationDays, item.status, item.reason,
    item.decisionNote, item.decidedAt, item.withdrawnAt, item.createdAt
  ].map(csvCell).join(","));
  return [header.map(csvCell).join(","), ...lines].join("\r\n");
}
