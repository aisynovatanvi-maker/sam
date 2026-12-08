import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ReportsModule from "../src/components/ReportsModule.js";
import {
  approveReport,
  createReport,
  getReportSummary,
  getReportWorkspace,
  issueReport,
  listEligibleInspections,
  listReports,
  type EligibleInspection,
  type Report,
  type ReportListResponse,
  type ReportSummary,
  type ReportWorkspace
} from "../src/services/reports.js";

vi.mock("../src/services/reports.js", () => ({
  listReports: vi.fn(),
  getReportSummary: vi.fn(),
  listEligibleInspections: vi.fn(),
  getReportWorkspace: vi.fn(),
  createReport: vi.fn(),
  startReportReview: vi.fn(async () => undefined),
  submitReport: vi.fn(async () => undefined),
  approveReport: vi.fn(async () => undefined),
  issueReport: vi.fn(async () => undefined),
  requestReportChanges: vi.fn(async () => undefined),
  createCorrection: vi.fn(async () => ({ report: {}, revision: {} })),
  updateReportContent: vi.fn(async () => ({})),
  shareReport: vi.fn(async () => ({ shared: true, shareId: 1, notifiedUsers: 0, alreadyShared: false })),
  reportDownloadUrl: vi.fn((id: number, type: string) => `/api/reports/revisions/${id}/download/${type}`),
  reportExportUrl: vi.fn(() => "/api/reports/export.csv")
}));

const report: Report = {
  id: 76,
  reportNumber: "RPT-000076",
  inspectionId: 151,
  siteId: 189,
  clientId: 213,
  status: "submitted",
  currentRevisionId: 112,
  createdByUserId: 1,
  sharedAt: null,
  sharedByUserId: null,
  sharedToClientId: null,
  createdAt: "2026-11-23T11:17:30",
  updatedAt: "2026-11-27T11:17:30",
  inspectionStatus: "submitted",
  inspectionDate: "2026-11-20T10:00:00",
  siteName: "kopar kharnaine",
  siteCode: "ST012345",
  clientName: "Tanvi Gudhekar",
  auditorName: "Test Auditor",
  latestRevisionNumber: 1,
  latestRevisionStatus: "submitted",
  latestRevisionCreatedAt: "2026-11-23T11:17:30",
  latestRevisionSubmittedAt: null,
  latestRevisionApprovedAt: null,
  latestRevisionIssuedAt: null,
  latestPreparedByName: "auditor@example.com",
  latestApprovedByName: null,
  latestIssuedByName: null
};

const summary: ReportSummary = {
  totalReports: 8,
  draftReports: 7,
  submittedForReview: 1,
  changesRequested: 0,
  approvedReports: 0,
  issuedReports: 0,
  completedReports: 0,
  pendingReports: 7,
  completedInspections: 4,
  inspectionStatusCounts: { submitted: 4 },
  total: 8,
  completed: 0,
  pending: 8,
  byStatus: { draft: 7, submitted: 1 }
};

const listResult: ReportListResponse = { items: [report], total: 1, page: 1, pageSize: 10 };

const workspace: ReportWorkspace = {
  report,
  revision: {
    id: 112,
    reportId: 76,
    revisionNumber: 1,
    status: "submitted",
    previousRevisionId: null,
    correctionReason: null,
    preparedByUserId: 1,
    submittedAt: null,
    reviewStartedAt: null,
    reviewStartedByUserId: null,
    reviewedByUserId: null,
    reviewComments: null,
    approvedByUserId: null,
    approvedAt: null,
    issuedByUserId: null,
    issuedAt: null,
    wordStorageKey: "reports/76/RPT-000076.docx",
    pdfStorageKey: "reports/76/RPT-000076.pdf",
    wordSha256: "word-hash",
    pdfSha256: "pdf-hash",
    createdAt: "2026-11-23T11:17:30",
    preparedByEmail: "auditor@example.com",
    reviewedByEmail: null,
    approvedByEmail: null,
    issuedByEmail: null
  },
  revisions: [],
  snapshot: {
    reportNumber: "RPT-000076",
    revisionNumber: 1,
    reportMetadata: {
      title: "Site Audit Report",
      executiveSummary: "The site is generally compliant.",
      scope: "Safety and process audit.",
      methodology: "Interview, observation and document review.",
      observations: "One guard rail requires replacement.",
      keyRisks: "Falling hazard.",
      recommendations: "Replace the guard rail.",
      conclusion: "Follow-up required.",
      signOffName: "QA Manager",
      signOffRole: "Quality Assurance"
    },
    client: { name: "Tanvi Gudhekar", email: "client@example.com", phone: null, address: null },
    site: { name: "kopar kharnaine", code: "ST012345", address: null, city: "Mumbai", country: "India" },
    inspection: { id: 151, status: "submitted", inspectionDate: "2026-11-20T10:00:00", submittedAt: null, summary: "Summary", notes: "Notes" },
    auditor: { fullName: "Test Auditor", email: "auditor@example.com" },
    findings: [],
    correctiveActions: [],
    evidenceCount: 1,
    inspectionItems: [],
    evidenceEntries: []
  },
  findings: [{ id: 201, title: "Guard missing", description: "Replace guard rail.", comments: null, severity: "high", status: "open", category: "Safety" }],
  evidenceEntries: [{
    id: 301,
    evidenceFileId: 401,
    findingId: 201,
    findingIds: [201],
    findingTitles: ["Guard missing"],
    description: "Damaged guard",
    remark: null,
    originalFilename: "site-photo.jpg",
    contentType: "image/jpeg",
    captureTimestamp: "2026-11-20T10:05:00",
    verificationStatus: "verified",
    createdAt: "2026-11-20T10:06:00",
    storageKey: "evidence/401",
    thumbnailUrl: "/api/evidence/401",
    fullSizeUrl: "/api/evidence/401"
  }],
  correctiveActions: [{ id: 501, findingId: 201, actionText: "Replace guard rail", status: "open", targetDate: null, ownerUserId: null }],
  inspectionItems: [{ id: 601, category: "Safety", description: "Guards fitted?", observedCondition: "Missing", result: "non_compliant", notes: null }],
  history: [],
  shares: [],
  capabilities: {
    view: true,
    editContent: true,
    submit: true,
    startReview: false,
    requestChanges: false,
    approve: true,
    issue: false,
    share: false,
    correct: false,
    download: true,
    preview: true,
    history: true,
    exportCsv: true
  }
};

const eligible: EligibleInspection[] = [{
  id: 151,
  inspectionDate: "2026-11-20T10:00:00",
  status: "submitted",
  siteName: "kopar kharnaine",
  clientName: "Tanvi Gudhekar",
  auditorName: "Test Auditor",
  reportId: 76,
  reportNumber: "RPT-000076"
}];

describe("ReportsModule report centre", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getReportSummary).mockResolvedValue(summary);
    vi.mocked(listReports).mockResolvedValue(listResult);
    vi.mocked(listEligibleInspections).mockResolvedValue(eligible);
    vi.mocked(getReportWorkspace).mockResolvedValue(workspace);
    vi.mocked(createReport).mockResolvedValue({ report, revision: workspace.revision!, reused: true });
  });

  it("renders DB-backed KPIs and the reports register", async () => {
    render(<ReportsModule hasPermission={() => true} onNotification={vi.fn()} />);
    expect(await screen.findByText("Total Reports")).toBeInTheDocument();
    expect(screen.getAllByText("Submitted for Review").length).toBeGreaterThan(0);
    expect(screen.getByText("RPT-000076")).toBeInTheDocument();
    expect(screen.getByText("Tanvi Gudhekar")).toBeInTheDocument();
    expect(screen.getByText("Reports Register")).toBeInTheDocument();
    expect(screen.getByText("Generate, manage, review, approve and issue site audit reports from a centralised reporting workspace.")).toBeInTheDocument();
  });

  it("opens a workspace, shows tab data and runs workflow actions", async () => {
    const onNotification = vi.fn();
    render(<ReportsModule hasPermission={() => true} onNotification={onNotification} />);
    const actionButton = await screen.findByRole("button", { name: "Actions ▾" });
    fireEvent.click(actionButton);
    fireEvent.click(screen.getByRole("button", { name: "Open Workspace" }));
    expect(await screen.findByText("Report management, review and issuing workspace")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Findings" }));
    expect(screen.getByText("Guard missing")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Photos" }));
    expect(screen.getByText("site-photo.jpg")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(approveReport).toHaveBeenCalledWith(112));
    expect(onNotification).toHaveBeenCalledWith("Report approved.");
  });

  it("opens an existing report from the generate modal", async () => {
    const onNotification = vi.fn();
    render(<ReportsModule hasPermission={() => true} onNotification={onNotification} />);
    fireEvent.click(await screen.findByRole("button", { name: "Generate Report" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("combobox"), { target: { value: "151" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Open Existing Report" }));
    await waitFor(() => expect(createReport).toHaveBeenCalledWith(151));
    expect(onNotification).toHaveBeenCalledWith("Opened existing report RPT-000076.");
  });

  it("applies status segments immediately and supports refresh", async () => {
    render(<ReportsModule hasPermission={() => true} onNotification={vi.fn()} />);
    await screen.findByText("Reports Register");
    const filters = screen.getByRole("group", { name: "Report status filters" });
    fireEvent.click(within(filters).getByRole("button", { name: "Changes Requested" }));
    await waitFor(() => expect(vi.mocked(listReports).mock.calls.at(-1)?.[0]).toMatchObject({ status: "changes_requested", page: 1 }));
    const callsBeforeRefresh = vi.mocked(listReports).mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(vi.mocked(listReports).mock.calls.length).toBeGreaterThan(callsBeforeRefresh));
  });

  it("confirms before issuing an approved report", async () => {
    const approvedReport: Report = { ...report, status: "approved", currentRevisionId: 113, latestRevisionStatus: "approved" };
    vi.mocked(listReports).mockResolvedValue({ items: [approvedReport], total: 1, page: 1, pageSize: 10 });
    render(<ReportsModule hasPermission={() => true} onNotification={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Actions ▾" }));
    fireEvent.click(screen.getByRole("button", { name: "Issue Report" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/makes the current revision official/)).toBeInTheDocument();
    expect(issueReport).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Issue Report" }));
    await waitFor(() => expect(issueReport).toHaveBeenCalledWith(113));
  });
});
