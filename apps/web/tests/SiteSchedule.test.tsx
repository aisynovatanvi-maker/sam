import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import SiteSchedule from "../src/components/SiteSchedule.js";
import type { Employee } from "../src/services/employees.js";
import type { LeaveConflictResult } from "../src/services/leave-workspace.js";
import type { Client, Site } from "../src/services/registry.js";
import type { ScheduleVisitDetails, ScheduleWorkspace } from "../src/services/schedule-workspace.js";
import type { Visit } from "../src/services/scheduling.js";

const today = new Date().toISOString().slice(0, 10);

const client: Client = {
  id: 1,
  clientCode: "CLIENT-1",
  name: "Acme Client",
  email: null,
  phone: null,
  address: null,
  isActive: true
};

const site: Site = {
  id: 2,
  siteCode: "SITE-2",
  name: "North Site",
  clientId: 1,
  clientName: "Acme Client",
  clientCode: "CLIENT-1",
  address: null,
  city: null,
  state: null,
  postalCode: null,
  country: null,
  timeZone: null,
  contactName: null,
  contactEmail: null,
  contactPhone: null,
  notes: null,
  latitude: null,
  longitude: null,
  geofenceRadiusMeters: 0,
  isActive: true,
  createdAt: `${today}T00:00:00.000Z`,
  updatedAt: `${today}T00:00:00.000Z`
};

const employee: Employee = {
  id: 3,
  employeeCode: "EMP-3",
  fullName: "Auditor One",
  firstName: "Auditor",
  lastName: "One",
  workEmail: "auditor@example.com",
  phone: null,
  address: null,
  department: null,
  jobTitle: null,
  designation: null,
  joiningDate: null,
  auditorEligible: true,
  employmentStatus: "active",
  effectiveStatus: "active",
  accountStatus: "active",
  roleKeys: ["auditor"],
  userId: 3
};

function makeVisit(): Visit {
  return {
    id: 101,
    siteId: 2,
    siteName: "North Site",
    siteCode: "SITE-2",
    clientId: 1,
    clientName: "Acme Client",
    employeeId: 3,
    employeeName: "Auditor One",
    employeeCode: "EMP-3",
    assignmentId: 7,
    plannedStart: `${today}T09:00:00.000Z`,
    plannedEnd: `${today}T11:00:00.000Z`,
    status: "scheduled",
    purpose: "Safety audit",
    notes: "Bring the gate register and incident log.",
    createdAt: `${today}T00:00:00.000Z`,
    updatedAt: `${today}T00:00:00.000Z`
  };
}

function makeWorkspace(): ScheduleWorkspace {
  const items = [makeVisit()];
  return {
    query: { q: "", status: "all", sortBy: "plannedStart", sortDir: "asc", page: 1, pageSize: 20 },
    kpis: { totalAssignments: 2, upcomingVisits: 1, completedVisits: 0, pendingVisits: 1, inProgressVisits: 0, cancelledVisits: 0 },
    reconciliation: {
      totalVisits: 1,
      statusBreakdown: { scheduled: 1, in_progress: 0, completed: 0, cancelled: 0, no_show: 0 },
      assignmentsWithVisits: 1,
      assignmentsWithoutVisits: 1,
      visitsWithoutAssignment: 0,
      statusTotalMatchesVisitTotal: true,
      note: "Assignment and visit totals are separate entities."
    },
    definitions: [
      { label: "Total Assignments", description: "Active auditor-to-site assignment records." },
      { label: "Upcoming Visits", description: "Scheduled or in-progress visits starting at or after now." }
    ],
    allItems: items,
    items,
    assignments: [{ id: 7, employeeId: 3, siteId: 2, status: "active" }],
    sites: [{ id: 2, name: "North Site", siteCode: "SITE-2", clientId: 1, clientName: "Acme Client", timeZone: null }],
    total: 1,
    page: 1,
    pageSize: 20,
    pageCount: 1,
    capabilities: { canManageVisits: true, canReadVisits: true, canReadAssignments: true },
    calendar: { timeZone: "UTC", statusTransitions: { scheduled: ["in_progress", "cancelled"], in_progress: [], completed: [], cancelled: [], no_show: [] } },
    generatedAt: `${today}T00:00:00.000Z`
  };
}

function makeDetails(): ScheduleVisitDetails {
  return {
    visit: makeVisit(),
    attendance: { checkInAt: null, checkInLatitude: null, checkInLongitude: null, checkOutAt: null, checkOutLatitude: null, checkOutLongitude: null },
    inspection: null,
    allowedTransitions: ["in_progress", "cancelled"]
  };
}

function makeConflict(): LeaveConflictResult {
  return {
    employeeId: 3,
    startDate: today,
    endDate: today,
    hasApprovedLeaveConflict: false,
    hasPendingLeave: false,
    hasAvailabilityConflict: false,
    hasVisitConflict: false,
    approvedLeaves: [],
    pendingLeaves: [],
    availability: [],
    visits: [],
    generatedAt: `${today}T00:00:00.000Z`
  };
}

const state = vi.hoisted(() => ({
  workspace: null as ScheduleWorkspace | null,
  details: null as ScheduleVisitDetails | null,
  conflict: null as LeaveConflictResult | null
}));

vi.mock("../src/services/schedule-workspace.js", () => ({
  getScheduleWorkspace: vi.fn(async () => state.workspace as ScheduleWorkspace),
  getScheduleVisitDetails: vi.fn(async () => state.details as ScheduleVisitDetails),
  exportScheduleCsv: vi.fn(async () => "Visit ID,Site\n101,North Site")
}));

vi.mock("../src/services/scheduling.js", () => ({
  cancelVisit: vi.fn(async () => makeVisit()),
  createAssignment: vi.fn(async () => ({ id: 7, employeeId: 3, siteId: 2, status: "active" })),
  createVisit: vi.fn(async () => makeVisit()),
  updateVisit: vi.fn(async () => makeVisit())
}));

vi.mock("../src/services/leave-workspace.js", () => ({
  getSchedulingConflicts: vi.fn(async () => state.conflict as LeaveConflictResult)
}));

import { exportScheduleCsv, getScheduleVisitDetails, getScheduleWorkspace } from "../src/services/schedule-workspace.js";
import { getSchedulingConflicts } from "../src/services/leave-workspace.js";
import { cancelVisit, createAssignment, createVisit, updateVisit } from "../src/services/scheduling.js";

function renderSchedule(options: { initialSiteId?: number; initialSearch?: string; canManage?: boolean; canRead?: boolean } = {}): void {
  render(
    <SiteSchedule
      hasPermission={(permission) => {
        if (options.canRead === false && ["site_visits.read", "site_visits.read_self", "site_assignments.read", "site_assignments.read_self"].includes(permission)) return false;
        return permission !== "site_assignments.manage" || options.canManage !== false;
      }}
      clients={[client]}
      sites={[site]}
      employees={[employee]}
      initialSiteId={options.initialSiteId}
      initialSearch={options.initialSearch}
    />
  );
}

async function waitForWorkspace(): Promise<void> {
  await waitFor(() => expect(screen.getByRole("heading", { name: "Site Visits Register" })).toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole("row", { name: /#101/ })).toBeInTheDocument());
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  state.workspace = makeWorkspace();
  state.details = makeDetails();
  state.conflict = makeConflict();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:test") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("SiteSchedule", () => {
  it("renders database-backed KPIs, reconciliation, table columns and instructions", async () => {
    renderSchedule({ initialSiteId: 2 });
    await waitForWorkspace();

    expect(screen.getByRole("heading", { name: "Visit Calendar" })).toBeInTheDocument();
    expect(screen.getByText("Total Assignments").closest("button")).toHaveTextContent("2");
    expect(screen.getByText("Pending Visits").closest("button")).toHaveTextContent("1");
    expect(screen.getByText("Cancelled Visits").closest("button")).toHaveTextContent("0");
    expect(screen.getByText("How these numbers are calculated")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Visit ID" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Planned Start (UTC)" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Purpose" })).toBeInTheDocument();
    expect(screen.getByText("Safety audit")).toBeInTheDocument();

    const calls = vi.mocked(getScheduleWorkspace).mock.calls;
    expect(calls[calls.length - 1]?.[0]?.siteId).toBe(2);
  });

  it("applies search navigation and clears the site filter without page storage", async () => {
    renderSchedule({ initialSiteId: 2, initialSearch: "101" });
    await waitForWorkspace();

    expect(screen.getByLabelText("Search")).toHaveValue("101");
    expect(screen.getByText(/2 active filters/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Site: North Site/ }));

    await waitFor(() => {
      const calls = vi.mocked(getScheduleWorkspace).mock.calls;
      expect(calls[calls.length - 1]?.[0]?.siteId).toBeUndefined();
    });
    expect(screen.getByText(/1 active filter/)).toBeInTheDocument();
  });

  it("supports day, week and month calendar navigation and visit details", async () => {
    renderSchedule();
    await waitForWorkspace();

    fireEvent.click(screen.getByRole("button", { name: "Day" }));
    fireEvent.click(screen.getByRole("button", { name: "Week" }));
    fireEvent.click(screen.getByRole("button", { name: "Month" }));
    fireEvent.click(screen.getByRole("button", { name: "Next period" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous period" }));
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    fireEvent.click(screen.getByRole("button", { name: /#101/ }));

    const dialog = await screen.findByRole("dialog", { name: "Visit details" });
    expect(await within(dialog).findByText(/Acme Client/)).toBeInTheDocument();
    expect(within(dialog).getByText("Bring the gate register and incident log.")).toBeInTheDocument();
    expect(within(dialog).getByText(/No linked inspection/)).toBeInTheDocument();
    expect(vi.mocked(getScheduleVisitDetails)).toHaveBeenCalledWith(101);
  });

  it("creates a visit with all fields and conflict checks", async () => {
    renderSchedule();
    await waitForWorkspace();

    fireEvent.click(screen.getByRole("button", { name: "Schedule Visit" }));
    const dialog = screen.getByRole("dialog", { name: "Schedule visit" });
    fireEvent.change(within(dialog).getByLabelText("Client"), { target: { value: "1" } });
    fireEvent.change(within(dialog).getByLabelText("Site"), { target: { value: "2" } });
    fireEvent.change(within(dialog).getByLabelText("Auditor"), { target: { value: "3" } });
    fireEvent.change(within(dialog).getByLabelText("Purpose"), { target: { value: "Fire audit" } });
    fireEvent.change(within(dialog).getByLabelText("Planned start (UTC)"), { target: { value: `${today}T09:00` } });
    fireEvent.change(within(dialog).getByLabelText("Planned end (UTC)"), { target: { value: `${today}T11:00` } });
    fireEvent.change(within(dialog).getByLabelText("Notes / instructions"), { target: { value: "Check extinguishers." } });

    await waitFor(() => {
      expect(getSchedulingConflicts).toHaveBeenCalledWith({
        employeeId: 3,
        startDate: today,
        endDate: today,
        startTime: `${today}T09:00:00.000Z`,
        endTime: `${today}T11:00:00.000Z`
      });
    });

    fireEvent.click(within(dialog).getByRole("button", { name: "Schedule Visit" }));
    await waitFor(() => {
      expect(createVisit).toHaveBeenCalledWith({
        clientId: 1,
        siteId: 2,
        employeeId: 3,
        plannedStart: `${today}T09:00:00.000Z`,
        plannedEnd: `${today}T11:00:00.000Z`,
        purpose: "Fire audit",
        notes: "Check extinguishers."
      });
    });
    expect(createAssignment).toHaveBeenCalled();
  });

  it("loads existing values into the edit form and submits them unchanged when not edited", async () => {
    renderSchedule();
    await waitForWorkspace();

    const row = screen.getByRole("row", { name: /#101/ });
    fireEvent.click(within(row).getByRole("button", { name: "Edit" }));
    const dialog = screen.getByRole("dialog", { name: "Edit visit" });

    expect(within(dialog).getByLabelText("Status")).toHaveValue("scheduled");
    expect(within(dialog).getByLabelText("Purpose")).toHaveValue("Safety audit");
    expect(within(dialog).getByLabelText("Notes / instructions")).toHaveValue("Bring the gate register and incident log.");

    fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }));
    await waitFor(() => {
      expect(updateVisit).toHaveBeenCalledWith(101, {
        plannedStart: `${today}T09:00:00.000Z`,
        plannedEnd: `${today}T11:00:00.000Z`,
        status: "scheduled",
        purpose: "Safety audit",
        notes: "Bring the gate register and incident log."
      });
    });
  });

  it("exports the current filter and allows cancelling a scheduled visit", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderSchedule({ initialSiteId: 2 });
    await waitForWorkspace();

    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() => {
      expect(exportScheduleCsv).toHaveBeenCalledWith(expect.objectContaining({ siteId: 2 }));
    });
    expect(click).toHaveBeenCalled();

    const row = screen.getByRole("row", { name: /#101/ });
    fireEvent.click(within(row).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(cancelVisit).toHaveBeenCalledWith(101));
    expect(await screen.findByText("Visit cancelled.")).toBeInTheDocument();
  });

  it("hides the workspace from users without schedule permissions", () => {
    renderSchedule({ canRead: false });
    expect(screen.getByRole("heading", { name: "Schedule Management" })).toBeInTheDocument();
    expect(screen.getByText("You do not have permission to view the site schedule.")).toBeInTheDocument();
    expect(getScheduleWorkspace).not.toHaveBeenCalled();
  });
});
