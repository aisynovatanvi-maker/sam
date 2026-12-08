import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import App from "../src/App.js";
import { AuthProvider } from "../src/auth/AuthContext.js";
import type { DashboardOverview } from "../src/services/dashboard.js";
import type { ClientOverview } from "../src/services/client-workspace.js";
import type { WorkforceOverview } from "../src/services/employees.js";
import type { InspectionWorkspaceKpis, InspectionWorkspaceRow } from "../src/services/inspections.js";

const authState = vi.hoisted(() => ({
  user: null as null | { id: number; email: string; roles: string[]; permissions: string[] },
}));

const getDashboardOverview = vi.fn();
const getClientWorkspaceOverview = vi.fn();
const createWorkspaceClient = vi.fn();
const listClients = vi.fn();
const listSiteDirectory = vi.fn();
const listEmployees = vi.fn();
const getWorkforceOverview = vi.fn();
const getInspectionWorkspace = vi.fn();
const listInspections = vi.fn();
const getInspection = vi.fn();
const getInspectionItems = vi.fn();
const listEvidenceRegister = vi.fn();
const getInspectionWorkspaceDetail = vi.fn();

vi.mock("../src/services/api.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/api.js")>();
  return { ...actual, getCurrentUser: vi.fn(async () => authState.user) };
});

vi.mock("../src/services/messages.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/messages.js")>();
  return { ...actual, getUnreadCount: vi.fn(async () => 0) };
});

vi.mock("../src/services/notifications.js", () => ({
  fetchNotifications: vi.fn(async () => ({ items: [], total: 0, unreadCount: 0 })),
  listNotifications: vi.fn(async () => []),
  getUnreadNotificationCount: vi.fn(async () => 0),
  markNotificationRead: vi.fn(async () => 0),
  markAllNotificationsRead: vi.fn(async () => 0)
}));

vi.mock("../src/services/dashboard.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/dashboard.js")>();
  return { ...actual, getDashboardOverview: (...args: unknown[]) => getDashboardOverview(...args) };
});

vi.mock("../src/services/client-workspace.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/client-workspace.js")>();
  return {
    ...actual,
    getClientWorkspaceOverview: (...args: unknown[]) => getClientWorkspaceOverview(...args),
    createWorkspaceClient: (...args: unknown[]) => createWorkspaceClient(...args),
    getClientProfile: vi.fn(async () => null),
    downloadClientsCsv: vi.fn(async () => ""),
    updateWorkspaceClient: vi.fn(async () => undefined),
    createWorkspaceSite: vi.fn(async () => undefined),
    updateWorkspaceSite: vi.fn(async () => undefined),
    setWorkspaceClientStatus: vi.fn(async () => undefined),
    setWorkspaceSiteStatus: vi.fn(async () => undefined),
    listAvailableWorkspaceSites: vi.fn(async () => []),
    attachWorkspaceSite: vi.fn(async () => undefined)
  };
});

vi.mock("../src/services/registry.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/registry.js")>();
  return {
    ...actual,
    listClients: (...args: unknown[]) => listClients(...args),
    listSiteDirectory: (...args: unknown[]) => listSiteDirectory(...args),
    listSiteClients: vi.fn(async () => []),
    listSites: vi.fn(async () => []),
    createSite: vi.fn(async () => undefined),
    getSite: vi.fn(async () => null),
    updateSite: vi.fn(async () => undefined),
    updateSiteStatus: vi.fn(async () => undefined)
  };
});

vi.mock("../src/services/employees.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/employees.js")>();
  return {
    ...actual,
    listEmployees: (...args: unknown[]) => listEmployees(...args),
    getWorkforceOverview: (...args: unknown[]) => getWorkforceOverview(...args),
    getEmployeeProfile: vi.fn(async () => null),
    createEmployee: vi.fn(async () => undefined),
    updateEmployeeRecord: vi.fn(async () => undefined),
    updateEmployeeStatus: vi.fn(async () => undefined),
    createEmployeeAssignment: vi.fn(async () => undefined),
    updateEmployeeAssignment: vi.fn(async () => undefined),
    downloadEmployeesCsv: vi.fn(async () => "")
  };
});

vi.mock("../src/services/scheduling.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/scheduling.js")>();
  return {
    ...actual,
    listVisits: vi.fn(async () => []),
    listAssignments: vi.fn(async () => []),
    createVisit: vi.fn(async () => undefined),
    createAssignment: vi.fn(async () => undefined),
    cancelVisit: vi.fn(async () => undefined),
    updateVisit: vi.fn(async () => undefined)
  };
});

vi.mock("../src/services/inspections.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/inspections.js")>();
  return {
    ...actual,
    getInspectionWorkspace: (...args: unknown[]) => getInspectionWorkspace(...args),
    listInspections: (...args: unknown[]) => listInspections(...args),
    getInspection: (...args: unknown[]) => getInspection(...args),
    getInspectionItems: (...args: unknown[]) => getInspectionItems(...args),
    listEvidenceRegister: (...args: unknown[]) => listEvidenceRegister(...args),
    getInspectionWorkspaceDetail: (...args: unknown[]) => getInspectionWorkspaceDetail(...args),
    startInspection: vi.fn(async () => ({ inspection: { id: 151 }, visit: {}, reused: false, requiresConfirmation: false })),
    submitInspection: vi.fn(async () => ({ id: 151 })),
    amendInspection: vi.fn(async () => ({ id: 151 })),
    uploadInspectionEvidence: vi.fn(async () => ({})),
    downloadInspectionDocx: vi.fn(async () => ({ blob: new Blob(), filename: "inspection.docx" })),
    createInspectionItem: vi.fn(async () => ({ id: 1 })),
    updateInspectionItem: vi.fn(async () => ({})),
    listAcknowledgements: vi.fn(async () => []),
    createAcknowledgement: vi.fn(async () => ({}))
  };
});

vi.mock("../src/services/account.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/account.js")>();
  return { ...actual, provisionAccount: vi.fn(async () => undefined) };
});

const generatedAt = "2026-11-27T04:45:32.000Z";

const dashboardOverview: DashboardOverview = {
  kpis: { totalClients: 0, totalSites: 0, totalEmployees: 0, totalSiteVisits: 0, totalInspectionReports: 0, pendingRecoveryRequests: 0 },
  operational: { upcomingVisits: 0, ongoingInspections: 0, completedInspections: 0, pendingReports: 0, openFindings: 0, overdueCorrectiveActions: 0 },
  recentActivity: [],
  activity: { type: "all", total: 0, limit: 12, offset: 0, hasMore: false, items: [] },
  analytics: {
    period: { from: "2025-11-27", to: "2026-11-27" },
    monthlyInspectionCompletions: [],
    inspectionStatus: [],
    reportGeneration: [],
    findingResolution: [],
    clientDistribution: [],
    auditorWorkload: [],
    resolutionRate: 0
  },
  recovery: null,
  workspaceCounts: { clients: 0, sites: 0, employees: 0, visits: 0, inspections: 0, findings: 0, reports: 0 },
  systemHealth: { database: "ok", checkedAt: generatedAt },
  definitions: {},
  generatedAt
};

const clientOverview: ClientOverview = {
  kpis: { totalClients: 0, activeClients: 0, inactiveClients: 0, totalSites: 0 },
  definitions: [],
  items: [],
  total: 0,
  page: 1,
  pageSize: 10,
  generatedAt
};

const workforceOverview: WorkforceOverview = {
  kpis: { totalEmployees: 0, activeEmployees: 0, inactiveEmployees: 0, auditors: 0 },
  filters: { departments: [], designations: [], roles: [] },
  definitions: [],
  items: [],
  total: 0,
  page: 1,
  pageSize: 10,
  generatedAt
};

const quickActionPermissions = [
  "clients.manage",
  "clients.read",
  "sites.manage",
  "employees.manage",
  "site_visits.manage",
  "site_visits.read"
];

function renderAdmin(permissions: string[] = quickActionPermissions): ReturnType<typeof render> {
  authState.user = { id: 1, email: "admin@example.com", roles: ["sam_administrator"], permissions };
  return render(
    <AuthProvider>
      <App />
    </AuthProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.alert = vi.fn();
  getDashboardOverview.mockResolvedValue(dashboardOverview);
  getClientWorkspaceOverview.mockResolvedValue(clientOverview);
  createWorkspaceClient.mockResolvedValue(undefined);
  listClients.mockResolvedValue([]);
  listSiteDirectory.mockResolvedValue({ items: [], total: 0 });
  listEmployees.mockResolvedValue([]);
  getWorkforceOverview.mockResolvedValue(workforceOverview);
});

afterEach(() => {
  authState.user = null;
});

describe("App shell", () => {
  it("renders SAM branding", async () => {
    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Site Audit Management");
  });

  it("shows the sign-in screen when unauthenticated", async () => {
    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );
    expect(await screen.findByRole("heading", { name: /Welcome Back/i })).toBeInTheDocument();
  });

  it("shows the forgot password control", async () => {
    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );
    expect(await screen.findByRole("button", { name: /Forgot password/i })).toBeInTheDocument();
  });

  it("keeps hook order stable when authentication resolves to a user", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    authState.user = { id: 1, email: "admin@example.com", roles: ["sam_administrator"], permissions: [] };
    try {
      render(
        <AuthProvider>
          <App />
        </AuthProvider>
      );
      expect(await screen.findByRole("button", { name: /Dashboard/i })).toBeInTheDocument();
      await waitFor(() => {
        const errors = consoleError.mock.calls.flat().join(" ");
        expect(errors).not.toContain("Rendered more hooks");
        expect(errors).not.toContain("change in the order of Hooks");
      });
    } finally {
      consoleError.mockRestore();
    }
  });
});

describe("Admin dashboard quick action navigation", () => {
  const quickActionCases = [
    ["Add Client", "Add Client"],
    ["Add Site", "Add Site"],
    ["Add Employee", "Add Auditor"],
    ["Schedule Visit", "Schedule visit"]
  ] as const;

  it.each(quickActionCases)("opens %s from the dashboard and returns to the dashboard on Cancel", async (actionLabel, dialogLabel) => {
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: actionLabel }));

    const dialog = await screen.findByRole("dialog", { name: dialogLabel });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByRole("button", { name: "Add Client" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Client Management" })).not.toBeInTheDocument();
  });

  it("opens Add Client from Clients and returns to Clients on Cancel", async () => {
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: "Clients" }));
    expect((await screen.findAllByRole("heading", { name: "Client Management" })).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Add Client" }));
    const dialog = await screen.findByRole("dialog", { name: "Add Client" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getAllByRole("heading", { name: "Client Management" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Schedule Visit" })).not.toBeInTheDocument();
  });

  it("keeps the existing success behaviour when saving a client from a dashboard quick action", async () => {
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: "Add Client" }));
    const dialog = await screen.findByRole("dialog", { name: "Add Client" });

    fireEvent.change(within(dialog).getByLabelText("Client ID"), { target: { value: "CL-NEW" } });
    fireEvent.change(within(dialog).getByLabelText("Client Name"), { target: { value: "New Client" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Client" }));

    await waitFor(() => expect(createWorkspaceClient).toHaveBeenCalledTimes(1));
    expect((await screen.findAllByRole("heading", { name: "Client Management" })).length).toBeGreaterThan(0);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("Admin dashboard filtered navigation", () => {
  it("opens reports filtered to pending reports from the dashboard", async () => {
    renderAdmin([...quickActionPermissions, "reports.read"]);
    fireEvent.click(await screen.findByRole("button", { name: /Pending Reports/ }));
    expect(await screen.findByRole("button", { name: "Pending" })).toHaveAttribute("aria-pressed", "true");
  });

  it("opens the schedule filtered to scheduled visits from the dashboard", async () => {
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: /Upcoming Visits/ }));
    expect(await screen.findByLabelText("Status")).toHaveValue("scheduled");
  });
});

describe("Inspections workspace", () => {
  const inspectionPermissions = [...quickActionPermissions, "inspections.read", "inspections.manage", "reports.read", "reports.create"];
  const kpis: InspectionWorkspaceKpis = {
    totalInspections: 1,
    scheduledInspections: 0,
    draftInspections: 1,
    inProgressInspections: 0,
    submittedInspections: 0,
    amendedInspections: 0,
    completedInspections: 0,
    totalReports: 0,
    draftReports: 0,
    generatedReports: 0,
    reportsGenerated: 0,
    approvedReports: 0,
    issuedReports: 0,
    reportsIssued: 0,
    totalFindings: 2,
    openFindings: 1,
    inProgressFindings: 0,
    resolvedFindings: 1,
    verifiedFindings: 0,
    closedFindings: 0,
    totalCorrectiveActions: 1,
    openCorrectiveActions: 1,
    completedCorrectiveActions: 0,
    verifiedCorrectiveActions: 0
  };
  const row: InspectionWorkspaceRow = {
    id: 151,
    visitId: 9,
    siteId: 5,
    employeeId: 7,
    status: "draft",
    inspectionDate: generatedAt,
    summary: null,
    notes: null,
    submittedAt: null,
    submittedByUserId: null,
    reinspectionOfInspectionId: null,
    clientId: 3,
    clientName: "Acme Ltd",
    clientCode: "ACL",
    siteName: "North Site",
    siteCode: "NS-1",
    auditorName: "Ada Auditor",
    visitStatus: null,
    inspectionDateIst: "27 Nov 2026 10:15 IST",
    updatedAtIst: "27 Nov 2026 10:20 IST",
    submittedAtIst: null,
    itemCount: 0,
    completedItemCount: 0,
    pendingItemCount: 0,
    progressPercent: 0,
    findingsCount: 2,
    openFindingsCount: 1,
    evidenceCount: 0,
    reportId: null,
    reportNumber: null,
    reportStatus: null,
    reportStatusLabel: "No report",
    displayStatus: "Draft"
  };

  beforeEach(() => {
    getInspectionWorkspace.mockResolvedValue({ items: [row], total: 1, page: 1, pageSize: 20, kpis });
    listInspections.mockResolvedValue([]);
    getInspection.mockResolvedValue(row);
    getInspectionItems.mockResolvedValue([]);
    listEvidenceRegister.mockResolvedValue([]);
    getInspectionWorkspaceDetail.mockResolvedValue({ inspection: row, items: [], findings: [], evidence: [], actions: [], reports: [], activity: [] });
  });

  it("renders the full-width start form, grouped KPIs and management register", async () => {
    const { container } = renderAdmin(inspectionPermissions);
    const [inspectionsButton] = await screen.findAllByRole("button", { name: "Inspection Management" });
    if (!inspectionsButton) throw new Error("Inspections navigation button not found");
    fireEvent.click(inspectionsButton);

    expect((await screen.findAllByRole("heading", { level: 1, name: "Inspection Management" })).length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "Inspection Metrics" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Report Metrics" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Findings and Corrective Actions" })).toBeInTheDocument();

    const form = container.querySelector("form.sam-inspection-start-form");
    expect(form).not.toBeNull();
    expect(form?.querySelector(".sam-inspection-form-helper")).not.toBeNull();
    expect(form?.querySelector(".sam-inspection-form-actions")).not.toBeNull();
    expect(screen.getByText("Client", { selector: "label" })).toBeInTheDocument();
    expect(screen.getByText("Inspection Date & Time", { selector: "label" })).toBeInTheDocument();
    expect(screen.getByText("Related Scheduled Visit", { selector: "label" })).toBeInTheDocument();

    expect(screen.getByText("Inspection status")).toBeInTheDocument();
    expect(screen.getByText("Report status")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Inspection Status" })).toBeInTheDocument();
    expect(screen.getByText("Draft", { selector: ".sam-status-badge" })).toBeInTheDocument();
  });

  it("opens a dedicated inspection detail page and returns to the register", async () => {
    renderAdmin(inspectionPermissions);
    const [inspectionsButton] = await screen.findAllByRole("button", { name: "Inspection Management" });
    if (!inspectionsButton) throw new Error("Inspections navigation button not found");
    fireEvent.click(inspectionsButton);

    const table = await screen.findByRole("table");
    fireEvent.click(within(table).getByRole("button", { name: "Open" }));

    expect(await screen.findByRole("heading", { name: "Inspection #151 Detail" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Inspection Register" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Back to Inspection Register" }));
    expect(await screen.findByRole("heading", { name: "Inspection Register" })).toBeInTheDocument();
  });
});
