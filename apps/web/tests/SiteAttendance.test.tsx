import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import SiteAttendance from "../src/components/SiteAttendance.js";
import type { AuditorAttendance, AuditorInspection, AuditorVisit } from "../src/services/auditor.js";
import { confirmCheckIn, confirmCheckOut, getCheckinStatus, uploadCheckinPhoto } from "../src/services/checkin.js";

const state = {
  visits: [] as AuditorVisit[],
  inspections: [] as AuditorInspection[],
  attendance: [] as AuditorAttendance[],
  status: { checkIn: null, checkOut: null, evidence: [] } as Awaited<ReturnType<typeof getCheckinStatus>>
};

vi.mock("../src/services/api.js", () => ({ fetchCsrfToken: vi.fn(async () => "csrf-token") }));
vi.mock("../src/services/auditor.js", () => ({
  getAuditorCalendar: vi.fn(async () => ({ items: state.visits })),
  getAuditorInspections: vi.fn(async () => ({ items: state.inspections })),
  getAuditorAttendance: vi.fn(async () => ({ items: state.attendance }))
}));
vi.mock("../src/services/checkin.js", () => ({
  confirmCheckIn: vi.fn(async () => ({})),
  confirmCheckOut: vi.fn(async () => ({})),
  getCheckinStatus: vi.fn(async () => state.status),
  uploadCheckinPhoto: vi.fn(async () => ({ id: 91 })),
  checkIn: vi.fn(),
  checkOut: vi.fn()
}));

function istToday(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function shiftDay(day: string, delta: number): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (date ?? 1) + delta)).toISOString().slice(0, 10);
}

const today = istToday();
const yesterday = shiftDay(today, -1);
const checkInAt = `${today}T06:00:00`;
const checkOutAt = `${today}T07:50:00`;

function makeVisit(overrides: Partial<AuditorVisit> = {}): AuditorVisit {
  return {
    id: 42,
    clientId: 3,
    clientName: "Acme Client",
    siteId: 7,
    siteName: "North Site",
    siteLocation: "12 Factory Road",
    plannedStart: `${today}T09:00:00`,
    plannedEnd: `${today}T11:00:00`,
    purpose: "Safety Inspection",
    visitStatus: "scheduled",
    calendarStatus: "scheduled",
    inspectionId: null,
    inspectionStatus: "draft",
    checkInAt: null,
    checkOutAt: null,
    checkInEvidenceId: null,
    checkOutEvidenceId: null,
    latitude: null,
    longitude: null,
    geofenceStatus: null,
    distanceFromSiteMeters: null,
    auditorName: "Test Auditor",
    ...overrides
  };
}

function makeInspection(overrides: Partial<AuditorInspection> = {}): AuditorInspection {
  return {
    id: 101,
    visitId: 42,
    siteId: 7,
    clientId: 3,
    clientName: "Acme Client",
    siteName: "North Site",
    inspectionDate: today,
    inspectionType: "Safety Inspection",
    auditorName: "Test Auditor",
    status: "draft",
    displayStatus: "In Progress",
    checkInAt: null,
    checkOutAt: null,
    submittedAt: null,
    submittedByName: null,
    reportStatus: null,
    summary: null,
    ...overrides
  };
}

function makeRecord(overrides: Partial<AuditorAttendance> = {}): AuditorAttendance {
  return {
    checkinEventId: 501,
    visitId: 42,
    clientName: "Acme Client",
    siteName: "North Site",
    auditorName: "Test Auditor",
    checkInAt,
    checkOutAt: null,
    durationMinutes: 0,
    attendanceStatus: "Checked In",
    checkInEvidenceId: 81,
    checkOutEvidenceId: null,
    latitude: null,
    longitude: null,
    accuracyMeters: null,
    geofenceStatus: "not_available",
    distanceFromSiteMeters: null,
    locationVerified: false,
    plannedStart: `${today}T09:00:00`,
    ...overrides
  };
}

function photo(name: string): File {
  return new File(["photo"], name, { type: "image/jpeg" });
}

async function waitForActiveVisit(): Promise<void> {
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Assigned visit" })).toHaveValue("42"));
}

function resetState(): void {
  state.visits = [makeVisit()];
  state.inspections = [makeInspection()];
  state.attendance = [];
  state.status = { checkIn: null, checkOut: null, evidence: [] };
  vi.mocked(confirmCheckIn).mockResolvedValue({});
  vi.mocked(confirmCheckOut).mockResolvedValue({});
  vi.mocked(getCheckinStatus).mockImplementation(async () => state.status);
  vi.mocked(uploadCheckinPhoto).mockResolvedValue({ id: 91 });
}

beforeEach(() => {
  resetState();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Site Attendance in the auditor dashboard", () => {
  it("blocks check-in until a photograph is selected and records the server timestamp", async () => {
    render(<SiteAttendance />);
    expect((await screen.findAllByText("Not Checked In")).length).toBeGreaterThan(0);
    await waitForActiveVisit();
    expect(screen.getByText(/Today's date:/)).toBeInTheDocument();
    const confirm = screen.getByRole("button", { name: "Confirm Check In" });
    expect(confirm).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Upload Photograph"), { target: { files: [photo("arrival.jpg")] } });
    expect(await screen.findByAltText("Selected check-in preview")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm Check In" })).toBeEnabled();

    vi.mocked(uploadCheckinPhoto).mockImplementation(async () => {
      state.visits[0] = makeVisit({ checkInAt, visitStatus: "in_progress", checkInEvidenceId: 81 });
      state.attendance = [makeRecord()];
      state.status = { checkIn: { id: 501 }, checkOut: null, evidence: [{ id: 81, checkinEventId: 501, evidenceType: "check_in", sha256Hash: "arrival-hash" }] };
      return { id: 91 };
    });

    fireEvent.click(screen.getByRole("button", { name: "Confirm Check In" }));
    expect((await screen.findAllByText("Checked In")).length).toBeGreaterThan(0);
    expect(screen.getByText(/11:30/)).toBeInTheDocument();
    expect(uploadCheckinPhoto).toHaveBeenCalledWith(42, "csrf-token", "check_in", expect.any(File));
    expect(confirmCheckIn).toHaveBeenCalledWith(42, "csrf-token", 91, undefined, undefined, undefined);
  });

  it("prevents duplicate check-in requests while one is in flight", async () => {
    vi.mocked(uploadCheckinPhoto).mockImplementation(() => new Promise((resolve) => {
      window.setTimeout(() => resolve({ id: 91 }), 50);
    }));
    render(<SiteAttendance />);
    await waitForActiveVisit();
    fireEvent.change(screen.getByLabelText("Upload Photograph"), { target: { files: [photo("arrival.jpg")] } });
    const confirm = screen.getByRole("button", { name: "Confirm Check In" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(uploadCheckinPhoto).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(confirmCheckIn).toHaveBeenCalledTimes(1));
    expect(uploadCheckinPhoto).toHaveBeenCalledTimes(1);
  });

  it("allows check-out after check-in regardless of inspection status and requires a departure photograph", async () => {
    state.visits[0] = makeVisit({ checkInAt, visitStatus: "in_progress", checkInEvidenceId: 81, inspectionStatus: "draft" });
    state.attendance = [makeRecord()];
    state.status = { checkIn: { id: 501 }, checkOut: null, evidence: [{ id: 81, checkinEventId: 501, evidenceType: "check_in", sha256Hash: "arrival-hash" }] };

    render(<SiteAttendance />);
    expect((await screen.findAllByText("Checked In")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Checkout Pending").length).toBeGreaterThan(0);
    await waitForActiveVisit();

    const checkout = screen.getByRole("button", { name: "Check Out" });
    expect(checkout).toBeDisabled();
    expect(screen.queryByAltText("Selected check-out preview")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Upload Departure Photograph"), { target: { files: [photo("departure.jpg")] } });
    expect(await screen.findByAltText("Selected check-out preview")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check Out" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Check Out" }));
    expect(screen.getByText("Are you sure you want to check out?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Are you sure you want to check out?")).not.toBeInTheDocument();
  });

  it("records checkout with a departure photograph, shows today's completed history and preserves state after refresh", async () => {
    state.visits[0] = makeVisit({ checkInAt, visitStatus: "in_progress", checkInEvidenceId: 81, inspectionStatus: "draft" });
    state.inspections = [makeInspection()];
    state.attendance = [makeRecord()];
    state.status = { checkIn: { id: 501 }, checkOut: null, evidence: [{ id: 81, checkinEventId: 501, evidenceType: "check_in", sha256Hash: "arrival-hash" }] };

    vi.mocked(uploadCheckinPhoto).mockImplementation(async (_visitId, _csrf, eventType) => {
      expect(eventType).toBe("check_out");
      return { id: 92 };
    });
    vi.mocked(confirmCheckOut).mockImplementation(async () => {
      state.visits[0] = makeVisit({ checkInAt, checkOutAt, visitStatus: "completed", checkInEvidenceId: 81, checkOutEvidenceId: 92, inspectionStatus: "draft" });
      state.attendance = [makeRecord({ checkOutAt, durationMinutes: 110, attendanceStatus: "Checked Out", checkOutEvidenceId: 92 })];
      state.status = {
        checkIn: { id: 501 },
        checkOut: { id: 502 },
        evidence: [
          { id: 81, checkinEventId: 501, evidenceType: "check_in", sha256Hash: "arrival-hash" },
          { id: 92, checkinEventId: 502, evidenceType: "check_out", sha256Hash: "departure-hash" }
        ]
      };
      return {};
    });

    const view = render(<SiteAttendance />);
    await waitForActiveVisit();
    fireEvent.change(screen.getByLabelText("Upload Departure Photograph"), { target: { files: [photo("departure.jpg")] } });
    expect(await screen.findByAltText("Selected check-out preview")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Check Out" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Check Out" }));

    await waitFor(() => expect(confirmCheckOut).toHaveBeenCalledWith(42, "csrf-token", 92, undefined, undefined, undefined));
    expect(uploadCheckinPhoto).toHaveBeenCalledWith(42, "csrf-token", "check_out", expect.any(File));
    expect((await screen.findAllByText(/01:20/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText("1h 50m").length).toBeGreaterThan(0);

    view.unmount();
    render(<SiteAttendance />);
    expect((await screen.findAllByText("Completed")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("1h 50m").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Arrival" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Departure" })).toBeInTheDocument();
  });

  it("filters attendance by Asia/Kolkata day boundaries and excludes historical records", async () => {
    const boundaryCheckIn = `${yesterday}T18:30:00`;
    const oldCheckIn = `${yesterday}T18:29:00`;
    state.visits = [
      makeVisit({ id: 7, clientName: "Old Client", plannedStart: `${yesterday}T09:00:00`, checkInAt: oldCheckIn, checkOutAt: `${yesterday}T11:00:00`, visitStatus: "completed" }),
      makeVisit({ id: 8, clientName: "Boundary Client", plannedStart: `${yesterday}T09:00:00`, checkInAt: boundaryCheckIn, visitStatus: "in_progress", checkInEvidenceId: 82 }),
      makeVisit()
    ];
    state.attendance = [
      makeRecord({ checkinEventId: 700, visitId: 7, clientName: "Old Client", checkInAt: oldCheckIn, checkOutAt: `${yesterday}T11:00:00`, attendanceStatus: "Checked Out" }),
      makeRecord({ checkinEventId: 800, visitId: 8, clientName: "Boundary Client", checkInAt: boundaryCheckIn, checkInEvidenceId: 82 })
    ];
    state.inspections = [];
    state.status = { checkIn: null, checkOut: null, evidence: [] };

    render(<SiteAttendance />);
    expect(await screen.findByRole("combobox", { name: "Assigned visit" })).toBeInTheDocument();
    expect(screen.queryByText("Old Client")).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Boundary Client/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Acme Client/ })).toBeInTheDocument();
    expect(screen.getByText(/12:00/)).toBeInTheDocument();
    expect(screen.queryByText(/11:59/)).not.toBeInTheDocument();
  });
});
