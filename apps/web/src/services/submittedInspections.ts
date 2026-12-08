import { fetchCsrfToken } from "./api.js";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export type SubmittedReviewStatus = "under_review" | "approved" | "amendment_requested" | "rejected";
export type ReportStatus = "not_created" | "draft" | "submitted" | "changes_requested" | "approved" | "issued";

export interface SubmittedInspectionSummary {
  totalSubmitted: number;
  submittedThisMonth: number;
  underReview: number;
  approved: number;
  rejected: number;
  amendmentRequested: number;
  amendmentsResubmitted: number;
  reportsPending: number;
  reportsGenerated: number;
  averageReviewMinutes: number;
}

export interface SubmittedInspectionListItem {
  id: number;
  inspectionId: number;
  status: string;
  displayStatus: string;
  inspectionDate: string;
  submittedAt: string | null;
  clientId: number;
  clientName: string;
  projectName: string;
  siteId: number;
  siteCode: string;
  siteName: string;
  auditorName: string;
  submittedByName: string | null;
  reportId: number | null;
  reportNumber: string | null;
  reportStatus: ReportStatus;
  reportStatusLabel: string;
  reportGeneratedAt: string | null;
  currentRevisionId: number | null;
  reviewStatus: SubmittedReviewStatus;
  reviewStatusLabel: string;
  reviewStartedAt: string | null;
  reviewedByUserId: number | null;
  reviewedAt: string | null;
  reviewRemarks: string | null;
  amendmentSubmissionNo: number;
  findingsCount: number;
  evidenceCount: number;
  canReview: boolean;
  canGenerateReport: boolean;
}

export interface SubmittedInspectionList {
  role: "admin" | "client" | "auditor";
  items: SubmittedInspectionListItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: SubmittedInspectionSummary;
}

export interface SubmittedInspectionDetail extends SubmittedInspectionListItem {
  summary: string | null;
  notes: string | null;
  visitId: number | null;
  clientEmail: string | null;
  clientPhone: string | null;
  siteAddress: string | null;
  siteCity: string | null;
  siteCountry: string | null;
  auditorEmail: string | null;
  submittedByEmail: string | null;
  visitPlannedStart: string | null;
  visitPlannedEnd: string | null;
  visitStatus: string | null;
  reportDownloadUrl: string;
}

export interface SubmittedFinding {
  id: number;
  title: string;
  description: string;
  comments: string | null;
  severity: string;
  status: string;
  workflowStatus: string;
  manualStatus: string | null;
  category: string | null;
  requiresAttention: boolean;
  evidenceIds: number[];
  correctiveActions: Array<{
    id: number;
    findingId: number;
    actionText: string;
    status: string;
    targetDate: string | null;
    ownerUserId: number | null;
    completionNotes: string | null;
    completedAt: string | null;
    verificationStatus?: string | null;
  }>;
}

export interface SubmittedEvidence {
  id: number;
  evidenceFileId: number;
  findingIds: number[];
  inspectionItemId: number | null;
  evidenceType: "check_in" | "check_out" | "inspection";
  group: string;
  description: string | null;
  remark: string | null;
  originalFilename: string;
  contentType: string;
  captureMethod: string;
  captureTimestamp: string | null;
  verificationStatus: string;
  verificationReason: string | null;
  uploadedByName: string | null;
  uploadedByEmail: string | null;
  createdAt: string;
  fullSizeUrl: string;
}

export interface SubmittedAttendanceEvidence {
  evidenceFileId: number;
  type: string;
  originalFilename: string;
  contentType: string;
  capturedAt: string;
  uploadedBy: string | null;
  fullSizeUrl: string;
}

export interface SubmittedReviewHistoryEntry {
  id: string;
  event: string;
  label: string;
  actor: string | null;
  actorUserId: number | null;
  timestamp: string;
  remarks: string | null;
  previousStatus: string | null;
  newStatus: string | null;
}

export interface SubmittedInspectionDetailResponse {
  role: "admin" | "client" | "auditor";
  inspection: SubmittedInspectionDetail;
  findings: SubmittedFinding[];
  checklist: Array<{
    id: number;
    section: string;
    question: string;
    response: string;
    observedCondition: string | null;
    remarks: string | null;
    completionStatus: string;
    evidenceIds: number[];
  }>;
  inspectionItems: SubmittedInspectionDetailResponse["checklist"];
  evidence: SubmittedEvidence[];
  attendanceEvidence: SubmittedAttendanceEvidence[];
  attendance: {
    checkInAt: string | null;
    checkOutAt: string | null;
    durationMinutes: number | null;
  };
  report: {
    id: number;
    reportNumber: string | null;
    status: string;
    statusLabel: string;
    generatedAt: string | null;
    currentRevisionId: number | null;
    previewUrl: string | null;
    pdfUrl: string | null;
    docxUrl: string;
  } | null;
  review: {
    status: SubmittedReviewStatus;
    statusLabel: string;
    startedAt: string | null;
    reviewedByUserId: number | null;
    reviewedByEmail: string | null;
    reviewedAt: string | null;
    remarks: string | null;
    amendmentSubmissionNo: number;
  };
  reviewHistory: SubmittedReviewHistoryEntry[];
  reviewStatus: SubmittedReviewStatus;
  reviewStatusLabel: string;
}

export interface SubmittedInspectionFilters {
  search?: string;
  status?: string;
  reviewStatus?: string;
  reportStatus?: string;
  clientId?: number;
  siteId?: number;
  auditor?: string;
  dateFrom?: string;
  dateTo?: string;
  sort?: string;
  direction?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

export interface ReviewDecisionPayload {
  remarks?: string;
  findingIds?: number[];
  checklistItemIds?: number[];
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers ?? {}) }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((body as { error?: { message?: string } }).error?.message ?? "Request failed.");
  }
  return body as T;
}

async function mutate<T>(path: string, body: ReviewDecisionPayload = {}): Promise<T> {
  const token = await fetchCsrfToken();
  return request<T>(path, {
    method: "POST",
    headers: { "X-CSRF-Token": token },
    body: JSON.stringify(body)
  });
}

function queryString(filters: SubmittedInspectionFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function listSubmittedInspections(filters: SubmittedInspectionFilters): Promise<SubmittedInspectionList> {
  return request<SubmittedInspectionList>(`/api/submitted-inspections${queryString(filters)}`);
}

export function getSubmittedInspectionDetail(id: number): Promise<SubmittedInspectionDetailResponse> {
  return request<SubmittedInspectionDetailResponse>(`/api/submitted-inspections/${id}`);
}

export function startSubmittedInspectionReview(id: number): Promise<{ ok: boolean }> {
  return mutate<{ ok: boolean }>(`/api/submitted-inspections/${id}/review/start`);
}

export function approveSubmittedInspection(id: number, payload: ReviewDecisionPayload): Promise<SubmittedInspectionDetailResponse> {
  return mutate<SubmittedInspectionDetailResponse>(`/api/submitted-inspections/${id}/review/approve`, payload);
}

export function requestSubmittedInspectionAmendment(id: number, payload: ReviewDecisionPayload): Promise<SubmittedInspectionDetailResponse> {
  return mutate<SubmittedInspectionDetailResponse>(`/api/submitted-inspections/${id}/review/request-amendment`, payload);
}

export function rejectSubmittedInspection(id: number, payload: ReviewDecisionPayload): Promise<SubmittedInspectionDetailResponse> {
  return mutate<SubmittedInspectionDetailResponse>(`/api/submitted-inspections/${id}/review/reject`, payload);
}

export function submittedInspectionReportUrl(id: number): string {
  return `${API_BASE}/api/submitted-inspections/${id}/report/docx`;
}

export function evidenceFileUrl(evidenceFileId: number): string {
  return `${API_BASE}/api/evidence/${evidenceFileId}`;
}

export function submittedInspectionCsvUrl(filters: SubmittedInspectionFilters): string {
  return `${API_BASE}/api/submitted-inspections/export/csv${queryString(filters)}`;
}
