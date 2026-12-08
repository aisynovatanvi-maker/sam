const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export interface PortalProfile { id: number; client_code: string; name: string; email: string | null; }
export interface PortalSite { id: number; site_code: string; name: string; city: string | null; country: string | null; is_active: number; }
export interface PortalReport { id: number; report_number: string; status: string; current_revision_id: number | null; created_at: string; }
export interface PortalVisit { id: number; site_id: number; employee_id: number | null; planned_start: string; planned_end: string; status: string; purpose: string | null; site_name: string; site_address: string | null; site_city: string | null; site_time_zone: string | null; auditor_name: string | null; }

async function request<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { credentials: "include" });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error((body as { error?: { message?: string } }).error?.message ?? "Request failed."); }
  return response.json() as Promise<T>;
}

export async function getPortalProfile(): Promise<PortalProfile> { const r = await request<{ client: PortalProfile }>("/api/portal/profile"); return r.client; }
export async function getPortalSites(): Promise<PortalSite[]> { const r = await request<{ items: PortalSite[] }>("/api/portal/sites"); return r.items; }
export async function getPortalReports(): Promise<PortalReport[]> { const r = await request<{ items: PortalReport[] }>("/api/portal/reports"); return r.items; }
export async function getPortalVisits(): Promise<PortalVisit[]> { const r = await request<{ items: PortalVisit[] }>("/api/portal/visits"); return r.items; }
