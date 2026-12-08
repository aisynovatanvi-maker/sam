export const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export interface AuthUser {
  id: number;
  email: string;
  roles: string[];
  permissions: string[];
  mustChangePassword?: boolean;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly retryAfterSeconds?: number) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const requestHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined ?? {})
  };
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && !requestHeaders["X-CSRF-Token"]) {
    try {
      requestHeaders["X-CSRF-Token"] = await fetchCsrfToken();
    } catch {
      // Leave the request without a CSRF token; backend will reject if required.
    }
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      credentials: "include",
      headers: requestHeaders
    });
  } catch {
    throw new ApiError("Cannot reach the backend. Check that the API server is running.", 0, "NETWORK_ERROR");
  }

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = (body as { error?: { code?: string; message?: string } }).error;
    const message = error?.message ?? `Request failed (${response.status}).`;
    const retryAfterHeader = response.headers.get("Retry-After");
    const retryAfterSeconds = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : undefined;
    throw new ApiError(message, response.status, error?.code, Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export async function fetchCsrfToken(): Promise<string> {
  const result = await request<{ csrfToken: string }>("/api/auth/csrf-token");
  return result.csrfToken;
}

export async function login(email: string, password: string): Promise<AuthUser> {
  const result = await request<{ user: AuthUser }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password })
  });
  return result.user;
}

export async function logout(csrfToken: string): Promise<void> {
  await request<void>("/api/auth/logout", {
    method: "POST",
    headers: { "X-CSRF-Token": csrfToken }
  });
}

export async function changePassword(currentPassword: string, newPassword: string, csrfToken: string): Promise<void> {
  await request<void>("/api/auth/change-password", {
    method: "POST",
    headers: { "X-CSRF-Token": csrfToken },
    body: JSON.stringify({ currentPassword, newPassword })
  });
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  try {
    const result = await request<{ user: AuthUser }>("/api/auth/me");
    return result.user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return null;
    }
    throw error;
  }
}
