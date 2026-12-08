const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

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
  recentActivity: Array<{ type: string; title: string; detail: string; at: string; status?: string | null }>;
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
  auditorName: string;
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
  attendance: AuditorAttendance[];
  visits: AuditorVisit[];
  inspectionProgress: AuditorInspection[];
}

async function request<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { credentials: "include" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error((body as { error?: { message?: string } }).error?.message ?? "Request failed.");
  }
  return response.json() as Promise<T>;
}

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== "") search.set(key, String(value));
  });
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

export function getAuditorDashboard(): Promise<AuditorDashboard> {
  return request<AuditorDashboard>("/api/auditor/dashboard");
}

export function getAuditorCalendar(params: { from?: string; to?: string; filter?: string } = {}): Promise<{ items: AuditorVisit[] }> {
  return request<{ items: AuditorVisit[] }>(`/api/auditor/calendar${query(params)}`);
}

export function getAuditorClientsSites(): Promise<{ items: AuditorClientSite[] }> {
  return request<{ items: AuditorClientSite[] }>("/api/auditor/clients-sites");
}

export function getAuditorInspections(): Promise<{ items: AuditorInspection[] }> {
  return request<{ items: AuditorInspection[] }>("/api/auditor/inspections");
}

export function getAuditorAttendance(params: { from?: string; to?: string; clientId?: number; siteId?: number; status?: string } = {}): Promise<{ items: AuditorAttendance[] }> {
  return request<{ items: AuditorAttendance[] }>(`/api/auditor/attendance${query(params)}`);
}

export function getAdminOverview(): Promise<AdminOverview> {
  return request<AdminOverview>("/api/auditor/admin/overview");
}

export function getAdminAuditorCalendar(params: { employeeId: number; from?: string; to?: string; filter?: string }): Promise<{ items: AuditorVisit[] }> {
  const { employeeId, ...rest } = params;
  return request<{ items: AuditorVisit[] }>(`/api/auditor/admin/calendar/${employeeId}${query(rest)}`);
}
