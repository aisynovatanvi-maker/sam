import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import SitesModule from "../src/components/SitesModule.js";
import type { Client, Site, SiteClientOption, SiteListResponse } from "../src/services/registry.js";

const listSiteDirectory = vi.fn();
const listClients = vi.fn();
const listSiteClients = vi.fn();
const listSites = vi.fn();
const createSite = vi.fn();
const getSite = vi.fn();
const updateSite = vi.fn();
const updateSiteStatus = vi.fn();
const createAssignment = vi.fn();
const listAssignments = vi.fn();
const listEmployees = vi.fn();

vi.mock("../src/services/registry.js", () => ({
  listSiteDirectory: (...args: unknown[]) => listSiteDirectory(...args),
  listClients: (...args: unknown[]) => listClients(...args),
  listSiteClients: (...args: unknown[]) => listSiteClients(...args),
  listSites: (...args: unknown[]) => listSites(...args),
  createSite: (...args: unknown[]) => createSite(...args),
  getSite: (...args: unknown[]) => getSite(...args),
  updateSite: (...args: unknown[]) => updateSite(...args),
  updateSiteStatus: (...args: unknown[]) => updateSiteStatus(...args)
}));
vi.mock("../src/services/scheduling.js", () => ({
  createAssignment: (...args: unknown[]) => createAssignment(...args),
  listAssignments: (...args: unknown[]) => listAssignments(...args)
}));
vi.mock("../src/services/employees.js", () => ({
  listEmployees: (...args: unknown[]) => listEmployees(...args)
}));

const site: Site = {
  id: 88,
  siteCode: "ST-88",
  name: "Harbor Lab",
  clientId: 213,
  clientName: "Tanvi Gudhekar",
  clientCode: "CL012345",
  address: "1 Harbor Road",
  city: "Pune",
  state: "MH",
  postalCode: "411001",
  country: "India",
  timeZone: "Asia/Kolkata",
  contactName: "Asha Rao",
  contactEmail: "asha@example.com",
  contactPhone: "9876543210",
  notes: "Registered site",
  latitude: 18.5204,
  longitude: 73.8567,
  geofenceRadiusMeters: 150,
  isActive: true,
  createdAt: "2026-11-20T10:00:00.000Z",
  updatedAt: "2026-11-20T10:00:00.000Z"
};

const client: Client = {
  id: 213,
  clientCode: "CL012345",
  name: "Tanvi Gudhekar",
  email: "tanvi@example.com",
  phone: "9876543210",
  address: "1 Harbor Road",
  notes: null,
  isActive: true
};

const siteClient: SiteClientOption = { id: 213, name: "Tanvi Gudhekar", clientCode: "CL012345", siteCount: 1 };

const directory: SiteListResponse = {
  items: [site],
  total: 1,
  summary: { totalSites: 1, activeSites: 1, inactiveSites: 0, clientsWithSites: 1 },
  page: 1,
  pageSize: 10
};

function renderModule(overrides: Partial<Parameters<typeof SitesModule>[0]> = {}) {
  const props = {
    hasPermission: () => true,
    search: "",
    onSearchChange: vi.fn(),
    createOpen: false,
    onCloseCreate: vi.fn(),
    onSitesChange: vi.fn(),
    editSiteId: null,
    onCloseEdit: vi.fn(),
    onOpenProfile: vi.fn(),
    onOpenSchedule: vi.fn(),
    onViewClient: vi.fn(),
    onNotification: vi.fn(),
    ...overrides
  };
  return { props, ...render(<SitesModule {...props} />) };
}

function ControlledModule(overrides: Partial<Parameters<typeof SitesModule>[0]> = {}) {
  const [search, setSearch] = useState("");
  const props = {
    hasPermission: () => true,
    search,
    onSearchChange: setSearch,
    createOpen: false,
    onCloseCreate: vi.fn(),
    onSitesChange: vi.fn(),
    onOpenProfile: vi.fn(),
    onOpenSchedule: vi.fn(),
    onViewClient: vi.fn(),
    onNotification: vi.fn(),
    ...overrides
  };
  return <SitesModule {...props} />;
}

describe("SitesModule", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listSiteDirectory.mockResolvedValue(directory);
    listClients.mockResolvedValue([client]);
    listSiteClients.mockResolvedValue([siteClient]);
    listSites.mockResolvedValue([site]);
    createSite.mockResolvedValue(site);
    getSite.mockResolvedValue(site);
    updateSite.mockResolvedValue(site);
    updateSiteStatus.mockResolvedValue(site);
    listAssignments.mockResolvedValue([]);
    listEmployees.mockResolvedValue([]);
    createAssignment.mockResolvedValue({ id: 1 });
  });

  it("shows resolved client names and summaries from the site API", async () => {
    renderModule();
    expect(await screen.findByText("Harbor Lab")).toBeTruthy();
    const row = screen.getByText("Harbor Lab").closest("tr");
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByText("Tanvi Gudhekar")).toBeTruthy();
    expect(within(row as HTMLElement).queryByText(/Client 213/)).toBeNull();
    expect(within(row as HTMLElement).getByText("Geofenced")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Total Sites/ }).textContent).toContain("1");
  });

  it("renders the full-width site directory controls and preserved table fields", async () => {
    renderModule();
    await screen.findByText("Harbor Lab");
    expect(screen.getByLabelText("Search sites")).toBeTruthy();
    expect(screen.getByLabelText("Search field").closest("label")?.textContent).toContain("Search in");
    expect(screen.getByLabelText("Client filter").closest("label")?.textContent).toContain("Client");
    expect(screen.getByLabelText("Status filter").closest("label")?.textContent).toContain("Status");
    expect(screen.getByLabelText("Geofencing filter").closest("label")?.textContent).toContain("Geofencing");
    expect(screen.getByRole("button", { name: /Export CSV/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Reset filters/ })).toBeTruthy();
    expect(screen.getAllByRole("columnheader").map((header) => header.textContent.trim())).toEqual([
      "Site", "Site ID", "Associated Client", "Location", "Status", "Actions"
    ]);
  });

  it("maps client-name search to the backend clientName filter", async () => {
    render(<ControlledModule />);
    await screen.findByText("Harbor Lab");
    fireEvent.change(screen.getByLabelText("Search field"), { target: { value: "clientName" } });
    fireEvent.change(screen.getByLabelText("Search sites"), { target: { value: "Tanvi" } });
    await waitFor(() => {
      expect(listSiteDirectory).toHaveBeenCalledWith(expect.objectContaining({ clientName: "Tanvi", page: 1 }));
    });
  });

  it("creates a site with geofence fields from the add form", async () => {
    renderModule({ createOpen: true });
    const dialog = await screen.findByRole("dialog", { name: "Add Site" });
    fireEvent.change(within(dialog).getByLabelText("Site code"), { target: { value: "ST-NEW" } });
    fireEvent.change(within(dialog).getByLabelText("Site name"), { target: { value: "New Site" } });
    fireEvent.change(within(dialog).getByLabelText("Client"), { target: { value: "213" } });
    fireEvent.change(within(dialog).getByLabelText("Latitude"), { target: { value: "18.52" } });
    fireEvent.change(within(dialog).getByLabelText("Longitude"), { target: { value: "73.85" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Site" }));
    await waitFor(() => {
      expect(createSite).toHaveBeenCalledWith(expect.objectContaining({
        siteCode: "ST-NEW",
        name: "New Site",
        clientId: 213,
        latitude: 18.52,
        longitude: 73.85,
        geofenceRadiusMeters: 100
      }));
    });
  });

  it("opens the edit form when an edit site id is provided", async () => {
    const onCloseEdit = vi.fn();
    renderModule({ editSiteId: site.id, onCloseEdit });
    expect(await screen.findByRole("dialog", { name: "Edit Site" })).toBeTruthy();
    expect(getSite).toHaveBeenCalledWith(site.id);
    expect((screen.getByLabelText("Site code") as HTMLInputElement).value).toBe("ST-88");
    await waitFor(() => expect(onCloseEdit).toHaveBeenCalled());
  });

  it("hides management actions without sites.manage permission", async () => {
    renderModule({ hasPermission: (permission: string) => permission !== "sites.manage" });
    expect(await screen.findByText("Harbor Lab")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add Site/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /More actions/ }));
    expect(screen.queryByRole("menuitem", { name: /Edit Site/i })).toBeNull();
    expect(screen.getByRole("menuitem", { name: /View Site/i })).toBeTruthy();
  });
});
