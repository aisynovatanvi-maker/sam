import type { Visit } from "./scheduling.js";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export interface Client { id: number; clientCode: string; name: string; contactPerson?: string | null; industry?: string | null; website?: string | null; email: string | null; phone: string | null; address: string | null; notes?: string | null; isActive: boolean; }

export interface Site {
  id: number;
  siteCode: string;
  name: string;
  clientId: number;
  clientName: string;
  clientCode: string | null;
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
  latitude: number | null;
  longitude: number | null;
  geofenceRadiusMeters: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SiteSummary {
  totalSites: number;
  activeSites: number;
  inactiveSites: number;
  clientsWithSites: number;
}

export interface SiteListParams {
  q?: string;
  siteName?: string;
  siteRef?: string;
  location?: string;
  clientName?: string;
  clientId?: number;
  active?: boolean;
  geofenced?: boolean;
  page?: number;
  pageSize?: number;
}

export interface SiteListResponse {
  items: Site[];
  total: number;
  summary: SiteSummary;
  page: number;
  pageSize: number;
}

export interface SiteClientOption {
  id: number;
  name: string;
  clientCode: string | null;
  siteCount: number;
}

export type ProfileRow = Record<string, unknown>;

export type SiteProfileTab = "overview" | "information" | "geofencing" | "assignments" | "schedule" | "attendance" | "inspections" | "findings" | "reports" | "activity";

export interface SiteProfileCapabilities {
  assignments: boolean;
  visits: boolean;
  attendance: boolean;
  inspections: boolean;
  findings: boolean;
  correctiveActions: boolean;
  reports: boolean;
  map: boolean;
}

export interface SiteAnalytics {
  totalVisits: number;
  upcomingVisits: number;
  completedVisits: number;
  ongoingInspections: number;
  completedInspections: number;
  pendingReports: number;
  openFindings: number;
  overdueCorrectiveActions: number;
}

export interface SiteProfile {
  site: Site;
  analytics: SiteAnalytics;
  assignments: ProfileRow[];
  visits: ProfileRow[];
  attendance: {
    checkIns: ProfileRow[];
    checkOuts: ProfileRow[];
    evidenceReferences: ProfileRow[];
  };
  inspections: ProfileRow[];
  findings: ProfileRow[];
  correctiveActions: ProfileRow[];
  reports: ProfileRow[];
  activityHistory: ProfileRow[];
  capabilities: SiteProfileCapabilities;
  generatedAt: string;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { ...options, credentials: "include", headers: { "Content-Type": "application/json", ...(options.headers ?? {}) } });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error((body as { error?: { message?: string } }).error?.message ?? "Request failed."); }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

function siteQuery(params: SiteListParams | number | undefined): string {
  const values = new URLSearchParams();
  if (typeof params === "number") values.set("clientId", String(params));
  else if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === "") continue;
      if (typeof value === "number" && !Number.isFinite(value)) continue;
      values.set(key, String(value));
    }
  }
  const text = values.toString();
  return text ? `?${text}` : "";
}

export async function listClients(): Promise<Client[]> {
  const r = await request<{ items: Client[] }>("/api/clients?pageSize=100");
  return r.items;
}
export async function createClient(input: Record<string, unknown>): Promise<Client> { const r = await request<{ client: Client }>("/api/clients", { method: "POST", body: JSON.stringify(input) }); return r.client; }
export async function updateClient(id: number, input: Record<string, unknown>): Promise<Client> { const r = await request<{ client: Client }>(`/api/clients/${id}`, { method: "PUT", body: JSON.stringify(input) }); return r.client; }
export async function updateClientStatus(id: number, isActive: boolean): Promise<Client> { const r = await request<{ client: Client }>(`/api/clients/${id}/status`, { method: "PATCH", body: JSON.stringify({ isActive }) }); return r.client; }

export async function listSites(clientId?: number): Promise<Site[]> {
  const r = await request<SiteListResponse>(`/api/sites${siteQuery(clientId)}`);
  return r.items;
}
export async function listSiteDirectory(params: SiteListParams = {}): Promise<SiteListResponse> {
  return request<SiteListResponse>(`/api/sites${siteQuery(params)}`);
}
export async function listSiteClients(): Promise<SiteClientOption[]> { const r = await request<{ items: SiteClientOption[] }>("/api/sites/clients"); return r.items; }
export async function getSite(id: number): Promise<Site> { const r = await request<{ site: Site }>(`/api/sites/${id}`); return r.site; }
export async function getSiteProfile(id: number): Promise<SiteProfile> { const r = await request<{ profile: SiteProfile }>(`/api/sites/${id}/profile`); return r.profile; }
export async function listSiteSchedule(id: number): Promise<Visit[]> {
  const r = await request<{ items: Visit[] }>(`/api/sites/${id}/schedule`);
  return r.items;
}
export async function createSite(input: Record<string, unknown>): Promise<Site> { const r = await request<{ site: Site }>("/api/sites", { method: "POST", body: JSON.stringify(input) }); return r.site; }
export async function updateSite(id: number, input: Record<string, unknown>): Promise<Site> { const r = await request<{ site: Site }>(`/api/sites/${id}`, { method: "PUT", body: JSON.stringify(input) }); return r.site; }
export async function updateSiteStatus(id: number, isActive: boolean): Promise<Site> { const r = await request<{ site: Site }>(`/api/sites/${id}/status`, { method: "PATCH", body: JSON.stringify({ isActive }) }); return r.site; }
