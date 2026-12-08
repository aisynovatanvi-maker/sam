import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import AuditorModule from "../src/components/AuditorModule.js";
import { getAuditorAttendance, getAuditorCalendar, getAuditorInspections } from "../src/services/auditor.js";
import { addFinding, addFindingForEvidence, downloadInspectionDocx, getInspectionItems, listEvidenceRegister, listFindings, submitInspection, updateEvidenceVerificationNote, updateFinding } from "../src/services/inspections.js";

vi.mock("../src/services/api.js", () => ({ fetchCsrfToken: vi.fn(async () => "token") }));
vi.mock("../src/services/checkin.js", () => ({
  checkIn: vi.fn(),
  checkOut: vi.fn(),
  confirmCheckIn: vi.fn(),
  confirmCheckOut: vi.fn(),
  getCheckinStatus: vi.fn(async () => ({ checkIn: null, checkOut: null, evidence: [] })),
  uploadCheckinPhoto: vi.fn()
}));
vi.mock("../src/services/notifications.js", () => ({ listNotifications: vi.fn(async () => []), markNotificationRead: vi.fn() }));
vi.mock("../src/services/registry.js", () => ({ listClients: vi.fn(async () => []), listSites: vi.fn(async () => []) }));
vi.mock("../src/services/scheduling.js", () => ({ createVisit: vi.fn() }));
vi.mock("../src/services/auditor.js", () => ({
  getAdminOverview: vi.fn(),
  getAuditorAttendance: vi.fn(),
  getAuditorCalendar: vi.fn(),
  getAuditorClientsSites: vi.fn(),
  getAuditorDashboard: vi.fn(),
  getAuditorInspections: vi.fn()
}));
vi.mock("../src/services/inspections.js", () => ({
  addFinding: vi.fn(),
  addFindingForEvidence: vi.fn(),
  downloadInspectionDocx: vi.fn(),
  getInspectionItems: vi.fn(),
  listEvidenceRegister: vi.fn(),
  listFindings: vi.fn(),
  startInspection: vi.fn(),
  submitInspection: vi.fn(),
  updateEvidenceVerificationNote: vi.fn(),
  updateFinding: vi.fn(),
  uploadInspectionEvidence: vi.fn()
}));

const inspection = {
  id: 151,
  visitId: 88,
  siteId: 9,
  clientId: 4,
  clientName: "Acme Client",
  siteName: "kopar kharnaine",
  inspectionDate: "2026-12-12T00:00:00",
  inspectionType: "Safety Audit",
  auditorName: "Tanvi Gudhekar",
  status: "submitted",
  displayStatus: "Submitted",
  checkInAt: "2026-12-12T09:00:00",
  checkOutAt: "2026-12-12T11:00:00",
  reportStatus: null,
  summary: null
};

const draftInspection = {
  ...inspection,
  status: "draft",
  displayStatus: "In Progress",
  submittedAt: null,
  submittedByName: null
};

const findings = [
  { id: 201, inspectionId: 151, title: "Guard missing", description: "Guard rail requires replacement.", comments: "Escalate to site manager", severity: "high", status: "open", manualStatus: "Awaiting repair" },
  { id: 202, inspectionId: 151, title: "Signage faded", description: "Warning sign is no longer legible.", comments: "Replace before next visit", severity: "low", status: "in_progress", manualStatus: "Close out review" }
];

const evidence = [
  {
    id: 1,
    evidenceFileId: 501,
    inspectionId: 151,
    findingId: 201,
    findingIds: [201],
    inspectionItemId: null,
    correctiveActionId: null,
    description: "Photograph of missing guard rail",
    remark: "Escalate to site manager",
    status: "finding_raised",
    originalFilename: "guard.jpg",
    contentType: "image/jpeg",
    sizeBytes: 1000,
    sha256Hash: "hash-1",
    metadata: null,
    uploadedByUserId: 7,
    uploadedByEmail: "test.auditor@example.com",
    uploadedByName: "Test Auditor",
    captureMethod: "camera",
    captureTimestamp: "2026-12-12T15:55:00",
    gpsLatitude: null,
    gpsLongitude: null,
    gpsAltitude: null,
    browserLatitude: null,
    browserLongitude: null,
    browserAccuracy: null,
    browserCaptureTimestamp: null,
    cameraMake: null,
    cameraModel: null,
    imageWidth: null,
    imageHeight: null,
    imageOrientation: null,
    verificationStatus: "verified",
    verificationReason: "Original capture metadata is unavailable (possibly compressed or sent via a messaging app).",
    createdAt: "2026-12-12T16:00:00"
  },
  {
    id: 2,
    evidenceFileId: 502,
    inspectionId: 151,
    findingId: 202,
    findingIds: [202],
    inspectionItemId: null,
    correctiveActionId: null,
    description: "Photograph of faded signage",
    remark: "Replace before next visit",
    status: "ready_for_review",
    originalFilename: "signage.jpg",
    contentType: "image/jpeg",
    sizeBytes: 1200,
    sha256Hash: "hash-2",
    metadata: null,
    uploadedByUserId: 8,
    uploadedByEmail: "tanvi@example.com",
    uploadedByName: "Tanvi Gudhekar",
    captureMethod: "gallery",
    captureTimestamp: "2026-12-12T16:20:00",
    gpsLatitude: null,
    gpsLongitude: null,
    gpsAltitude: null,
    browserLatitude: null,
    browserLongitude: null,
    browserAccuracy: null,
    browserCaptureTimestamp: null,
    cameraMake: null,
    cameraModel: null,
    imageWidth: null,
    imageHeight: null,
    imageOrientation: null,
    verificationStatus: "unverified",
    verificationReason: null,
    createdAt: "2026-12-12T16:25:00"
  }
];

describe("Auditor inspection detail workspace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuditorInspections).mockResolvedValue({ items: [inspection] } as never);
    vi.mocked(getAuditorAttendance).mockResolvedValue({ items: [] } as never);
    vi.mocked(getAuditorCalendar).mockResolvedValue({
      items: [{
        id: 88,
        clientId: 4,
        clientName: "Acme Client",
        siteId: 9,
        siteName: "kopar kharnaine",
        siteLocation: "Kopar Khairane, Thane",
        plannedStart: "2026-12-12T09:00:00",
        plannedEnd: "2026-12-12T11:00:00",
        purpose: "Safety Audit",
        visitStatus: "completed",
        calendarStatus: "completed",
        inspectionId: 151,
        inspectionStatus: "submitted",
        checkInAt: "2026-12-12T09:00:00",
        checkOutAt: "2026-12-12T11:00:00",
        checkInEvidenceId: null,
        checkOutEvidenceId: null,
        latitude: null,
        longitude: null,
        geofenceStatus: null,
        distanceFromSiteMeters: null
      }]
    } as never);
    vi.mocked(getInspectionItems).mockResolvedValue([] as never);
    vi.mocked(listFindings).mockResolvedValue(findings as never);
    vi.mocked(listEvidenceRegister).mockResolvedValue(evidence as never);
    vi.mocked(addFindingForEvidence).mockResolvedValue({ id: 203, ...findings[0] } as never);
    vi.mocked(updateFinding).mockResolvedValue(findings[0] as never);
    vi.mocked(updateEvidenceVerificationNote).mockResolvedValue(evidence[0] as never);
    vi.mocked(submitInspection).mockResolvedValue({ ...draftInspection, status: "submitted", displayStatus: "Submitted", submittedAt: "2026-12-12T16:30:00" } as never);
    vi.mocked(downloadInspectionDocx).mockResolvedValue({ blob: new Blob(["docx"], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), filename: "Inspection_Report_151_kopar_khairane.docx" });
  });

  it("opens a dedicated full-page detail without the inspections table", async () => {
    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    expect(await screen.findByRole("heading", { name: "Inspection 151 – kopar kharnaine" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getAllByText("Kopar Khairane, Thane").length).toBeGreaterThan(0);
  });

  it("renders separate metadata and findings for each photograph", async () => {
    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    expect(await screen.findByText("Photograph 01")).toBeInTheDocument();
    expect(screen.getByText("Photograph 02")).toBeInTheDocument();
    expect(screen.getAllByText("12 December 2026")).toHaveLength(2);
    expect(screen.getByText("09:25 PM")).toBeInTheDocument();
    expect(screen.getByText("09:50 PM")).toBeInTheDocument();
    expect(screen.getByText("Test Auditor")).toBeInTheDocument();
    expect(screen.getAllByText("Tanvi Gudhekar").length).toBeGreaterThan(1);
    expect(screen.getByText("Photograph of missing guard rail")).toBeInTheDocument();
    expect(screen.getByText("Escalate to site manager")).toBeInTheDocument();
    expect(screen.getByText("Photograph of faded signage")).toBeInTheDocument();
    expect(screen.getByText("Replace before next visit")).toBeInTheDocument();
    expect(screen.getAllByText("Awaiting Repair").length).toBeGreaterThan(1);
    expect(screen.getAllByText("Close Out Review").length).toBeGreaterThan(1);
  });

  it("expands a photograph and supports back navigation", async () => {
    const onCloseInspection = vi.fn();
    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        onOpenInspection={vi.fn()}
        onCloseInspection={onCloseInspection}
      />
    );

    const expand = await screen.findByRole("button", { name: "Expand photograph 1" });
    fireEvent.click(expand);
    expect(screen.getByAltText("Inspection evidence preview")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "← Back to My Inspections" }));
    expect(onCloseInspection).toHaveBeenCalledTimes(1);
  });

  it("adds a finding with a manually entered status below severity without changing photograph metadata", async () => {
    const newFinding = { id: 203, inspectionId: 151, title: "Edge exposed", description: "Cable tray edge is exposed.", comments: "Fit protective trim.", severity: "medium", status: "open", manualStatus: "Ready for supervisor" };
    vi.mocked(addFindingForEvidence).mockResolvedValue(newFinding as never);
    vi.mocked(listFindings).mockResolvedValueOnce(findings as never).mockResolvedValueOnce([...findings, newFinding] as never);
    vi.mocked(listEvidenceRegister)
      .mockResolvedValueOnce([
        { ...evidence[0], findingId: null, findingIds: [] },
        evidence[1]
      ] as never)
      .mockResolvedValueOnce([
        { ...evidence[0], findingId: 203, findingIds: [203] },
        evidence[1]
      ] as never);
    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        canManageFindings={true}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    expect(await screen.findByText("Original capture metadata is unavailable (possibly compressed or sent via a messaging app).")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit verification note for photograph 1" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add finding for photograph 1" }));
    const title = screen.getByLabelText("Finding title for photograph 1");
    const description = screen.getByLabelText("Finding description for photograph 1");
    const comments = screen.getByLabelText("Finding comments for photograph 1");
    const severity = screen.getByLabelText("Finding severity for photograph 1");
    const status = screen.getByLabelText("Finding status for photograph 1") as HTMLInputElement;
    expect(title.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(0);
    expect(description.compareDocumentPosition(comments) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(0);
    expect(comments.compareDocumentPosition(severity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(0);
    expect(severity.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(0);
    expect(status.tagName).toBe("INPUT");
    expect(status.type).toBe("text");
    expect(status.placeholder).toBe("Enter finding status");
    expect(status.getAttribute("list")).toBeNull();
    expect(document.querySelector("datalist")).toBeNull();
    expect(screen.queryByLabelText("Verification status for photograph 1")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Verification note for photograph 1")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Finding title for photograph 1"), { target: { value: "Edge exposed" } });
    fireEvent.change(screen.getByLabelText("Finding description for photograph 1"), { target: { value: "Cable tray edge is exposed." } });
    fireEvent.change(screen.getByLabelText("Finding comments for photograph 1"), { target: { value: "Fit protective trim." } });
    fireEvent.change(status, { target: { value: "Ready for supervisor" } });
    fireEvent.click(screen.getByRole("button", { name: "Save finding" }));

    await waitFor(() => expect(addFindingForEvidence).toHaveBeenCalledWith(151, 1, expect.objectContaining({
      title: "Edge exposed",
      description: "Cable tray edge is exposed.",
      comments: "Fit protective trim.",
      severity: "medium",
      manualStatus: "Ready for supervisor"
    })));
    expect(updateFinding).not.toHaveBeenCalled();
    expect(updateEvidenceVerificationNote).not.toHaveBeenCalled();
    expect(await screen.findByText("Finding added to photograph.")).toBeInTheDocument();
    expect(await screen.findByText("Finding 01: Edge exposed")).toBeInTheDocument();
    expect(screen.getAllByText("Ready For Supervisor").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Submitted").length).toBeGreaterThan(0);
  });

  it("loads, edits and saves a free-text finding status without changing the workflow status", async () => {
    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        canManageFindings={true}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole("button", { name: "Edit finding 1 for photograph 2" }));
    const severity = screen.getByLabelText("Finding severity for photograph 2");
    const status = screen.getByLabelText("Finding status for photograph 2") as HTMLInputElement;
    expect(severity.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(0);
    expect(status.type).toBe("text");
    expect(status.value).toBe("Close out review");
    expect(status.getAttribute("list")).toBeNull();
    expect(screen.queryByLabelText("Verification status for photograph 2")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Verification note for photograph 2")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Finding description for photograph 2"), { target: { value: "Signage is no longer legible." } });
    fireEvent.change(screen.getByLabelText("Finding comments for photograph 2"), { target: { value: "Replace before audit close." } });
    fireEvent.change(status, { target: { value: "Ready for client review" } });
    fireEvent.click(screen.getByRole("button", { name: "Save finding" }));

    await waitFor(() => expect(updateFinding).toHaveBeenCalledWith(202, expect.objectContaining({
      title: "Signage faded",
      description: "Signage is no longer legible.",
      comments: "Replace before audit close.",
      severity: "low",
      manualStatus: "Ready for client review"
    })));
    const updatePayload = vi.mocked(updateFinding).mock.calls[0]?.[1] as Record<string, unknown> | undefined;
    expect(updatePayload).not.toHaveProperty("status");
    expect(updateEvidenceVerificationNote).not.toHaveBeenCalled();
    expect(addFindingForEvidence).not.toHaveBeenCalled();
    expect(await screen.findByText("Finding updated.")).toBeInTheDocument();
    expect(screen.getAllByText("Submitted").length).toBeGreaterThan(0);
  });

  it("keeps each photograph's manual status isolated and reloads it after refresh", async () => {
    const updatedFindings = [
      { ...findings[0], manualStatus: "Awaiting client approval" },
      { ...findings[1] }
    ];
    vi.mocked(listFindings)
      .mockResolvedValueOnce(findings as never)
      .mockResolvedValueOnce(findings as never)
      .mockResolvedValueOnce(updatedFindings as never);
    vi.mocked(updateFinding).mockResolvedValue(updatedFindings[0] as never);

    const view = render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        canManageFindings={true}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    expect(await screen.findByRole("button", { name: "Edit finding 1 for photograph 1" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit finding 1 for photograph 1" }));
    fireEvent.change(screen.getByLabelText("Finding status for photograph 1"), { target: { value: "Awaiting client approval" } });
    fireEvent.click(screen.getByRole("button", { name: "Save finding" }));
    await waitFor(() => expect(updateFinding).toHaveBeenCalledWith(201, expect.objectContaining({ manualStatus: "Awaiting client approval" })));

    view.unmount();
    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        canManageFindings={true}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    expect((await screen.findAllByText("Awaiting Client Approval")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Close Out Review").length).toBeGreaterThan(0);
    expect(screen.getByText("Guard rail requires replacement.")).toBeInTheDocument();
    expect(screen.getByText("Warning sign is no longer legible.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit finding 1 for photograph 1" }));
    expect((screen.getByLabelText("Finding status for photograph 1") as HTMLInputElement).value).toBe("Awaiting client approval");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit finding 1 for photograph 2" }));
    expect((screen.getByLabelText("Finding status for photograph 2") as HTMLInputElement).value).toBe("Close out review");
  });

  it("adds a finding with a manual status from the inline findings form", async () => {
    vi.mocked(addFinding).mockResolvedValue({ id: 204 } as never);
    vi.mocked(listFindings).mockResolvedValueOnce(findings as never).mockResolvedValueOnce(findings as never);

    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        canManageFindings={true}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    const title = await screen.findByLabelText("Finding title");
    const description = screen.getByLabelText("Finding description");
    const comments = screen.getByLabelText("Finding comments");
    const severity = screen.getByLabelText("Finding severity");
    const status = screen.getByLabelText("Finding status") as HTMLInputElement;
    expect(title.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(0);
    expect(description.compareDocumentPosition(comments) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(0);
    expect(comments.compareDocumentPosition(severity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(0);
    expect(severity.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(0);
    expect(status.type).toBe("text");
    expect(status.placeholder).toBe("Enter finding status");
    fireEvent.change(title, { target: { value: "Inline finding" } });
    fireEvent.change(description, { target: { value: "Inline description." } });
    fireEvent.change(comments, { target: { value: "Inline comments." } });
    fireEvent.change(status, { target: { value: "Needs follow up" } });
    fireEvent.click(screen.getByRole("button", { name: "Add finding" }));

    await waitFor(() => expect(addFinding).toHaveBeenCalledWith(151, expect.objectContaining({
      title: "Inline finding",
      description: "Inline description.",
      comments: "Inline comments.",
      severity: "medium",
      manualStatus: "Needs follow up"
    })));
  });

  it("hides finding actions from users without finding management permission", async () => {
    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    expect(await screen.findByText("Photograph 01")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add finding" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit finding/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit verification note/ })).not.toBeInTheDocument();
  });

  it("confirms and submits a draft inspection with explicit progress and success feedback", async () => {
    const submitted = { ...draftInspection, status: "submitted", displayStatus: "Submitted", submittedAt: "2026-12-12T16:30:00" };
    vi.mocked(getAuditorInspections).mockResolvedValue({ items: [draftInspection] } as never);
    vi.mocked(submitInspection).mockImplementation(async () => {
      vi.mocked(getAuditorInspections).mockResolvedValue({ items: [submitted] } as never);
      return submitted as never;
    });
    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole("button", { name: "Submit Inspection" }));
    expect(await screen.findByRole("dialog", { name: "Submit Inspection?" })).toBeInTheDocument();
    expect(screen.getByText("Are you sure you want to submit this inspection? The submitted inspection will become available to the Admin and Client.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm Submission" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Confirm Submission" }));
    await waitFor(() => expect(submitInspection).toHaveBeenCalledWith(151));
    expect(await screen.findByText(/Inspection submitted successfully!/)).toBeInTheDocument();
    expect(screen.getByText(/Admin and Client have been notified\./)).toBeInTheDocument();
    expect(screen.queryByText(/has already been submitted/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Inspection Submitted" })).toBeDisabled();
  });

  it("shows a clear submitted state for an already-submitted inspection", async () => {
    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    expect(await screen.findByRole("button", { name: "Inspection Submitted" })).toBeDisabled();
    expect(screen.getByText("This inspection has already been submitted. It is available to the Admin and Client; no further submission is required.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit Inspection" })).not.toBeInTheDocument();
    expect(submitInspection).not.toHaveBeenCalled();
  });

  it("cancels submission without calling the API", async () => {
    vi.mocked(getAuditorInspections).mockResolvedValue({ items: [draftInspection] } as never);
    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole("button", { name: "Submit Inspection" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(submitInspection).not.toHaveBeenCalled();
  });

  it("shows backend submission errors and keeps the draft available for retry", async () => {
    vi.mocked(getAuditorInspections).mockResolvedValue({ items: [draftInspection] } as never);
    vi.mocked(submitInspection).mockRejectedValueOnce(new Error("Check in to the visit before submitting this inspection."));
    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole("button", { name: "Submit Inspection" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Submission" }));
    expect(await screen.findByText("Check in to the visit before submitting this inspection.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Submit Inspection" })).not.toBeDisabled();
  });

  it("blocks submission when checklist validation fails", async () => {
    vi.mocked(getAuditorInspections).mockResolvedValue({ items: [draftInspection] } as never);
    vi.mocked(getInspectionItems).mockResolvedValue([{ id: 1, description: "Guardrail check", result: "requires_review", notes: null }] as never);
    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole("button", { name: "Submit Inspection" }));
    expect(await screen.findByText("Complete every checklist item before submitting this inspection.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Submit Inspection?" })).not.toBeInTheDocument();
    expect(submitInspection).not.toHaveBeenCalled();
  });

  it("downloads a genuine Word document from the detail workspace", async () => {
    const createObjectURL = vi.fn(() => "blob:word-report");
    const revokeObjectURL = vi.fn();
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });

    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        detailInspectionId={151}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole("button", { name: "Download Word" }));
    await waitFor(() => expect(downloadInspectionDocx).toHaveBeenCalledWith(151));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Word report downloaded: Inspection_Report_151_kopar_khairane.docx")).toBeInTheDocument();
    anchorClick.mockRestore();
  });
});

describe("Auditor my inspections load states", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuditorAttendance).mockResolvedValue({ items: [] } as never);
    vi.mocked(getAuditorCalendar).mockResolvedValue({ items: [] } as never);
  });

  it("shows an actionable error instead of zero statistics, then recovers on Retry", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(getAuditorInspections)
      .mockRejectedValueOnce(new Error("Unknown column 'sub.full_name' in 'field list'"))
      .mockResolvedValueOnce({ items: [] } as never);

    render(
      <AuditorModule
        section="inspections"
        onNavigate={vi.fn()}
        onOpenInspection={vi.fn()}
        onCloseInspection={vi.fn()}
      />
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("Unknown column 'sub.full_name' in 'field list'");
    expect(screen.queryByText("Total Inspections")).not.toBeInTheDocument();
    expect(screen.queryByText("No inspections found")).not.toBeInTheDocument();
    expect(consoleError).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No inspections found")).toBeInTheDocument();
    expect(screen.getByText("Total Inspections")).toBeInTheDocument();
    consoleError.mockRestore();
  });
});
