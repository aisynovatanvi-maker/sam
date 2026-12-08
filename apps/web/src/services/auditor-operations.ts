const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export type AuditorDirectoryStatus = "Active" | "Pending Activation" | "Inactive" | "Suspended";
export type AttendanceStatus = "Checked In" | "Checked Out" | "Incomplete";

export interface OperationsFilters {
  month: string;
  search?: string;
  status?: string;
  clientId?: number;
  siteId?: number;
  employeeId?: number;
  attendanceStatus?: string;
  page?: number;
  pageSize?: number;
  sort?: string;
  direction?: "asc" | "desc";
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

export interface OverviewResponse {
  kpis: {
    totalAuditors: number;
    activeAuditors: number;
    assignedInspections: number;
    ongoingInspections: number;
    completedInspections: number;
    pendingSubmissions: number;
  };
  definitions: Record<string, string>;
  visitSummary: {
    totalVisits: number;
    scheduledVisits: number;
    inProgressVisits: number;
    completedVisits: number;
    closedVisits: number;
  };
  capabilities: { canViewAll: boolean; month: string };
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

export interface AnalyticsResponse {
  inspection: {
    assigned: number;
    completed: number;
    pending: number;
    ongoing: number;
    completionRate: number | null;
    monthlyTrend: Array<{ month: string; assigned: number; completed: number }>;
  };
  attendance: {
    scheduled: number;
    attended: number;
    checkedIn: number;
    incomplete: number;
    cancelled: number;
    missed: number;
    completionRate: number | null;
  };
  auditors: Array<{
    employeeId: number;
    auditorName: string;
    assigned: number;
    completed: number;
    pending: number;
    scheduled: number;
    attended: number;
  }>;
  reporting: {
    generated: number;
    issued: number;
    pending: number;
    generationRate: number | null;
  };
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AttendanceResponse extends Paged<AttendanceRow> {
  summary: AttendanceSummary;
}

export interface InspectionResponse extends Paged<InspectionRow> {
  summary: {
    total: number;
    draft: number;
    inProgress: number;
    submitted: number;
    amended: number;
    reportsGenerated: number;
    reportsPending: number;
    reportsIssued: number;
  };
}

export interface OptionsResponse {
  clients: Array<{ id: number; name: string }>;
  sites: Array<{ id: number; name: string; clientId: number }>;
  auditors: DirectoryEntry[];
}

export interface AuditorProfile {
  auditor: DirectoryEntry;
  assignments: Array<{ id: number; status: string; effectiveFrom: string | null; effectiveTo: string | null; siteId: number; siteName: string; clientId: number; clientName: string }>;
  attendance: Array<{ checkinEventId: number; visitId: number; plannedStart: string; checkInAt: string; checkOutAt: string | null; clientName: string; siteName: string; visitStatus: string; notes: string | null; checkInEvidenceId: number | null; checkOutEvidenceId: number | null }>;
  scheduledVisits: Array<{ id: number; plannedStart: string; status: string; purpose: string | null; clientName: string; siteName: string }>;
  inspections: Array<{ id: number; visitId: number | null; inspectionDate: string; inspectionStatus: string; inspectionDisplayStatus: string; submittedAt: string | null; clientName: string; siteName: string; reportId: number | null; reportNumber: string | null; reportStatus: string | null; reportRevisionId: number | null; reportDisplayStatus: string }>;
  reports: Array<{ id: number; visitId: number | null; inspectionDate: string; inspectionStatus: string; inspectionDisplayStatus: string; submittedAt: string | null; clientName: string; siteName: string; reportId: number | null; reportNumber: string | null; reportStatus: string | null; reportRevisionId: number | null; reportDisplayStatus: string }>;
  activity: Array<{ id: number; eventType: string; targetType: string | null; targetId: number | null; occurredAt: string; metadata: string | null }>;
}

async function request<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { credentials: "include" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: { message?: string } };
    throw new Error(body.error?.message ?? "Request failed.");
  }
  return response.json() as Promise<T>;
}

function query(filters?: OperationsFilters): string {
  if (!filters) return "";
  const params = new URLSearchParams();
  params.set("month", filters.month);
  Object.entries(filters).forEach(([key, value]) => {
    if (key === "month" || value === undefined || value === "" || value === null) return;
    params.set(key, String(value));
  });
  return `?${params.toString()}`;
}

export function getOperationsOverview(filters: OperationsFilters): Promise<OverviewResponse> {
  return request<OverviewResponse>(`/api/auditor/operations/overview${query(filters)}`);
}

export function getOperationsDirectory(filters: OperationsFilters): Promise<Paged<DirectoryEntry>> {
  return request<Paged<DirectoryEntry>>(`/api/auditor/operations/directory${query(filters)}`);
}

export function getOperationsAttendance(filters: OperationsFilters): Promise<AttendanceResponse> {
  return request<AttendanceResponse>(`/api/auditor/operations/attendance${query(filters)}`);
}

export function getOperationsVisits(filters: OperationsFilters): Promise<Paged<VisitRow>> {
  return request<Paged<VisitRow>>(`/api/auditor/operations/visits${query(filters)}`);
}

export function getOperationsInspections(filters: OperationsFilters): Promise<InspectionResponse> {
  return request<InspectionResponse>(`/api/auditor/operations/inspections${query(filters)}`);
}

export function getOperationsAnalytics(filters: OperationsFilters): Promise<AnalyticsResponse> {
  return request<AnalyticsResponse>(`/api/auditor/operations/analytics${query(filters)}`);
}

export function getOperationsOptions(): Promise<OptionsResponse> {
  return request<OptionsResponse>("/api/auditor/operations/options");
}

export function getAuditorProfile(employeeId: number, filters?: OperationsFilters): Promise<AuditorProfile> {
  return request<AuditorProfile>(`/api/auditor/operations/auditors/${employeeId}/profile${query(filters)}`);
}

export async function fetchEvidenceBlob(evidenceId: number): Promise<Blob> {
  const response = await fetch(`${API_BASE}/api/evidence/${evidenceId}`, { credentials: "include" });
  if (!response.ok) throw new Error("Unable to load evidence.");
  return response.blob();
}

export async function fetchReportBlob(revisionId: number, type: "pdf" | "word"): Promise<Blob> {
  const response = await fetch(`${API_BASE}/api/reports/revisions/${revisionId}/download/${type}`, { credentials: "include" });
  if (!response.ok) throw new Error("Unable to load report.");
  return response.blob();
}
