import { fetchCsrfToken } from "./api.js";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export interface Assignment { id: number; employeeId: number; siteId: number; status: string; }
export interface Visit {
  id: number;
  siteId: number;
  siteName: string | null;
  siteCode: string | null;
  clientId: number | null;
  clientName: string | null;
  employeeId: number;
  employeeName: string | null;
  employeeCode: string | null;
  assignmentId: number | null;
  plannedStart: string;
  plannedEnd: string;
  status: string;
  purpose: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers ?? {});
  headers.set("Content-Type", "application/json");
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) headers.set("X-CSRF-Token", await fetchCsrfToken());
  const response = await fetch(`${API_BASE}${path}`, { ...options, credentials: "include", headers });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: { message?: string }; message?: string; errors?: Array<{ field?: string; message?: string }> };
    const detail = body.errors?.map((item) => item.message).filter(Boolean).join("; ");
    throw new Error(detail || body.error?.message || body.message || "Request failed.");
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function listAssignments(): Promise<Assignment[]> { const r = await request<{ items: Assignment[] }>("/api/assignments"); return r.items; }
export async function createAssignment(input: Record<string, unknown>): Promise<Assignment> { const r = await request<{ assignment: Assignment }>("/api/assignments", { method: "POST", body: JSON.stringify(input) }); return r.assignment; }

export interface VisitListResponse { items: Visit[]; total: number; page: number; pageSize: number; }
export interface VisitListParams { siteId?: number; employeeId?: number; status?: string; page?: number; pageSize?: number; }

export async function listVisitsPage(params: VisitListParams = {}): Promise<VisitListResponse> {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== "") q.set(key, String(value));
  const suffix = q.toString() ? `?${q.toString()}` : "";
  return request<VisitListResponse>(`/api/visits${suffix}`);
}
export async function listVisits(params: VisitListParams = {}): Promise<Visit[]> {
  const items: Visit[] = [];
  let page = params.page ?? 1;
  const pageSize = params.pageSize ?? 100;
  for (;;) {
    const result = await listVisitsPage({ ...params, page, pageSize });
    items.push(...result.items);
    if (items.length >= result.total || result.items.length === 0) break;
    page += 1;
  }
  return items;
}
export async function createVisit(input: Record<string, unknown>): Promise<Visit> { const r = await request<{ visit: Visit }>("/api/visits", { method: "POST", body: JSON.stringify(input) }); return r.visit; }
export async function updateVisit(id: number, input: Record<string, unknown>): Promise<Visit> { const r = await request<{ visit: Visit }>(`/api/visits/${id}`, { method: "PUT", body: JSON.stringify(input) }); return r.visit; }
export async function cancelVisit(id: number): Promise<Visit> { const r = await request<{ visit: Visit }>(`/api/visits/${id}/cancel`, { method: "POST" }); return r.visit; }
