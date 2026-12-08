import { fetchCsrfToken } from "./api.js";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export type ClientSortBy = "name" | "clientCode" | "siteCount" | "status" | "createdAt";
export type ClientSortDirection = "asc" | "desc";
export type ClientAuditActivity = "all" | "with_audits" | "without_audits" | "visits" | "inspections" | "reports";
export type ClientInspectionStatus = "all" | "draft" | "submitted" | "amended";
export type ClientVisitStatus = "all" | "scheduled" | "in_progress" | "completed" | "cancelled" | "no_show";

export interface ClientWorkspaceQuery {
  q?: string;
  clientRef?: string;
  contactPerson?: string;
  email?: string;
  phone?: string;
  status?: "all" | "active" | "inactive";
  minSites?: number;
  maxSites?: number;
  registeredFrom?: string;
  registeredTo?: string;
  auditActivity?: ClientAuditActivity;
  inspectionStatus?: ClientInspectionStatus;
  visitStatus?: ClientVisitStatus;
  sortBy?: ClientSortBy;
  sortDir?: ClientSortDirection;
  page?: number;
  pageSize?: number;
}

export interface ClientListItem {
  id: number;
  clientCode: string;
  name: string;
  contactPerson: string | null;
  industry: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  siteCount: number;
  status: "active" | "inactive";
  createdAt: string;
  updatedAt: string;
}

export interface ClientOverview {
  kpis: { totalClients: number; activeClients: number; inactiveClients: number; totalSites: number };
  definitions: Array<{ label: string; description: string }>;
  items: ClientListItem[];
  total: number;
  page: number;
  pageSize: number;
  generatedAt: string;
}

export type ProfileRow = Record<string, unknown>;

export interface ClientAuditSummary {
  totalSites: number;
  activeSites: number;
  totalVisits: number;
  scheduledVisits: number;
  completedVisits: number;
  totalInspections: number;
  submittedInspections: number;
  pendingInspections: number;
  totalFindings: number;
  openFindings: number;
  correctiveActions: number;
  openCorrectiveActions: number;
  overdueCorrectiveActions: number;
  totalReports: number;
  issuedReports: number;
}

export interface ClientProfile {
  client: ClientListItem;
  businessInformation: ProfileRow;
  contactInformation: ProfileRow;
  associatedSites: ProfileRow[];
  scheduledVisits: ProfileRow[];
  visitHistory: ProfileRow[];
  inspectionHistory: ProfileRow[];
  findings: ProfileRow[];
  correctiveActions: ProfileRow[];
  reports: ProfileRow[];
  conversations: ProfileRow[];
  clientUsers: ProfileRow[];
  activityHistory: ProfileRow[];
  auditSummary: ClientAuditSummary;
  generatedAt: string;
}

export interface WorkspaceSite {
  id: number;
  siteCode: string;
  name: string;
  clientId: number;
  clientName?: string;
  address: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string | null;
  timeZone: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  notes: string | null;
  isActive: boolean;
}

export interface AvailableSite {
  id: number;
  siteCode: string;
  name: string;
  clientId: number;
  clientName: string;
  location: string;
  isActive: boolean;
}

export interface ClientRecordPage {
  items: ProfileRow[];
  total: number;
}

export type ClientFormInput = {
  clientCode: string;
  name: string;
  contactPerson?: string;
  industry?: string;
  website?: string;
  email?: string;
  phone?: string;
  address?: string;
  notes?: string;
};

export type SiteFormInput = {
  siteCode: string;
  name: string;
  clientId: number;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  timeZone?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  notes?: string;
};

function queryString(query: ClientWorkspaceQuery = {}): string {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.clientRef) params.set("clientRef", query.clientRef);
  if (query.contactPerson) params.set("contactPerson", query.contactPerson);
  if (query.email) params.set("email", query.email);
  if (query.phone) params.set("phone", query.phone);
  if (query.status && query.status !== "all") params.set("status", query.status);
  if (query.minSites !== undefined) params.set("minSites", String(query.minSites));
  if (query.maxSites !== undefined) params.set("maxSites", String(query.maxSites));
  if (query.registeredFrom) params.set("registeredFrom", query.registeredFrom);
  if (query.registeredTo) params.set("registeredTo", query.registeredTo);
  if (query.auditActivity && query.auditActivity !== "all") params.set("auditActivity", query.auditActivity);
  if (query.inspectionStatus && query.inspectionStatus !== "all") params.set("inspectionStatus", query.inspectionStatus);
  if (query.visitStatus && query.visitStatus !== "all") params.set("visitStatus", query.visitStatus);
  if (query.sortBy) params.set("sortBy", query.sortBy);
  if (query.sortDir) params.set("sortDir", query.sortDir);
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  const result = params.toString();
  return result ? `?${result}` : "";
}

function recordQueryString(query: { q?: string; page?: number; pageSize?: number } = {}): string {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  const result = params.toString();
  return result ? `?${result}` : "";
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers ?? {});
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    headers.set("X-CSRF-Token", await fetchCsrfToken());
  }
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    method,
    credentials: "include",
    headers
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error((body as { error?: { message?: string } }).error?.message ?? "Request failed.");
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function getClientWorkspaceOverview(query: ClientWorkspaceQuery = {}): Promise<ClientOverview> {
  return request<ClientOverview>(`/api/client-relationships/overview${queryString(query)}`);
}

export async function getClientProfile(id: number): Promise<ClientProfile> {
  const result = await request<{ profile: ClientProfile }>(`/api/client-relationships/clients/${id}/profile`);
  return result.profile;
}

export async function createWorkspaceClient(input: ClientFormInput): Promise<ClientListItem> {
  const result = await request<{ client: ClientListItem }>("/api/client-relationships/clients", {
    method: "POST",
    body: JSON.stringify(input)
  });
  return result.client;
}

export async function updateWorkspaceClient(id: number, input: Partial<ClientFormInput>): Promise<ClientListItem> {
  const result = await request<{ client: ClientListItem }>(`/api/client-relationships/clients/${id}`, {
    method: "PUT",
    body: JSON.stringify(input)
  });
  return result.client;
}

export async function setWorkspaceClientStatus(id: number, isActive: boolean): Promise<ClientListItem> {
  const result = await request<{ client: ClientListItem }>(`/api/client-relationships/clients/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ isActive })
  });
  return result.client;
}

export async function listWorkspaceSites(clientId: number, query: { q?: string; active?: "all" | "active" | "inactive"; page?: number; pageSize?: number } = {}): Promise<{ items: WorkspaceSite[]; total: number }> {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.active && query.active !== "all") params.set("active", query.active);
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  const suffix = params.toString();
  return request<{ items: WorkspaceSite[]; total: number }>(`/api/client-relationships/clients/${clientId}/sites${suffix ? `?${suffix}` : ""}`);
}

export async function listAvailableWorkspaceSites(clientId: number, q = ""): Promise<{ items: AvailableSite[]; total: number }> {
  const suffix = q ? `?q=${encodeURIComponent(q)}` : "";
  return request<{ items: AvailableSite[]; total: number }>(`/api/client-relationships/clients/${clientId}/available-sites${suffix}`);
}

export async function attachWorkspaceSite(clientId: number, siteId: number): Promise<WorkspaceSite> {
  const result = await request<{ site: WorkspaceSite }>(`/api/client-relationships/clients/${clientId}/sites/${siteId}/attach`, { method: "POST" });
  return result.site;
}

export async function createWorkspaceSite(clientId: number, input: Omit<SiteFormInput, "clientId">): Promise<WorkspaceSite> {
  const result = await request<{ site: WorkspaceSite }>(`/api/client-relationships/clients/${clientId}/sites`, {
    method: "POST",
    body: JSON.stringify({ ...input, clientId })
  });
  return result.site;
}

export async function updateWorkspaceSite(clientId: number, siteId: number, input: Partial<Omit<SiteFormInput, "clientId">>): Promise<WorkspaceSite> {
  const result = await request<{ site: WorkspaceSite }>(`/api/client-relationships/clients/${clientId}/sites/${siteId}`, {
    method: "PUT",
    body: JSON.stringify(input)
  });
  return result.site;
}

export async function setWorkspaceSiteStatus(clientId: number, siteId: number, isActive: boolean): Promise<WorkspaceSite> {
  const result = await request<{ site: WorkspaceSite }>(`/api/client-relationships/clients/${clientId}/sites/${siteId}/status`, {
    method: "PATCH",
    body: JSON.stringify({ isActive })
  });
  return result.site;
}

export async function listClientVisits(clientId: number, query: { q?: string; page?: number; pageSize?: number } = {}): Promise<ClientRecordPage> {
  return request<ClientRecordPage>(`/api/client-relationships/clients/${clientId}/visits${recordQueryString(query)}`);
}

export async function listClientInspections(clientId: number, query: { q?: string; page?: number; pageSize?: number } = {}): Promise<ClientRecordPage> {
  return request<ClientRecordPage>(`/api/client-relationships/clients/${clientId}/inspections${recordQueryString(query)}`);
}

export async function listClientFindings(clientId: number, query: { q?: string; page?: number; pageSize?: number } = {}): Promise<ClientRecordPage> {
  return request<ClientRecordPage>(`/api/client-relationships/clients/${clientId}/findings${recordQueryString(query)}`);
}

export async function listClientCorrectiveActions(clientId: number, query: { q?: string; page?: number; pageSize?: number } = {}): Promise<ClientRecordPage> {
  return request<ClientRecordPage>(`/api/client-relationships/clients/${clientId}/corrective-actions${recordQueryString(query)}`);
}

export async function listClientReports(clientId: number, query: { q?: string; page?: number; pageSize?: number } = {}): Promise<ClientRecordPage> {
  return request<ClientRecordPage>(`/api/client-relationships/clients/${clientId}/reports${recordQueryString(query)}`);
}

export async function listClientActivity(clientId: number, query: { q?: string; page?: number; pageSize?: number } = {}): Promise<ClientRecordPage> {
  return request<ClientRecordPage>(`/api/client-relationships/clients/${clientId}/activity${recordQueryString(query)}`);
}

export async function downloadClientsCsv(query: ClientWorkspaceQuery = {}): Promise<void> {
  const response = await fetch(`${API_BASE}/api/client-relationships/export${queryString(query)}`, { credentials: "include" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error((body as { error?: { message?: string } }).error?.message ?? "Failed to export clients.");
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "clients-filtered.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
