import { fetchCsrfToken } from "./api.js";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export interface Employee {
  id: number;
  employeeCode: string;
  fullName: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  phone: string | null;
  address: string | null;
  department: string | null;
  jobTitle: string | null;
  designation: string | null;
  joiningDate: string | null;
  auditorEligible: boolean;
  employmentStatus: "active" | "inactive";
  effectiveStatus: "active" | "inactive";
  accountStatus: string | null;
  roleKeys: string[];
  userId: number | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface WorkforceQuery {
  q?: string;
  status?: "all" | "active" | "inactive";
  department?: string;
  designation?: string;
  role?: string;
  page?: number;
  pageSize?: number;
}

export interface WorkforceOverview {
  kpis: { totalEmployees: number; activeEmployees: number; inactiveEmployees: number; auditors: number };
  filters: { departments: string[]; designations: string[]; roles: string[] };
  definitions: Array<{ label: string; description: string }>;
  items: Employee[];
  total: number;
  page: number;
  pageSize: number;
  generatedAt: string;
}

export type ProfileRow = Record<string, unknown>;

export interface EmployeeProfileCapabilities {
  personal: boolean;
  account: boolean;
  assignments: boolean;
  visits: boolean;
  attendance: boolean;
  inspections: boolean;
  reports: boolean;
  activity: boolean;
  auditor: boolean;
  manageAssignments: boolean;
}

export interface EmployeeProfileKpis {
  clients: number;
  sites: number;
  upcomingVisits: number;
  inspections: number;
  attendanceRecords: number;
  openFindings: number;
  completionRate: number;
}

export interface EmployeeProfile {
  employee: Employee;
  personalInformation: ProfileRow;
  employmentDetails: ProfileRow;
  accountInformation: ProfileRow;
  clientAssignments: ProfileRow[];
  siteAssignments: ProfileRow[];
  scheduledVisits: ProfileRow[];
  inspectionHistory: ProfileRow[];
  attendanceHistory: ProfileRow[];
  recentActivity: ProfileRow[];
  capabilities?: EmployeeProfileCapabilities;
  kpis?: EmployeeProfileKpis;
  auditor: {
    assignedClients: number;
    assignedSites: number;
    upcomingVisits: number;
    completedInspections: number;
    pendingInspections: number;
    performance: ProfileRow;
  } | null;
  generatedAt: string;
}

export interface AssignmentInput {
  siteId: number;
  effectiveFrom?: string;
  effectiveTo?: string;
}

export interface AssignmentUpdate {
  status?: "active" | "inactive";
  effectiveFrom?: string;
  effectiveTo?: string;
}

function queryString(query: WorkforceQuery = {}): string {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status && query.status !== "all") params.set("status", query.status);
  if (query.department) params.set("department", query.department);
  if (query.designation) params.set("designation", query.designation);
  if (query.role) params.set("role", query.role);
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  const result = params.toString();
  return result ? `?${result}` : "";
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

async function mutateRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const csrfToken = await fetchCsrfToken();
  return request<T>(path, {
    ...options,
    headers: { "X-CSRF-Token": csrfToken, ...(options.headers ?? {}) }
  });
}

export async function listEmployees(q?: string): Promise<Employee[]> {
  const result = await request<{ items: Employee[] }>(`/api/employees${q ? `?q=${encodeURIComponent(q)}` : ""}`);
  return result.items;
}

export async function getWorkforceOverview(query: WorkforceQuery = {}): Promise<WorkforceOverview> {
  return request<WorkforceOverview>(`/api/workforce/overview${queryString(query)}`);
}

export async function getEmployeeProfile(id: number): Promise<EmployeeProfile> {
  const result = await request<{ profile: EmployeeProfile }>(`/api/workforce/employees/${id}/profile`);
  return result.profile;
}

export async function getMyEmployeeProfile(): Promise<Employee | null> {
  try {
    const result = await request<{ employee: Employee }>("/api/employees/me");
    return result.employee;
  } catch {
    return null;
  }
}

export async function createEmployee(input: Record<string, unknown>): Promise<Employee> {
  const result = await mutateRequest<{ employee: Employee }>("/api/employees", {
    method: "POST",
    body: JSON.stringify(input)
  });
  return result.employee;
}

export async function updateEmployeeRecord(id: number, input: Record<string, unknown>): Promise<Employee> {
  const result = await mutateRequest<{ employee: Employee }>(`/api/employees/${id}`, {
    method: "PUT",
    body: JSON.stringify(input)
  });
  return result.employee;
}

export async function updateEmployeeStatus(id: number, status: "active" | "inactive"): Promise<Employee> {
  const result = await mutateRequest<{ employee: Employee }>(`/api/employees/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status })
  });
  return result.employee;
}

export async function downloadEmployeesCsv(query: WorkforceQuery = {}): Promise<void> {
  const response = await fetch(`${API_BASE}/api/workforce/employees/export.csv${queryString(query)}`, { credentials: "include" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error((body as { error?: { message?: string } }).error?.message ?? "Failed to export employees.");
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "sam-employees.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function createEmployeeAssignment(employeeId: number, input: AssignmentInput): Promise<ProfileRow> {
  const result = await mutateRequest<{ assignment: ProfileRow }>(`/api/workforce/employees/${employeeId}/assignments`, {
    method: "POST",
    body: JSON.stringify(input)
  });
  return result.assignment;
}

export async function updateEmployeeAssignment(id: number, input: AssignmentUpdate): Promise<ProfileRow> {
  const result = await mutateRequest<{ assignment: ProfileRow }>(`/api/workforce/assignments/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input)
  });
  return result.assignment;
}
