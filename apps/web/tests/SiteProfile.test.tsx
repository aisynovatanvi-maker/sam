import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import SiteProfile from "../src/components/SiteProfile.js";
import type { SiteProfile as SiteProfileData } from "../src/services/registry.js";

const getSiteProfile = vi.fn();

vi.mock("../src/services/registry.js", () => ({
  getSiteProfile: (...args: unknown[]) => getSiteProfile(...args)
}));

const profile: SiteProfileData = {
  site: {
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
    updatedAt: "2026-11-25T10:00:00.000Z"
  },
  analytics: {
    totalVisits: 4,
    upcomingVisits: 1,
    completedVisits: 2,
    ongoingInspections: 0,
    completedInspections: 2,
    pendingReports: 1,
    openFindings: 2,
    overdueCorrectiveActions: 1
  },
  assignments: [{ auditorName: "Ada Lovelace", employeeCode: "EMP-7", status: "active", clientName: "Tanvi Gudhekar", siteName: "Harbor Lab", assignedVisits: 2, effectiveFrom: "2026-11-01", effectiveTo: "—" }],
  visits: [{ visitId: 501, plannedStart: "2026-11-27T09:00:00Z", plannedEnd: "2026-11-27T17:00:00Z", auditorName: "Ada Lovelace", status: "scheduled", clientName: "Tanvi Gudhekar", siteName: "Harbor Lab", siteCode: "ST-88", purpose: "Annual audit" }],
  attendance: { checkIns: [], checkOuts: [], evidenceReferences: [] },
  inspections: [{ inspectionId: 701, inspectionDate: "2026-11-22", auditorName: "Ada Lovelace", status: "submitted", submittedAt: "2026-11-23", visitId: 500 }],
  findings: [{ title: "Missing label", severity: "high", status: "open", correctiveActionCount: 1, createdAt: "2026-11-23" }],
  correctiveActions: [{ findingTitle: "Missing label", actionText: "Relabel panel", status: "pending", targetDate: "2026-11-30", completedAt: null, verifiedAt: null }],
  reports: [{ reportNumber: "RPT-900", revisionNumber: 2, status: "draft", createdAt: "2026-11-24", updatedAt: "2026-11-25" }],
  activityHistory: [{ occurredAt: "2026-11-25T10:00:00Z", eventType: "site.updated", targetType: "site", targetId: 88, actorEmail: "admin@example.com", metadata: "status changed" }],
  capabilities: {
    assignments: true,
    visits: true,
    attendance: true,
    inspections: true,
    findings: true,
    correctiveActions: true,
    reports: true,
    map: true
  },
  generatedAt: "2026-11-26T10:00:00.000Z"
};

function renderProfile(overrides: Partial<Parameters<typeof SiteProfile>[0]> = {}) {
  const props = {
    siteId: 88,
    hasPermission: () => true,
    onBack: vi.fn(),
    onOpenSchedule: vi.fn(),
    onEditSite: vi.fn(),
    onViewClient: vi.fn(),
    ...overrides
  };
  return { props, ...render(<SiteProfile {...props} />) };
}

describe("SiteProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSiteProfile.mockResolvedValue(profile);
  });

  it("renders scoped site identity and analytics", async () => {
    renderProfile();
    expect(await screen.findByRole("heading", { name: "Harbor Lab" })).toBeTruthy();
    expect(screen.getByText("ST-88")).toBeTruthy();
    expect(screen.getAllByText("Tanvi Gudhekar").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Site analytics").querySelectorAll(".sp-kpi")).toHaveLength(8);
    expect(screen.getByText("4")).toBeTruthy();
  });

  it("renders report revisions without raw client id fallbacks", async () => {
    renderProfile();
    await screen.findByRole("heading", { name: "Harbor Lab" });
    fireEvent.click(screen.getByRole("button", { name: "Reports" }));
    expect(await screen.findByText("RPT-900")).toBeTruthy();
    const reportRow = screen.getByText("RPT-900").closest("tr") as HTMLElement;
    expect(reportRow.querySelectorAll("td")[1]?.textContent).toBe("2");
    expect(screen.queryByText(/Client 213/)).toBeNull();
  });

  it("hides restricted sections when capabilities are absent", async () => {
    getSiteProfile.mockResolvedValue({
      ...profile,
      capabilities: { ...profile.capabilities, assignments: false, visits: false, reports: false }
    });
    renderProfile();
    await screen.findByRole("heading", { name: "Harbor Lab" });
    fireEvent.click(screen.getByRole("button", { name: "Auditor Assignments" }));
    expect(screen.getByText("Restricted")).toBeTruthy();
    expect(screen.getByText(/does not include permission to view site assignments/)).toBeTruthy();
  });

  it("routes client and schedule actions", async () => {
    const { props } = renderProfile();
    await screen.findByRole("heading", { name: "Harbor Lab" });
    fireEvent.click(screen.getByRole("button", { name: "Tanvi Gudhekar" }));
    expect(props.onViewClient).toHaveBeenCalledWith(213);
    fireEvent.click(screen.getByRole("button", { name: "View schedule" }));
    expect(props.onOpenSchedule).toHaveBeenCalledWith(88);
  });
});
