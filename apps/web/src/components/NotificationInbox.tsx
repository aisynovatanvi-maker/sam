import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle, Bell, Building2, CalendarDays, CheckCheck, ClipboardCheck,
  FileText, LoaderCircle, MessageSquare, RotateCw, ShieldAlert, Wrench, X
} from "lucide-react";
import {
  fetchNotifications, getUnreadNotificationCount, markAllNotificationsRead,
  markNotificationRead, type NotificationItem
} from "../services/notifications.js";

interface NotificationInboxProps {
  refreshKey?: number;
  variant?: "topbar" | "dashboard";
  onOpenInspection?: (inspectionId: number) => void;
  onNavigate?: (page: string, options?: { search?: string; id?: number; status?: string }) => void;
  onOpenRecovery?: () => void;
}

type NotificationFilter = "all" | "unread";

interface NotificationUpdate {
  unreadCount: number;
  readIds?: number[];
  readAll?: boolean;
}

const NOTIFICATION_UPDATE_EVENT = "sam:notifications-updated";

const RELATED_LABELS: Record<string, string> = {
  recovery_request: "Recovery request",
  inspection: "Inspection",
  report: "Report",
  conversation: "Conversation",
  site_visit: "Site visit",
  leave_request: "Leave request",
  client: "Client",
  site: "Site",
  employee: "Employee",
  finding: "Finding",
  corrective_action: "Corrective action"
};

function formatCount(value: number): string {
  return value > 99 ? "99+" : String(value);
}

function formatNotificationTime(value: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  }).format(date)} IST`;
}

function notificationTypeKey(item: NotificationItem): string {
  const type = item.notificationType.toLowerCase();
  const target = item.relatedType?.toLowerCase() ?? "";
  if (type.includes("recovery") || target === "recovery_request") return "recovery";
  if (type === "message" || target === "conversation") return "message";
  if (type.includes("finding") || target === "finding") return "finding";
  if (type.includes("corrective") || target === "corrective_action") return "corrective";
  if (type.includes("report") || target === "report") return "report";
  if (type.includes("visit") || type.includes("schedule") || target === "site_visit") return "visit";
  if (type.includes("inspection") || target === "inspection") return "inspection";
  return "info";
}

function notificationIcon(item: NotificationItem) {
  switch (notificationTypeKey(item)) {
    case "recovery": return <ShieldAlert size={17} />;
    case "message": return <MessageSquare size={17} />;
    case "finding": return <AlertTriangle size={17} />;
    case "corrective": return <Wrench size={17} />;
    case "report": return <FileText size={17} />;
    case "visit": return <CalendarDays size={17} />;
    case "inspection": return <ClipboardCheck size={17} />;
    default: return <Bell size={17} />;
  }
}

function relatedLabel(item: NotificationItem): string | null {
  const type = item.relatedType?.toLowerCase() ?? "";
  const label = RELATED_LABELS[type];
  if (!label) return null;
  return item.relatedId !== null ? `${label} #${item.relatedId}` : label;
}

function hasDestination(item: NotificationItem): boolean {
  if (item.relatedType === "recovery_request") return true;
  if (item.relatedId === null) return item.relatedType === "conversation";
  return ["inspection", "report", "conversation", "site_visit", "leave_request"].includes(item.relatedType ?? "");
}

function broadcastUpdate(detail: NotificationUpdate): void {
  window.dispatchEvent(new CustomEvent<NotificationUpdate>(NOTIFICATION_UPDATE_EVENT, { detail }));
}

export default function NotificationInbox({
  refreshKey = 0,
  variant = "topbar",
  onOpenInspection,
  onNavigate,
  onOpenRecovery
}: NotificationInboxProps) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyIds, setBusyIds] = useState<number[]>([]);
  const [markingAll, setMarkingAll] = useState(false);
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({});
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const panelId = useId();

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const result = await fetchNotifications(false);
      setItems(result.items);
      setUnreadCount(result.unreadCount);
      setError(null);
    } catch {
      setError("Notifications could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCount = useCallback(() => {
    void getUnreadNotificationCount()
      .then((count) => { setUnreadCount(count); setError(null); })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (!active || document.hidden) return;
      if (open) void loadList();
      else loadCount();
    };
    refresh();
    const timer = window.setInterval(refresh, open ? 30000 : 60000);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [open, refreshKey, loadList, loadCount]);

  useEffect(() => {
    const handleUpdate = (event: Event) => {
      const detail = (event as CustomEvent<NotificationUpdate>).detail;
      if (!detail || typeof detail.unreadCount !== "number") return;
      setUnreadCount(detail.unreadCount);
      setItems((current) => current.map((item) => {
        if (item.isRead || (!detail.readAll && !detail.readIds?.includes(item.id))) return item;
        return { ...item, isRead: true, readAt: item.readAt ?? new Date().toISOString() };
      }));
    };
    window.addEventListener(NOTIFICATION_UPDATE_EVENT, handleUpdate);
    return () => window.removeEventListener(NOTIFICATION_UPDATE_EVENT, handleUpdate);
  }, []);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const compact = typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 700px)").matches
      : window.innerWidth <= 700;
    const width = Math.min(compact ? 420 : 512, Math.max(240, window.innerWidth - 24));
    const top = Math.max(12, rect.bottom + 8);
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width));
    const maxHeight = Math.max(180, window.innerHeight - top - 16);
    setPanelStyle({ top, left, width, maxHeight });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const visibleItems = useMemo(
    () => filter === "unread" ? items.filter((item) => !item.isRead) : items,
    [filter, items]
  );

  async function markRead(id: number): Promise<void> {
    const item = items.find((entry) => entry.id === id);
    if (!item || item.isRead || busyIds.includes(id)) return;
    setBusyIds((current) => [...current, id]);
    try {
      const nextCount = await markNotificationRead(id);
      const count = typeof nextCount === "number" ? nextCount : Math.max(0, unreadCount - 1);
      setUnreadCount(count);
      setItems((current) => current.map((entry) => entry.id === id
        ? { ...entry, isRead: true, readAt: entry.readAt ?? new Date().toISOString() }
        : entry));
      broadcastUpdate({ unreadCount: count, readIds: [id] });
    } catch {
      setError("This notification could not be marked as read.");
    } finally {
      setBusyIds((current) => current.filter((value) => value !== id));
    }
  }

  async function markAllRead(): Promise<void> {
    if (unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      const nextCount = await markAllNotificationsRead();
      const count = typeof nextCount === "number" ? nextCount : 0;
      setUnreadCount(count);
      setItems((current) => current.map((item) => ({
        ...item,
        isRead: true,
        readAt: item.readAt ?? new Date().toISOString()
      })));
      broadcastUpdate({ unreadCount: count, readAll: true });
    } catch {
      setError("Notifications could not be marked as read.");
    } finally {
      setMarkingAll(false);
    }
  }

  function openNotification(item: NotificationItem): void {
    if (!item.isRead) void markRead(item.id);
    if (!hasDestination(item)) return;
    setOpen(false);
    if (item.relatedType === "recovery_request") {
      onOpenRecovery?.();
      return;
    }
    if (item.relatedType === "inspection" && item.relatedId !== null) {
      if (onOpenInspection) onOpenInspection(item.relatedId);
      else onNavigate?.("admin-submitted-inspections", { id: item.relatedId });
      return;
    }
    if (item.relatedType === "report" && item.relatedId !== null) {
      onNavigate?.("reports", { search: String(item.relatedId) });
      return;
    }
    if (item.relatedType === "conversation") {
      onNavigate?.("messages", item.relatedId !== null ? { id: item.relatedId } : undefined);
      return;
    }
    if (item.relatedType === "site_visit" && item.relatedId !== null) {
      onNavigate?.("schedule", { search: String(item.relatedId) });
      return;
    }
    if (item.relatedType === "leave_request" && item.relatedId !== null) {
      onNavigate?.("leave", { id: item.relatedId });
    }
  }

  const panel = (
    <section
      ref={panelRef}
      id={panelId}
      className={`sam-notification-panel ${variant === "dashboard" ? "sam-notification-panel-dashboard" : ""}`}
      role="dialog"
      aria-label="Notifications"
      style={panelStyle}
    >
      <header className="sam-notification-head">
        <div className="sam-notification-heading">
          <span className="sam-notification-heading-icon"><Bell size={18} /></span>
          <div className="sam-notification-heading-text">
            <h2>Notifications</h2>
            <p>{unreadCount > 0 ? `${unreadCount} unread` : "No unread notifications"}</p>
          </div>
        </div>
        <div className="sam-notification-head-actions">
          <button
            type="button"
            className="sam-btn-secondary sam-btn-xs"
            disabled={unreadCount === 0 || markingAll}
            onClick={() => void markAllRead()}
          >
            <CheckCheck size={14} /> {markingAll ? "Marking…" : "Mark all as read"}
          </button>
          <button type="button" className="sam-notification-close" aria-label="Close notifications" onClick={() => setOpen(false)}>
            <X size={16} />
          </button>
        </div>
      </header>
      <div className="sam-notification-tabs" aria-label="Notification filters">
        <button
          type="button"
          className={filter === "all" ? "active" : ""}
          aria-label="All"
          aria-pressed={filter === "all"}
          onClick={() => setFilter("all")}
        >
          All <span>{items.length}</span>
        </button>
        <button
          type="button"
          className={filter === "unread" ? "active" : ""}
          aria-label="Unread"
          aria-pressed={filter === "unread"}
          onClick={() => setFilter("unread")}
        >
          Unread <span>{unreadCount}</span>
        </button>
      </div>
      {error ? (
        <div className="sam-notification-error" role="alert">
          <AlertTriangle size={15} />
          <span>{error}</span>
          <button type="button" onClick={() => void (open ? loadList() : loadCount())}>
            <RotateCw size={13} /> Retry
          </button>
        </div>
      ) : null}
      <div className="sam-notification-scroll">
        {loading && items.length === 0 ? (
          <div className="sam-notification-state"><LoaderCircle size={20} className="sam-spin" /><span>Loading notifications…</span></div>
        ) : visibleItems.length === 0 ? (
          <div className="sam-notification-state">
            <Bell size={22} />
            <p>{filter === "unread" ? "No unread notifications." : "No notifications yet."}</p>
            <small>New activity will appear here as it happens.</small>
          </div>
        ) : (
          <div className="sam-notification-list">
            {visibleItems.map((item) => {
              const related = relatedLabel(item);
              const busy = busyIds.includes(item.id);
              return (
                <article key={item.id} className={`sam-notification-item ${item.isRead ? "" : "unread"} ${busy ? "busy" : ""}`}>
                  <button type="button" className="sam-notification-item-main" onClick={() => openNotification(item)}>
                    <span className={`sam-notification-icon ${notificationTypeKey(item)}`}>{notificationIcon(item)}</span>
                    <span className="sam-notification-body">
                      <span className="sam-notification-title-line">
                        <strong>{item.title}</strong>
                        {item.isRead ? null : <span className="sam-notification-dot" aria-label="Unread" />}
                      </span>
                      <span className="sam-notification-message">{item.message}</span>
                      <span className="sam-notification-meta">
                        {related ? <span className="sam-notification-related"><Building2 size={12} /> {related}</span> : null}
                        <time dateTime={item.createdAt}>{formatNotificationTime(item.createdAt)}</time>
                      </span>
                    </span>
                  </button>
                  {item.isRead ? null : (
                    <div className="sam-notification-item-footer">
                      <button type="button" className="sam-notification-mark" disabled={busy} onClick={() => void markRead(item.id)}>
                        {busy ? "Marking…" : "Mark read"}
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );

  return (
    <div className={`sam-notification-inbox ${variant === "dashboard" ? "sam-notification-inbox-dashboard" : ""}`}>
      <button
        ref={triggerRef}
        type="button"
        className={variant === "dashboard" ? "adash-btn adash-notification-trigger" : "sam-notification-trigger"}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        <Bell size={15} />
        <span>Notifications</span>
        {unreadCount > 0 ? (
          <span className="sam-notification-count" aria-label={`${unreadCount} unread notifications`}>{formatCount(unreadCount)}</span>
        ) : null}
      </button>
      {open ? createPortal(panel, document.body) : null}
    </div>
  );
}
