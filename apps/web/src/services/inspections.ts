import type { Visit } from "./scheduling.js";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export interface Inspection { id: number; visitId: number; siteId: number; employeeId: number; status: string; inspectionDate: string; summary: string | null; notes: string | null; submittedAt: string | null; submittedByUserId: number | null; reinspectionOfInspectionId: number | null; }

export interface Finding { id: number; inspectionId: number; title: string; description: string; comments: string | null; severity: string; status: string; manualStatus: string | null; }

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { ...options, credentials: "include", headers: { "Content-Type": "application/json", ...(options.headers ?? {}) } });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error((body as { error?: { message?: string } }).error?.message ?? "Request failed."); }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function listInspections(): Promise<Inspection[]> { const r = await request<{ items: Inspection[] }>("/api/inspections"); return r.items; }
export async function createInspectionItem(inspectionId: number, input: { description: string; result?: string; notes?: string }): Promise<{ id: number }> {
  const r = await request<{ item: { id: number } }>(`/api/inspections/${inspectionId}/items`, { method: "POST", body: JSON.stringify({ description: input.description, result: input.result ?? "requires_review", notes: input.notes ?? null }) });
  return r.item;
}
export async function getInspection(id: number): Promise<Inspection> { const r = await request<{ inspection: Inspection; items?: unknown[]; findings?: unknown[] }>(`/api/inspections/${id}`); return r.inspection; }
export async function getInspectionItems(id: number): Promise<Array<{ id: number; description: string; result: string; notes: string | null }>> {
  const r = await request<{ items: Array<{ id: number; description: string; result: string; notes: string | null }> }>(`/api/inspections/${id}/items`);
  return r.items;
}
export async function createInspection(input: { visitId: number; inspectionDate: string; summary?: string; reinspectionOfInspectionId?: number }): Promise<Inspection> { const r = await request<{ inspection: Inspection }>("/api/inspections", { method: "POST", body: JSON.stringify(input) }); return r.inspection; }
export async function submitInspection(id: number): Promise<Inspection> { const r = await request<{ inspection: Inspection }>(`/api/inspections/${id}/submit`, { method: "POST" }); return r.inspection; }
export async function amendInspection(id: number): Promise<Inspection> { const r = await request<{ inspection: Inspection }>(`/api/inspections/${id}/amend`, { method: "POST" }); return r.inspection; }

export interface DownloadedFile { blob: Blob; filename: string }

function filenameFromContentDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (encoded?.[1]) {
    try { return decodeURIComponent(encoded[1].replace(/^"|"$/g, "")); } catch { return encoded[1]; }
  }
  const standard = /filename="?([^";]+)"?/i.exec(header);
  return standard?.[1]?.trim() || fallback;
}

export async function downloadInspectionDocx(id: number): Promise<DownloadedFile> {
  const response = await fetch(`${API_BASE}/api/inspections/${id}/export/docx`, { credentials: "include", headers: { Accept: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" } });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error((body as { error?: { message?: string } }).error?.message ?? "Word report download failed."); }
  return { blob: await response.blob(), filename: filenameFromContentDisposition(response.headers.get("Content-Disposition"), `inspection-${id}.docx`) };
}

export async function addFinding(inspectionId: number, input: { title: string; description: string; comments?: string; severity?: string; manualStatus?: string | null }): Promise<Record<string, unknown>> { return request(`/api/inspections/${inspectionId}/findings`, { method: "POST", body: JSON.stringify(input) }); }
export async function listFindings(inspectionId: number): Promise<Finding[]> { const r = await request<{ findings: Finding[] }>(`/api/inspections/${inspectionId}/findings`); return r.findings; }
export async function addFindingForEvidence(inspectionId: number, evidenceId: number, input: { title: string; description: string; comments?: string; severity?: string; manualStatus?: string | null }): Promise<Finding> {
  const r = await request<{ finding: Finding }>(`/api/inspections/${inspectionId}/evidence/${evidenceId}/findings`, { method: "POST", body: JSON.stringify(input) });
  return r.finding;
}
export async function updateFinding(id: number, input: { title?: string; description?: string; comments?: string; severity?: string; manualStatus?: string | null }): Promise<Finding> {
  const r = await request<{ finding: Finding }>(`/api/inspections/findings/${id}`, { method: "PUT", body: JSON.stringify(input) });
  return r.finding;
}
export interface EvidenceRegisterEntry { id: number; evidenceFileId: number; inspectionId: number; findingId: number | null; findingIds: number[]; inspectionItemId: number | null; correctiveActionId: number | null; description: string | null; remark: string | null; status: string; originalFilename: string; contentType: string; sizeBytes: number; sha256Hash: string; metadata: Record<string, unknown> | null; uploadedByUserId: number; uploadedByEmail: string | null; uploadedByName: string | null; captureMethod: "camera" | "gallery"; captureTimestamp: string | null; gpsLatitude: number | null; gpsLongitude: number | null; gpsAltitude: number | null; browserLatitude: number | null; browserLongitude: number | null; browserAccuracy: number | null; browserCaptureTimestamp: string | null; cameraMake: string | null; cameraModel: string | null; imageWidth: number | null; imageHeight: number | null; imageOrientation: string | null; verificationStatus: "verified" | "warning" | "unverified" | "review_required"; verificationReason: string | null; createdAt: string; }
export async function listEvidenceRegister(inspectionId: number): Promise<EvidenceRegisterEntry[]> { const r = await request<{ items: EvidenceRegisterEntry[] }>(`/api/inspections/${inspectionId}/evidence-register`); return r.items; }
export async function uploadInspectionEvidence(inspectionId: number, input: { file: File; description?: string; remark?: string; findingId?: number | null; inspectionItemId?: number | null; captureMethod?: "camera" | "gallery"; browserLatitude?: number | null; browserLongitude?: number | null; browserAccuracy?: number | null; browserCaptureTimestamp?: string | null }): Promise<EvidenceRegisterEntry> {
  const form = new FormData();
  form.append("photo", input.file, input.file.name);
  if (input.description) form.append("description", input.description);
  if (input.remark) form.append("remark", input.remark);
  if (input.findingId) form.append("findingId", String(input.findingId));
  if (input.inspectionItemId) form.append("inspectionItemId", String(input.inspectionItemId));
  if (input.captureMethod) form.append("captureMethod", input.captureMethod);
  if (input.browserLatitude != null) form.append("browserLatitude", String(input.browserLatitude));
  if (input.browserLongitude != null) form.append("browserLongitude", String(input.browserLongitude));
  if (input.browserAccuracy != null) form.append("browserAccuracy", String(input.browserAccuracy));
  if (input.browserCaptureTimestamp) form.append("browserCaptureTimestamp", input.browserCaptureTimestamp);
  const csrfToken = (await request<{ csrfToken: string }>("/api/auth/csrf-token")).csrfToken;
  const response = await fetch(`${API_BASE}/api/inspections/${inspectionId}/evidence/upload`, { method: "POST", credentials: "include", headers: { "X-CSRF-Token": csrfToken }, body: form });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error((body as { error?: { message?: string } }).error?.message ?? "Upload failed."); }
  const json = await response.json() as { entry: EvidenceRegisterEntry };
  return json.entry;
}
export async function updateEvidenceRegisterEntry(id: number, input: { description?: string; remark?: string; status?: string }): Promise<EvidenceRegisterEntry> { const r = await request<{ entry: EvidenceRegisterEntry }>(`/api/inspections/evidence/${id}`, { method: "PUT", body: JSON.stringify(input) }); return r.entry; }
export async function updateEvidenceVerificationNote(id: number, verificationNote: string): Promise<EvidenceRegisterEntry> { const r = await request<{ entry: EvidenceRegisterEntry }>(`/api/inspections/evidence/${id}/verification-note`, { method: "PUT", body: JSON.stringify({ verificationNote }) }); return r.entry; }
export async function startInspection(input: { clientId?: number; siteId: number; inspectionDate: string; visitId?: number; auditorEmployeeId?: number; forceNew?: boolean }): Promise<{ inspection: Inspection; visit: Visit; reused: boolean; requiresConfirmation: boolean; message?: string }> {
  const r = await request<{ inspection: Inspection; visit: Visit; reused: boolean; requiresConfirmation: boolean; message?: string }>("/api/inspections/start", { method: "POST", body: JSON.stringify(input) });
  return r;
}
export async function updateInspectionItem(inspectionId: number, itemId: number, input: { description?: string; observedCondition?: string | null; result?: string; notes?: string | null }): Promise<Record<string, unknown>> {
  const r = await request<{ item: Record<string, unknown> }>(`/api/inspections/${inspectionId}/items/${itemId}`, { method: "PUT", body: JSON.stringify(input) });
  return r.item;
}
export interface InspectionWorkspaceRow extends Inspection {
  clientId: number;
  clientName: string;
  clientCode: string;
  siteName: string;
  siteCode: string;
  auditorName: string;
  visitStatus: string | null;
  inspectionDateIst: string;
  updatedAtIst: string;
  submittedAtIst: string | null;
  itemCount: number;
  completedItemCount: number;
  pendingItemCount: number;
  progressPercent: number;
  findingsCount: number;
  openFindingsCount: number;
  evidenceCount: number;
  reportId: number | null;
  reportNumber: string | null;
  reportStatus: string | null;
  reportStatusLabel: string;
  displayStatus: string;
}

export interface InspectionWorkspaceKpis {
  totalInspections: number;
  scheduledInspections: number;
  draftInspections: number;
  inProgressInspections: number;
  submittedInspections: number;
  amendedInspections: number;
  completedInspections: number;
  totalReports: number;
  draftReports: number;
  generatedReports: number;
  reportsGenerated: number;
  approvedReports: number;
  issuedReports: number;
  reportsIssued: number;
  totalFindings: number;
  openFindings: number;
  inProgressFindings: number;
  resolvedFindings: number;
  verifiedFindings: number;
  closedFindings: number;
  totalCorrectiveActions: number;
  openCorrectiveActions: number;
  completedCorrectiveActions: number;
  verifiedCorrectiveActions: number;
}

export interface InspectionWorkspaceResult {
  items: InspectionWorkspaceRow[];
  total: number;
  page: number;
  pageSize: number;
  kpis: InspectionWorkspaceKpis;
}

export interface InspectionWorkspaceFilters {
  search?: string;
  clientId?: number;
  siteId?: number;
  employeeId?: number;
  status?: string;
  reportStatus?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
  sort?: string;
  direction?: "asc" | "desc";
}

export interface InspectionWorkspaceDetailItem {
  id: number;
  inspectionId: number;
  category: string | null;
  itemReference: string | null;
  description: string;
  observedCondition: string | null;
  result: string;
  notes: string | null;
  createdAt: string;
}

export interface InspectionWorkspaceFinding extends Finding {
  inspectionItemId: number | null;
  category: string | null;
  assignedToUserId: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface InspectionWorkspaceAction {
  id: number;
  findingId: number;
  findingTitle: string;
  actionText: string;
  ownerUserId: number | null;
  ownerEmail: string | null;
  targetDate: string | null;
  status: string;
  completionNotes: string | null;
  completedAt: string | null;
  verifiedByUserId: number | null;
  verifiedAt: string | null;
  reinspectionNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InspectionWorkspaceReport {
  id: number;
  reportNumber: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface InspectionWorkspaceActivity {
  id: number;
  eventType: string;
  targetType: string;
  targetId: number | null;
  actorEmail: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface InspectionWorkspaceDetail {
  inspection: InspectionWorkspaceRow;
  items: InspectionWorkspaceDetailItem[];
  findings: InspectionWorkspaceFinding[];
  evidence: EvidenceRegisterEntry[];
  actions: InspectionWorkspaceAction[];
  reports: InspectionWorkspaceReport[];
  activity: InspectionWorkspaceActivity[];
}

export async function getInspectionWorkspace(filters: InspectionWorkspaceFilters = {}): Promise<InspectionWorkspaceResult> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const query = params.toString();
  return request<InspectionWorkspaceResult>(`/api/inspections/workspace${query ? `?${query}` : ""}`);
}

export async function getInspectionWorkspaceDetail(id: number): Promise<InspectionWorkspaceDetail> {
  return request<InspectionWorkspaceDetail>(`/api/inspections/${id}/workspace`);
}

export interface Acknowledgement { id: number; inspectionId: number; userId: number; reportRevisionId: number | null; acknowledgementType: "acknowledged" | "objection"; comment: string | null; createdAt: string; }
export async function listAcknowledgements(inspectionId: number): Promise<Acknowledgement[]> { const r = await request<{ items: Acknowledgement[] }>(`/api/inspections/${inspectionId}/acknowledgements`); return r.items; }
export async function createAcknowledgement(inspectionId: number, input: { acknowledgementType: "acknowledged" | "objection"; comment?: string; reportRevisionId?: number }): Promise<Acknowledgement> { const r = await request<{ acknowledgement: Acknowledgement }>(`/api/inspections/${inspectionId}/acknowledgements`, { method: "POST", body: JSON.stringify(input) }); return r.acknowledgement; }
