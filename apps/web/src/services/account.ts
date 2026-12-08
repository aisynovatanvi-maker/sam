const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { ...options, credentials: "include", headers: { "Content-Type": "application/json", ...(options.headers ?? {}) } });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error((body as { error?: { message?: string } }).error?.message ?? "Request failed."); }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function provisionAccount(employeeId: number, roleKey: string): Promise<{ userId: number; activationToken: string | null }> {
  return request(`/api/account/employees/${employeeId}/provision-account`, { method: "POST", body: JSON.stringify({ roleKey }) });
}

export async function forgotPassword(email: string): Promise<{ message: string; devToken?: string }> {
  return request("/api/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) });
}

export async function resetPassword(token: string, password: string): Promise<{ message: string }> {
  return request("/api/auth/reset-password", { method: "POST", body: JSON.stringify({ token, password }) });
}

export async function activateAccount(token: string, password: string): Promise<{ message: string }> {
  return request("/api/auth/activate", { method: "POST", body: JSON.stringify({ token, password }) });
}

export async function listRecoveryRequests(): Promise<Record<string, unknown>[]> {
  const r = await request<{ items: Record<string, unknown>[] }>("/api/account/recovery-requests");
  return r.items;
}

export async function revokeRecoveryRequest(id: number): Promise<void> {
  await request<void>(`/api/account/recovery-requests/${id}/revoke`, { method: "POST" });
}

export async function generateRecoveryResetLink(id: number): Promise<{ message: string; expiresAt: string; resetUrl?: string; devToken?: string }> {
  return request(`/api/account/recovery-requests/${id}/generate-reset-link`, { method: "POST" });
}


export interface GeneratedCredentials { username: string; temporaryPassword: string }

export async function generateAuditorCredentials(employeeId: number, csrfToken: string): Promise<GeneratedCredentials> {
  return request<GeneratedCredentials>(`/api/employees/${employeeId}/generate-credentials`, { method: "POST", headers: { "X-CSRF-Token": csrfToken } });
}

export async function resetAuditorPassword(employeeId: number, csrfToken: string): Promise<GeneratedCredentials> {
  return request<GeneratedCredentials>(`/api/employees/${employeeId}/reset-password`, { method: "POST", headers: { "X-CSRF-Token": csrfToken } });
}

export async function setAuditorAccountStatus(employeeId: number, status: "active" | "disabled", csrfToken: string): Promise<void> {
  await request<void>(`/api/employees/${employeeId}/account-status`, { method: "PATCH", headers: { "X-CSRF-Token": csrfToken }, body: JSON.stringify({ status }) });
}

export async function getAuditorCredentialStatus(employeeId: number): Promise<{ status: string; lastLoginAt: string | null }> {
  return request(`/api/employees/${employeeId}/credential-status`);
}
