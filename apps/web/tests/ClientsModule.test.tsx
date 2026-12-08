import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ClientsModule from "../src/components/ClientsModule.js";
import type { AvailableSite, ClientListItem, ClientOverview, ClientProfile } from "../src/services/client-workspace.js";

const getClientWorkspaceOverview = vi.fn();
const getClientProfile = vi.fn();
const downloadClientsCsv = vi.fn();
const createWorkspaceClient = vi.fn();
const updateWorkspaceClient = vi.fn();
const setWorkspaceClientStatus = vi.fn();
const createWorkspaceSite = vi.fn();
const updateWorkspaceSite = vi.fn();
const setWorkspaceSiteStatus = vi.fn();
const listWorkspaceSites = vi.fn();
const listAvailableWorkspaceSites = vi.fn();
const attachWorkspaceSite = vi.fn();
const listEmployees = vi.fn();
const listAssignments = vi.fn();
const createVisit = vi.fn();

vi.mock("../src/services/client-workspace.js", () => ({
  getClientWorkspaceOverview: (...args: unknown[]) => getClientWorkspaceOverview(...args),
  getClientProfile: (...args: unknown[]) => getClientProfile(...args),
  downloadClientsCsv: (...args: unknown[]) => downloadClientsCsv(...args),
  createWorkspaceClient: (...args: unknown[]) => createWorkspaceClient(...args),
  updateWorkspaceClient: (...args: unknown[]) => updateWorkspaceClient(...args),
  setWorkspaceClientStatus: (...args: unknown[]) => setWorkspaceClientStatus(...args),
  createWorkspaceSite: (...args: unknown[]) => createWorkspaceSite(...args),
  updateWorkspaceSite: (...args: unknown[]) => updateWorkspaceSite(...args),
  setWorkspaceSiteStatus: (...args: unknown[]) => setWorkspaceSiteStatus(...args),
  listWorkspaceSites: (...args: unknown[]) => listWorkspaceSites(...args),
  listAvailableWorkspaceSites: (...args: unknown[]) => listAvailableWorkspaceSites(...args),
  attachWorkspaceSite: (...args: unknown[]) => attachWorkspaceSite(...args)
}));
vi.mock("../src/services/employees.js", () => ({ listEmployees: (...args: unknown[]) => listEmployees(...args) }));
vi.mock("../src/services/scheduling.js", () => ({
  listAssignments: (...args: unknown[]) => listAssignments(...args),
  createVisit: (...args: unknown[]) => createVisit(...args)
}));

const client: ClientListItem = {
  id: 7,
  clientCode: "CL-1001",
  name: "Relationship Client",
  contactPerson: "Grace Hopper",
  industry: "Manufacturing",
  website: "https://example.com",
  email: "grace@example.com",
  phone: "9876543210",
  address: "1 Relationship Way",
  notes: "Existing client notes must survive edits.",
  siteCount: 1,
  status: "active",
  createdAt: "2026-11-26T10:00:00.000Z",
  updatedAt: "2026-11-26T10:00:00.000Z"
};

const overview: ClientOverview = {
  kpis: { totalClients: 1, activeClients: 1, inactiveClients: 0, totalSites: 1 },
  definitions: [],
  items: [client],
  total: 1,
  page: 1,
  pageSize: 10,
  generatedAt: "2026-11-26T10:00:00.000Z"
};

const profile: ClientProfile = {
  client,
  businessInformation: { clientCode: "CL-1001", name: "Relationship Client", industry: "Manufacturing", website: "https://example.com", address: "1 Relationship Way", status: "active" },
  contactInformation: { contactPerson: "Grace Hopper", email: "grace@example.com", phone: "9876543210" },
  associatedSites: [{
    siteId: 12,
    siteCode: "SITE-12",
    siteName: "North Plant",
    address: "12 Plant Road",
    city: "Pune",
    state: "MH",
    postalCode: "411001",
    country: "India",
    timeZone: "Asia/Kolkata",
    contactName: "Ada Lovelace",
    contactEmail: "ada@example.com",
    contactPhone: "1234567890",
    notes: "Existing site notes",
    isActive: true,
    assignedAuditors: "Ada Lovelace",
    visitCount: 2
  }],
  scheduledVisits: [],
  visitHistory: [{ visitId: 22, siteName: "North Plant", status: "scheduled", plannedStart: "2026-11-30T09:00:00.000Z", auditorName: "Ada Lovelace" }],
  inspectionHistory: [{ inspectionId: 31, siteName: "North Plant", status: "submitted" }],
  findings: [{ inspectionId: 31, findingId: 71, title: "Guard missing", severity: "high", status: "open", siteName: "North Plant" }],
  correctiveActions: [{ correctiveActionId: 81, findingId: 71, status: "overdue", owner: "Grace Hopper" }],
  reports: [{ reportId: 41, reportNumber: "RPT-41", status: "issued" }],
  conversations: [{ conversationId: 51, subject: "Document request", status: "open" }],
  clientUsers: [{ userId: 61, email: "portal@example.com", roles: "client" }],
  activityHistory: [{ eventId: 91, eventType: "site.updated", targetType: "site", targetId: 12, occurredAt: "2026-11-26T10:00:00Z" }],
  auditSummary: {
    totalSites: 1,
    activeSites: 1,
    totalVisits: 2,
    scheduledVisits: 1,
    completedVisits: 1,
    totalInspections: 1,
    submittedInspections: 1,
    pendingInspections: 0,
    totalFindings: 1,
    openFindings: 1,
    correctiveActions: 1,
    openCorrectiveActions: 1,
    overdueCorrectiveActions: 1,
    totalReports: 1,
    issuedReports: 1
  },
  generatedAt: "2026-11-26T10:00:00.000Z"
};

const availableSites: AvailableSite[] = [
  { id: 20, siteCode: "SITE-20", name: "East Yard", clientId: 99, clientName: "Other Client", location: "Chennai, India", isActive: true },
  { id: 12, siteCode: "SITE-12", name: "North Plant", clientId: 7, clientName: "Relationship Client", location: "Pune, India", isActive: true }
];

function renderModule(overrides: Partial<Parameters<typeof ClientsModule>[0]> = {}) {
  const props = {
    hasPermission: () => true,
    search: "",
    onSearchChange: vi.fn(),
    createOpen: false,
    onCloseCreate: vi.fn(),
    onNotification: vi.fn(),
    ...overrides
  };
  return { props, ...render(<ClientsModule {...props} />) };
}

async function openProfile(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole("button", { name: "View client Relationship Client" }));
  return screen.findByRole("dialog", { name: "Relationship Client profile" });
}

describe("ClientsModule", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getClientWorkspaceOverview.mockResolvedValue(overview);
    getClientProfile.mockResolvedValue(profile);
    downloadClientsCsv.mockResolvedValue(undefined);
    createWorkspaceClient.mockResolvedValue(client);
    updateWorkspaceClient.mockResolvedValue(client);
    setWorkspaceClientStatus.mockResolvedValue({ ...client, status: "inactive" });
    createWorkspaceSite.mockResolvedValue({});
    updateWorkspaceSite.mockResolvedValue({});
    setWorkspaceSiteStatus.mockResolvedValue({});
    listAvailableWorkspaceSites.mockResolvedValue({ items: availableSites, total: availableSites.length });
    attachWorkspaceSite.mockResolvedValue({});
    listEmployees.mockResolvedValue([]);
    listAssignments.mockResolvedValue([]);
    createVisit.mockResolvedValue({});
  });

  it("renders eight directory columns with client identity fields", async () => {
    renderModule();
    expect(await screen.findByText("Relationship Client")).toBeInTheDocument();
    expect(screen.getByText("CL-1001")).toBeInTheDocument();
    expect(screen.getByText("grace@example.com")).toBeInTheDocument();
    expect(screen.getByText("9876543210")).toBeInTheDocument();
    expect(screen.getByText("1 site")).toBeInTheDocument();
    expect(screen.getByText("active")).toBeInTheDocument();
    const headers = within(screen.getByRole("table")).getAllByRole("columnheader").map((header) => header.textContent?.trim());
    expect(headers).toEqual(["Client", "Client ID", "Email Address", "Phone Number", "Associated Sites", "Status", "Actions"]);
  });

  it("renders the compact client directory controls and preserved table fields", async () => {
    renderModule();
    await screen.findByText("Relationship Client");
    expect(screen.getByLabelText("Client status filter").closest("label")).toHaveTextContent("Status");
    expect(screen.getByRole("button", { name: "Advanced Filters" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByLabelText("Search clients")).toHaveAttribute("placeholder", "Search by name, company, contact, email, phone or client ID");
    expect(screen.getByRole("button", { name: "Relationship Client" })).toHaveAttribute("title", "Relationship Client");
    expect(screen.getByText("CL-1001")).toHaveAttribute("title", "CL-1001");
  });

  it("applies filters and exports the filtered client list", async () => {
    renderModule();
    await screen.findByText("Relationship Client");
    fireEvent.change(screen.getByLabelText("Search clients"), { target: { value: "Grace" } });
    await waitFor(() => expect(getClientWorkspaceOverview).toHaveBeenCalledWith(expect.objectContaining({ q: "Grace" })));
    fireEvent.click(screen.getByRole("button", { name: /Export CSV/ }));
    await waitFor(() => expect(downloadClientsCsv).toHaveBeenCalledWith(expect.objectContaining({ q: "Grace" })));
  });

  it("clears advanced and status filters while keeping the search and page size", async () => {
    renderModule();
    await screen.findByText("Relationship Client");
    fireEvent.change(screen.getByLabelText("Search clients"), { target: { value: "Grace" } });
    fireEvent.change(screen.getByLabelText("Client status filter"), { target: { value: "active" } });
    fireEvent.click(screen.getByRole("button", { name: "Advanced Filters" }));
    fireEvent.change(screen.getByLabelText("Contact person filter"), { target: { value: "Grace" } });
    expect(await screen.findByRole("button", { name: "Remove contactPerson filter" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));
    await waitFor(() => expect(getClientWorkspaceOverview).toHaveBeenLastCalledWith(expect.objectContaining({
      q: "Grace",
      pageSize: 10,
      status: "all",
      contactPerson: undefined,
      registeredFrom: undefined
    })));
    expect(screen.queryByRole("button", { name: "Remove contactPerson filter" })).not.toBeInTheDocument();
  });

  it("removes a single active filter chip", async () => {
    renderModule();
    await screen.findByText("Relationship Client");
    fireEvent.change(screen.getByLabelText("Client status filter"), { target: { value: "inactive" } });
    fireEvent.click(await screen.findByRole("button", { name: "Remove status filter" }));
    await waitFor(() => expect(getClientWorkspaceOverview).toHaveBeenLastCalledWith(expect.objectContaining({ status: "all" })));
  });

  it("uses KPI cards as status shortcuts", async () => {
    renderModule();
    await screen.findByText("Relationship Client");
    fireEvent.click(screen.getByRole("button", { name: "Active Clients: 1" }));
    await waitFor(() => expect(getClientWorkspaceOverview).toHaveBeenCalledWith(expect.objectContaining({ status: "active" })));
  });

  it("applies advanced audit filters and sorting", async () => {
    renderModule();
    await screen.findByText("Relationship Client");
    fireEvent.click(screen.getByRole("button", { name: "Advanced Filters" }));
    fireEvent.change(screen.getByLabelText("Registered from"), { target: { value: "2026-01-01" } });
    fireEvent.change(screen.getByLabelText("Audit activity filter"), { target: { value: "inspections" } });
    fireEvent.change(screen.getByLabelText("Visit status filter"), { target: { value: "scheduled" } });
    fireEvent.change(screen.getByLabelText("Client sort field"), { target: { value: "createdAt" } });
    fireEvent.change(screen.getByLabelText("Client sort direction"), { target: { value: "desc" } });
    await waitFor(() => expect(getClientWorkspaceOverview).toHaveBeenCalledWith(expect.objectContaining({
      registeredFrom: "2026-01-01",
      auditActivity: "inspections",
      visitStatus: "scheduled",
      sortBy: "createdAt",
      sortDir: "desc"
    })));
  });

  it("shows the exact V3 action menu labels and opens Site Visits in the Visits tab", async () => {
    renderModule();
    fireEvent.click(await screen.findByRole("button", { name: "Site visits for Relationship Client" }));
    const dialog = await screen.findByRole("dialog", { name: "Relationship Client profile" });
    expect(await within(dialog).findByText("Visit History")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Schedule Site Visit" })).not.toBeInTheDocument();
  });

  it("gates privileged menu actions by permission", async () => {
    const denied = new Set(["clients.manage", "sites.manage", "site_visits.manage", "inspections.read", "inspections.read_self", "reports.read", "reports.read_own"]);
    renderModule({ hasPermission: (permission) => !denied.has(permission) });
    expect(await screen.findByRole("button", { name: "View client Relationship Client" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit client Relationship Client" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Manage sites for Relationship Client" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Site visits for Relationship Client" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Inspections for Relationship Client" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reports for Relationship Client" })).not.toBeInTheDocument();
  });

  it("opens a deep-linked client profile in the overview tab", async () => {
    renderModule({ focusClientId: 7 });
    const dialog = await screen.findByRole("dialog", { name: "Relationship Client profile" });
    expect(await within(dialog).findByText("Business Information")).toBeInTheDocument();
    expect(within(dialog).getByText("Scoped to Relationship Client (CL-1001).")).toBeInTheDocument();
  });

  it("keeps an explicitly requested profile tab when the parent focus changes", async () => {
    const view = renderModule();
    const dialog = await openProfile();
    fireEvent.click(within(dialog).getByRole("button", { name: "Inspections" }));
    expect(await within(dialog).findByText("Inspection History")).toBeInTheDocument();
    view.rerender(<ClientsModule {...view.props} focusClientId={7} />);
    expect(within(dialog).getByText("Inspection History")).toBeInTheDocument();
    expect(within(dialog).queryByText("Business Information")).not.toBeInTheDocument();
  });

  it("shows the exact Client 360 stats and seven tabs", async () => {
    renderModule();
    const dialog = await openProfile();
    const stats = within(dialog).getByLabelText("Client 360 statistics");
    expect(Array.from(stats.querySelectorAll(".cw-profile-stat span")).map((node) => node.textContent)).toEqual([
      "Associated Sites", "Total Visits", "Completed Inspections", "Pending Inspections", "Reports", "Open Findings"
    ]);
    const tabs = within(dialog).getByRole("navigation", { name: "Client profile sections" });
    expect(within(tabs).getAllByRole("button").map((tab) => tab.textContent)).toEqual([
      "Overview", "Sites", "Visits", "Inspections", "Findings", "Reports", "Activity"
    ]);
    expect(within(tabs).queryByRole("button", { name: "Communication" })).not.toBeInTheDocument();
  });

  it("opens the scoped Sites tab from the clickable site count", async () => {
    renderModule();
    fireEvent.click(await screen.findByRole("button", { name: "Sites for Relationship Client" }));
    const dialog = await screen.findByRole("dialog", { name: "Relationship Client profile" });
    expect(await within(dialog).findByText("Site ID")).toBeInTheDocument();
    expect(within(dialog).getByText("Location")).toBeInTheDocument();
    expect(within(dialog).getByText("Pune, India, 12 Plant Road")).toBeInTheDocument();
  });

  it("renders the site relationship table with an open-details action", async () => {
    const onOpenSite = vi.fn();
    renderModule({ onOpenSite });
    fireEvent.click(await screen.findByRole("button", { name: "Sites for Relationship Client" }));
    const dialog = await screen.findByRole("dialog", { name: "Relationship Client profile" });
    fireEvent.click(await within(dialog).findByRole("button", { name: "Open details" }));
    expect(onOpenSite).toHaveBeenCalledWith(12);
  });

  it("attaches an existing site with a confirmation that history is preserved", async () => {
    const onNotification = vi.fn();
    renderModule({ onNotification });
    fireEvent.click(await screen.findByRole("button", { name: "Sites for Relationship Client" }));
    const profileDialog = await screen.findByRole("dialog", { name: "Relationship Client profile" });
    fireEvent.click(await within(profileDialog).findByRole("button", { name: /Attach existing site/ }));
    const dialog = await screen.findByRole("dialog", { name: "Attach existing site" });
    expect(within(dialog).getByText(/Current client: Relationship Client/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Location: 1 Relationship Way/)).toBeInTheDocument();
    expect(within(dialog).getByText(/preserves its full history/i)).toBeInTheDocument();
    expect(await within(dialog).findByRole("button", { name: "Attach SITE-12 North Plant" })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Search available sites"), { target: { value: "Plant" } });
    await waitFor(() => expect(listAvailableWorkspaceSites).toHaveBeenLastCalledWith(7, "Plant"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Attach SITE-20 East Yard" }));
    expect(within(dialog).getByText(/complete history/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm attach" }));
    await waitFor(() => expect(attachWorkspaceSite).toHaveBeenCalledWith(7, 20));
    expect(onNotification).toHaveBeenCalledWith(expect.stringContaining("history was preserved"));
  });

  it("submits every site form field and keeps duplicate errors visible", async () => {
    renderModule();
    const dialog = await openProfile();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sites" }));
    const siteTable = await within(dialog).findByRole("table");
    fireEvent.click(within(siteTable).getByRole("button", { name: "Edit" }));
    const siteDialog = await screen.findByRole("dialog", { name: "Edit Site" });
    expect(within(siteDialog).getByLabelText("Site State")).toHaveValue("MH");
    expect(within(siteDialog).getByLabelText("Site Postal Code")).toHaveValue("411001");
    expect(within(siteDialog).getByLabelText("Site Time Zone")).toHaveValue("Asia/Kolkata");
    expect(within(siteDialog).getByLabelText("Site Contact Phone")).toHaveValue("1234567890");
    expect(within(siteDialog).getByLabelText("Site Notes")).toHaveValue("Existing site notes");
    fireEvent.change(within(siteDialog).getByLabelText("Site Notes"), { target: { value: "Updated site notes" } });
    fireEvent.click(within(siteDialog).getByRole("button", { name: "Save Site" }));
    await waitFor(() => expect(updateWorkspaceSite).toHaveBeenCalledWith(7, 12, expect.objectContaining({
      siteCode: "SITE-12",
      state: "MH",
      postalCode: "411001",
      timeZone: "Asia/Kolkata",
      contactPhone: "1234567890",
      notes: "Updated site notes"
    })));

    updateWorkspaceSite.mockRejectedValueOnce(new Error("Duplicate site code"));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Sites" }));
    fireEvent.click(within(await within(dialog).findByRole("table")).getByRole("button", { name: "Edit" }));
    const retryDialog = await screen.findByRole("dialog", { name: "Edit Site" });
    fireEvent.click(within(retryDialog).getByRole("button", { name: "Save Site" }));
    expect(await within(retryDialog).findByRole("alert")).toHaveTextContent("Duplicate site code");
  });

  it("routes direct visit, inspection, finding, report and activity rows", async () => {
    const onOpenVisit = vi.fn();
    const onOpenInspection = vi.fn();
    const onOpenFinding = vi.fn();
    const onOpenReport = vi.fn();
    const onOpenActivity = vi.fn();
    renderModule({ onOpenVisit, onOpenInspection, onOpenFinding, onOpenReport, onOpenActivity });
    const dialog = await openProfile();

    fireEvent.click(within(dialog).getByRole("button", { name: "Visits" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Visit #22" }));
    expect(onOpenVisit).toHaveBeenCalledWith(22);

    fireEvent.click(within(dialog).getByRole("button", { name: "Inspections" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Inspection #31" }));
    expect(onOpenInspection).toHaveBeenCalledWith(31, true);

    fireEvent.click(within(dialog).getByRole("button", { name: "Findings" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Finding #71" }));
    expect(onOpenFinding).toHaveBeenCalledWith(31, 71);
    expect(within(dialog).getByText("Overdue corrective actions")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Reports" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Report number RPT-41" }));
    expect(onOpenReport).toHaveBeenCalledWith(41, "RPT-41");

    fireEvent.click(within(dialog).getByRole("button", { name: "Activity" }));
    expect(await within(dialog).findByText("Document request")).toBeInTheDocument();
    expect(within(dialog).getByText("portal@example.com")).toBeInTheDocument();
  });

  it("round-trips client notes through the edit form", async () => {
    renderModule();
    fireEvent.click(await screen.findByRole("button", { name: "Edit client Relationship Client" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Client" });
    expect(within(dialog).getByLabelText("Client Notes")).toHaveValue("Existing client notes must survive edits.");
    fireEvent.change(within(dialog).getByLabelText("Client Notes"), { target: { value: "Updated client notes" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Client" }));
    await waitFor(() => expect(updateWorkspaceClient).toHaveBeenCalledWith(7, expect.objectContaining({ notes: "Updated client notes" })));
  });

  it("opens scoped visits and findings tabs in the client workspace", async () => {
    renderModule();
    const dialog = await openProfile();
    fireEvent.click(within(dialog).getByRole("button", { name: "Visits" }));
    expect(await within(dialog).findByText("Visit History")).toBeInTheDocument();
    expect(within(dialog).getByText("Ada Lovelace")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Findings" }));
    expect(await within(dialog).findByText("Guard missing")).toBeInTheDocument();
  });

  it("requires confirmation before deactivating a client", async () => {
    renderModule();
    fireEvent.click(await screen.findByRole("button", { name: "Deactivate client" }));
    expect(screen.getByRole("dialog", { name: "Confirm client status change" })).toBeInTheDocument();
    expect(setWorkspaceClientStatus).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(setWorkspaceClientStatus).toHaveBeenCalledWith(7, false));
  });
});
