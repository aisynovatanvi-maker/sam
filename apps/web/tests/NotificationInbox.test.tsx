import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import NotificationInbox from "../src/components/NotificationInbox.js";
import {
  fetchNotifications,
  getUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem
} from "../src/services/notifications.js";

vi.mock("../src/services/notifications.js", () => ({
  fetchNotifications: vi.fn(),
  listNotifications: vi.fn(),
  getUnreadNotificationCount: vi.fn(),
  markNotificationRead: vi.fn(async () => 0),
  markAllNotificationsRead: vi.fn(async () => 0)
}));

const unreadNotification: NotificationItem = {
  id: 42,
  userId: 153,
  title: "Inspection submitted",
  message: "Inspection #151 has been submitted by Test Auditor.",
  notificationType: "inspection_submitted_admin",
  relatedType: "inspection",
  relatedId: 151,
  isRead: false,
  createdAt: "2026-11-20T10:26:42Z",
  readAt: null
};

const readNotification: NotificationItem = {
  ...unreadNotification,
  id: 43,
  title: "Report generated",
  message: "Report #88 has been generated.",
  notificationType: "report_issued",
  relatedType: "report",
  relatedId: 88,
  isRead: true,
  readAt: "2026-11-20T11:00:00Z"
};

const recoveryNotification: NotificationItem = {
  ...unreadNotification,
  id: 44,
  title: "Recovery request requires action",
  message: "user@example.com requested password recovery.",
  notificationType: "recovery_request",
  relatedType: "recovery_request",
  relatedId: 9
};

function mockNotifications(items: NotificationItem[], unreadCount = items.filter((item) => !item.isRead).length) {
  vi.mocked(fetchNotifications).mockImplementation(async (unreadOnly = false) => ({
    items: unreadOnly ? items.filter((item) => !item.isRead) : items,
    total: items.length,
    unreadCount
  }));
  vi.mocked(getUnreadNotificationCount).mockResolvedValue(unreadCount);
}

function renderInbox(props: Partial<Parameters<typeof NotificationInbox>[0]> = {}) {
  return render(<NotificationInbox {...props} />);
}

describe("NotificationInbox", () => {
  beforeEach(() => {
    vi.mocked(fetchNotifications).mockReset();
    vi.mocked(getUnreadNotificationCount).mockReset().mockResolvedValue(0);
    vi.mocked(markNotificationRead).mockReset().mockResolvedValue(0);
    vi.mocked(markAllNotificationsRead).mockReset().mockResolvedValue(0);
    mockNotifications([unreadNotification, readNotification]);
  });

  it("shows the authoritative unread count with 99+ formatting and opens a panel", async () => {
    const many = Array.from({ length: 101 }, (_, index) => ({ ...unreadNotification, id: index + 1 }));
    mockNotifications(many, 101);
    renderInbox();

    fireEvent.click(await screen.findByRole("button", { name: /Notifications/ }));
    expect(screen.getByText("99+")).toBeInTheDocument();
    expect(screen.getByText("101 unread")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Notifications" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Unread" })).toHaveAttribute("aria-pressed", "false");
  });

  it("filters unread notifications and marks an individual notification read", async () => {
    renderInbox();

    fireEvent.click(await screen.findByRole("button", { name: /Notifications/ }));
    await screen.findByText("1 unread");
    fireEvent.click(screen.getByRole("button", { name: "Unread" }));

    await waitFor(() => expect(screen.queryByText(readNotification.message)).not.toBeInTheDocument());
    expect(screen.getByText(unreadNotification.message)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Mark read" }));
    expect(markNotificationRead).toHaveBeenCalledWith(42);
    await waitFor(() => expect(screen.getByText("No unread notifications")).toBeInTheDocument());
    expect(screen.queryByText(unreadNotification.message)).not.toBeInTheDocument();
  });

  it("marks all notifications read and clears the unread count", async () => {
    renderInbox();

    fireEvent.click(await screen.findByRole("button", { name: /Notifications/ }));
    await screen.findByText("1 unread");
    fireEvent.click(screen.getByRole("button", { name: /Mark all as read/ }));

    expect(markAllNotificationsRead).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText("No unread notifications")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Mark all as read/ })).toBeDisabled();
  });

  it("marks a notification read, closes the panel, and navigates to the correct module", async () => {
    const unreadReport = { ...readNotification, id: 45, isRead: false, readAt: null };
    mockNotifications([unreadReport]);
    const onNavigate = vi.fn();
    renderInbox({ onNavigate });

    fireEvent.click(await screen.findByRole("button", { name: /Notifications/ }));
    await screen.findByText(unreadReport.message);
    fireEvent.click(screen.getByRole("button", { name: /Report generated/ }));

    await waitFor(() => expect(markNotificationRead).toHaveBeenCalledWith(45));
    expect(onNavigate).toHaveBeenCalledWith("reports", { search: "88" });
    expect(screen.queryByRole("dialog", { name: "Notifications" })).not.toBeInTheDocument();
  });

  it("opens the recovery section for recovery request notifications", async () => {
    mockNotifications([recoveryNotification]);
    const onOpenRecovery = vi.fn();
    renderInbox({ onOpenRecovery });

    fireEvent.click(await screen.findByRole("button", { name: /Notifications/ }));
    await screen.findByText(recoveryNotification.message);
    fireEvent.click(screen.getByRole("button", { name: /Recovery request requires action/ }));

    await waitFor(() => expect(onOpenRecovery).toHaveBeenCalled());
    expect(screen.queryByRole("dialog", { name: "Notifications" })).not.toBeInTheDocument();
  });

  it("closes on Escape and outside click and shows a clear empty state", async () => {
    mockNotifications([], 0);
    renderInbox();

    fireEvent.click(await screen.findByRole("button", { name: /Notifications/ }));
    expect(await screen.findByText("No notifications yet.")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Notifications" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Notifications/ }));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("dialog", { name: "Notifications" })).not.toBeInTheDocument();
  });

  it("renders the panel in a body portal so page stacking contexts cannot clip it", async () => {
    const { container } = renderInbox();

    fireEvent.click(await screen.findByRole("button", { name: /Notifications/ }));

    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.querySelector('[role="dialog"][aria-label="Notifications"]')).toBeInTheDocument();
  });

  it("shows an error state and retries loading notifications", async () => {
    vi.mocked(fetchNotifications).mockRejectedValueOnce(new Error("offline"));
    renderInbox();

    fireEvent.click(await screen.findByRole("button", { name: /Notifications/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Notifications could not be loaded.");

    fireEvent.click(screen.getByRole("button", { name: /Retry/ }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.getByText(unreadNotification.message)).toBeInTheDocument();
  });
});
