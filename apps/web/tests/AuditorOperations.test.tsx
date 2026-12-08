import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import AuditorOperations from "../src/components/AuditorOperations.js";
import type {
  AnalyticsResponse,
  AttendanceResponse,
  AttendanceRow,
  AuditorProfile,
  DirectoryEntry,
  InspectionResponse,
  InspectionRow,
  OptionsResponse,
  OverviewResponse,
  Paged,
  VisitRow
} from "../src/services/auditor-operations.js";

const month = new Date().toISOString().slice(0, 7);
const iso = `${month}-05T10:00:00.000Z`;

const state = vi.hoisted(() => ({
  overview: null as OverviewResponse | null,
  directory: null as Paged<DirectoryEntry> | null,
  attendance: null as AttendanceResponse | null,
  visits: null as Paged<VisitRow> | null,
  inspections: null as InspectionResponse | null,
  analytics: null as AnalyticsResponse | null,
  options: null as OptionsResponse | null,
  profile: null as AuditorProfile | null
}));

vi.mock("../src/services/auditor-operations.js", () => ({
  getOperationsOverview: vi.fn(async () => state.overview as OverviewResponse),
  getOperationsDirectory: vi.fn(async () => state.directory as Paged<DirectoryEntry>),
  getOperationsAttendance: vi.fn(async () => state.attendance as AttendanceResponse),
  getOperationsVisits: vi.fn(async () => state.visits as Paged<VisitRow>),
  getOperationsInspections: vi.fn(async () => state.inspections as InspectionResponse),
  getOperationsAnalytics: vi.fn(async () => state.analytics as AnalyticsResponse),
  getOperationsOptions: vi.fn(async () => state.options as OptionsResponse),
  getAuditorProfile: vi.fn(async () => state.profile as AuditorProfile),
  fetchEvidenceBlob: vi.fn(async () => new Blob(["evidence"], { type: "image/png" })),
  fetchReportBlob: vi.fn(async () => new Blob(["report"], { type: "application/pdf" }))
}));

vi.mock("../src/services/scheduling.js", () => ({
  createVisit: vi.fn(async () => ({ id: 900 })),
  cancelVisit: vi.fn(async () => ({ id: 900 }))
}));

vi.mock("../src/services/reports.js", () => ({
  createReport: vi.fn(async () => ({ report: { id: 1 }, revision: { id: 1 }, reused: false }))
}));

const auditor: DirectoryEntry = {
  id: 3,
  employeeCode: "AE-3",
  fullName: "Auditor One",
  workEmail: "auditor@example.com",
  phone: null,
  status: "Active",
  accountStatus: "active",
  employmentStatus: "active",
  joiningDate: iso,
  isEligible: true,
  isAssignable: true,
  assignedSites: 1,
  assignedInspections: 7,
  completedInspections: 6,
  pendingInspections: 1,
  ongoingInspections: 1,
  totalVisits: 12,
  lastActivityAt: iso,
  dataIssue: null
};

const pendingAuditor: DirectoryEntry = {
  ...auditor,
  id: 9,
  employeeCode: "AE-9",
  fullName: "Pending Auditor",
  workEmail: "pending@example.com",
  phone: null,
  status: "Pending Activation",
  accountStatus: "pending_activation",
  employmentStatus: "active",
  joiningDate: iso,
  isEligible: true,
  isAssignable: false,
  assignedSites: 1,
  assignedInspections: 0,
  completedInspections: 0,
  pendingInspections: 0,
  ongoingInspections: 0,
  totalVisits: 0,
  lastActivityAt: null,
  dataIssue: null
};

const attendanceRow: AttendanceRow = {
  checkinEventId: 44,
  visitId: 101,
  employeeId: 3,
  auditorName: "Auditor One",
  clientId: 1,
  clientName: "Acme Client",
  siteId: 2,
  siteName: "North Site",
  plannedStart: iso,
  checkInAt: `${month}-05T10:05:00.000Z`,
  checkOutAt: null,
  durationMinutes: 0,
  attendanceStatus: "Checked In",
  visitStatus: "in_progress",
  notes: null,
  checkInEvidenceId: 44,
  checkOutEvidenceId: null,
  missingEvidence: false,
  locationVerified: true,
  geofenceStatus: "inside",
  dataIssue: null
};

const visitRow: VisitRow = {
  id: 101,
  employeeId: 3,
  auditorName: "Auditor One",
  clientId: 1,
  clientName: "Acme Client",
  siteId: 2,
  siteName: "North Site",
  plannedStart: iso,
  plannedEnd: `${month}-05T11:00:00.000Z`,
  actualStart: `${month}-05T10:05:00.000Z`,
  actualEnd: null,
  visitStatus: "in_progress",
  displayStatus: "In Progress",
  purpose: "Audit",
  notes: null,
  inspectionId: 250,
  inspectionStatus: "submitted",
  reportId: null,
  reportNumber: null,
  reportStatus: null,
  reportDisplayStatus: "Not Generated",
  checkInAt: `${month}-05T10:05:00.000Z`,
  checkOutAt: null,
  canView: true,
  canEdit: true,
  canReassign: true,
  canCancel: true,
  canOpenInspection: true,
  dataIssue: null
};

const inspectionRow: InspectionRow = {
  id: 250,
  visitId: 101,
  employeeId: 3,
  auditorName: "Auditor One",
  clientId: 1,
  clientName: "Acme Client",
  siteId: 2,
  siteName: "North Site",
  inspectionDate: iso,
  inspectionStatus: "submitted",
  inspectionDisplayStatus: "Submitted",
  submittedAt: `${month}-05T10:30:00.000Z`,
  reportId: null,
  reportNumber: null,
  reportRevisionId: null,
  reportStatus: null,
  reportDisplayStatus: "Not Generated",
  reportGenerated: false,
  canGenerateReport: false,
  canViewReport: false,
  summary: null
};

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:test") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });

  state.overview = {
    kpis: {
      totalAuditors: 6,
      activeAuditors: 4,
      assignedInspections: 9,
      ongoingInspections: 2,
      completedInspections: 7,
      pendingSubmissions: 3
    },
    definitions: {
      totalAuditors: "Eligible employee records.",
      activeAuditors: "Active users with active employment.",
      assignedInspections: "Inspections assigned in the selected month.",
      ongoingInspections: "Inspections not yet submitted.",
      completedInspections: "Submitted inspections.",
      pendingSubmissions: "Assigned inspections awaiting submission."
    },
    visitSummary: { totalVisits: 14, scheduledVisits: 3, inProgressVisits: 2, completedVisits: 8, closedVisits: 1 },
    capabilities: { canViewAll: true, month }
  };
  state.directory = { items: [auditor, pendingAuditor], total: 2, page: 1, pageSize: 10 };
  state.attendance = {
    items: [attendanceRow],
    total: 1,
    page: 1,
    pageSize: 50,
    summary: {
      totalScheduledVisits: 20,
      completedAttendances: 14,
      currentlyCheckedIn: 2,
      incompleteVisits: 2,
      cancelledVisits: 1,
      missedVisits: 1,
      offCycleAttendanceRecords: 2,
      auditorsWithAttendance: 4
    }
  };
  state.visits = { items: [visitRow], total: 1, page: 1, pageSize: 50 };
  state.inspections = {
    items: [inspectionRow],
    total: 1,
    page: 1,
    pageSize: 50,
    summary: { total: 1, draft: 0, inProgress: 0, submitted: 1, amended: 0, reportsGenerated: 0, reportsPending: 1, reportsIssued: 0 }
  };
  state.analytics = {
    inspection: {
      assigned: 7,
      completed: 6,
      pending: 1,
      ongoing: 1,
      completionRate: 86,
      monthlyTrend: [{ month, assigned: 7, completed: 6 }]
    },
    attendance: { scheduled: 20, attended: 14, checkedIn: 2, incomplete: 2, cancelled: 1, missed: 1, completionRate: 70 },
    auditors: [{ employeeId: 3, auditorName: "Auditor One", assigned: 7, completed: 6, pending: 1, scheduled: 12, attended: 10 }],
    reporting: { generated: 0, issued: 0, pending: 6, generationRate: 0 }
  };
  state.options = {
    clients: [{ id: 1, name: "Acme Client" }],
    sites: [{ id: 2, name: "North Site", clientId: 1 }],
    auditors: [auditor]
  };
  state.profile = {
    auditor,
    assignments: [{ id: 7, status: "active", effectiveFrom: iso, effectiveTo: null, siteId: 2, siteName: "North Site", clientId: 1, clientName: "Acme Client" }],
    attendance: [{ checkinEventId: 44, visitId: 101, plannedStart: iso, checkInAt: iso, checkOutAt: null, clientName: "Acme Client", siteName: "North Site", visitStatus: "in_progress", notes: null, checkInEvidenceId: 44, checkOutEvidenceId: null }],
    scheduledVisits: [{ id: 101, plannedStart: iso, status: "in_progress", purpose: "Audit", clientName: "Acme Client", siteName: "North Site" }],
    inspections: [{ id: 250, visitId: 101, inspectionDate: iso, inspectionStatus: "submitted", inspectionDisplayStatus: "Submitted", submittedAt: iso, clientName: "Acme Client", siteName: "North Site", reportId: null, reportNumber: null, reportStatus: null, reportRevisionId: null, reportDisplayStatus: "Not Generated" }],
    reports: [],
    activity: [{ id: 1, eventType: "check_in", targetType: "site_visits", targetId: 101, occurredAt: iso, metadata: null }]
  };
});

afterEach(() => {
  cleanup();
});

describe("AuditorOperations", () => {
  it("renders server KPIs and separates pending activation from active auditors", async () => {
    render(<AuditorOperations canSchedule />);

    await waitFor(() => expect(screen.getByText("Total Auditors").closest("article")).toHaveTextContent("6"));
    expect(screen.getByText("Active Auditors").closest("article")).toHaveTextContent("4");
    const pendingRow = screen.getByText("Pending Auditor").closest("tr") as HTMLTableRowElement;
    expect(within(pendingRow).getByText("Pending Activation")).toBeInTheDocument();
    const activeRow = screen.getByText("auditor@example.com").closest("tr") as HTMLTableRowElement;
    expect(within(activeRow).getByText("Active")).toBeInTheDocument();
  });

  it("uses server attendance KPIs, opens evidence through blob URLs, and keeps visit/inspection states separate", async () => {
    render(<AuditorOperations canSchedule />);
    await waitFor(() => expect(screen.getByText("Total Scheduled Visits")).toBeInTheDocument());

    expect(screen.getByText("Total Scheduled Visits").closest("article")).toHaveTextContent("20");
    expect(screen.getByText("Currently Checked-in Visits").closest("article")).toHaveTextContent("2");

    fireEvent.click(screen.getByRole("button", { name: "Arrival" }));
    expect(await screen.findByAltText("Arrival evidence #44")).toHaveAttribute("src", "blob:test");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    const visitRowElement = screen.getByText("101").closest("tr") as HTMLTableRowElement;
    expect(within(visitRowElement).getByText("In Progress")).toBeInTheDocument();
    expect(within(visitRowElement).getByText("submitted")).toBeInTheDocument();
    expect(within(visitRowElement).queryByText("Completed")).not.toBeInTheDocument();
  });

  it("opens a scoped profile and hides scheduling when the caller cannot manage visits", async () => {
    render(<AuditorOperations canSchedule={false} />);
    await waitFor(() => expect(screen.getByText("Total Auditors")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Schedule Visit" })).not.toBeInTheDocument();

    const activeRow = screen.getByText("auditor@example.com").closest("tr") as HTMLTableRowElement;
    fireEvent.click(within(activeRow).getByRole("button", { name: "Profile" }));
    expect(await screen.findByRole("heading", { name: "Auditor One" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Activity" }));
    expect(await screen.findByText("check_in")).toBeInTheDocument();
    expect(screen.getByText("site_visits #101")).toBeInTheDocument();
  });

  it("shows analytics and surfaces source data issues without changing visit state", async () => {
    attendanceRow.dataIssue = "Inspection submitted without a recorded check-out.";
    render(<AuditorOperations />);

    await waitFor(() => expect(screen.getByText("Performance Analytics")).toBeInTheDocument());
    expect(screen.getByText("86%")).toBeInTheDocument();
    expect(screen.getByText("Off-cycle Attendance Records").closest("article")).toHaveTextContent("2");
    expect(screen.getAllByText(/Inspection submitted without a recorded check-out/).length).toBeGreaterThan(0);

    const visitRowElement = screen.getByText("101").closest("tr") as HTMLTableRowElement;
    expect(within(visitRowElement).getByText("In Progress")).toBeInTheDocument();
  });

  it("submits scheduling with clientId and active eligible auditors only", async () => {
    const { createVisit } = await import("../src/services/scheduling.js");
    render(<AuditorOperations canSchedule />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Schedule Visit" })).toBeInTheDocument());

    const section = screen.getByText("Scheduled Visits").closest("section") as HTMLElement;
    const form = section.querySelector("form") as HTMLFormElement;
    fireEvent.change(within(form).getByLabelText("Client"), { target: { value: "1" } });
    fireEvent.change(within(form).getByLabelText("Site"), { target: { value: "2" } });
    fireEvent.change(within(form).getByLabelText("Auditor"), { target: { value: "3" } });
    fireEvent.change(within(form).getByLabelText("Start date"), { target: { value: `${month}-05T12:00` } });
    fireEvent.change(within(form).getByLabelText("End date"), { target: { value: `${month}-05T13:00` } });
    fireEvent.submit(form);

    await waitFor(() => expect(createVisit).toHaveBeenCalledWith(expect.objectContaining({ siteId: 2, clientId: 1, employeeId: 3 })));
  });
});
