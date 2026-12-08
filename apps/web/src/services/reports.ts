import { fetchCsrfToken } from "./api.js";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export type ReportStatus = "draft" | "submitted" | "changes_requested" | "approved" | "issued";

export interface ReportMetadata {
  title: string;
  executiveSummary: string;
  scope: string;
  methodology: string;
  observations: string;
  keyRisks: string;
  recommendations: string;
  conclusion: string;
  signOffName: string;
  signOffRole: string;
}

export interface Report {
  id: number;
  reportNumber: string;
  inspectionId: number;
  siteId: number;
  clientId: number;
  status: ReportStatus;
  currentRevisionId: number | null;
  createdByUserId: number;
  sharedAt: string | null;
  sharedByUserId: number | null;
  sharedToClientId: number | null;
  createdAt: string;
  updatedAt: string;
  inspectionStatus?: string | null;
  inspectionDate?: string | null;
  siteName?: string | null;
  siteCode?: string | null;
  clientName?: string | null;
  auditorName?: string | null;
  latestRevisionNumber?: number | null;
  latestRevisionStatus?: ReportStatus | null;
  latestRevisionCreatedAt?: string | null;
  latestRevisionSubmittedAt?: string | null;
  latestRevisionApprovedAt?: string | null;
  latestRevisionIssuedAt?: string | null;
  latestPreparedByName?: string | null;
  latestApprovedByName?: string | null;
  latestIssuedByName?: string | null;
}

export interface ReportSummary {
  totalReports: number;
  draftReports: number;
  submittedForReview: number;
  changesRequested: number;
  approvedReports: number;
  issuedReports: number;
  completedReports: number;
  pendingReports: number;
  completedInspections: number;
  inspectionStatusCounts: Record<string, number>;
  total: number;
  completed: number;
  pending: number;
  byStatus: Record<string, number>;
}

export interface EligibleInspection {
  id: number;
  inspectionDate: string;
  status: string;
  siteName: string;
  clientName: string;
  auditorName: string | null;
  reportId: number | null;
  reportNumber: string | null;
}

export interface ReportShare {
  id: number;
  reportId: number;
  revisionId: number;
  sharedByUserId: number;
  sharedByEmail: string | null;
  clientId: number;
  clientName: string | null;
  sharedAt: string;
}

export interface Revision {
  id: number;
  reportId: number;
  revisionNumber: number;
  status: ReportStatus;
  previousRevisionId: number | null;
  correctionReason: string | null;
  preparedByUserId: number;
  submittedAt: string | null;
  reviewStartedAt: string | null;
  reviewStartedByUserId: number | null;
  reviewedByUserId: number | null;
  reviewComments: string | null;
  approvedByUserId: number | null;
  approvedAt: string | null;
  issuedByUserId: number | null;
  issuedAt: string | null;
  wordStorageKey: string | null;
  pdfStorageKey: string | null;
  wordSha256: string | null;
  pdfSha256: string | null;
  createdAt: string;
  preparedByEmail?: string | null;
  reviewedByEmail?: string | null;
  approvedByEmail?: string | null;
  issuedByEmail?: string | null;
}

export interface FindingSnapshot {
  id: number;
  title: string;
  description: string;
  comments: string | null;
  severity: string;
  status: string;
  category: string | null;
}

export interface EvidenceSnapshot {
  id: number;
  evidenceFileId: number;
  findingId: number | null;
  findingIds: number[];
  findingTitles: string[];
  description: string | null;
  remark: string | null;
  originalFilename: string;
  contentType: string;
  captureTimestamp: string | null;
  verificationStatus: string;
  createdAt: string;
  storageKey: string | null;
  thumbnailUrl: string;
  fullSizeUrl: string;
}

export interface CorrectiveActionSnapshot {
  id: number;
  findingId: number;
  actionText: string;
  status: string;
  targetDate: string | null;
  ownerUserId: number | null;
}

export interface InspectionItemSnapshot {
  id: number;
  category: string | null;
  description: string;
  observedCondition: string | null;
  result: string;
  notes: string | null;
}

export interface ReportHistoryEvent {
  id: number;
  eventType: string;
  occurredAt: string;
  actorEmail: string | null;
  targetType: string | null;
  targetId: number | null;
  details: string | null;
}

export interface ReportCapabilities {
  view: boolean;
  editContent: boolean;
  submit: boolean;
  startReview: boolean;
  requestChanges: boolean;
  approve: boolean;
  issue: boolean;
  share: boolean;
  correct: boolean;
  download: boolean;
  preview: boolean;
  history: boolean;
  exportCsv: boolean;
}

export interface ReportSnapshot {
  reportNumber: string;
  revisionNumber: number;
  reportMetadata?: ReportMetadata;
  client: { name: string; email: string | null; phone: string | null; address: string | null };
  site: { name: string; code: string; address: string | null; city: string | null; country: string | null };
  inspection: { id: number; status: string; inspectionDate: string; submittedAt: string | null; summary: string | null; notes: string | null };
  auditor: { fullName: string; email: string | null };
  findings: FindingSnapshot[];
  correctiveActions: CorrectiveActionSnapshot[];
  evidenceCount: number;
  inspectionItems: InspectionItemSnapshot[];
  evidenceEntries: EvidenceSnapshot[];
}

export interface ReportWorkspace {
  report: Report;
  revision: Revision | null;
  revisions: Revision[];
  snapshot: ReportSnapshot | null;
  findings: FindingSnapshot[];
  evidenceEntries: EvidenceSnapshot[];
  correctiveActions: CorrectiveActionSnapshot[];
  inspectionItems: InspectionItemSnapshot[];
  history: ReportHistoryEvent[];
  shares: ReportShare[];
  capabilities: ReportCapabilities;
}

export interface ReportListResponse { items: Report[]; total: number; page: number; pageSize: number; }
export interface ReportListParams {
  id?: number;
  inspectionId?: number;
  siteId?: number;
  clientId?: number;
  auditorId?: number;
  search?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  inspectionDateFrom?: string;
  inspectionDateTo?: string;
  sortBy?: "id" | "createdAt" | "status" | "updatedAt" | "inspectionDate";
  sortDir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { ...options, credentials: "include", headers: { "Content-Type": "application/json", ...(options.headers ?? {}) } });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error((body as { error?: { message?: string } }).error?.message ?? "Request failed."); }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

async function mutate<T>(path: string, options: RequestInit = {}): Promise<T> {
  const csrfToken = await fetchCsrfToken();
  return request<T>(path, { ...options, headers: { "X-CSRF-Token": csrfToken, ...(options.headers ?? {}) } });
}

function qs(params: Record<string, string | number | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

export async function listReports(params: ReportListParams = {}): Promise<ReportListResponse> {
  return request<ReportListResponse>(`/api/reports${qs(params as Record<string, string | number | undefined>)}`);
}

export async function getReportSummary(): Promise<ReportSummary> {
  return request<ReportSummary>("/api/reports/summary");
}

export async function listEligibleInspections(): Promise<EligibleInspection[]> {
  const response = await request<{ items: EligibleInspection[] }>("/api/reports/eligible-inspections");
  return response.items;
}

export async function getReportDetail(id: number): Promise<{ report: Report; revision: Revision | null; revisions: Revision[] }> {
  return request(`/api/reports/${id}`);
}

export async function getReportWorkspace(id: number): Promise<ReportWorkspace> {
  return request(`/api/reports/${id}/workspace`);
}

export async function listRevisions(reportId: number): Promise<Revision[]> {
  const response = await request<{ items: Revision[] }>(`/api/reports/${reportId}/revisions`);
  return response.items;
}

export async function listReportShares(reportId: number): Promise<ReportShare[]> {
  const response = await request<{ items: ReportShare[] }>(`/api/reports/${reportId}/shares`);
  return response.items;
}

export async function createReport(inspectionId: number): Promise<{ report: Report; revision: Revision; reused: boolean }> {
  return mutate("/api/reports", { method: "POST", body: JSON.stringify({ inspectionId }) });
}

export async function startReportReview(revisionId: number): Promise<void> {
  await mutate(`/api/reports/revisions/${revisionId}/review/start`, { method: "POST", body: JSON.stringify({}) });
}

export async function submitReport(revisionId: number, comments?: string): Promise<void> {
  await mutate(`/api/reports/revisions/${revisionId}/submit`, { method: "POST", body: JSON.stringify({ comments }) });
}

export async function approveReport(revisionId: number): Promise<void> {
  await mutate(`/api/reports/revisions/${revisionId}/approve`, { method: "POST", body: JSON.stringify({}) });
}

export async function issueReport(revisionId: number): Promise<void> {
  await mutate(`/api/reports/revisions/${revisionId}/issue`, { method: "POST", body: JSON.stringify({}) });
}

export async function requestReportChanges(revisionId: number, comments: string): Promise<void> {
  await mutate(`/api/reports/revisions/${revisionId}/request-changes`, { method: "POST", body: JSON.stringify({ comments }) });
}

export async function createCorrection(reportId: number, reason: string): Promise<{ report: Report; revision: Revision }> {
  return mutate(`/api/reports/${reportId}/correct`, { method: "POST", body: JSON.stringify({ reason }) });
}

export async function updateReportContent(reportId: number, content: Partial<ReportMetadata>): Promise<ReportWorkspace> {
  return mutate(`/api/reports/${reportId}/content`, { method: "PUT", body: JSON.stringify(content) });
}

export async function shareReport(reportId: number): Promise<{ shared: boolean; shareId: number; notifiedUsers: number; alreadyShared: boolean }> {
  return mutate(`/api/reports/${reportId}/share`, { method: "POST", body: JSON.stringify({}) });
}

export function reportDownloadUrl(revisionId: number, type: "word" | "pdf"): string {
  return `${API_BASE}/api/reports/revisions/${revisionId}/download/${type}`;
}

export function reportExportUrl(params: ReportListParams = {}): string {
  return `${API_BASE}/api/reports/export.csv${qs(params as Record<string, string | number | undefined>)}`;
}

export async function getRevisionPreview(revisionId: number): Promise<{ revision: Revision; report: Report; data: ReportSnapshot }> {
  return request(`/api/reports/revisions/${revisionId}/preview`);
}
