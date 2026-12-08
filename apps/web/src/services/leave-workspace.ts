import { fetchCsrfToken } from "./api.js";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export type LeaveStatus = "all" | "pending" | "approved" | "rejected" | "withdrawn";
export type LeaveSortBy = "createdAt" | "startDate" | "endDate" | "employeeName" | "leaveType" | "status" | "id";
export type LeaveSortDirection = "asc" | "desc";
export type LeaveCalendarGroup = "day" | "week" | "month";

export interface LeaveWorkspaceQuery {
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

export interface LeaveRequestItem {
  id: number;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  department: string | null;
  jobTitle: string | null;
  leaveType: string;
  startDate: string;
  endDate: string;
  durationDays: number;
  reason: string;
  status: Exclude<LeaveStatus, "all">;
  decisionByUserId: number | null;
  decisionNote: string | null;
  decidedAt: string | null;
  withdrawnAt: string | null;
  createdAt: string;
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
  items: LeaveRequestItem[];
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
  items: LeaveRequestItem[];
}

export interface LeaveCalendarResult {
  from: string;
  to: string;
  groupBy: LeaveCalendarGroup;
  buckets: LeaveCalendarBucket[];
  items: LeaveRequestItem[];
  total: number;
  generatedAt: string;
}

export interface LeaveAvailabilityItem {
  id: number;
  employeeId: number;
  employeeName: string | null;
  employeeCode?: string | null;
  from: string;
  to: string;
  status: "available" | "unavailable" | "tentative";
  notes: string | null;
  source?: "approved_leave";
}

export interface LeaveAvailabilityResult {
  manual: LeaveAvailabilityItem[];
  leaveBlocks: LeaveAvailabilityItem[];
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
  approvedLeaves: LeaveRequestItem[];
  pendingLeaves: LeaveRequestItem[];
  availability: LeaveAvailabilityItem[];
  visits: Array<{ id: number; plannedStart: string; plannedEnd: string; status: string }>;
  generatedAt: string;
}

export interface LeaveSubmissionInput {
  leaveType: string;
  startDate: string;
  endDate: string;
  reason: string;
}

function queryString(query: object = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const result = params.toString();
  return result ? `?${result}` : "";
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers ?? {});
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) headers.set("X-CSRF-Token", await fetchCsrfToken());
  const response = await fetch(`${API_BASE}${path}`, { ...options, method, credentials: "include", headers });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error((body as { error?: { message?: string } }).error?.message ?? "Request failed.");
  }
  return response.json() as Promise<T>;
}

export async function getLeaveWorkspaceOverview(query: LeaveWorkspaceQuery = {}): Promise<LeaveWorkspaceOverview> {
  return request<LeaveWorkspaceOverview>(`/api/leave-workspace/overview${queryString(query)}`);
}

export async function getLeaveDirectory(query: LeaveWorkspaceQuery = {}): Promise<{ items: LeaveRequestItem[]; total: number; page: number; pageSize: number }> {
  return request(`/api/leave-workspace/directory${queryString(query)}`);
}

export async function getLeaveCalendar(query: LeaveCalendarQuery = {}): Promise<LeaveCalendarResult> {
  return request<LeaveCalendarResult>(`/api/leave-workspace/calendar${queryString(query)}`);
}

export async function getLeaveApprovals(query: LeaveWorkspaceQuery = {}): Promise<{ items: LeaveRequestItem[]; total: number }> {
  return request(`/api/leave-workspace/approvals${queryString(query)}`);
}

export async function listLeaveTypes(): Promise<string[]> {
  const result = await request<{ items: string[] }>("/api/leave-workspace/types");
  return result.items;
}

export async function getLeaveAvailability(query: LeaveWorkspaceQuery = {}): Promise<LeaveAvailabilityResult> {
  return request<LeaveAvailabilityResult>(`/api/leave-workspace/availability${queryString(query)}`);
}

export async function getSchedulingConflicts(query: {
  employeeId: number;
  startDate: string;
  endDate: string;
  startTime?: string;
  endTime?: string;
  excludeVisitId?: number;
}): Promise<LeaveConflictResult> {
  return request<LeaveConflictResult>(`/api/leave-workspace/conflict${queryString(query)}`);
}

export async function downloadLeavesCsv(query: LeaveWorkspaceQuery = {}): Promise<void> {
  const response = await fetch(`${API_BASE}/api/leave-workspace/export${queryString(query)}`, { credentials: "include" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error((body as { error?: { message?: string } }).error?.message ?? "Failed to export leave requests.");
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "leave-requests-filtered.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function submitLeaveRequest(input: LeaveSubmissionInput): Promise<LeaveRequestItem> {
  const result = await request<{ request: LeaveRequestItem }>("/api/leave-workspace/requests", { method: "POST", body: JSON.stringify(input) });
  return result.request;
}

export async function withdrawLeaveRequest(id: number): Promise<LeaveRequestItem> {
  const result = await request<{ request: LeaveRequestItem }>(`/api/leave-workspace/requests/${id}/withdraw`, { method: "POST" });
  return result.request;
}

export async function decideLeaveRequest(id: number, decision: "approved" | "rejected", note = ""): Promise<LeaveRequestItem> {
  const result = await request<{ request: LeaveRequestItem }>(`/api/leave-workspace/requests/${id}/decide`, {
    method: "POST",
    body: JSON.stringify({ decision, note })
  });
  return result.request;
}

export async function cancelLeaveRequest(id: number, note = ""): Promise<LeaveRequestItem> {
  const result = await request<{ request: LeaveRequestItem }>(`/api/leave-workspace/requests/${id}/cancel`, {
    method: "POST",
    body: JSON.stringify({ note })
  });
  return result.request;
}
