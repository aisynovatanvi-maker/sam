import { describe, expect, it } from "vitest";
import { getPool } from "../src/db/pool.js";
import { calculateDistanceMeters, getMyInspections } from "../src/modules/auditor/auditor.service.js";

describe("auditor geofence distance", () => {
  it("returns zero for identical coordinates", () => {
    expect(calculateDistanceMeters(10.3157, 123.8854, 10.3157, 123.8854)).toBe(0);
  });

  it("calculates a short city-block distance", () => {
    const distance = calculateDistanceMeters(10.3157, 123.8854, 10.3167, 123.8854);
    expect(distance).toBeGreaterThan(100);
    expect(distance).toBeLessThan(120);
  });
});

describe("auditor inspections query", () => {
  it("loads existing inspection 151 without duplicate rows and resolves submitter name from the employee user mapping", async () => {
    const [userRows] = await getPool().execute(
      `SELECT u.id AS userId
         FROM employees e
         JOIN users u ON u.id = e.user_id
        WHERE e.full_name = 'Test Auditor'
        ORDER BY e.id
        LIMIT 1`
    );
    const userId = Number((userRows as Array<{ userId: number }>)[0]?.userId);
    expect(userId).toBeGreaterThan(0);

    const inspections = await getMyInspections(userId);
    const matches = inspections.filter((inspection) => inspection.id === 151);
    expect(matches).toHaveLength(1);

    const inspection = matches[0];
    if (!inspection) throw new Error("Expected inspection 151.");
    expect(inspection.clientName).toBe("Tanvi Gudhekar");
    expect(inspection.siteName).toBe("kopar kharnaine");
    expect(inspection.auditorName).toBe("Test Auditor");
    expect(inspection.status).toBe("submitted");
    expect(inspection.displayStatus).toBe("Submitted");
    expect(inspection.inspectionDate).toContain("2026-12-12T");
    expect(inspection.submittedByName).toBe("Test Auditor");
  });
});
