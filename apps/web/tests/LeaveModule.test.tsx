import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import LeaveModule from "../src/components/LeaveModule.js";
import type {
  LeaveCalendarResult, LeaveRequestItem, LeaveWorkspaceOverview
} from "../src/services/leave-workspace.js";

const getLeaveWorkspaceOverview = vi.fn();
const getLeaveCalendar = vi.fn();
const getLeaveApprovals = vi.fn();
const getLeaveAvailability = vi.fn();
const getSchedulingConflicts = vi.fn();
const listLeaveTypes = vi.fn();
const listEmployees = vi.fn();
const downloadLeavesCsv = vi.fn();
const decideLeaveRequest = vi.fn();
const submitLeaveRequest = vi.fn();
const withdrawLeaveRequest = vi.fn();
const cancelLeaveRequest = vi.fn();

vi.mock("../src/services/leave-workspace.js", () => ({
  getLeaveWorkspaceOverview: (...args: unknown[]) => getLeaveWorkspaceOverview(...args),
  getLeaveCalendar: (...args: unknown[]) => getLeaveCalendar(...args),
  getLeaveApprovals: (...args: unknown[]) => getLeaveApprovals(...args),
  getLeaveAvailability: (...args: unknown[]) => getLeaveAvailability(...args),
  getSchedulingConflicts: (...args: unknown[]) => getSchedulingConflicts(...args),
  listLeaveTypes: (...args: unknown[]) => listLeaveTypes(...args),
  downloadLeavesCsv: (...args: unknown[]) => downloadLeavesCsv(...args),
  decideLeaveRequest: (...args: unknown[]) => decideLeaveRequest(...args),
  submitLeaveRequest: (...args: unknown[]) => submitLeaveRequest(...args),
  withdrawLeaveRequest: (...args: unknown[]) => withdrawLeaveRequest(...args),
  cancelLeaveRequest: (...args: unknown[]) => cancelLeaveRequest(...args)
}));

vi.mock("../src/services/employees.js", () => ({ listEmployees: (...args: unknown[]) => listEmployees(...args) }));

const request: LeaveRequestItem = {
  id: 12,
  employeeId: 8,
  employeeCode: "EMP-008",
  employeeName: "Leave Auditor",
  department: "Audit",
  jobTitle: "Auditor",
  leaveType: "annual",
  startDate: "2027-01-10",
  endDate: "2027-01-12",
  durationDays: 3,
  reason: "Family event",
  status: "pending",
  decisionByUserId: null,
  decisionNote: null,
  decidedAt: null,
  withdrawnAt: null,
  createdAt: "2026-11-26T10:00:00.000Z"
};

const overview: LeaveWorkspaceOverview = {
  kpis: {
    totalRequests: 4,
    pendingRequests: 1,
    approvedRequests: 2,
    rejectedRequests: 1,
    withdrawnRequests: 0,
    employeesOnLeaveToday: 1,
    upcomingApproved: 1
  },
  definitions: [{ label: "Total Requests", description: "Leave records matching the active filters." }],
  items: [request],
  total: 1,
  page: 1,
  pageSize: 10,
  capabilities: {
    canSubmit: true,
    canDecide: true,
    canCancelApproved: true,
    canManageAvailability: true,
    balances: false,
    halfDay: false,
    workingDayPolicy: false,
    supportingDocuments: false
  },
  generatedAt: "2026-11-26T12:00:00.000Z"
};

const calendar: LeaveCalendarResult = {
  from: "2027-01-01",
  to: "2027-01-31",
  groupBy: "month",
  buckets: [{ key: "2027-01", label: "January 2027", from: "2027-01-01", to: "2027-01-31", count: 1, items: [request] }],
  items: [request],
  total: 1,
  generatedAt: "2026-11-26T12:00:00.000Z"
};

function renderModule(overrides: Partial<Parameters<typeof LeaveModule>[0]> = {}) {
  const onNotification = vi.fn();
  const props = {
    hasPermission: () => true,
    search: "",
    onSearchChange: vi.fn(),
    onNotification,
    ...overrides
  };
  return { onNotification, ...render(<LeaveModule {...props} />) };
}

describe("LeaveModule", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getLeaveWorkspaceOverview.mockResolvedValue(overview);
    getLeaveCalendar.mockResolvedValue(calendar);
    getLeaveApprovals.mockResolvedValue({ items: [request], total: 1 });
    getLeaveAvailability.mockResolvedValue({ manual: [], leaveBlocks: [], generatedAt: "2026-11-26T12:00:00.000Z" });
    getSchedulingConflicts.mockResolvedValue({
      employeeId: 8,
      startDate: "2027-01-10",
      endDate: "2027-01-12",
      hasApprovedLeaveConflict: false,
      hasPendingLeave: true,
      hasAvailabilityConflict: false,
      hasVisitConflict: false,
      approvedLeaves: [],
      pendingLeaves: [request],
      availability: [],
      visits: [],
      generatedAt: "2026-11-26T12:00:00.000Z"
    });
    listLeaveTypes.mockResolvedValue(["annual", "sick"]);
    listEmployees.mockResolvedValue([{ id: 8, fullName: "Leave Auditor" }]);
    downloadLeavesCsv.mockResolvedValue(undefined);
    decideLeaveRequest.mockResolvedValue({ ...request, status: "approved" });
    submitLeaveRequest.mockResolvedValue(request);
    withdrawLeaveRequest.mockResolvedValue({ ...request, status: "withdrawn" });
    cancelLeaveRequest.mockResolvedValue({ ...request, status: "withdrawn" });
  });

  it("renders database-driven KPIs and request records", async () => {
    renderModule();
    expect(await screen.findByText("Leave Auditor")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("Total Requests", { selector: ".lm-kpi span:last-child" })).toBeInTheDocument();
    expect(screen.getByText("Leave records matching the active filters.")).toBeInTheDocument();
  });

  it("exports the filtered directory", async () => {
    renderModule();
    await screen.findByText("Leave Auditor");
    fireEvent.click(screen.getByRole("button", { name: /Request Directory/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Export CSV/ }));
    await waitFor(() => expect(downloadLeavesCsv).toHaveBeenCalledWith(expect.objectContaining({ page: 1 })));
  });

  it("approves a pending request with a decision note", async () => {
    const { onNotification } = renderModule();
    await screen.findByText("Leave Auditor");
    fireEvent.click(screen.getByRole("button", { name: /Approvals/ }));
    const note = await screen.findByLabelText("Decision note for request 12");
    fireEvent.change(note, { target: { value: "Approved" } });
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    await waitFor(() => expect(decideLeaveRequest).toHaveBeenCalledWith(12, "approved", "Approved"));
    expect(onNotification).toHaveBeenCalledWith(expect.stringContaining("approved"));
  });

  it("renders the leave calendar by group", async () => {
    renderModule();
    await screen.findByText("Leave Auditor");
    fireEvent.click(screen.getByRole("button", { name: /Calendar/ }));
    expect(await screen.findByText("January 2027")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "day" }));
    await waitFor(() => expect(getLeaveCalendar).toHaveBeenCalledWith(expect.objectContaining({ groupBy: "day" })));
  });
});
