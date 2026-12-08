const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export interface CheckinEvidence { id: number; checkinEventId: number | null; evidenceType: string; sha256Hash?: string; }

export interface CheckinStatus { checkIn: { id: number } | null; checkOut: { id: number } | null; evidence: CheckinEvidence[]; pendingEvidence?: { id: number; evidenceType: "check_in" | "check_out" }[]; }

export interface UploadedEvidence { id: number }

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { ...options, credentials: "include", headers: { ...(options.headers ?? {}) } });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error((body as { error?: { message?: string } }).error?.message ?? "Request failed."); }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function getCheckinStatus(visitId: number): Promise<CheckinStatus> {
  return request<CheckinStatus>(`/api/visits/${visitId}/checkin`);
}

export async function uploadCheckinPhoto(visitId: number, csrfToken: string, eventType: "check_in" | "check_out", file: File): Promise<UploadedEvidence> {
  const form = new FormData();
  form.append("photo", file);
  form.append("eventType", eventType);
  const response = await fetch(`${API_BASE}/api/visits/${visitId}/checkin/photo`, {
    method: "POST",
    credentials: "include",
    headers: { "X-CSRF-Token": csrfToken },
    body: form
  });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error((body as { error?: { message?: string } }).error?.message ?? "Photo upload failed."); }
  const data = await response.json() as { evidence: UploadedEvidence };
  return data.evidence;
}

export async function confirmCheckIn(visitId: number, csrfToken: string, evidenceId: number, latitude?: number, longitude?: number, accuracy?: number): Promise<unknown> {
  const response = await fetch(`${API_BASE}/api/visits/${visitId}/check-in/confirm`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    body: JSON.stringify({ evidenceId, latitude, longitude, accuracy, clientTimestamp: new Date().toISOString() })
  });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error((body as { error?: { message?: string } }).error?.message ?? "Check-in failed."); }
  return response.json();
}

export async function confirmCheckOut(visitId: number, csrfToken: string, evidenceId: number, latitude?: number, longitude?: number, accuracy?: number): Promise<unknown> {
  const response = await fetch(`${API_BASE}/api/visits/${visitId}/check-out/confirm`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    body: JSON.stringify({ evidenceId, latitude, longitude, accuracy, clientTimestamp: new Date().toISOString() })
  });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error((body as { error?: { message?: string } }).error?.message ?? "Check-out failed."); }
  return response.json();
}

export async function checkIn(visitId: number, csrfToken: string, file: File, latitude?: number, longitude?: number, accuracy?: number): Promise<unknown> {
  const evidence = await uploadCheckinPhoto(visitId, csrfToken, "check_in", file);
  return confirmCheckIn(visitId, csrfToken, evidence.id, latitude, longitude, accuracy);
}

export async function checkOut(visitId: number, csrfToken: string, file: File, latitude?: number, longitude?: number, accuracy?: number): Promise<unknown> {
  const evidence = await uploadCheckinPhoto(visitId, csrfToken, "check_out", file);
  return confirmCheckOut(visitId, csrfToken, evidence.id, latitude, longitude, accuracy);
}

