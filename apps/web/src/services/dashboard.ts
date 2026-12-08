const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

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
  siteVisitStatus?: Array<{ label: string; total: number }>;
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
  from?: string;
  to?: string;
  activityType?: string;
  activityLimit?: number;
  activityOffset?: number;
}

export async function getDashboardOverview(query: DashboardQuery = {}): Promise<DashboardOverview> {
  const params = new URLSearchParams();
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.activityType) params.set("activityType", query.activityType);
  if (query.activityLimit !== undefined) params.set("activityLimit", String(query.activityLimit));
  if (query.activityOffset !== undefined) params.set("activityOffset", String(query.activityOffset));
  const suffix = params.toString();

  const res = await fetch(`${API_BASE}/api/dashboard/overview${suffix ? `?${suffix}` : ""}`, { credentials: "include" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: { message?: string } }).error?.message ?? "Failed to load dashboard.");
  }
  return res.json() as Promise<DashboardOverview>;
}
