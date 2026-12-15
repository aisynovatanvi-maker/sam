import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  Activity, AlertCircle, CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight,
  ClipboardList, Download, Eye, FileText, Filter, ListChecks, Plus,
  RefreshCw, Users, X, XCircle
} from "lucide-react";
import {
  cancelLeaveRequest, decideLeaveRequest, downloadLeavesCsv, getLeaveApprovals, getLeaveAvailability,
  getLeaveCalendar, getLeaveWorkspaceOverview, getSchedulingConflicts, listLeaveTypes,
  submitLeaveRequest, withdrawLeaveRequest,
  type LeaveAvailabilityResult, type LeaveCalendarGroup, type LeaveCalendarResult,
  type LeaveConflictResult, type LeaveRequestItem, type LeaveSortBy, type LeaveSortDirection,
  type LeaveStatus, type LeaveWorkspaceOverview
} from "../services/leave-workspace.js";
import { listEmployees, type Employee } from "../services/employees.js";

type LeaveTab = "overview" | "calendar" | "directory" | "approvals" | "availability";
type PermissionChecker = (permission: string) => boolean;

interface LeaveModuleProps {
  hasPermission: PermissionChecker;
  search: string;
  onSearchChange: (value: string) => void;
  onNotification: (message: string) => void;
  employeeId?: number | null;
  onNavigateToSchedule?: () => void;
}

const statusOptions: Array<[LeaveStatus, string]> = [
  ["all", "All statuses"], ["pending", "Pending"], ["approved", "Approved"],
  ["rejected", "Rejected"], ["withdrawn", "Withdrawn/Cancelled"]
];

const sortOptions: Array<[LeaveSortBy, string]> = [
  ["createdAt", "Recently submitted"], ["startDate", "Start date"], ["endDate", "End date"],
  ["employeeName", "Employee"], ["leaveType", "Leave type"], ["status", "Status"]
];

const tabs: Array<[LeaveTab, string]> = [
  ["overview", "Overview"], ["calendar", "Calendar"], ["directory", "Request Directory"],
  ["approvals", "Approvals"], ["availability", "Availability"]
];

const emptyForm = { employeeId: "", leaveType: "annual", startDate: "", endDate: "", reason: "" };

function formatDate(value: unknown): string {
  if (!value) return "ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·";
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
}

function formatDateTime(value: unknown): string {
  if (!value) return "ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·";
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function inputDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function calendarRange(group: LeaveCalendarGroup, anchor: Date): { from: string; to: string } {
  if (group === "day") {
    const day = inputDate(anchor);
    return { from: day, to: day };
  }
  if (group === "week") {
    const start = new Date(anchor);
    const offset = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - offset);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    return { from: inputDate(start), to: inputDate(end) };
  }
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  return { from: inputDate(start), to: inputDate(end) };
}

function shiftAnchor(group: LeaveCalendarGroup, anchor: Date, direction: -1 | 1): Date {
  const next = new Date(anchor);
  if (group === "day") next.setDate(next.getDate() + direction);
  else if (group === "week") next.setDate(next.getDate() + direction * 7);
  else next.setMonth(next.getMonth() + direction);
  return next;
}

function StatusBadge({ status }: { status: string }) {
  return <span className={`lm-status lm-status-${status}`}>{status === "withdrawn" ? "cancelled" : status}</span>;
}

function Section({ title, icon, children, action, description }: { title: string; icon: ReactNode; children: ReactNode; action?: ReactNode; description?: string }) {
  return (
    <section className="lm-card">
      <div className="lm-card-header">
        <h3>{icon}{title}</h3>
        {action}
      </div>
      {description ? <p className="lm-card-sub">{description}</p> : null}
      {children}
    </section>
  );
}

export default function LeaveModule({ hasPermission, search, onSearchChange, onNotification, employeeId, onNavigateToSchedule }: LeaveModuleProps) {
  const canReadAll = hasPermission("leave.read");
  const canReadSelf = hasPermission("leave.read_self");
  const canSubmit = hasPermission("leave.create");
  const canDecide = hasPermission("leave.decide");
  const canManageAvailability = hasPermission("availability.manage") || hasPermission("availability.manage_self");
  const canView = canReadAll || canReadSelf;
  const [tab, setTab] = useState<LeaveTab>("overview");
  const [status, setStatus] = useState<LeaveStatus>("all");
  const [leaveType, setLeaveType] = useState("");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(employeeId ? String(employeeId) : "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sortBy, setSortBy] = useState<LeaveSortBy>("createdAt");
  const [sortDir, setSortDir] = useState<LeaveSortDirection>("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [overview, setOverview] = useState<LeaveWorkspaceOverview | null>(null);
  const [calendar, setCalendar] = useState<LeaveCalendarResult | null>(null);
  const [approvals, setApprovals] = useState<LeaveRequestItem[]>([]);
  const [availability, setAvailability] = useState<LeaveAvailabilityResult | null>(null);
  const [types, setTypes] = useState<string[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [calendarGroup, setCalendarGroup] = useState<LeaveCalendarGroup>("month");
  const [anchor, setAnchor] = useState<Date>(new Date());
  const [decisionNotes, setDecisionNotes] = useState<Record<number, string>>({});
  const [conflict, setConflict] = useState<LeaveConflictResult | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const baseQuery = useMemo(() => ({
    q: search || undefined,
    employeeId: selectedEmployeeId ? Number(selectedEmployeeId) : undefined,
    status,
    leaveType: leaveType || undefined,
    from: from || undefined,
    to: to || undefined,
    sortBy,
    sortDir,
    page,
    pageSize
  }), [search, selectedEmployeeId, status, leaveType, from, to, sortBy, sortDir, page, pageSize]);

  const loadOverview = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError(null);
    try {
      const result = await getLeaveWorkspaceOverview(baseQuery);
      setOverview(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load leave workspace.");
    } finally {
      setLoading(false);
    }
  }, [baseQuery, canView]);

  useEffect(() => { void loadOverview(); }, [loadOverview, refreshKey]);

  useEffect(() => {
    if (!canView) return;
    void listLeaveTypes().then(setTypes).catch(() => setTypes([]));
    if (canReadAll) void listEmployees("").then(setEmployees).catch(() => setEmployees([]));
  }, [canView, canReadAll, refreshKey]);

  useEffect(() => {
    if (!canView || tab !== "calendar") return;
    const range = calendarRange(calendarGroup, anchor);
    void getLeaveCalendar({ ...baseQuery, ...range, groupBy: calendarGroup })
      .then(setCalendar)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Failed to load leave calendar."));
  }, [baseQuery, calendarGroup, anchor, canView, tab, refreshKey]);

  useEffect(() => {
    if (!canView || tab !== "approvals") return;
    void getLeaveApprovals(baseQuery)
      .then((result) => setApprovals(result.items))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Failed to load approvals."));
  }, [baseQuery, canView, tab, refreshKey]);

  useEffect(() => {
    if (!canView || tab !== "availability") return;
    const query = { ...baseQuery, employeeId: canReadAll ? (selectedEmployeeId ? Number(selectedEmployeeId) : undefined) : employeeId ?? undefined };
    void getLeaveAvailability(query)
      .then(setAvailability)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Failed to load availability."));
  }, [baseQuery, canReadAll, canView, employeeId, selectedEmployeeId, tab, refreshKey]);

  useEffect(() => {
    if (!canView || !form.employeeId) { setConflict(null); return; }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getSchedulingConflicts({
        employeeId: Number(form.employeeId || selectedEmployeeId || employeeId || 0),
        startDate: form.startDate,
        endDate: form.endDate,
        startTime: `${form.startDate}T00:00:00`,
        endTime: `${form.endDate}T23:59:59`
      }).then((result) => { if (!cancelled) setConflict(result); }).catch(() => { if (!cancelled) setConflict(null); });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [form.employeeId, form.startDate, form.endDate, canView, selectedEmployeeId, employeeId]);

  const refresh = () => setRefreshKey((key) => key + 1);

  async function submitForm(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (form.endDate < form.startDate) { onNotification("End date must be on or after the start date."); return; }
    setSubmitting(true);
    try {
      const created = await submitLeaveRequest({
        leaveType: form.leaveType,
        startDate: form.startDate,
        endDate: form.endDate,
        reason: form.reason
      });
      onNotification(`Leave request #${created.id} submitted for approval.`);
      setForm(emptyForm);
      refresh();
    } catch (err) {
      onNotification(err instanceof Error ? err.message : "Failed to submit leave request.");
    } finally {
      setSubmitting(false);
    }
  }

  async function decide(id: number, decision: "approved" | "rejected"): Promise<void> {
    setBusyId(id);
    try {
      const updated = await decideLeaveRequest(id, decision, decisionNotes[id] ?? "");
      onNotification(`Request #${id} ${updated.status}.`);
      setDecisionNotes((current) => ({ ...current, [id]: "" }));
      refresh();
    } catch (err) {
      onNotification(err instanceof Error ? err.message : "Failed to update request.");
    } finally {
      setBusyId(null);
    }
  }

  async function withdraw(id: number): Promise<void> {
    setBusyId(id);
    try {
      await withdrawLeaveRequest(id);
      onNotification(`Request #${id} withdrawn.`);
      refresh();
    } catch (err) {
      onNotification(err instanceof Error ? err.message : "Failed to withdraw request.");
    } finally {
      setBusyId(null);
    }
  }

  async function cancelApproved(id: number): Promise<void> {
    setBusyId(id);
    try {
      await cancelLeaveRequest(id, decisionNotes[id] ?? "");
      onNotification(`Request #${id} cancelled; its dates are available again for scheduling.`);
      refresh();
    } catch (err) {
      onNotification(err instanceof Error ? err.message : "Failed to cancel request.");
    } finally {
      setBusyId(null);
    }
  }

  async function exportCsv(): Promise<void> {
    try {
      await downloadLeavesCsv(baseQuery);
      onNotification("Filtered leave export downloaded.");
    } catch (err) {
      onNotification(err instanceof Error ? err.message : "Failed to export leave requests.");
    }
  }

  function resetFilters(): void {
    onSearchChange("");
    setStatus("all");
    setLeaveType("");
    setSelectedEmployeeId(employeeId ? String(employeeId) : "");
    setFrom("");
    setTo("");
    setSortBy("createdAt");
    setSortDir("desc");
    setPage(1);
  }

  if (!canView) {
    return <section className="lm-card lm-no-access"><AlertCircle /> You do not have permission to view leave information.</section>;
  }

  const visibleTabs = tabs.filter(([key]) => (
    key !== "approvals" || canReadAll || canDecide
  ));

  return (
    <div className="lm-page adash">
      <section className="adash-hero lm-header">
        <div className="adash-hero-copy">
          <p className="adash-eyebrow">Leave management workspace</p>
          <h1>Leave Management</h1>
          <p className="adash-sub">Submit and review leave requests, plan workforce availability, and keep auditor schedules aligned with approved time off.</p>
        </div>
        <div className="adash-hero-actions">
          <div className="adash-action-row">
            <button type="button" className="adash-btn" onClick={refresh}><RefreshCw size={15} /> Refresh</button>
            {canSubmit ? <button type="button" className="adash-btn adash-btn-primary" onClick={() => { setTab("directory"); document.getElementById("lm-submit")?.scrollIntoView({ behavior: "smooth" }); }}><Plus size={15} /> New request</button> : null}
          </div>
        </div>
      </section>

      {error ? <div className="lm-alert" role="alert"><AlertCircle /> {error}</div> : null}

      <nav className="lm-tabs" aria-label="Leave management sections">
        {visibleTabs.map(([key, label]) => (
          <button type="button" key={key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>{label}</button>
        ))}
      </nav>

      {tab === "overview" ? (
        <>
          <section className="lm-kpi-grid">
            {[
              { label: "Total Requests", value: overview?.kpis.totalRequests, icon: <ClipboardList />, tone: "blue" },
              { label: "Pending", value: overview?.kpis.pendingRequests, icon: <Activity />, tone: "amber" },
              { label: "Approved", value: overview?.kpis.approvedRequests, icon: <CheckCircle2 />, tone: "green" },
              { label: "Rejected", value: overview?.kpis.rejectedRequests, icon: <XCircle />, tone: "red" },
              { label: "On Leave Today", value: overview?.kpis.employeesOnLeaveToday, icon: <Users />, tone: "purple" },
              { label: "Upcoming Approved", value: overview?.kpis.upcomingApproved, icon: <CalendarDays />, tone: "teal" }
            ].map((card) => (
              <button type="button" key={card.label} className={`lm-kpi lm-kpi-${card.tone}`} onClick={() => { setStatus(card.label === "Pending" ? "pending" : card.label === "Approved" ? "approved" : card.label === "Rejected" ? "rejected" : "all"); setTab("directory"); }}>
                <span className="lm-kpi-icon">{card.icon}</span>
                <strong>{loading ? "ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·Ã¢·¬Å¾Ã‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·Ã¢·¬Å¾Ã‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·Ã¢·¬Å¾Ã‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã‚·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·" : card.value ?? 0}</strong>
                <span>{card.label}</span>
              </button>
            ))}
          </section>

          <div className="lm-overview-grid">
            <Section title="Metric definitions" icon={<FileText />}>
              <div className="lm-definitions">
                {(overview?.definitions ?? []).map((definition) => (
                  <div key={definition.label}><strong>{definition.label}</strong><span>{definition.description}</span></div>
                ))}
              </div>
              <div className="lm-capability-note">
                <strong>Current dataset scope</strong>
                <p>Leave balances, half-day leave, configured working-day policies, and document attachments are not configured. Durations use inclusive calendar days.</p>
              </div>
            </Section>
            <Section title="Recent leave activity" icon={<Activity />} action={<button type="button" className="lm-link" onClick={() => setTab("directory")}>View directory</button>}>
              {(overview?.items ?? []).length === 0 ? <p className="lm-empty">No leave records match the current filters.</p> : (
                <div className="lm-list">
                  {overview?.items.slice(0, 6).map((item) => (
                    <article className="lm-list-row" key={item.id}>
                       <div><strong>{item.employeeName || `#${item.employeeId}`}</strong><span>{item.leaveType} · {item.durationDays} day(s)</span></div>
                       <div><span>{formatDate(item.startDate)} — {formatDate(item.endDate)}</span><StatusBadge status={item.status} /></div>
                    </article>
                  ))}
                </div>
              )}
            </Section>
          </div>
        </>
      ) : null}

      {tab === "calendar" ? (
        <Section
          title={`${calendarGroup === "month" ? "Monthly" : calendarGroup === "week" ? "Weekly" : "Daily"} leave calendar`}
          icon={<CalendarDays />}
          action={
            <div className="lm-calendar-controls">
              <div className="lm-segmented">
                {(["month", "week", "day"] as LeaveCalendarGroup[]).map((group) => (
                  <button type="button" key={group} className={calendarGroup === group ? "active" : ""} onClick={() => setCalendarGroup(group)}>{group}</button>
                ))}
              </div>
              <button type="button" className="lm-icon-button" aria-label="Previous period" onClick={() => setAnchor(shiftAnchor(calendarGroup, anchor, -1))}><ChevronLeft /></button>
              <button type="button" className="lm-button lm-button-ghost" onClick={() => setAnchor(new Date())}>Today</button>
              <button type="button" className="lm-icon-button" aria-label="Next period" onClick={() => setAnchor(shiftAnchor(calendarGroup, anchor, 1))}><ChevronRight /></button>
            </div>
          }
        >
          <p className="lm-subtle">{calendar ? `${formatDate(calendar.from)} to ${formatDate(calendar.to)}` : "Loading calendarÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·Ã¢·¬Å¾Ã‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·Ã¢·¬Å¾Ã‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·Ã¢·¬Å¾Ã‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã‚·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·"}</p>
          <div className={`lm-calendar-grid lm-calendar-${calendarGroup}`}>
            {(calendar?.buckets ?? []).map((bucket) => (
              <article className="lm-calendar-cell" key={bucket.key}>
                <header><strong>{bucket.label}</strong><span>{bucket.count}</span></header>
                {bucket.items.length === 0 ? <p className="lm-empty">No leave</p> : bucket.items.map((item) => (
                  <div className={`lm-calendar-event lm-calendar-event-${item.status}`} key={item.id}>
                    <strong>{item.employeeName || `#${item.employeeId}`}</strong>
                    <span>{item.leaveType} · {item.durationDays}d</span>
                  </div>
                ))}
              </article>
            ))}
          </div>
        </Section>
      ) : null}

      {tab === "directory" ? (
        <>
          <Section title="Filters" icon={<Filter />}>
            <div className="lm-filter-grid">
              <label>Search<input value={search} onChange={(event) => { onSearchChange(event.target.value); setPage(1); }} placeholder="Employee, type, reason" /></label>
              {canReadAll ? (
                <label>Employee<select value={selectedEmployeeId} onChange={(event) => { setSelectedEmployeeId(event.target.value); setPage(1); }}>
                  <option value="">All employees</option>
                  {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName}</option>)}
                </select></label>
              ) : null}
              <label>Status<select value={status} onChange={(event) => { setStatus(event.target.value as LeaveStatus); setPage(1); }}>
                {statusOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select></label>
              <label>Leave type<select value={leaveType} onChange={(event) => { setLeaveType(event.target.value); setPage(1); }}>
                <option value="">All leave types</option>
                {types.map((type) => <option key={type} value={type}>{type}</option>)}
              </select></label>
              <label>From<input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} /></label>
              <label>To<input type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} /></label>
              <label>Sort<select value={sortBy} onChange={(event) => setSortBy(event.target.value as LeaveSortBy)}>
                {sortOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select></label>
              <label>Direction<select value={sortDir} onChange={(event) => setSortDir(event.target.value as LeaveSortDirection)}>
                <option value="desc">Descending</option><option value="asc">Ascending</option>
              </select></label>
            </div>
            <div className="lm-actions">
              <button type="button" className="lm-button lm-button-ghost" onClick={resetFilters}><X /> Reset</button>
              <button type="button" className="lm-button lm-button-secondary" onClick={() => void exportCsv()}><Download /> Export CSV</button>
            </div>
          </Section>

          <Section title="Leave request directory" icon={<ListChecks />} action={<span className="lm-count">{overview?.total ?? 0} records</span>}>
            <div className="lm-table-wrap">
              <table className="lm-table">
                <thead><tr><th>Request</th><th>Employee</th><th>Leave</th><th>Dates</th><th>Duration</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  {(overview?.items ?? []).length === 0 ? <tr><td colSpan={7}><p className="lm-empty">No leave requests found.</p></td></tr> : overview?.items.map((item: LeaveRequestItem) => (
                    <tr key={item.id}>
                      <td><strong>#{item.id}</strong><span>{formatDateTime(item.createdAt)}</span></td>
                      <td><strong>{item.employeeName || `#${item.employeeId}`}</strong><span>{item.employeeCode || item.department || "Employee"}</span></td>
                      <td><strong>{item.leaveType}</strong><span>{item.reason}</span></td>
                      <td>{formatDate(item.startDate)} — {formatDate(item.endDate)}</td>
                      <td>{item.durationDays} day(s)</td>
                      <td><StatusBadge status={item.status} /></td>
                      <td>
                        <div className="lm-row-actions">
                          {item.status === "pending" && hasPermission("leave.create") ? <button type="button" className="lm-button lm-button-xs" disabled={busyId === item.id} onClick={() => void withdraw(item.id)}>Withdraw</button> : null}
                          {(item.status === "pending" || item.status === "approved") && canDecide ? <button type="button" className="lm-button lm-button-xs lm-button-danger-ghost" disabled={busyId === item.id} onClick={() => void cancelApproved(item.id)}>Cancel</button> : null}
                          {onNavigateToSchedule ? <button type="button" className="lm-button lm-button-xs lm-button-ghost" onClick={onNavigateToSchedule}><Eye /> Schedule</button> : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="lm-pagination">
              <button type="button" className="lm-button lm-button-ghost" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}><ChevronLeft /> Previous</button>
              <span>Page {overview?.page ?? page} of {Math.max(1, Math.ceil((overview?.total ?? 0) / pageSize))}</span>
              <button type="button" className="lm-button lm-button-ghost" disabled={page >= Math.ceil((overview?.total ?? 0) / pageSize)} onClick={() => setPage((value) => value + 1)}>Next <ChevronRight /></button>
              <select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}><option value={10}>10 / page</option><option value={25}>25 / page</option><option value={50}>50 / page</option></select>
            </div>
          </Section>

          {canSubmit ? (
            <Section title="Submit leave request" icon={<Plus />}>
              <form className="lm-form" id="lm-submit" onSubmit={(event) => void submitForm(event)}>
                {canReadAll ? (
                  <label>Employee
                    <select value={form.employeeId || selectedEmployeeId || employeeId || ""} onChange={(event) => setForm({ ...form, employeeId: event.target.value })} required>
                      <option value="">Select employee</option>
                      {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName}</option>)}
                    </select>
                  </label>
                ) : null}
                <label>Leave type<input value={form.leaveType} onChange={(event) => setForm({ ...form, leaveType: event.target.value })} required maxLength={50} /></label>
                <label>Start date<input type="date" value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value })} required /></label>
                <label>End date<input type="date" value={form.endDate} onChange={(event) => setForm({ ...form, endDate: event.target.value })} required /></label>
                <label className="lm-form-wide">Reason<textarea value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} required maxLength={2000} /></label>
                {conflict?.hasApprovedLeaveConflict ? <div className="lm-alert lm-alert-warning" role="status">This date range overlaps approved leave for the selected employee.</div> : null}
                {conflict?.hasVisitConflict ? <div className="lm-alert lm-alert-warning" role="status">A scheduled visit already exists in this date range.</div> : null}
                <div className="lm-actions lm-form-wide"><button type="submit" className="lm-button lm-button-primary" disabled={submitting}>{submitting ? "SubmittingÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·Ã¢·¬Å¾Ã‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·Ã¢·¬Å¾Ã‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·Ã¢·¬Å¾Ã‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã‚·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·" : "Submit request"}</button></div>
              </form>
            </Section>
          ) : null}
        </>
      ) : null}

      {tab === "approvals" ? (
        <Section title="Pending approvals" icon={<Check />} action={<span className="lm-count">{approvals.length} waiting</span>}>
          {approvals.length === 0 ? <p className="lm-empty">There are no pending leave requests.</p> : (
            <div className="lm-approval-grid">
              {approvals.map((item) => (
                <article className="lm-approval-card" key={item.id}>
                  <header><strong>{item.employeeName || `#${item.employeeId}`}</strong><span>#{item.id}</span></header>
                  <div className="lm-approval-meta">
                    <div><span>Leave</span><strong>{item.leaveType}</strong></div>
                    <div><span>Dates</span><strong>{formatDate(item.startDate)} — {formatDate(item.endDate)}</strong></div>
                    <div><span>Duration</span><strong>{item.durationDays} day(s)</strong></div>
                  </div>
                  <p>{item.reason}</p>
                  {canDecide ? (
                    <>
                      <input aria-label={`Decision note for request ${item.id}`} placeholder="Decision note (optional)" value={decisionNotes[item.id] ?? ""} onChange={(event) => setDecisionNotes((current) => ({ ...current, [item.id]: event.target.value }))} />
                      <div className="lm-actions">
                        <button type="button" className="lm-button lm-button-primary" disabled={busyId === item.id} onClick={() => void decide(item.id, "approved")}><Check /> Approve</button>
                        <button type="button" className="lm-button lm-button-danger" disabled={busyId === item.id} onClick={() => void decide(item.id, "rejected")}><X /> Reject</button>
                      </div>
                    </>
                  ) : <p className="lm-subtle">Read-only: you do not have decision permission.</p>}
                </article>
              ))}
            </div>
          )}
        </Section>
      ) : null}

      {tab === "availability" ? (
        <div className="lm-availability-workspace">
          <Section title="Workforce Availability" icon={<Users />}>
            <div className="lm-availability-summary">
              <div className="lm-kpi"><span>Employees on Leave Today</span><strong>{(overview?.kpis?.employeesOnLeaveToday ?? 0).toLocaleString("en-IN")}</strong></div>
              <div className="lm-kpi"><span>Manual Availability Records</span><strong>{(availability?.manual ?? []).length.toLocaleString("en-IN")}</strong></div>
              <div className="lm-kpi"><span>Approved Leave Blocks</span><strong>{(availability?.leaveBlocks ?? []).length.toLocaleString("en-IN")}</strong></div>
            </div>
            <div className="lm-availability-filters">
              <label>Employee
                <select value={selectedEmployeeId} onChange={(e) => setSelectedEmployeeId(e.target.value)}>
                  <option value="">All employees</option>
                  {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName}</option>)}
                </select>
              </label>
              <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
              <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
              <button type="button" className="adash-btn adash-btn-xs" onClick={() => { setSelectedEmployeeId(""); setFrom(""); setTo(""); }}>Reset</button>
            </div>
            <div className="lm-availability-legend">
              <span className="lm-legend lm-legend-available">Available</span>
              <span className="lm-legend lm-legend-unavailable">Unavailable</span>
              <span className="lm-legend lm-legend-leave">Approved Leave</span>
              <span className="lm-legend lm-legend-none">No Record</span>
            </div>
          </Section>
          <Section title="Manual Availability" icon={<CalendarDays />} description="Availability records configured manually for employees.">
            {(availability?.manual ?? []).length === 0 ? (
              <div className="lm-empty-state"><CalendarDays size={28} /><h4>No manual availability records</h4><p>There are currently no manually configured availability records for the selected date range.</p></div>
            ) : (
              <div className="lm-table-wrap">
                <table className="adash-table lm-table">
                  <thead><tr><th>Employee</th><th>Date</th><th>Start Time</th><th>End Time</th><th>Availability</th><th>Notes</th></tr></thead>
                  <tbody>
                    {(availability?.manual ?? []).map((item) => (
                      <tr key={`manual-${item.id}`}>
                        <td>{item.employeeName || `#${item.employeeId}`}</td>
                        <td>{formatDate(item.from)}</td>
                        <td>{new Date(item.from).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>
                        <td>{new Date(item.to).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>
                        <td><StatusBadge status={item.status} /></td>
                        <td>{item.notes || "ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·Ã¢·¬Å¾Ã‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã‚·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬·Ãƒ·Ã¢·š·Ã¢·ž·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·šÃ‚·ÃƒÆ’Ã‚·Ãƒ·Ã¢·š·Ã…·Ãƒ·šÃ‚·ÃƒÆ’Ã¢·¬·Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·ÃƒÆ’Ã†·™Ãƒ· Ã¢·¬·¢ÃƒÆ’Ã‚·Ãƒ·Ã¢·¬Å¡Ã‚·Ãƒ·¦Ã‚·ÃƒÆ’Ã†·™Ãƒ·Ã¢·š·Ã…·ÃƒÆ’Ã¢·¬Å¡Ãƒ·šÃ‚·"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
          <Section title="Blocked by Approved Leave" icon={<XCircle />} description="Employee availability automatically reflects approved leave requests.">
            {(availability?.leaveBlocks ?? []).length === 0 ? (
              <div className="lm-empty-state"><XCircle size={28} /><h4>No approved leave blocks</h4><p>No employees have approved leave during the selected date range.</p></div>
            ) : (
              <div className="lm-table-wrap">
                <table className="adash-table lm-table">
                  <thead><tr><th>Employee</th><th>From Date</th><th>To Date</th><th>Leave Status</th></tr></thead>
                  <tbody>
                    {(availability?.leaveBlocks ?? []).map((item) => (
                      <tr key={`leave-${item.id}`}>
                        <td>{item.employeeName || `#${item.employeeId}`}</td>
                        <td>{formatDate(item.from)}</td>
                        <td>{formatDate(item.to)}</td>
                        <td><span className="lm-status lm-status-approved">Approved</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
          {canManageAvailability ? <p className="lm-subtle">Availability records remain managed through the employee availability endpoints; approved leave is derived from leave requests.</p> : null}
        </div>
      ) : null}
    </div>
  );
}
