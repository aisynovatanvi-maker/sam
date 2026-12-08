import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import AuditorModule from "../src/components/AuditorModule.js";
import type { AuditorVisit } from "../src/services/auditor.js";
import { getAuditorCalendar } from "../src/services/auditor.js";

const state = {
  visits: [] as AuditorVisit[],
  dashboard: {
    auditorName: "Test Auditor",
    totalAssignedSites: 1,
    todayScheduledVisits: 1,
    completedInspections: 0,
    pendingInspections: 1,
    checkedIn: 0,
    notCheckedIn: 1,
    totalWorkingHours: 0,
    todaySchedule: [] as AuditorVisit[],
    recentActivity: [] as Array<{ type: string; title: string; detail: string; at: string }>,
    quickActions: [] as Array<{ key: string; label: string }>
  }
};

vi.mock("../src/services/api.js", () => ({ fetchCsrfToken: vi.fn(async () => "csrf-token") }));
vi.mock("../src/services/checkin.js", () => ({
  checkIn: vi.fn(),
  checkOut: vi.fn(),
  confirmCheckIn: vi.fn(async () => ({})),
  confirmCheckOut: vi.fn(async () => ({})),
  getCheckinStatus: vi.fn(async () => ({ checkIn: null, checkOut: null, evidence: [] })),
  uploadCheckinPhoto: vi.fn(async () => ({ id: 1 }))
}));
vi.mock("../src/services/inspections.js", () => ({
  addFinding: vi.fn(),
  addFindingForEvidence: vi.fn(),
  downloadInspectionDocx: vi.fn(),
  getInspectionItems: vi.fn(async () => ({ items: [] })),
  listEvidenceRegister: vi.fn(async () => ({ items: [] })),
  listFindings: vi.fn(async () => ({ items: [] })),
  startInspection: vi.fn(),
  submitInspection: vi.fn(),
  updateFinding: vi.fn(),
  uploadInspectionEvidence: vi.fn()
}));
vi.mock("../src/services/registry.js", () => ({
  listClients: vi.fn(async () => []),
  listSites: vi.fn(async () => [])
}));
vi.mock("../src/services/notifications.js", () => ({
  listNotifications: vi.fn(async () => []),
  markNotificationRead: vi.fn(async () => ({}))
}));
vi.mock("../src/services/scheduling.js", () => ({ createVisit: vi.fn() }));
vi.mock("../src/services/auditor.js", () => ({
  getAdminOverview: vi.fn(async () => ({
    totalAuditors: 0,
    activeAuditors: 0,
    todayScheduledVisits: 0,
    checkedIn: 0,
    checkedOut: 0,
    missedVisits: 0,
    pendingInspections: 0,
    auditors: [],
    attendance: [],
    visits: [],
    inspectionProgress: []
  })),
  getAuditorAttendance: vi.fn(async () => ({ items: [] })),
  getAuditorCalendar: vi.fn(async () => ({ items: state.visits })),
  getAuditorClientsSites: vi.fn(async () => ({ items: [] })),
  getAuditorDashboard: vi.fn(async () => state.dashboard),
  getAuditorInspections: vi.fn(async () => ({ items: [] }))
}));

const IST = "Asia/Kolkata";

function partsFor(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

function istToday(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: IST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function shiftDay(day: string, delta: number): string {
  const date = partsFor(day);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

function shiftMonth(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function weekdayIndex(day: string): number {
  return (partsFor(day).getUTCDay() + 6) % 7;
}

function formatIstDate(day: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: IST, ...options }).format(partsFor(day));
}

function fullIstDay(day: string): string {
  return formatIstDate(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function monthYear(monthKey: string): string {
  return formatIstDate(`${monthKey}-01`, { month: "long", year: "numeric" });
}

function monthRange(monthKey: string): { from: string; to: string } {
  const first = `${monthKey}-01`;
  const start = shiftDay(first, -weekdayIndex(first));
  const days = Array.from({ length: 42 }, (_, index) => shiftDay(start, index));
  return { from: days[0] ?? first, to: shiftDay(days[41] ?? first, 1) };
}

function makeVisit(
  id: number,
  clientName: string,
  siteName: string,
  day: string,
  time: string,
  calendarStatus: AuditorVisit["calendarStatus"]
): AuditorVisit {
  return {
    id,
    clientId: id,
    clientName,
    siteId: id,
    siteName,
    siteLocation: `${siteName} Road`,
    plannedStart: `${day}T${time}:00`,
    plannedEnd: `${day}T23:59:00`,
    purpose: "Safety Inspection",
    visitStatus: calendarStatus === "scheduled" ? "scheduled" : calendarStatus,
    calendarStatus,
    inspectionId: null,
    inspectionStatus: null,
    checkInAt: null,
    checkOutAt: null,
    checkInEvidenceId: null,
    checkOutEvidenceId: null,
    latitude: null,
    longitude: null,
    geofenceStatus: null,
    distanceFromSiteMeters: null,
    auditorName: "Test Auditor"
  };
}

function renderCalendar(): void {
  render(<AuditorModule section="calendar" onNavigate={vi.fn()} />);
}

async function waitForCalendar(): Promise<void> {
  await waitFor(() => expect(screen.getByRole("heading", { name: "Selected Day Summary" })).toBeInTheDocument());
}

const today = istToday();
const tomorrow = shiftDay(today, 1);
const yesterday = shiftDay(today, -1);

beforeEach(() => {
  vi.clearAllMocks();
  state.visits = [];
});

afterEach(() => {
  cleanup();
});

describe("Auditor calendar", () => {
  it("renders assigned visits in IST with status counts and keeps summary totals unfiltered", async () => {
    state.visits = [
      makeVisit(1, "Acme Client", "North Site", today, "09:00", "scheduled"),
      makeVisit(2, "Beta Client", "South Site", today, "11:00", "completed"),
      makeVisit(3, "Gamma Client", "West Site", today, "15:00", "cancelled"),
      makeVisit(4, "Delta Client", "East Site", yesterday, "09:00", "missed")
    ];
    renderCalendar();
    await waitForCalendar();

    expect(screen.getByRole("button", { name: /All Visits 4/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTitle("Acme Client · North Site")).toBeInTheDocument();
    expect(screen.getByTitle("Beta Client · South Site")).toBeInTheDocument();

    const calendarCall = vi.mocked(getAuditorCalendar).mock.calls[0]?.[0];
    expect(calendarCall?.filter).toBe("all");
    expect(calendarCall?.from).toBeTruthy();
    expect(calendarCall?.to).toBeTruthy();

    const summary = screen.getByRole("heading", { name: "Selected Day Summary" }).closest("section");
    expect(within(summary as HTMLElement).getByText("Total Scheduled").closest("article")).toHaveTextContent("3");

    fireEvent.click(screen.getByRole("button", { name: /Completed 1/ }));
    expect(screen.queryByTitle("Acme Client · North Site")).not.toBeInTheDocument();
    expect(screen.getByTitle("Beta Client · South Site")).toBeInTheDocument();
    expect(getAuditorCalendar).toHaveBeenCalledTimes(1);
    const filteredSummary = screen.getByRole("heading", { name: "Selected Day Summary" }).closest("section");
    expect(within(filteredSummary as HTMLElement).getByText("Total Scheduled").closest("article")).toHaveTextContent("3");

    fireEvent.click(screen.getByTitle("Beta Client · South Site"));
    expect(await screen.findByRole("dialog", { name: "Visit details" })).toBeInTheDocument();
  });

  it("supports day and week navigation without shifting IST day boundaries", async () => {
    state.visits = [
      makeVisit(1, "Late Client", "Late Site", today, "18:29", "scheduled"),
      makeVisit(2, "Early Client", "Early Site", today, "18:30", "scheduled")
    ];
    renderCalendar();
    await waitForCalendar();

    expect(
      screen.getByRole("button", { name: `Select ${fullIstDay(today)}` }).closest(".sam-auditor-calendar-day")
    ).toContainElement(screen.getByTitle("Late Client · Late Site"));
    expect(
      screen.getByRole("button", { name: `Select ${fullIstDay(tomorrow)}` }).closest(".sam-auditor-calendar-day")
    ).toContainElement(screen.getByTitle("Early Client · Early Site"));

    fireEvent.click(screen.getByRole("button", { name: "Day" }));
    expect(screen.getByRole("heading", { name: fullIstDay(today) })).toBeInTheDocument();
    expect(screen.queryByText("Early Client")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next →" }));
    await waitForCalendar();
    expect(screen.getByRole("heading", { name: fullIstDay(tomorrow) })).toBeInTheDocument();
    expect(screen.getAllByText("Early Client").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Week" }));
    await waitForCalendar();
    expect(document.querySelectorAll(".sam-auditor-calendar-week-day")).toHaveLength(7);
    const weekStart = shiftDay(tomorrow, -weekdayIndex(tomorrow));
    const weekEnd = shiftDay(weekStart, 6);
    const weekHeading = `${formatIstDate(weekStart, { day: "numeric", month: "short" })} – ${formatIstDate(weekEnd, { day: "numeric", month: "short", year: "numeric" })}`;
    expect(screen.getByRole("heading", { name: weekHeading })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "← Previous" }));
    await waitForCalendar();
    const previousStart = shiftDay(weekStart, -7);
    const previousEnd = shiftDay(previousStart, 6);
    const previousHeading = `${formatIstDate(previousStart, { day: "numeric", month: "short" })} – ${formatIstDate(previousEnd, { day: "numeric", month: "short", year: "numeric" })}`;
    expect(screen.getByRole("heading", { name: previousHeading })).toBeInTheDocument();
  });

  it("refetches visits when the calendar month changes", async () => {
    renderCalendar();
    await waitForCalendar();
    const initialCalls = vi.mocked(getAuditorCalendar).mock.calls.length;

    fireEvent.click(screen.getByRole("button", { name: "Next →" }));

    await waitFor(() => expect(getAuditorCalendar).toHaveBeenCalledTimes(initialCalls + 1));
    const nextMonth = shiftMonth(today.slice(0, 7), 1);
    expect(screen.getByRole("heading", { name: monthYear(nextMonth) })).toBeInTheDocument();
    const latestCall = vi.mocked(getAuditorCalendar).mock.calls.at(-1)?.[0];
    expect(latestCall?.from).toBe(monthRange(nextMonth).from);
    expect(latestCall?.to).toBe(monthRange(nextMonth).to);
  });
});
