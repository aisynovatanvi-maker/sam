import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import EmployeesModule from "../src/components/EmployeesModule.js";
import type { Employee, EmployeeProfile, WorkforceOverview } from "../src/services/employees.js";

const getWorkforceOverview = vi.fn();
const getEmployeeProfile = vi.fn();
const downloadEmployeesCsv = vi.fn();
const listSites = vi.fn();
const provisionAccount = vi.fn();
const createEmployeeAssignment = vi.fn();
const updateEmployeeAssignment = vi.fn();
const createEmployee = vi.fn();
const updateEmployeeRecord = vi.fn();
const updateEmployeeStatus = vi.fn();
const writeText = vi.fn();

vi.mock("../src/services/employees.js", () => ({
  getWorkforceOverview: (...args: unknown[]) => getWorkforceOverview(...args),
  getEmployeeProfile: (...args: unknown[]) => getEmployeeProfile(...args),
  downloadEmployeesCsv: (...args: unknown[]) => downloadEmployeesCsv(...args),
  listSites: (...args: unknown[]) => listSites(...args),
  createEmployeeAssignment: (...args: unknown[]) => createEmployeeAssignment(...args),
  updateEmployeeAssignment: (...args: unknown[]) => updateEmployeeAssignment(...args),
  createEmployee: (...args: unknown[]) => createEmployee(...args),
  updateEmployeeRecord: (...args: unknown[]) => updateEmployeeRecord(...args),
  updateEmployeeStatus: (...args: unknown[]) => updateEmployeeStatus(...args)
}));

vi.mock("../src/services/registry.js", () => ({ listSites: (...args: unknown[]) => listSites(...args) }));
vi.mock("../src/services/account.js", () => ({ provisionAccount: (...args: unknown[]) => provisionAccount(...args) }));

const employee: Employee = {
  id: 10,
  employeeCode: "1234",
  fullName: "Tanvi Gudheakr",
  firstName: "Tanvi",
  lastName: "Gudheakr",
  workEmail: "aisynova.tanvi@gmail.com",
  phone: "1234567895",
  address: "12 Marine Drive, Mumbai",
  department: "software devloper",
  jobTitle: "xyz",
  designation: "xyz",
  joiningDate: "2026-01-10",
  auditorEligible: true,
  employmentStatus: "active",
  effectiveStatus: "inactive",
  accountStatus: "pending_activation",
  roleKeys: ["auditor"],
  userId: 155
};

const overview: WorkforceOverview = {
  kpis: { totalEmployees: 2, activeEmployees: 1, inactiveEmployees: 1, auditors: 1 },
  filters: { departments: ["software devloper"], designations: ["xyz"], roles: ["auditor"] },
  definitions: [
    { label: "Total Auditors", description: "All registered employee records." },
    { label: "Active Auditors", description: "Active employment and account." },
    { label: "Inactive Auditors", description: "Inactive employment or account." },
    { label: "Auditors", description: "Active employees with Auditor role." }
  ],
  items: [employee],
  total: 1,
  page: 1,
  pageSize: 10,
  generatedAt: "2026-11-26T12:00:00.000Z"
};

const profile: EmployeeProfile = {
  employee,
  personalInformation: {
    fullName: "Tanvi Gudheakr", firstName: "Tanvi", lastName: "Gudheakr",
    workEmail: "aisynova.tanvi@gmail.com", phone: "1234567895", address: "12 Marine Drive, Mumbai"
  },
  employmentDetails: {
    employeeId: "1234", employeeRecordId: 10, designation: "xyz", jobTitle: "xyz",
    department: "software devloper", joiningDate: "2026-01-10", employmentStatus: "active",
    effectiveStatus: "inactive", auditorEligible: true
  },
  accountInformation: {
    userId: 155, loginEmail: "aisynova.tanvi@gmail.com", accountStatus: "pending_activation",
    roles: ["auditor"], lastLoginAt: null, lockedUntil: null, failedLoginCount: 0, activeSessions: 0
  },
  clientAssignments: [{ clientId: 1, clientCode: "ACME", clientName: "Acme Corp", isActive: 1 }],
  siteAssignments: [{ assignmentId: 7, siteId: 43, siteCode: "SITE-043", siteName: "North Site", clientName: "Acme Corp", clientId: 1, assignmentStatus: "active", effectiveFrom: "2026-01-01" }],
  scheduledVisits: [{ visitId: 11, siteName: "North Site", clientName: "Acme Corp", plannedStart: "2026-12-01T09:00:00Z", plannedEnd: "2026-12-01T17:00:00Z", visitStatus: "scheduled", purpose: "Audit" }],
  inspectionHistory: [{ inspectionId: 3, visitId: 11, inspectionStatus: "submitted", reviewStatus: "approved", reportStatus: "issued", reportNumber: "RPT-3", inspectionDate: "2026-11-26T09:00:00Z", submittedAt: "2026-11-26T17:00:00Z", siteName: "North Site", clientName: "Acme Corp", findingsCount: 2, openFindingsCount: 1, evidenceCount: 3 }],
  attendanceHistory: [{ visitId: 11, attendanceStatus: "checked_out", visitStatus: "completed", siteName: "North Site", clientName: "Acme Corp", plannedStart: "2026-11-26T09:00:00Z", checkInAt: "2026-11-26T09:05:00Z", checkOutAt: "2026-11-26T16:55:00Z", durationMinutes: 590, locationVerified: 1, geofenceStatus: "within", missingEvidence: false }],
  recentActivity: [{ eventId: 1, eventType: "assignment.created", title: "Assignment Created", targetType: "site_assignment", targetId: 7, actorEmail: "hr@example.com", occurredAt: "2026-11-25T10:00:00Z" }],
  capabilities: {
    personal: true, account: true, assignments: true, visits: true, attendance: true,
    inspections: true, reports: true, activity: true, auditor: true, manageAssignments: true
  },
  kpis: { clients: 1, sites: 1, upcomingVisits: 1, inspections: 1, attendanceRecords: 1, openFindings: 1, completionRate: 100 },
  auditor: {
    assignedClients: 1, assignedSites: 1, upcomingVisits: 1, completedInspections: 1, pendingInspections: 0,
    performance: { totalInspections: 1, completedInspections: 1, pendingInspections: 0, completionRate: 100, totalFindings: 2, openFindings: 1, completedVisits: 1, checkInCount: 1, activeAssignments: 1 }
  },
  generatedAt: "2026-11-26T12:00:00.000Z"
};

function renderModule(overrides: Partial<Parameters<typeof EmployeesModule>[0]> = {}) {
  const onEmployeesChange = vi.fn();
  const props = {
    hasPermission: () => true,
    search: "",
    onSearchChange: vi.fn(),
    createOpen: false,
    onCloseCreate: vi.fn(),
    onEmployeesChange,
    onNotification: vi.fn(),
    ...overrides
  };
  return { props, onEmployeesChange, ...render(<EmployeesModule {...props} />) };
}

describe("EmployeesModule", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    writeText.mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    getWorkforceOverview.mockResolvedValue(overview);
    getEmployeeProfile.mockResolvedValue(profile);
    downloadEmployeesCsv.mockResolvedValue(undefined);
    listSites.mockResolvedValue([{ id: 43, name: "North Site", siteCode: "SITE-043", clientId: 1, clientName: "Acme Corp", clientCode: "ACME" }]);
    createEmployeeAssignment.mockResolvedValue({ assignmentId: 8 });
    updateEmployeeAssignment.mockResolvedValue({ assignmentId: 7 });
    updateEmployeeStatus.mockResolvedValue(employee);
  });

  it("renders live workforce KPIs and employee records using named fields", async () => {
    renderModule();
    expect(await screen.findByText("Tanvi Gudheakr")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Total Auditors/ })).toHaveLength(1);
    expect(screen.getByText("1234")).toBeInTheDocument();
    expect(screen.getAllByText("xyz").length).toBeGreaterThan(0);
    expect(screen.getAllByText("software devloper").length).toBeGreaterThan(0);
    expect(screen.getByText("1234567895")).toBeInTheDocument();
    expect(screen.getByText("inactive")).toBeInTheDocument();
    expect(screen.getAllByText("auditor").length).toBeGreaterThan(0);
  });

  it("exports the current filtered view", async () => {
    renderModule({ search: "tanvi" });
    await screen.findByText("Tanvi Gudheakr");
    fireEvent.click(screen.getByRole("button", { name: /Export CSV/ }));
    await waitFor(() => expect(downloadEmployeesCsv).toHaveBeenCalledWith(expect.objectContaining({ q: "tanvi", page: 1 })));
  });

  it("opens an employee profile with historical records and assignment actions", async () => {
    renderModule();
    fireEvent.click(await screen.findByRole("button", { name: "View profile for Tanvi Gudheakr" }));
    expect(await screen.findByRole("dialog", { name: "Auditor profile" })).toBeInTheDocument();
    expect(screen.getByText("Personal Information")).toBeInTheDocument();
    expect(screen.getByText("Employment Details")).toBeInTheDocument();
    expect(screen.getByText("Account Information")).toBeInTheDocument();
    expect(screen.getByText("Client Assignments")).toBeInTheDocument();
    expect(screen.getByText("Site Assignments")).toBeInTheDocument();
    expect(screen.getByText("Scheduled Visits")).toBeInTheDocument();
    expect(screen.getByText("Inspection History")).toBeInTheDocument();
    expect(screen.getByText("Attendance History")).toBeInTheDocument();
    expect(screen.getByText("Recent Activity")).toBeInTheDocument();
    expect(screen.getByText("Auditor Performance")).toBeInTheDocument();
    expect(screen.getAllByText("North Site").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Remove assignment" }));
    const dialog = await screen.findByRole("dialog", { name: "Confirm assignment change" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove assignment" }));
    await waitFor(() => expect(updateEmployeeAssignment).toHaveBeenCalledWith(7, { status: "inactive" }));
  });

  it("copies employee contact details and navigates from summary cards", async () => {
    const onNotification = vi.fn();
    renderModule({ onNotification });
    fireEvent.click(await screen.findByRole("button", { name: "View profile for Tanvi Gudheakr" }));
    expect(await screen.findByRole("dialog", { name: "Auditor profile" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy email" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy phone" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy auditor ID" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("aisynova.tanvi@gmail.com"));
    expect(writeText).toHaveBeenCalledWith("1234567895");
    expect(writeText).toHaveBeenCalledWith("1234");
    fireEvent.click(screen.getByRole("button", { name: /Inspections/ }));
    expect(screen.getByRole("button", { name: "Operations" })).toHaveAttribute("aria-current", "true");
    expect(onNotification).toHaveBeenCalledWith("email copied to clipboard.");
  });

  it("asks for confirmation before changing employee status", async () => {
    renderModule();
    fireEvent.click(await screen.findByRole("button", { name: "Activate Tanvi Gudheakr" }));
    const dialog = await screen.findByRole("dialog", { name: "Confirm status change" });
    expect(dialog).toHaveTextContent("Activate auditor?");
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(updateEmployeeStatus).toHaveBeenCalledWith(10, "active"));
  });
});
