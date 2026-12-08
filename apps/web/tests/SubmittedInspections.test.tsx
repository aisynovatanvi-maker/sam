import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import SubmittedInspections from "../src/components/SubmittedInspections.js";
import {
  approveSubmittedInspection,
  getSubmittedInspectionDetail,
  listSubmittedInspections,
  rejectSubmittedInspection,
  requestSubmittedInspectionAmendment,
  submittedInspectionCsvUrl,
  submittedInspectionReportUrl,
  type SubmittedInspectionDetailResponse,
  type SubmittedInspectionList
} from "../src/services/submittedInspections.js";
import { listClients, listSites } from "../src/services/registry.js";

vi.mock("../src/services/submittedInspections.js", () => ({
  evidenceFileUrl: vi.fn((id: number) => `/evidence/${id}`),
  getSubmittedInspectionDetail: vi.fn(),
  listSubmittedInspections: vi.fn(),
  approveSubmittedInspection: vi.fn(),
  requestSubmittedInspectionAmendment: vi.fn(),
  rejectSubmittedInspection: vi.fn(),
  startSubmittedInspectionReview: vi.fn(async () => ({ ok: true })),
  submittedInspectionCsvUrl: vi.fn(() => "/api/submitted-inspections/export/csv"),
  submittedInspectionReportUrl: vi.fn((id: number) => `/reports/${id}/docx`)
}));
vi.mock("../src/services/registry.js", () => ({
  listClients: vi.fn(async () => []),
  listSites: vi.fn(async () => [])
}));

const listResult: SubmittedInspectionList = {
  role: "admin",
  items: [{
    id: 151,
    inspectionId: 151,
    status: "submitted",
    displayStatus: "Submitted",
    inspectionDate: "2026-11-20T10:00:00",
    submittedAt: "2026-11-20T10:26:42",
    clientId: 213,
    clientName: "Tanvi Gudhekar",
    projectName: "Tanvi Gudhekar",
    siteId: 189,
    siteCode: "ST012345",
    siteName: "kopar kharnaine",
    auditorName: "Test Auditor",
    submittedByName: "Test Auditor",
    reportId: 76,
    reportNumber: "RPT-000076",
    reportStatus: "draft",
    reportStatusLabel: "Draft",
    reportGeneratedAt: "2026-11-23T11:17:30",
    currentRevisionId: 112,
    reviewStatus: "under_review",
    reviewStatusLabel: "Under Review",
    reviewStartedAt: null,
    reviewedByUserId: null,
    reviewedAt: null,
    reviewRemarks: null,
    amendmentSubmissionNo: 0,
    findingsCount: 1,
    evidenceCount: 0,
    canReview: true,
    canGenerateReport: true
  }],
  total: 1,
  page: 1,
  pageSize: 20,
  summary: {
    totalSubmitted: 4,
    submittedThisMonth: 4,
    underReview: 4,
    approved: 0,
    rejected: 0,
    amendmentRequested: 0,
    amendmentsResubmitted: 0,
    reportsPending: 4,
    reportsGenerated: 1,
    averageReviewMinutes: 0
  }
};

const detailResult: SubmittedInspectionDetailResponse = {
  role: "admin",
  inspection: {
    ...listResult.items[0]!,
    summary: "Site is generally compliant.",
    notes: "Follow up next month.",
    visitId: 88,
    clientEmail: "client@example.com",
    clientPhone: null,
    siteAddress: "Site address",
    siteCity: "Mumbai",
    siteCountry: "India",
    auditorEmail: "auditor@example.com",
    submittedByEmail: "auditor@example.com",
    visitPlannedStart: "2026-11-20T09:00:00",
    visitPlannedEnd: "2026-11-20T11:00:00",
    visitStatus: "completed",
    reportDownloadUrl: "/api/submitted-inspections/151/report/docx"
  },
  findings: [{
    id: 201,
    title: "Guard missing",
    description: "Guard rail requires replacement.",
    comments: "Escalate to site manager",
    severity: "high",
    status: "Awaiting repair",
    workflowStatus: "open",
    manualStatus: "Awaiting repair",
    category: null,
    requiresAttention: true,
    evidenceIds: [],
    correctiveActions: []
  }],
  checklist: [{
    id: 9,
    section: "Safety",
    question: "Are guards fitted?",
    response: "non_compliant",
    observedCondition: "Guard missing",
    remarks: "Escalated",
    completionStatus: "Complete",
    evidenceIds: []
  }],
  inspectionItems: [],
  evidence: [],
  attendanceEvidence: [],
  attendance: {
    checkInAt: "2026-11-20T09:01:00",
    checkOutAt: "2026-11-20T11:00:00",
    durationMinutes: 119
  },
  report: {
    id: 76,
    reportNumber: "RPT-000076",
    status: "draft",
    statusLabel: "Draft",
    generatedAt: "2026-11-23T11:17:30",
    currentRevisionId: 112,
    previewUrl: null,
    pdfUrl: null,
    docxUrl: "/api/submitted-inspections/151/report/docx"
  },
  review: {
    status: "under_review",
    statusLabel: "Under Review",
    startedAt: null,
    reviewedByUserId: null,
    reviewedByEmail: null,
    reviewedAt: null,
    remarks: null,
    amendmentSubmissionNo: 0
  },
  reviewHistory: [{
    id: "audit-1",
    event: "inspection.submitted",
    label: "Inspection submitted",
    actor: "auditor@example.com",
    actorUserId: 1,
    timestamp: "2026-11-20T10:26:42",
    remarks: null,
    previousStatus: null,
    newStatus: null
  }],
  reviewStatus: "under_review",
  reviewStatusLabel: "Under Review"
};

function Harness() {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  return (
    <SubmittedInspections
      viewer="admin"
      selectedId={selectedId}
      onOpen={setSelectedId}
      onClose={() => setSelectedId(null)}
    />
  );
}

describe("SubmittedInspections review centre", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listSubmittedInspections).mockResolvedValue(listResult);
    vi.mocked(getSubmittedInspectionDetail).mockResolvedValue(detailResult);
    vi.mocked(listClients).mockResolvedValue([]);
    vi.mocked(listSites).mockResolvedValue([]);
    vi.mocked(approveSubmittedInspection).mockResolvedValue({
      ...detailResult,
      review: { ...detailResult.review, status: "approved", statusLabel: "Approved", reviewedAt: "2026-11-27T10:00:00" },
      reviewStatus: "approved",
      reviewStatusLabel: "Approved"
    });
    vi.mocked(requestSubmittedInspectionAmendment).mockResolvedValue({
      ...detailResult,
      review: { ...detailResult.review, status: "amendment_requested", statusLabel: "Amendment Requested" },
      reviewStatus: "amendment_requested",
      reviewStatusLabel: "Amendment Requested"
    });
    vi.mocked(rejectSubmittedInspection).mockResolvedValue({
      ...detailResult,
      review: { ...detailResult.review, status: "rejected", statusLabel: "Rejected" },
      reviewStatus: "rejected",
      reviewStatusLabel: "Rejected"
    });
  });

  it("renders DB-backed summary cards, register columns and report number", async () => {
    render(<Harness />);
    expect(await screen.findByText("Total Submitted")).toBeInTheDocument();
    expect(screen.getByText("Submitted This Month")).toBeInTheDocument();
    expect(screen.getAllByText("Under Review").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Approved").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Rejected").length).toBeGreaterThan(0);
    expect(screen.getByText("Tanvi Gudhekar")).toBeInTheDocument();
    expect(screen.getByText("kopar kharnaine")).toBeInTheDocument();
    expect(screen.getAllByText("RPT-000076").length).toBeGreaterThan(0);
    expect(screen.getByText(/1–1 of 1 submitted inspections/)).toBeInTheDocument();
    expect(submittedInspectionCsvUrl).toHaveBeenCalled();
  });

  it("opens a tabbed review workspace and shows real findings and checklist data", async () => {
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "View details" }));
    expect(await screen.findByRole("heading", { name: "Inspection #151" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Findings Review" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review History" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Findings Review" }));
    expect(screen.getByText(/Guard missing/)).toBeInTheDocument();
    expect(screen.getByText(/Awaiting repair/)).toBeInTheDocument();
    expect(screen.getByText("Requires attention")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Inspection Checklist" }));
    expect(screen.getByText("Are guards fitted?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Report Review" }));
    expect(submittedInspectionReportUrl).toHaveBeenCalledWith(151);
    expect(screen.getByRole("link", { name: "Download DOCX" })).toHaveAttribute("href", "/reports/151/docx");
  });

  it("requires a reason for rejection and records the management decision", async () => {
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "View details" }));
    await screen.findByRole("heading", { name: "Inspection #151" });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Reject Inspection" }));
    expect(await screen.findByText("A reason is required before you continue.")).toBeInTheDocument();
    expect(rejectSubmittedInspection).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Reason \/ correction instructions/), { target: { value: "Evidence is incomplete." } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm Reject Inspection" }));
    await waitFor(() => expect(rejectSubmittedInspection).toHaveBeenCalledWith(151, expect.objectContaining({ remarks: "Evidence is incomplete." })));
    expect((await screen.findAllByText("Rejected")).length).toBeGreaterThan(0);
  });

  it("requests an amendment with correction instructions", async () => {
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "View details" }));
    await screen.findByRole("heading", { name: "Inspection #151" });
    fireEvent.click(screen.getByRole("button", { name: "Request amendment" }));
    fireEvent.change(screen.getByLabelText(/Reason \/ correction instructions/), { target: { value: "Add the missing photograph." } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm Request Amendment" }));
    await waitFor(() => expect(requestSubmittedInspectionAmendment).toHaveBeenCalledWith(151, expect.objectContaining({ remarks: "Add the missing photograph." })));
    expect((await screen.findAllByText("Amendment Requested")).length).toBeGreaterThan(0);
  });

  it("approves without generating a report", async () => {
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "View details" }));
    await screen.findByRole("heading", { name: "Inspection #151" });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Approve Inspection" }));
    await waitFor(() => expect(approveSubmittedInspection).toHaveBeenCalledWith(151, expect.any(Object)));
    expect((await screen.findAllByText("Approved")).length).toBeGreaterThan(0);
  });
});
