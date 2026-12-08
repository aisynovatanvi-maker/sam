const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export interface LeaveRequest {
  id: number;
  employeeId: number;
  leaveType: string;
  startDate: string;
  endDate: string;
  reason: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(options.headers ?? {}) }
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error((body as { error?: { message?: string } }).error?.message ?? "Request failed.");
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function getMyLeaveRequests(): Promise<LeaveRequest[]> {
  const result = await request<{ items: LeaveRequest[] }>("/api/leave/me");
  return result.items;
}

export async function getAllLeaveRequests(status?: string): Promise<LeaveRequest[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  const result = await request<{ items: LeaveRequest[] }>(`/api/leave${query}`);
  return result.items;
}

export async function submitLeaveRequest(input: { leaveType: string; startDate: string; endDate: string; reason: string }): Promise<LeaveRequest> {
  const result = await request<{ request: LeaveRequest }>("/api/leave", {
    method: "POST",
    body: JSON.stringify(input)
  });
  return result.request;
}

export async function decideLeaveRequest(id: number, decision: "approved" | "rejected", note?: string): Promise<LeaveRequest> {
  const result = await request<{ request: LeaveRequest }>(`/api/leave/${id}/decide`, {
    method: "POST",
    body: JSON.stringify({ decision, note })
  });
  return result.request;
}
