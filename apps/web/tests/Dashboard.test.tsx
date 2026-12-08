import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import Dashboard, { type QuickActionKey, type RecoveryAction } from "../src/components/Dashboard.js";
import type { DashboardOverview } from "../src/services/dashboard.js";

vi.mock("../src/services/notifications.js", () => ({
  fetchNotifications: vi.fn(async () => ({ items: [], total: 0, unreadCount: 0 })),
  listNotifications: vi.fn(async () => []),
  getUnreadNotificationCount: vi.fn(async () => 0),
  markNotificationRead: vi.fn(async () => 0),
  markAllNotificationsRead: vi.fn(async () => 0)
}));

const overview: DashboardOverview = {
  kpis: { totalClients: 3, totalSites: 5, totalEmployees: 2, totalSiteVisits: 8, totalInspectionReports: 7, pendingRecoveryRequests: 1 },
  operational: { upcomingVisits: 2, ongoingInspections: 1, completedInspections: 4, pendingReports: 10, openFindings: 3, overdueCorrectiveActions: 1 },
  recentActivity: [],
  activity: {
    type: "all",
    total: 1,
    limit: 12,
    offset: 0,
    hasMore: false,
    items: [
      { id: "inspection-1", type: "inspection", title: "Inspection: North Site", detail: "submitted", entityName: "North Site", status: "submitted", entityId: 1, occurredAt: "2026-11-24T10:49:49Z" }
    ]
  },
  analytics: {
    period: { from: "2025-12-01", to: "2026-11-26" },
    monthlyInspectionCompletions: [{ month: "2026-11", completed: 4 }],
    inspectionStatus: [{ label: "completed", total: 4 }, { label: "in_progress", total: 1 }],
    reportGeneration: [{ month: "2026-11", reports: 7 }],
    findingResolution: [{ status: "open", total: 3 }],
    clientDistribution: [{ clientId: 1, client: "Acme", inspections: 4 }],
    auditorWorkload: [{ employeeId: 2, auditor: "Jane Doe", inspections: 4 }],
    resolutionRate: 0
  },
  recovery: {
    counts: { pending: 1, approved: 0, rejected: 1, total: 2 },
    pendingRequests: [{ id: 9, email: "user@example.com", requestStatus: "pending", outcome: null, createdAt: "2026-11-25T16:18:25Z", expiresAt: "2026-11-26T16:18:25Z" }],
    recentDecisions: [{ id: 10, email: "admin@example.com", requestStatus: "rejected", outcome: null, occurredAt: "2026-11-24T10:00:00Z" }]
  },
  workspaceCounts: { clients: 3, sites: 5, employees: 2, visits: 8, inspections: 5, findings: 3, reports: 7 },
  systemHealth: { database: "ok", checkedAt: "2026-11-26T04:45:32.000Z" },
  definitions: {
    totalClients: "All registered client organisations.",
    totalSites: "All registered site records, including inactive sites.",
    totalEmployees: "Employees whose employment status is active.",
    totalSiteVisits: "All recorded site visits.",
    totalInspectionReports: "All generated inspection report records.",
    pendingRecoveryRequests: "Recovery requests awaiting administrator action.",
    upcomingVisits: "Scheduled or in-progress visits.",
    ongoingInspections: "Draft inspections in progress.",
    completedInspections: "Inspections submitted with a timestamp.",
    pendingReports: "Reports awaiting completion or approval.",
    openFindings: "Findings open or awaiting verification.",
    overdueCorrectiveActions: "Corrective actions past target date."
  },
  generatedAt: "2026-11-26T04:45:32.000Z"
};

const allPermissions = () => true;

function renderDashboard(overrides: Partial<Parameters<typeof Dashboard>[0]> = {}) {
  const props = {
    hasPermission: allPermissions,
    loading: false,
    error: null,
    overview,
    userEmail: "admin@example.com",
    filters: { from: "2025-12-01", to: "2026-11-26" },
    activityType: "all",
    onFiltersChange: vi.fn(),
    onActivityTypeChange: vi.fn(),
    onLoadMore: vi.fn(),
    onRefresh: vi.fn(),
    onNavigate: vi.fn(),
    onQuickAction: vi.fn(),
    onRecoveryAction: vi.fn(async () => undefined) as (id: number, action: RecoveryAction) => Promise<void>,
    recoveryBusyId: null,
    recoveryMessage: null,
    ...overrides
  };
  return { props, ...render(<Dashboard {...props} />) };
}

describe("Enterprise Dashboard", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("renders KPIs, operational sections, recovery, and quick actions without analytics", () => {
    renderDashboard();
    expect(screen.getByRole("heading", { name: /Good (morning|afternoon|evening), Administrator/ })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Key performance indicators" }).querySelectorAll(".adash-kpi")).toHaveLength(6);
    expect(screen.getAllByRole("button", { name: /Upcoming Visits/ })).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Operational Overview" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Management Workspace" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Operational Activity" })).toBeInTheDocument();
    expect(screen.getByText("1 events")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Recovery Requests" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Open Recovery request/ })).not.toBeInTheDocument();
    expect(document.querySelectorAll(".adash-activity-filters button")).toHaveLength(5);
    expect(screen.queryByRole("heading", { name: "Analytics & Performance" })).not.toBeInTheDocument();
    expect(screen.queryByText("Monthly Inspection Completions")).not.toBeInTheDocument();
    expect(screen.queryByText("Report Generation Trend")).not.toBeInTheDocument();
    expect(screen.queryByText("Finding Resolution Mix")).not.toBeInTheDocument();
    expect(screen.queryByText("Inspections by Client")).not.toBeInTheDocument();
    expect(screen.queryByText("Auditor Workload")).not.toBeInTheDocument();
    expect(document.querySelector(".adash-site-visit-overview")).not.toBeNull();
    expect(screen.getByText("user@example.com")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Client" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset link" })).toBeInTheDocument();
    expect(screen.getByText(/Live data/)).toBeInTheDocument();
    expect(screen.queryByText(/UTC/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/IST/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Submitted").length).toBeGreaterThan(0);
    expect(screen.getByText("Eligible")).toBeInTheDocument();
    expect(screen.getByText("Reporting window: 2025-12-01 to 2026-11-26")).toBeInTheDocument();
  });

  it("wires filters, activity navigation, quick actions, load more, and recovery actions", () => {
    const { props } = renderDashboard({ overview: { ...overview, activity: { ...overview.activity, hasMore: true } } });

    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-01-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-02-01" } });
    fireEvent.click(screen.getByRole("button", { name: /Apply/ }));
    expect(props.onFiltersChange).toHaveBeenCalledWith({ from: "2026-01-01", to: "2026-02-01" });

    fireEvent.click(screen.getByRole("button", { name: "Inspections" }));
    expect(props.onActivityTypeChange).toHaveBeenCalledWith("inspection");

    fireEvent.click(screen.getByRole("button", { name: "Load more activity" }));
    expect(props.onLoadMore).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Open Inspection: North Site" }));
    expect(props.onNavigate).toHaveBeenCalledWith("admin-submitted-inspections", { id: 1 });

    fireEvent.click(screen.getByRole("button", { name: /Upcoming Visits/ }));
    expect(props.onNavigate).toHaveBeenCalledWith("schedule", { status: "scheduled" });
    fireEvent.click(screen.getByRole("button", { name: /Pending Reports/ }));
    expect(props.onNavigate).toHaveBeenCalledWith("reports", { status: "pending" });
    fireEvent.click(screen.getByRole("button", { name: /Pending Recovery Requests/ }));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Add Client" }));
    expect(props.onQuickAction).toHaveBeenCalledWith("add-client" satisfies QuickActionKey);

    fireEvent.click(screen.getByRole("button", { name: "Reset link" }));
    expect(props.onRecoveryAction).toHaveBeenCalledWith(9, "generate");
  });

  it("keeps large activity lists inside a scroll region with load more outside", () => {
    const manyActivityEvents = Array.from({ length: 26 }, (_, index) => ({
      id: `activity-${index + 1}`,
      type: "inspection",
      title: `Inspection: Site ${index + 1}`,
      detail: `Reference ${index + 1}`,
      entityName: `Site ${index + 1}`,
      status: index % 2 === 0 ? "submitted" : "draft",
      entityId: index + 1,
      occurredAt: "2026-11-24T10:49:49Z"
    }));
    renderDashboard({
      overview: {
        ...overview,
        activity: {
          ...overview.activity,
          total: 26,
          hasMore: true,
          items: manyActivityEvents
        }
      }
    });

    const scroller = document.querySelector(".adash-activity-scroll") as HTMLDivElement;
    expect(scroller).toBeTruthy();
    expect(scroller.querySelectorAll(".adash-activity-item")).toHaveLength(26);
    expect(document.querySelectorAll(".adash-activity-filters button")).toHaveLength(5);
    expect(scroller.contains(screen.getByRole("button", { name: "Load more activity" }))).toBe(false);
    expect(screen.getAllByText(/IST/).length).toBeGreaterThan(25);
  });

  it("resets the activity scroll position when the activity filter changes", () => {
    const { props, rerender } = renderDashboard();
    const scroller = document.querySelector(".adash-activity-scroll") as HTMLDivElement;
    expect(scroller).toBeTruthy();
    scroller.scrollTop = 140;
    expect(scroller.scrollTop).toBe(140);

    fireEvent.click(screen.getByRole("button", { name: "Inspections" }));
    expect(props.onActivityTypeChange).toHaveBeenCalledWith("inspection");
    rerender(<Dashboard {...props} activityType="inspection" />);
    expect(scroller.scrollTop).toBe(0);
  });

  it.each([
    ["Add Client", "add-client"],
    ["Add Site", "add-site"],
    ["Add Employee", "add-employee"],
    ["Schedule Visit", "schedule-visit"],
    ["Review Inspections", "review-inspections"],
    ["Review Findings", "review-findings"],
    ["Review Reports", "review-reports"]
  ] as Array<[string, QuickActionKey]>)("wires the %s quick action", (label, key) => {
    const { props } = renderDashboard();
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(props.onQuickAction).toHaveBeenCalledWith(key);
  });

  it("shows an error banner and loading skeletons", () => {
    renderDashboard({ loading: true, error: "Backend unavailable", overview: null });
    expect(screen.getByRole("alert")).toHaveTextContent("Backend unavailable");
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
  });

  it("hides unauthorised sections and shows the activity empty state", () => {
    renderDashboard({
      hasPermission: (permission) => permission === "clients.read",
      overview: {
        ...overview,
        kpis: { ...overview.kpis, totalClients: 3 },
        analytics: { ...overview.analytics, monthlyInspectionCompletions: [], reportGeneration: [], inspectionStatus: [], findingResolution: [], clientDistribution: [], auditorWorkload: [] },
        recovery: null,
        activity: { ...overview.activity, items: [] }
      }
    });
    expect(screen.getAllByText("Total Clients")).toHaveLength(1);
    expect(screen.queryByText("Total Site Visits")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Recovery Requests" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Analytics & Performance" })).not.toBeInTheDocument();
    expect(screen.getAllByText(/No activity recorded for this filter/)).toHaveLength(1);
  });
});
