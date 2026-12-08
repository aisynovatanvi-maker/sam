import type { Assignment, Visit } from "./scheduling.js";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export type ScheduleStatus = "scheduled" | "in_progress" | "completed" | "cancelled" | "no_show";
export type ScheduleStatusFilter = ScheduleStatus | "all";
export type ScheduleSortBy = "plannedStart" | "plannedEnd" | "siteName" | "clientName" | "employeeName" | "status" | "id";
export type ScheduleSortDirection = "asc" | "desc";

export interface ScheduleWorkspaceParams {
  q?: string;
  clientId?: number;
  siteId?: number;
  employeeId?: number;
  status?: ScheduleStatusFilter;
  from?: string;
  to?: string;
  sortBy?: ScheduleSortBy;
  sortDir?: ScheduleSortDirection;
  page?: number;
  pageSize?: number;
}

export interface WorkspaceSite {
  id: number;
  name: string;
  siteCode: string | null;
  clientId: number | null;
  clientName: string | null;
  timeZone: string | null;
}

export interface ScheduleKpis {
  totalAssignments: number;
  upcomingVisits: number;
  completedVisits: number;
  pendingVisits: number;
  inProgressVisits: number;
  cancelledVisits: number;
}

export interface ScheduleReconciliation {
  totalVisits: number;
  statusBreakdown: Record<ScheduleStatus, number>;
  assignmentsWithVisits: number;
  assignmentsWithoutVisits: number;
  visitsWithoutAssignment: number;
  statusTotalMatchesVisitTotal: boolean;
  note: string;
}

export interface ScheduleWorkspace {
  query: Required<Pick<ScheduleWorkspaceParams, "q" | "status" | "sortBy" | "sortDir" | "page" | "pageSize">> &
    Partial<Pick<ScheduleWorkspaceParams, "clientId" | "siteId" | "employeeId" | "from" | "to">>;
  kpis: ScheduleKpis;
  reconciliation: ScheduleReconciliation;
  definitions: Array<{ label: string; description: string }>;
  allItems: Visit[];
  items: Visit[];
  assignments: Assignment[];
  sites: WorkspaceSite[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  capabilities: { canManageVisits: boolean; canReadVisits: boolean; canReadAssignments: boolean };
  calendar: { timeZone: string; statusTransitions: Record<ScheduleStatus, ScheduleStatus[]> };
  generatedAt: string;
  notice?: string;
}

export interface ScheduleVisitDetails {
  visit: Visit & { siteAddress?: string | null };
  attendance: {
    checkInAt: string | null;
    checkInLatitude: number | null;
    checkInLongitude: number | null;
    checkOutAt: string | null;
    checkOutLatitude: number | null;
    checkOutLongitude: number | null;
  };
  inspection: { id: number; status: string; inspectionDate: string | null; summary: string | null; submittedAt?: string | null } | null;
  report?: { id: number; status: string; reportNumber: string | null } | null;
  evidence?: Array<{ id: number; evidenceType: string; fileName: string; capturedAt: string | null }>;
  timeline?: Array<{ label: string; at: string; actor: string | null }>;
  allowedTransitions: ScheduleStatus[];
}

function toQuery(params: ScheduleWorkspaceParams): string {
  const values = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "" || value === "all") continue;
    values.set(key, String(value));
  }
  const text = values.toString();
  return text ? `?${text}` : "";
}

async function request<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { credentials: "include" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: { message?: string }; message?: string };
    throw new Error(body.error?.message ?? body.message ?? "Request failed.");
  }
  return response.json() as Promise<T>;
}

export async function getScheduleWorkspace(params: ScheduleWorkspaceParams = {}): Promise<ScheduleWorkspace> {
  return request<ScheduleWorkspace>(`/api/schedule-workspace${toQuery(params)}`);
}

export async function getScheduleVisitDetails(id: number): Promise<ScheduleVisitDetails> {
  return request<ScheduleVisitDetails>(`/api/schedule-workspace/visits/${id}`);
}

export async function exportScheduleCsv(params: ScheduleWorkspaceParams = {}): Promise<string> {
  const response = await fetch(`${API_BASE}/api/schedule-workspace/export${toQuery(params)}`, { credentials: "include" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: { message?: string }; message?: string };
    throw new Error(body.error?.message ?? body.message ?? "Failed to export schedule.");
  }
  return response.text();
}
