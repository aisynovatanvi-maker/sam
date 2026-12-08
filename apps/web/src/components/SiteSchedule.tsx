import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowRight, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Download,
  Info, PlayCircle, Plus, Search, XCircle, Ban, ClipboardList, RotateCcw
} from "lucide-react";
import type { Employee } from "../services/employees.js";
import { getSchedulingConflicts, type LeaveConflictResult } from "../services/leave-workspace.js";
import type { Client, Site } from "../services/registry.js";
import {
  exportScheduleCsv, getScheduleVisitDetails, getScheduleWorkspace,
  type ScheduleStatus, type ScheduleStatusFilter, type ScheduleVisitDetails,
  type ScheduleWorkspace, type ScheduleWorkspaceParams
} from "../services/schedule-workspace.js";
import { cancelVisit, createAssignment, createVisit, updateVisit, type Visit } from "../services/scheduling.js";

export interface SiteScheduleProps {
  hasPermission: (permission: string) => boolean;
  clients: Client[];
  sites: Site[];
  employees: Employee[];
  initialSiteId?: number | null;
  initialSearch?: string;
  initialStatus?: ScheduleStatusFilter;
  createRequestKey?: number;
  onCloseCreate?: () => void;
  onFormExit?: (outcome: "cancel" | "saved") => void;
  onVisitsChange?: () => Promise<void> | void;
}

type CalendarMode = "day" | "week" | "month";
type EditableVisit = { visit: Visit; start: string; end: string; status: ScheduleStatus; purpose: string; notes: string };

const STATUS_LABELS: Record<ScheduleStatus, string> = {
  scheduled: "Scheduled", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled", no_show: "No show"
};
const ALL_STATUSES: ScheduleStatus[] = ["scheduled", "in_progress", "completed", "cancelled", "no_show"];
const STATUS_TRANSITIONS: Record<ScheduleStatus, ScheduleStatus[]> = {
  scheduled: ["scheduled", "in_progress", "completed", "cancelled", "no_show"],
  in_progress: ["in_progress", "completed", "cancelled", "no_show"],
  completed: ["completed"], cancelled: ["cancelled"], no_show: ["no_show"]
};
const EMPTY_CREATE_FORM = { clientId: "", siteId: "", employeeId: "", purpose: "", plannedStart: "", plannedEnd: "", notes: "" };

function isoDate(date: Date): string { return date.toISOString().slice(0, 10); }
function utcDate(value: string): Date {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}
function addUtcDays(date: Date, days: number): Date { return new Date(date.getTime() + days * 86_400_000); }
function mondayOf(date: Date): Date { return addUtcDays(date, -((date.getUTCDay() + 6) % 7)); }
function toLocalInput(value: string): string {
  const p = new Date(value); if (Number.isNaN(p.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.getUTCFullYear()}-${pad(p.getUTCMonth() + 1)}-${pad(p.getUTCDate())}T${pad(p.getUTCHours())}:${pad(p.getUTCMinutes())}`;
}
function toUtcInput(value: string): string { return value.length === 16 ? `${value}:00.000Z` : `${value}${value.endsWith("Z") ? "" : "Z"}`; }
function formatUtc(value: string | null | undefined): string {
  if (!value) return "—";
  const p = new Date(value); if (Number.isNaN(p.getTime())) return String(value);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(p) + " UTC";
}
function formatUtcShort(value: string): string {
  const p = new Date(value); if (Number.isNaN(p.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(p);
}
function durationMinutes(start: string, end: string): number {
  const m = Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60_000);
  return Number.isFinite(m) && m > 0 ? m : 0;
}
function calendarHeading(mode: CalendarMode, anchor: string): string {
  const date = utcDate(anchor);
  if (mode === "day") return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(date);
  if (mode === "week") {
    const start = mondayOf(date); const end = addUtcDays(start, 6);
    return `${new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(start)} – ${new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(end)}`;
  }
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" }).format(date);
}
function buildCalendar(mode: CalendarMode, anchor: string, visits: Visit[]) {
  const anchorDate = utcDate(anchor);
  const buckets: Array<{ key: string; label: string; sub?: string; date: string; inMonth: boolean; items: Visit[] }> = [];
  if (mode === "day") {
    for (let hour = 0; hour < 24; hour += 1) {
      const key = String(hour).padStart(2, "0");
      buckets.push({ key, label: `${key}:00`, date: anchor, inMonth: true, items: visits.filter((v) => isoDate(new Date(v.plannedStart)) === anchor && new Date(v.plannedStart).getUTCHours() === hour) });
    }
    return buckets;
  }
  const start = mode === "week" ? mondayOf(anchorDate) : mondayOf(new Date(Date.UTC(anchorDate.getUTCFullYear(), anchorDate.getUTCMonth(), 1)));
  const length = mode === "week" ? 7 : 42;
  const month = anchorDate.getUTCMonth();
  for (let i = 0; i < length; i += 1) {
    const date = addUtcDays(start, i); const key = isoDate(date);
    buckets.push({
      key, label: new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short" }).format(date),
      sub: new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "2-digit", month: "short" }).format(date),
      date: key, inMonth: date.getUTCMonth() === month,
      items: visits.filter((v) => isoDate(new Date(v.plannedStart)) === key)
    });
  }
  return buckets;
}
function shiftAnchor(mode: CalendarMode, anchor: string, direction: number): string {
  if (mode === "month") { const d = utcDate(anchor); return isoDate(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + direction, 1))); }
  return isoDate(addUtcDays(utcDate(anchor), direction * (mode === "day" ? 1 : 7)));
}
function conflictMessages(result: LeaveConflictResult | null): string[] {
  if (!result) return [];
  const messages: string[] = [];
  if (result.hasApprovedLeaveConflict) messages.push(`Approved leave blocks this period: ${result.approvedLeaves.map((i) => `${i.startDate} to ${i.endDate}`).join(", ")}.`);
  if (result.hasVisitConflict) messages.push(`Overlapping visits: ${result.visits.map((i) => `#${i.id} (${formatUtc(i.plannedStart)})`).join(", ")}.`);
  if (result.hasAvailabilityConflict) messages.push(`Auditor marked unavailable: ${result.availability.map((i) => `${i.from} to ${i.to}`).join(", ")}.`);
  if (result.hasPendingLeave && !result.hasApprovedLeaveConflict) messages.push("Pending leave exists but does not block scheduling by default.");
  return messages;
}
function KpiCard({ label, value, icon, accent, soft, description, active, onClick }: {
  label: string; value: number; icon: ReactNode; accent: string; soft: string; description: string; active?: boolean; onClick: () => void;
}) {
  return (
    <button type="button" className={`adash-kpi ss-kpi${active ? " active" : ""}`} title={description} aria-label={`${label}: ${value}`}
      onClick={onClick} style={{ "--adash-accent": accent, "--adash-accent-soft": soft } as CSSProperties}>
      <span className="adash-kpi-top"><span className="adash-kpi-icon">{icon}</span><ArrowRight size={14} className="adash-kpi-arrow" aria-hidden="true" /></span>
      <span className="adash-kpi-main">
        <span className="adash-kpi-value">{value.toLocaleString("en-IN")}</span>
        <span className="adash-kpi-label">{label}</span>
        <span className="adash-kpi-desc">{description}</span>
      </span>
      <span className="adash-kpi-link">View <ArrowRight size={12} aria-hidden="true" /></span>
    </button>
  );
}
export default function SiteSchedule(props: SiteScheduleProps) {
  const { hasPermission, clients, sites, employees, initialSiteId, initialSearch, initialStatus, createRequestKey, onCloseCreate, onFormExit, onVisitsChange } = props;
  const canManage = hasPermission("site_visits.manage");
  const canRead = hasPermission("site_visits.read") || hasPermission("site_visits.read_self") || hasPermission("site_assignments.read") || hasPermission("site_assignments.read_self");
  const [workspace, setWorkspace] = useState<ScheduleWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showCalc, setShowCalc] = useState(false);
  const [calendarMode, setCalendarMode] = useState<CalendarMode>("month");
  const [calendarAnchor, setCalendarAnchor] = useState(isoDate(new Date()));
  const [detail, setDetail] = useState<ScheduleVisitDetails | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editing, setEditing] = useState<EditableVisit | null>(null);
  const [selectedVisitId, setSelectedVisitId] = useState<number | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE_FORM);
  const [createConflict, setCreateConflict] = useState<LeaveConflictResult | null>(null);
  const [editConflict, setEditConflict] = useState<LeaveConflictResult | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [query, setQuery] = useState<ScheduleWorkspaceParams>({
    q: initialSearch ?? "", clientId: undefined, siteId: initialSiteId ?? undefined, employeeId: undefined,
    status: initialStatus ?? "all", from: undefined, to: undefined, sortBy: "plannedStart", sortDir: "asc", page: 1, pageSize: 20
  });

  useEffect(() => { if (initialSearch !== undefined) setQuery((q) => ({ ...q, q: initialSearch, page: 1 })); }, [initialSearch]);
  useEffect(() => { if (initialStatus) setQuery((q) => ({ ...q, status: initialStatus, page: 1 })); }, [initialStatus]);
  useEffect(() => { if (initialSiteId) setQuery((q) => ({ ...q, siteId: initialSiteId, page: 1 })); }, [initialSiteId]);
  useEffect(() => { if (createRequestKey && createRequestKey > 0) setShowCreate(true); }, [createRequestKey]);

  const activeFilterCount = [query.q, query.clientId, query.siteId, query.employeeId, query.status !== "all" ? query.status : "", query.from, query.to].filter(Boolean).length;

  async function load(next?: ScheduleWorkspaceParams) {
    setLoading(true); setError("");
    try { setWorkspace(await getScheduleWorkspace(next ?? query)); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to load schedule workspace."); }
    finally { setLoading(false); }
  }
  useEffect(() => { if (!canRead) return; void load(); }, [canRead, query.q, query.clientId, query.siteId, query.employeeId, query.status, query.from, query.to, query.sortBy, query.sortDir, query.page, query.pageSize]);

  async function refresh() { await load(); await onVisitsChange?.(); }

  const filteredSites = useMemo(() => query.clientId ? sites.filter((s) => s.clientId === query.clientId) : sites, [sites, query.clientId]);
  const visits = workspace?.items ?? [];
  const allVisits = workspace?.allItems ?? [];
  const calendarBuckets = useMemo(() => buildCalendar(calendarMode, calendarAnchor, allVisits), [calendarMode, calendarAnchor, allVisits]);
  const kpis = workspace?.kpis;
  const reconciliation = workspace?.reconciliation;

  function setFilter<K extends keyof ScheduleWorkspaceParams>(key: K, value: ScheduleWorkspaceParams[K]) {
    setQuery((q) => ({ ...q, [key]: value, page: key === "page" || key === "pageSize" ? q.page : 1, ...(key === "clientId" ? { siteId: undefined } : {}) }));
  }
  function resetFilters() { setQuery({ q: "", clientId: undefined, siteId: undefined, employeeId: undefined, status: "all", from: undefined, to: undefined, sortBy: "plannedStart", sortDir: "asc", page: 1, pageSize: query.pageSize ?? 20 }); }
  function clearFilter(key: keyof ScheduleWorkspaceParams) {
    if (key === "status") setFilter("status", "all");
    else if (key === "q") setFilter("q", "");
    else setFilter(key, undefined as never);
  }

  async function openDetails(id: number) {
    setSelectedVisitId(id);
    setDetailLoading(true); setError("");
    try { setDetail(await getScheduleVisitDetails(id)); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to load visit details."); }
    finally { setDetailLoading(false); }
  }

  async function doExport() {
    setError("");
    try {
      const csv = await exportScheduleCsv(query);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob); const a = document.createElement("a");
      a.href = url; a.download = "site-schedule-filtered.csv"; a.click(); URL.revokeObjectURL(url);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to export schedule CSV."); }
  }

  async function onCreateSubmit(e: React.FormEvent) {
    e.preventDefault(); if (!canManage) return;
    setCreateBusy(true); setError(""); setNotice("");
    try {
      const site = sites.find((s) => s.id === Number(createForm.siteId));
      const clientId = site?.clientId ?? Number(createForm.clientId);
      if (!clientId || !createForm.siteId || !createForm.employeeId || !createForm.plannedStart || !createForm.plannedEnd) throw new Error("Client, site, auditor, start, and end are required.");
      try { await createAssignment({ employeeId: Number(createForm.employeeId), siteId: Number(createForm.siteId) }); } catch { /* assignment may already exist */ }
      await createVisit({ clientId, siteId: Number(createForm.siteId), employeeId: Number(createForm.employeeId), plannedStart: toUtcInput(createForm.plannedStart), plannedEnd: toUtcInput(createForm.plannedEnd), purpose: createForm.purpose || undefined, notes: createForm.notes || undefined });
      setShowCreate(false); setCreateForm(EMPTY_CREATE_FORM); setCreateConflict(null); setNotice("Visit scheduled."); onCloseCreate?.(); onFormExit?.("saved"); await refresh();
    } catch (e2) { setError(e2 instanceof Error ? e2.message : "Unable to create visit."); }
    finally { setCreateBusy(false); }
  }

  useEffect(() => {
    if (!showCreate || !createForm.employeeId || !createForm.plannedStart || !createForm.plannedEnd) { setCreateConflict(null); return; }
    const t = setTimeout(() => { void getSchedulingConflicts({ employeeId: Number(createForm.employeeId), startDate: createForm.plannedStart.slice(0, 10), endDate: createForm.plannedEnd.slice(0, 10), startTime: toUtcInput(createForm.plannedStart), endTime: toUtcInput(createForm.plannedEnd) }).then(setCreateConflict).catch(() => setCreateConflict(null)); }, 250);
    return () => clearTimeout(t);
  }, [showCreate, createForm.employeeId, createForm.plannedStart, createForm.plannedEnd]);

  useEffect(() => {
    if (!editing || !editing.start || !editing.end) { setEditConflict(null); return; }
    const t = setTimeout(() => { void getSchedulingConflicts({ employeeId: editing.visit.employeeId, startDate: editing.start.slice(0, 10), endDate: editing.end.slice(0, 10), startTime: toUtcInput(editing.start), endTime: toUtcInput(editing.end), excludeVisitId: editing.visit.id }).then(setEditConflict).catch(() => setEditConflict(null)); }, 250);
    return () => clearTimeout(t);
  }, [editing?.visit.employeeId, editing?.visit.id, editing?.start, editing?.end]);

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault(); if (!editing || !canManage) return;
    setEditBusy(true); setError(""); setNotice("");
    try {
      await updateVisit(editing.visit.id, { plannedStart: toUtcInput(editing.start), plannedEnd: toUtcInput(editing.end), status: editing.status, purpose: editing.purpose, notes: editing.notes });
      setEditing(null); setEditConflict(null); setNotice("Visit updated."); await refresh(); if (detail?.visit.id === editing.visit.id) await openDetails(editing.visit.id);
    } catch (e2) { setError(e2 instanceof Error ? e2.message : "Unable to update visit."); }
    finally { setEditBusy(false); }
  }

  async function doCancelVisit(id: number) {
    if (!canManage || !window.confirm("Cancel this visit?")) return;
    setError(""); setNotice("");
    try { await cancelVisit(id); setNotice("Visit cancelled."); await refresh(); if (detail?.visit.id === id) await openDetails(id); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to cancel visit."); }
  }

  const createConflicts = conflictMessages(createConflict);
  const editConflicts = conflictMessages(editConflict);
  const createBlocked = !!createConflict?.hasApprovedLeaveConflict || !!createConflict?.hasVisitConflict || !!createConflict?.hasAvailabilityConflict;
  const editBlocked = !!editConflict?.hasApprovedLeaveConflict || !!editConflict?.hasVisitConflict || !!editConflict?.hasAvailabilityConflict;
  if (!canRead) {
    return (
      <div className="ss-page adash-page">
        <section className="adash-hero ss-hero">
          <div className="adash-hero-copy">
            <p className="adash-eyebrow">OPERATIONS / SCHEDULING</p>
            <h1>Schedule Management</h1>
            <p className="adash-sub">Plan site visits, assign auditors, track progress, and manage field execution from one operational workspace.</p>
          </div>
        </section>
        <section className="adash-panel ss-panel">
          <p>You do not have permission to view the site schedule.</p>
        </section>
      </div>
    );
  }

  return (
    <div className="ss-page adash-page">
      <section className="adash-hero ss-hero">
        <div className="adash-hero-copy">
          <p className="adash-eyebrow">OPERATIONS / SCHEDULING</p>
           <h1>Schedule Management</h1>
          <p className="adash-sub">Plan site visits, assign auditors, track progress, and manage field execution from one operational workspace.</p>
          <div className="adash-meta">
            <span><CalendarDays size={14} aria-hidden="true" /> Times are shown in UTC.</span>
            <span><ClipboardList size={14} aria-hidden="true" /> {workspace?.total ?? 0} filtered visits</span>
            {workspace?.generatedAt ? <span><Clock3 size={14} aria-hidden="true" /> Updated {formatUtc(workspace.generatedAt)}</span> : null}
          </div>
        </div>
        <div className="adash-hero-actions ss-hero-actions">
          <div className="adash-action-row">
            <button type="button" className="adash-btn" onClick={() => void refresh()} disabled={loading}><RotateCcw size={14} aria-hidden="true" /> Refresh</button>
            <button type="button" className="adash-btn" onClick={() => void doExport()}><Download size={14} aria-hidden="true" /> Export CSV</button>
            {canManage ? <button type="button" className="adash-btn adash-btn-primary" onClick={() => setShowCreate(true)}><Plus size={14} aria-hidden="true" /> Schedule Visit</button> : null}
          </div>
        </div>
      </section>

      {error ? <div className="adash-alert" role="alert">{error}</div> : null}
      {notice ? <div className="adash-notice" role="status">{notice}</div> : null}

      <section className="adash-kpi-grid ss-kpi-grid" aria-label="Schedule KPIs">
        <KpiCard label="Total Assignments" value={kpis?.totalAssignments ?? 0} icon={<ClipboardList size={18} />} accent="var(--adash-link)" soft="var(--adash-info-bg)" description="Active auditor-to-site assignment records." onClick={() => { setShowCalc(true); resetFilters(); }} />
        <KpiCard label="Upcoming Visits" value={kpis?.upcomingVisits ?? 0} icon={<CalendarDays size={18} />} accent="var(--adash-primary)" soft="rgba(20,69,67,.12)" description="Scheduled or in-progress visits with planned start at/after current UTC time." active={query.status === "scheduled" || query.status === "in_progress"} onClick={() => setFilter("status", "scheduled")} />
        <KpiCard label="Completed Visits" value={kpis?.completedVisits ?? 0} icon={<CheckCircle2 size={18} />} accent="var(--adash-success)" soft="var(--adash-success-bg)" description="Visits with completed status." active={query.status === "completed"} onClick={() => setFilter("status", "completed")} />
        <KpiCard label="Pending Visits" value={kpis?.pendingVisits ?? 0} icon={<Clock3 size={18} />} accent="var(--adash-warning)" soft="var(--adash-warning-bg)" description="Scheduled visits, including past planned starts not yet started." active={query.status === "scheduled"} onClick={() => setFilter("status", "scheduled")} />
        <KpiCard label="In Progress Visits" value={kpis?.inProgressVisits ?? 0} icon={<PlayCircle size={18} />} accent="#0f766e" soft="#ccfbf1" description="Visits currently in progress." active={query.status === "in_progress"} onClick={() => setFilter("status", "in_progress")} />
        <KpiCard label="Cancelled Visits" value={kpis?.cancelledVisits ?? 0} icon={<Ban size={18} />} accent="var(--adash-danger)" soft="var(--adash-danger-bg)" description="Visits with cancelled status." active={query.status === "cancelled"} onClick={() => setFilter("status", "cancelled")} />
      </section>

      <section className="adash-panel ss-panel">
        <button type="button" className="ss-calc-toggle" onClick={() => setShowCalc((v) => !v)} aria-expanded={showCalc}>
          <span className="ss-calc-title"><Info size={16} aria-hidden="true" /> How these numbers are calculated</span>
          <span className="ss-calc-meta">{reconciliation?.statusTotalMatchesVisitTotal ? "Reconciled" : "Check reconciliation"} <ChevronRight size={16} className={showCalc ? "open" : ""} aria-hidden="true" /></span>
        </button>
        {showCalc ? (
          <div className="ss-calc-body">
            <div className="ss-calc-grid">
              {(workspace?.definitions ?? []).map((def) => (
                <div key={def.label} className="ss-calc-def"><strong>{def.label}</strong><span>{def.description}</span></div>
              ))}
            </div>
            <div className="ss-recon" role="status">
              <strong>Reconciliation</strong>
              <span>Status total: {reconciliation?.totalVisits ?? 0} | Filtered visits: {workspace?.total ?? 0} | Assignments with visits: {reconciliation?.assignmentsWithVisits ?? 0} | Assignments without visits: {reconciliation?.assignmentsWithoutVisits ?? 0} | Visits without assignment: {reconciliation?.visitsWithoutAssignment ?? 0}</span>
              <span>{reconciliation?.note}</span>
            </div>
          </div>
        ) : null}
      </section>
      <section className="adash-panel ss-panel">
        <div className="adash-panel-head">
          <div><h2>Filters</h2><p>Filters update KPI cards, calendar, and the site visits register together.</p></div>
          <div className="ss-filter-meta">
            <span className="adash-count">{activeFilterCount} active filter{activeFilterCount === 1 ? "" : "s"}</span>
            <button type="button" className="adash-btn adash-btn-xs" onClick={resetFilters}><XCircle size={14} aria-hidden="true" /> Reset Filters</button>
          </div>
        </div>
        <div className="ss-filter-chips">
          {query.q ? <button type="button" className="ss-chip" onClick={() => clearFilter("q")}>Search: {query.q} <XCircle size={12} /></button> : null}
          {query.clientId ? <button type="button" className="ss-chip" onClick={() => clearFilter("clientId")}>Client: {clients.find((c) => c.id === query.clientId)?.name ?? query.clientId} <XCircle size={12} /></button> : null}
          {query.siteId ? <button type="button" className="ss-chip" onClick={() => clearFilter("siteId")}>Site: {sites.find((s) => s.id === query.siteId)?.name ?? query.siteId} <XCircle size={12} /></button> : null}
          {query.employeeId ? <button type="button" className="ss-chip" onClick={() => clearFilter("employeeId")}>Auditor: {employees.find((e) => e.id === query.employeeId)?.fullName ?? query.employeeId} <XCircle size={12} /></button> : null}
          {query.status && query.status !== "all" ? <button type="button" className="ss-chip" onClick={() => clearFilter("status")}>Status: {STATUS_LABELS[query.status as ScheduleStatus]} <XCircle size={12} /></button> : null}
          {query.from ? <button type="button" className="ss-chip" onClick={() => clearFilter("from")}>From: {query.from} <XCircle size={12} /></button> : null}
          {query.to ? <button type="button" className="ss-chip" onClick={() => clearFilter("to")}>To: {query.to} <XCircle size={12} /></button> : null}
        </div>
        <div className="ss-filter-grid">
          <label className="ss-field"><span>Search</span><div className="ss-input-icon"><Search size={14} aria-hidden="true" /><input value={query.q ?? ""} onChange={(e) => setFilter("q", e.target.value)} placeholder="Visit, site, client, auditor, purpose..." /></div></label>
          <label className="ss-field"><span>Client</span><select value={query.clientId ?? ""} onChange={(e) => setFilter("clientId", e.target.value ? Number(e.target.value) : undefined)}><option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="ss-field"><span>Site</span><select value={query.siteId ?? ""} onChange={(e) => setFilter("siteId", e.target.value ? Number(e.target.value) : undefined)}><option value="">All sites</option>{filteredSites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="ss-field"><span>Auditor</span><select value={query.employeeId ?? ""} onChange={(e) => setFilter("employeeId", e.target.value ? Number(e.target.value) : undefined)}><option value="">All auditors</option>{employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.fullName ?? emp.employeeCode ?? `Employee ${emp.id}`}</option>)}</select></label>
          <label className="ss-field"><span>Status</span><select value={query.status ?? "all"} onChange={(e) => setFilter("status", e.target.value as ScheduleStatusFilter)}><option value="all">All statuses</option>{ALL_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}</select></label>
          <label className="ss-field"><span>From</span><input type="date" value={query.from ?? ""} onChange={(e) => setFilter("from", e.target.value || undefined)} /></label>
          <label className="ss-field"><span>To</span><input type="date" value={query.to ?? ""} onChange={(e) => setFilter("to", e.target.value || undefined)} /></label>
        </div>
      </section>

      <section className="adash-panel ss-panel">
        <div className="adash-panel-head ss-calendar-head">
          <div><h2>Visit Calendar</h2><p>{calendarHeading(calendarMode, calendarAnchor)}. All calendar times are UTC.</p></div>
          <div className="ss-calendar-controls">
            <div className="ss-segmented" role="group" aria-label="Calendar view">
              {(["day", "week", "month"] as CalendarMode[]).map((mode) => (
                <button key={mode} type="button" className={calendarMode === mode ? "active" : ""} onClick={() => setCalendarMode(mode)}>{mode.charAt(0).toUpperCase() + mode.slice(1)}</button>
              ))}
            </div>
            <button type="button" className="adash-btn adash-btn-xs" onClick={() => setCalendarAnchor(shiftAnchor(calendarMode, calendarAnchor, -1))} aria-label="Previous period"><ChevronLeft size={14} /></button>
            <button type="button" className="adash-btn adash-btn-xs" onClick={() => setCalendarAnchor(isoDate(new Date()))}>Today</button>
            <button type="button" className="adash-btn adash-btn-xs" onClick={() => setCalendarAnchor(shiftAnchor(calendarMode, calendarAnchor, 1))} aria-label="Next period"><ChevronRight size={14} /></button>
          </div>
        </div>
        <div className={`ss-calendar-grid ss-calendar-${calendarMode}`}>
          {calendarBuckets.map((bucket) => (
            <div key={bucket.key} className={`ss-calendar-cell${!bucket.inMonth ? " muted" : ""}${bucket.date === isoDate(new Date()) ? " today" : ""}`}>
              <header><div><strong>{bucket.label}</strong>{bucket.sub ? <span>{bucket.sub}</span> : null}</div><span className="ss-count-pill">{bucket.items.length}</span></header>
              <div className="ss-calendar-events">
                {bucket.items.length === 0 ? <button type="button" className="ss-calendar-empty ss-calendar-slot" onClick={() => { if (canManage) { setCreateForm((f) => ({ ...f, plannedStart: `${bucket.date}T09:00`, plannedEnd: `${bucket.date}T10:00` })); setShowCreate(true); } }}>No visits{canManage ? " · Schedule" : ""}</button> : bucket.items.slice(0, 4).map((visit) => (
                  <button key={visit.id} type="button" className={`ss-event ss-status-${visit.status}${selectedVisitId === visit.id ? " selected" : ""}`} onClick={() => void openDetails(visit.id)} title={`${visit.siteName ?? "Site"} - ${STATUS_LABELS[visit.status as ScheduleStatus]}`}>
                    <strong>{formatUtcShort(visit.plannedStart)} - {visit.siteName ?? `Site ${visit.siteId}`}</strong>
                    <span>{visit.employeeName ?? `Employee ${visit.employeeId}`} - {STATUS_LABELS[visit.status as ScheduleStatus]}</span>
                  </button>
                ))}
                {bucket.items.length > 4 ? <button type="button" className="ss-calendar-more" onClick={() => { setFilter("from", bucket.date); setFilter("to", bucket.date); }}>+{bucket.items.length - 4} more</button> : null}
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="adash-panel ss-panel">
        <div className="adash-panel-head">
          <div><h2>Site Visits Register</h2><p>Operational visit records with UTC times, duration, and supported actions.</p></div>
          <span className="adash-count">{workspace?.total ?? 0} records</span>
        </div>
        <div className="adash-table-wrap ss-table-wrap">
          <table className="adash-table ss-table">
            <thead>
              <tr>
                <th>Visit ID</th><th>Site</th><th>Client</th><th>Auditor</th><th>Planned Start (UTC)</th><th>Planned End (UTC)</th><th>Duration</th><th>Status</th><th>Purpose</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? <tr><td colSpan={10} className="ss-empty-cell">Loading schedule...</td></tr> : visits.length === 0 ? (
                <tr><td colSpan={10} className="ss-empty-cell">No visits match the current filters.</td></tr>
              ) : visits.map((visit) => {
                const status = visit.status as ScheduleStatus;
                const minutes = durationMinutes(visit.plannedStart, visit.plannedEnd);
                return (
                  <tr key={visit.id} className={selectedVisitId === visit.id ? "ss-row-selected" : ""} onClick={() => void openDetails(visit.id)}>
                    <td><button type="button" className="ss-link" onClick={(e) => { e.stopPropagation(); void openDetails(visit.id); }}>#{visit.id}</button></td>
                    <td><div className="ss-cell-main"><strong>{visit.siteName ?? `Site ${visit.siteId}`}</strong><span>{visit.siteCode ?? `ID ${visit.siteId}`}</span></div></td>
                    <td>{visit.clientName ?? "—"}</td>
                    <td>{visit.employeeName ?? `Employee ${visit.employeeId}`}</td>
                    <td>{formatUtc(visit.plannedStart)}</td>
                    <td>{formatUtc(visit.plannedEnd)}</td>
                    <td>{minutes ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : "—"}</td>
                    <td><span className={`adash-status ss-status-badge ss-status-badge-${status}`}>{STATUS_LABELS[status]}</span></td>
                    <td className="ss-purpose">{visit.purpose || "—"}</td>
                    <td>
                      <div className="ss-row-actions">
                        <button type="button" className="adash-btn adash-btn-xs" onClick={(e) => { e.stopPropagation(); void openDetails(visit.id); }}>View</button>
                        {canManage ? <button type="button" className="adash-btn adash-btn-xs" onClick={(e) => { e.stopPropagation(); setEditing({ visit, start: toLocalInput(visit.plannedStart), end: toLocalInput(visit.plannedEnd), status, purpose: visit.purpose ?? "", notes: visit.notes ?? "" }); }}>Edit</button> : null}
                        {canManage && (status === "scheduled" || status === "in_progress") ? <button type="button" className="adash-btn adash-btn-xs adash-btn-danger" onClick={(e) => { e.stopPropagation(); void doCancelVisit(visit.id); }}>Cancel</button> : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="ss-pagination">
          <div className="ss-page-size">
            <span>Rows per page</span>
            <select value={query.pageSize ?? 20} onChange={(e) => setQuery((q) => ({ ...q, pageSize: Number(e.target.value), page: 1 }))}>
              {[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div className="ss-page-controls">
            <button type="button" className="adash-btn adash-btn-xs" disabled={(query.page ?? 1) <= 1} onClick={() => setFilter("page", Math.max(1, (query.page ?? 1) - 1))}>Previous</button>
            <span>Page {workspace?.page ?? query.page ?? 1} of {workspace?.pageCount ?? 1}</span>
            <button type="button" className="adash-btn adash-btn-xs" disabled={(workspace?.page ?? 1) >= (workspace?.pageCount ?? 1)} onClick={() => setFilter("page", (query.page ?? 1) + 1)}>Next</button>
          </div>
        </div>
      </section>
      {detail || detailLoading ? (
        <div className="ss-modal-backdrop" role="dialog" aria-modal="true" aria-label="Visit details" onClick={() => !detailLoading && setDetail(null)}>
          <div className="ss-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ss-modal-head"><div><h3>Visit Details</h3><p>{detail ? `Visit #${detail.visit.id} - ${detail.visit.siteName ?? "Site"}` : "Loading..."}</p></div><button type="button" className="adash-btn adash-btn-xs" onClick={() => setDetail(null)}><XCircle size={14} /> Close</button></div>
            {detailLoading || !detail ? <div className="ss-empty-cell">Loading visit details...</div> : (
              <div className="ss-detail-grid">
                <div className="ss-detail-card"><strong>Status</strong><span className={`adash-status ss-status-badge ss-status-badge-${detail.visit.status}`}>{STATUS_LABELS[detail.visit.status as ScheduleStatus]}</span></div>
                <div className="ss-detail-card"><strong>Client / Site</strong><span>{detail.visit.clientName ?? "-"} / {detail.visit.siteName ?? "-"}</span></div>
                <div className="ss-detail-card ss-detail-wide"><strong>Site address</strong><span>{detail.visit.siteAddress || "No address available."}</span></div>
                <div className="ss-detail-card"><strong>Auditor</strong><span>{detail.visit.employeeName ?? `Employee ${detail.visit.employeeId}`}</span></div>
                <div className="ss-detail-card"><strong>Planned Start (UTC)</strong><span>{formatUtc(detail.visit.plannedStart)}</span></div>
                <div className="ss-detail-card"><strong>Planned End (UTC)</strong><span>{formatUtc(detail.visit.plannedEnd)}</span></div>
                <div className="ss-detail-card"><strong>Duration</strong><span>{(() => { const m = durationMinutes(detail.visit.plannedStart, detail.visit.plannedEnd); return m ? `${Math.floor(m / 60)}h ${m % 60}m` : "-"; })()}</span></div>
                <div className="ss-detail-card"><strong>Check-in (actual)</strong><span>{formatUtc(detail.attendance?.checkInAt)}</span></div>
                <div className="ss-detail-card"><strong>Check-out (actual)</strong><span>{formatUtc(detail.attendance?.checkOutAt)}</span></div>
                <div className="ss-detail-card ss-detail-wide"><strong>Purpose</strong><span>{detail.visit.purpose || "-"}</span></div>
                <div className="ss-detail-card ss-detail-wide"><strong>Instructions / Notes</strong><span>{detail.visit.notes || "-"}</span></div>
                <div className="ss-detail-card"><strong>Inspection</strong><span>{detail.inspection ? `#${detail.inspection.id} - ${detail.inspection.status}` : "No linked inspection."}</span></div>
                <div className="ss-detail-card"><strong>Report</strong><span>{detail.report ? `${detail.report.reportNumber ?? "#" + detail.report.id} - ${detail.report.status}` : "No linked report."}</span></div>
                <div className="ss-detail-card ss-detail-wide"><strong>Evidence</strong><span>{detail.evidence?.length ? detail.evidence.map((e) => `${e.evidenceType}: ${e.fileName}${e.capturedAt ? " (" + formatUtc(e.capturedAt) + ")" : ""}`).join(" | ") : "No evidence records available."}</span></div>
                <div className="ss-detail-card ss-detail-wide"><strong>Activity timeline</strong><span>{detail.timeline?.length ? detail.timeline.map((t) => `${formatUtc(t.at)} - ${t.label}${t.actor ? " (" + t.actor + ")" : ""}`).join(" | ") : "No timeline events available."}</span></div>
                <div className="ss-detail-card ss-detail-wide"><strong>Allowed transitions</strong><span>{detail.allowedTransitions.map((st) => STATUS_LABELS[st]).join(", ") || "None"}</span></div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {editing ? (
        <div className="ss-modal-backdrop" role="dialog" aria-modal="true" aria-label="Edit visit" onClick={() => !editBusy && setEditing(null)}>
          <form className="ss-modal" onClick={(e) => e.stopPropagation()} onSubmit={saveEdit}>
            <div className="ss-modal-head"><div><h3>Edit Visit #{editing.visit.id}</h3><p>Update schedule details. Times use UTC.</p></div><button type="button" className="adash-btn adash-btn-xs" onClick={() => setEditing(null)}><XCircle size={14} /> Close</button></div>
            <div className="ss-form-grid">
              <label className="ss-field"><span>Planned start (UTC)</span><input type="datetime-local" value={editing.start} onChange={(e) => setEditing({ ...editing, start: e.target.value })} required /></label>
              <label className="ss-field"><span>Planned end (UTC)</span><input type="datetime-local" value={editing.end} onChange={(e) => setEditing({ ...editing, end: e.target.value })} required /></label>
              <label className="ss-field"><span>Status</span><select value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as ScheduleStatus })}>{(STATUS_TRANSITIONS[editing.visit.status as ScheduleStatus] ?? [editing.status]).map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}</select></label>
              <label className="ss-field ss-field-wide"><span>Purpose</span><input value={editing.purpose} onChange={(e) => setEditing({ ...editing, purpose: e.target.value })} /></label>
              <label className="ss-field ss-field-wide"><span>Notes / instructions</span><textarea value={editing.notes} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} rows={3} /></label>
            </div>
            {editConflicts.length > 0 ? <div className={`ss-conflicts ${editBlocked ? "error" : "warning"}`}>{editConflicts.map((m) => <div key={m}>{m}</div>)}</div> : null}
            <div className="ss-modal-actions"><button type="button" className="adash-btn" onClick={() => setEditing(null)}>Cancel</button><button type="submit" className="adash-btn adash-btn-primary" disabled={editBusy || editBlocked}>{editBusy ? "Saving..." : "Save Changes"}</button></div>
          </form>
        </div>
      ) : null}
      {showCreate ? (
        <div className="ss-modal-backdrop" role="dialog" aria-modal="true" aria-label="Schedule visit" onClick={() => { if (!createBusy) { setShowCreate(false); onCloseCreate?.(); } }}>
          <form className="ss-modal" onClick={(e) => e.stopPropagation()} onSubmit={onCreateSubmit}>
            <div className="ss-modal-head"><div><h3>Schedule Visit</h3><p>Create a site visit using UTC planning times.</p></div><button type="button" className="adash-btn adash-btn-xs" onClick={() => { setShowCreate(false); onCloseCreate?.(); }}><XCircle size={14} /> Close</button></div>
            <div className="ss-form-grid">
              <label className="ss-field"><span>Client</span><select value={createForm.clientId} onChange={(e) => setCreateForm({ ...createForm, clientId: e.target.value, siteId: "" })} required><option value="">Select client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label className="ss-field"><span>Site</span><select value={createForm.siteId} onChange={(e) => { const site = sites.find((s) => s.id === Number(e.target.value)); setCreateForm({ ...createForm, siteId: e.target.value, clientId: site ? String(site.clientId) : createForm.clientId }); }} required><option value="">Select site</option>{(createForm.clientId ? sites.filter((s) => s.clientId === Number(createForm.clientId)) : sites).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              <label className="ss-field"><span>Auditor</span><select value={createForm.employeeId} onChange={(e) => setCreateForm({ ...createForm, employeeId: e.target.value })} required><option value="">Select auditor</option>{employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.fullName ?? emp.employeeCode ?? `Employee ${emp.id}`}</option>)}</select></label>
              <label className="ss-field"><span>Status</span><input value="Scheduled" disabled readOnly /></label>
              <label className="ss-field"><span>Planned start (UTC)</span><input type="datetime-local" value={createForm.plannedStart} onChange={(e) => setCreateForm({ ...createForm, plannedStart: e.target.value })} required /></label>
              <label className="ss-field"><span>Planned end (UTC)</span><input type="datetime-local" value={createForm.plannedEnd} onChange={(e) => setCreateForm({ ...createForm, plannedEnd: e.target.value })} required /></label>
              <label className="ss-field ss-field-wide"><span>Purpose</span><input value={createForm.purpose} onChange={(e) => setCreateForm({ ...createForm, purpose: e.target.value })} /></label>
              <label className="ss-field ss-field-wide"><span>Notes / instructions</span><textarea value={createForm.notes} onChange={(e) => setCreateForm({ ...createForm, notes: e.target.value })} rows={3} /></label>
            </div>
            {createConflicts.length > 0 ? <div className={`ss-conflicts ${createBlocked ? "error" : "warning"}`}>{createConflicts.map((m) => <div key={m}>{m}</div>)}</div> : null}
            <div className="ss-modal-actions"><button type="button" className="adash-btn" onClick={() => { setShowCreate(false); onCloseCreate?.(); onFormExit?.("cancel"); }}>Cancel</button><button type="submit" className="adash-btn adash-btn-primary" disabled={createBusy || createBlocked}>{createBusy ? "Scheduling..." : "Schedule Visit"}</button></div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
