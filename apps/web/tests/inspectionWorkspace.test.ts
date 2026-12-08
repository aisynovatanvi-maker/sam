import { afterEach, describe, expect, it, vi } from "vitest";
import { getInspectionWorkspace, getInspectionWorkspaceDetail } from "../src/services/inspections.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("inspection workspace service", () => {
  it("encodes workspace filters and returns KPIs", async () => {
    const payload = {
      items: [],
      total: 5,
      page: 2,
      pageSize: 10,
      kpis: {
        totalInspections: 5,
        scheduledInspections: 0,
        draftInspections: 1,
        inProgressInspections: 0,
        submittedInspections: 4,
        amendedInspections: 0,
        completedInspections: 4,
        totalReports: 1,
        draftReports: 0,
        generatedReports: 1,
        reportsGenerated: 1,
        approvedReports: 0,
        issuedReports: 0,
        reportsIssued: 0,
        totalFindings: 0,
        openFindings: 0,
        inProgressFindings: 0,
        resolvedFindings: 0,
        verifiedFindings: 0,
        closedFindings: 0,
        totalCorrectiveActions: 0,
        openCorrectiveActions: 0,
        completedCorrectiveActions: 0,
        verifiedCorrectiveActions: 0
      }
    };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => payload });
    vi.stubGlobal("fetch", fetchMock);

    const result = await getInspectionWorkspace({ search: "Kopar", clientId: 1, status: "draft", page: 2, pageSize: 10 });

    const [firstCall] = fetchMock.mock.calls;
    expect(firstCall?.[0]).toContain("/api/inspections/workspace?search=Kopar&clientId=1&status=draft&page=2&pageSize=10");
    expect(firstCall?.[1]).toMatchObject({ credentials: "include" });
    expect(result.kpis.totalInspections).toBe(5);
    expect(result.kpis.reportsIssued).toBe(0);
  });

  it("loads the full inspection detail workspace by id", async () => {
    const payload = {
      inspection: { id: 151, clientName: "Client", siteName: "Kopar Khairane", siteCode: "S189", auditorName: "Auditor" },
      items: [],
      findings: [],
      evidence: [],
      actions: [],
      reports: [{ id: 9, reportNumber: "RPT-9", status: "draft", createdAt: "2026-12-12T06:00:00.000Z", updatedAt: "2026-12-12T06:00:00.000Z" }],
      activity: []
    };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => payload });
    vi.stubGlobal("fetch", fetchMock);

    const detail = await getInspectionWorkspaceDetail(151);

    const [firstCall] = fetchMock.mock.calls;
    expect(firstCall?.[0]).toContain("/api/inspections/151/workspace");
    expect(detail.inspection.siteName).toBe("Kopar Khairane");
    expect(detail.reports[0]?.status).toBe("draft");
  });
});
