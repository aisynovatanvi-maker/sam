import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, Briefcase, CalendarClock, CheckCircle2, Clock3, Download, FileText, RefreshCcw, Search, ShieldCheck, Users } from "lucide-react";
import { createReport } from "../services/reports.js";
import { cancelVisit, createVisit } from "../services/scheduling.js";
import {
  fetchEvidenceBlob,
  fetchReportBlob,
  getAuditorProfile,
  getOperationsAnalytics,
  getOperationsAttendance,
  getOperationsDirectory,
  getOperationsInspections,
  getOperationsOptions,
  getOperationsOverview,
  getOperationsVisits,
  type AnalyticsResponse,
  type AttendanceResponse,
  type AuditorProfile,
  type DirectoryEntry,
  type InspectionResponse,
  type InspectionRow,
  type OptionsResponse,
  type OverviewResponse,
  type Paged,
  type VisitRow
} from "../services/auditor-operations.js";

const TIME_ZONE = "Asia/Kolkata";
const PROFILE_TABS = ["Overview", "Assignments", "Attendance", "Inspections", "Reports", "Activity"] as const;

function parseLocal(value: string | null | undefined): Date | null {
  if (!value) return null;
  const normalized = value.includes("T") ? value : value.replace(" ", "T");
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(normalized);
  const date = new Date(hasTimezone ? normalized : `${normalized}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value: string | null | undefined): string {
  const date = parseLocal(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, day: "2-digit", month: "short", year: "numeric" }).format(date);
}

function formatDateTime(value: string | null | undefined): string {
  const date = parseLocal(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

function formatTime(value: string | null | undefined): string {
  const date = parseLocal(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

function todayKey(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function shiftMonth(month: string, delta: number): string {
  const [year, monthPart] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year ?? 1970, (monthPart ?? 1) - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(month: string): string {
  const [year, monthPart] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(Date.UTC(year ?? 1970, (monthPart ?? 1) - 1, 1)));
}

function statusClass(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

function duration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (!total) return "—";
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return hours ? `${hours}h ${rest}m` : `${rest}m`;
}

function percent(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : `${value}%`;
}

function KpiCard({ label, value, description, icon, accent, soft }: { label: string; value: string | number; description: string; icon: ReactNode; accent: string; soft: string }) {
  return (
    <article className="adash-kpi aop-kpi" title={description} aria-label={`${label}: ${value}. ${description}`} style={{ "--adash-accent": accent, "--adash-accent-soft": soft } as CSSProperties}>
      <span className="adash-kpi-top"><span className="adash-kpi-icon">{icon}</span><ArrowRight size={14} className="adash-kpi-arrow" aria-hidden="true" /></span>
      <span className="adash-kpi-main">
        <span className="adash-kpi-value">{typeof value === "number" ? value.toLocaleString("en-IN") : value}</span>
        <span className="adash-kpi-label">{label}</span>
        <span className="adash-kpi-desc">{description}</span>
      </span>
      <span className="adash-kpi-link">View <ArrowRight size={12} aria-hidden="true" /></span>
    </article>
  );
}

function csvDownload(filename: string, header: string[], rows: Array<Array<string | number>>): void {
  const csv = [header, ...rows].map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '—')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

interface AuditorOperationsProps {
  canSchedule?: boolean;
}

export default function AuditorOperations({ canSchedule = false }: AuditorOperationsProps) {
  const [month, setMonth] = useState(() => todayKey().slice(0, 7));
  const [clientId, setClientId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [directorySearch, setDirectorySearch] = useState("");
  const [directoryStatus, setDirectoryStatus] = useState("all");
  const [directorySort, setDirectorySort] = useState("name");
  const [directoryDirection, setDirectoryDirection] = useState<"asc" | "desc">("asc");
  const [directoryPage, setDirectoryPage] = useState(1);
  const [attendanceStatus, setAttendanceStatus] = useState("");
  const [visitStatus, setVisitStatus] = useState("all");
  const [inspectionStatus, setInspectionStatus] = useState("all");
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [directory, setDirectory] = useState<Paged<DirectoryEntry> | null>(null);
  const [attendance, setAttendance] = useState<AttendanceResponse | null>(null);
  const [visits, setVisits] = useState<Paged<VisitRow> | null>(null);
  const [inspections, setInspections] = useState<InspectionResponse | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [options, setOptions] = useState<OptionsResponse | null>(null);
  const [profile, setProfile] = useState<AuditorProfile | null>(null);
  const [profileTab, setProfileTab] = useState<(typeof PROFILE_TABS)[number]>("Overview");
  const [preview, setPreview] = useState<{ url: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [scheduleForm, setScheduleForm] = useState({ clientId: "", siteId: "", employeeId: "", start: "", end: "", purpose: "" });

  const baseFilters = useMemo(() => ({
    month,
    clientId: clientId ? Number(clientId) : undefined,
    siteId: siteId ? Number(siteId) : undefined,
    employeeId: employeeId ? Number(employeeId) : undefined
  }), [month, clientId, siteId, employeeId]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [overviewResult, directoryResult, attendanceResult, visitsResult, inspectionsResult, analyticsResult, optionsResult] = await Promise.all([
        getOperationsOverview(baseFilters),
        getOperationsDirectory({ ...baseFilters, search: directorySearch, status: directoryStatus, sort: directorySort, direction: directoryDirection, page: directoryPage, pageSize: 10 }),
        getOperationsAttendance({ ...baseFilters, attendanceStatus: attendanceStatus || undefined, page: 1, pageSize: 50 }),
        getOperationsVisits({ ...baseFilters, status: visitStatus, page: 1, pageSize: 50 }),
        getOperationsInspections({ ...baseFilters, status: inspectionStatus, page: 1, pageSize: 50 }),
        getOperationsAnalytics(baseFilters),
        getOperationsOptions()
      ]);
      setOverview(overviewResult);
      setDirectory(directoryResult);
      setAttendance(attendanceResult);
      setVisits(visitsResult);
      setInspections(inspectionsResult);
      setAnalytics(analyticsResult);
      setOptions(optionsResult);
      setLastUpdated(new Date());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load auditor operations.");
    } finally {
      setLoading(false);
    }
  }, [baseFilters, directorySearch, directoryStatus, directorySort, directoryDirection, directoryPage, attendanceStatus, visitStatus, inspectionStatus, refreshKey]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);

  useEffect(() => {
    setDirectoryPage(1);
  }, [directorySearch, directoryStatus, clientId, siteId, employeeId, month]);

  async function openProfile(entry: DirectoryEntry): Promise<void> {
    setMessage(null);
    try {
      setProfile(await getAuditorProfile(entry.id, baseFilters));
      setProfileTab("Overview");
    } catch (profileError) {
      setMessage(profileError instanceof Error ? profileError.message : "Unable to load auditor profile.");
    }
  }

  async function openEvidence(evidenceId: number, label: string): Promise<void> {
    try {
      const blob = await fetchEvidenceBlob(evidenceId);
      if (preview) URL.revokeObjectURL(preview.url);
      setPreview({ url: URL.createObjectURL(blob), label });
    } catch (previewError) {
      setMessage(previewError instanceof Error ? previewError.message : "Unable to load evidence.");
    }
  }

  async function downloadReport(row: InspectionRow, type: "pdf" | "word"): Promise<void> {
    if (!row.reportRevisionId) return;
    try {
      const blob = await fetchReportBlob(row.reportRevisionId, type);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${row.reportNumber ?? `report-${row.id}`}.${type}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (reportError) {
      setMessage(reportError instanceof Error ? reportError.message : "Unable to download report.");
    }
  }

  async function generateInspectionReport(row: InspectionRow): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      await createReport(row.id);
      setMessage(`Report created for inspection #${row.id}.`);
      setRefreshKey((key) => key + 1);
    } catch (reportError) {
      setMessage(reportError instanceof Error ? reportError.message : "Unable to create report.");
    } finally {
      setBusy(false);
    }
  }

  async function cancelScheduledVisit(row: VisitRow): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      await cancelVisit(row.id);
      setMessage(`Visit #${row.id} cancelled.`);
      setRefreshKey((key) => key + 1);
    } catch (visitError) {
      setMessage(visitError instanceof Error ? visitError.message : "Unable to cancel visit.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSchedule(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await createVisit({
        siteId: Number(scheduleForm.siteId),
        clientId: Number(scheduleForm.clientId),
        employeeId: Number(scheduleForm.employeeId),
        plannedStart: new Date(scheduleForm.start).toISOString(),
        plannedEnd: new Date(scheduleForm.end).toISOString(),
        purpose: scheduleForm.purpose || null
      });
      setScheduleForm({ clientId: "", siteId: "", employeeId: "", start: "", end: "", purpose: "" });
      setMessage("Site visit scheduled and workspace refreshed.");
      setRefreshKey((key) => key + 1);
    } catch (scheduleError) {
      setMessage(scheduleError instanceof Error ? scheduleError.message : "Unable to schedule site visit.");
    } finally {
      setBusy(false);
    }
  }

  function exportDirectory(): void {
    csvDownload(`sam-auditor-directory-${month}.csv`,
      ["Auditor", "Email", "Contact", "Status", "Assigned Sites", "Assigned Inspections", "Ongoing", "Completed", "Pending", "Total Visits", "Last Activity"],
      (directory?.items ?? []).map((item) => [item.fullName, item.workEmail, item.phone ?? "", item.status, item.assignedSites, item.assignedInspections, item.ongoingInspections, item.completedInspections, item.pendingInspections, item.totalVisits, item.lastActivityAt ?? ""]));
  }

  function exportAttendance(): void {
    csvDownload(`sam-auditor-attendance-${month}.csv`,
      ["Date", "Auditor", "Client", "Site", "Planned", "Check-in", "Check-out", "Duration", "Status", "Data Issue"],
      (attendance?.items ?? []).map((item) => [formatDate(item.checkInAt), item.auditorName, item.clientName, item.siteName, formatDateTime(item.plannedStart), formatDateTime(item.checkInAt), formatDateTime(item.checkOutAt), duration(item.durationMinutes), item.attendanceStatus, item.dataIssue ?? ""]));
  }

  function exportAnalytics(): void {
    csvDownload(`sam-auditor-analytics-${month}.csv`,
      ["Auditor", "Assigned", "Completed", "Pending", "Scheduled Visits", "Attended Visits"],
      (analytics?.auditors ?? []).map((item) => [item.auditorName, item.assigned, item.completed, item.pending, item.scheduled, item.attended]));
  }

  const dataIssues = [
    ...(attendance?.items ?? []).filter((item) => item.dataIssue).map((item) => `Visit #${item.visitId}: ${item.dataIssue}`),
    ...(visits?.items ?? []).filter((item) => item.dataIssue && !(attendance?.items ?? []).some((entry) => entry.visitId === item.id)).map((item) => `Visit #${item.id}: ${item.dataIssue}`),
    ...(directory?.items ?? []).filter((item) => item.dataIssue).map((item) => `${item.fullName}: ${item.dataIssue}`)
  ];
  const siteChoices = (options?.sites ?? []).filter((site) => !scheduleForm.clientId || site.clientId === Number(scheduleForm.clientId));
  const kpis = overview ? [
    { label: "Total Auditors", value: overview.kpis.totalAuditors, description: overview.definitions.totalAuditors ?? "", icon: <Users size={20} />, accent: "#2563eb", soft: "#dbeafe" },
    { label: "Active Auditors", value: overview.kpis.activeAuditors, description: overview.definitions.activeAuditors ?? "", icon: <ShieldCheck size={20} />, accent: "#16a34a", soft: "#dcfce7" },
    { label: "Assigned Inspections", value: overview.kpis.assignedInspections, description: overview.definitions.assignedInspections ?? "", icon: <Briefcase size={20} />, accent: "#7c3aed", soft: "#ede9fe" },
    { label: "Ongoing Inspections", value: overview.kpis.ongoingInspections, description: overview.definitions.ongoingInspections ?? "", icon: <Clock3 size={20} />, accent: "#d97706", soft: "#fef3c7" },
    { label: "Completed Inspections", value: overview.kpis.completedInspections, description: overview.definitions.completedInspections ?? "", icon: <CheckCircle2 size={20} />, accent: "#059669", soft: "#d1fae5" },
    { label: "Pending Submissions", value: overview.kpis.pendingSubmissions, description: overview.definitions.pendingSubmissions ?? "", icon: <FileText size={20} />, accent: "#dc2626", soft: "#fee2e2" }
  ] : [];

  return (
    <div className="adash-page aop-page">
      <section className="adash-hero aop-hero">
        <div className="adash-hero-copy">
          <p className="adash-eyebrow">SAM OPERATIONS</p>
          <h1>Auditor Operations &amp; Performance Centre</h1>
          <p className="adash-desc">Cross-site performance, attendance evidence, visit scheduling and inspection reporting from live records.</p>
        </div>
        <div className="adash-hero-actions aop-hero-actions">
          <div className="aop-meta">
            {lastUpdated ? <span className="aop-updated"><Clock3 size={14} aria-hidden="true" /> Last updated: {new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(lastUpdated)}</span> : null}
          </div>
          <div className="adash-action-row">
            <button type="button" className="adash-btn adash-btn-secondary" onClick={() => setRefreshKey((key) => key + 1)} disabled={loading}><RefreshCcw size={14} aria-hidden="true" className={loading ? "adash-spin" : ""} /> Refresh</button>
          </div>
        </div>
      </section>

      {error ? <section className="adash-panel aop-alert aop-alert-error" role="alert"><strong>Unable to load this workspace.</strong><p>{error}</p></section> : null}
      {message ? <section className="adash-panel aop-alert aop-alert-info" role="status">{message}</section> : null}
      {loading && !overview ? <section className="adash-panel aop-loading" aria-live="polite"><span className="adash-skel adash-skel-icon" aria-hidden="true" /> Loading workspace…</section> : null}

      <section className="adash-kpi-grid aop-kpi-grid" aria-label="Auditor performance indicators">
        {kpis.map((kpi) => <KpiCard key={kpi.label} {...kpi} />)}
      </section>

      <section className="adash-panel aop-section aop-filters-panel">
        <div className="aop-section-head">
          <div>
            <h2>Workspace Filters</h2>
            <p>All panels below use the same database-backed filters.</p>
          </div>
          <div className="aop-month-nav">
            <button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" onClick={() => setMonth((value) => shiftMonth(value, -1))}>Previous month</button>
            <strong className="aop-month-label">{monthLabel(month)}</strong>
            <button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" onClick={() => setMonth((value) => shiftMonth(value, 1))}>Next month</button>
          </div>
        </div>
        <div className="aop-filter-grid">
          <label className="aop-field"><span>Client</span>
            <select className="adash-select" value={clientId} onChange={(event) => { setClientId(event.target.value); setSiteId(""); }}>
              <option value="">All clients</option>
              {(options?.clients ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className="aop-field"><span>Site</span>
            <select className="adash-select" value={siteId} onChange={(event) => setSiteId(event.target.value)}>
              <option value="">All sites</option>
              {(options?.sites ?? []).filter((item) => !clientId || item.clientId === Number(clientId)).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className="aop-field"><span>Auditor</span>
            <select className="adash-select" value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}>
              <option value="">All auditors</option>
              {(options?.auditors ?? []).map((item) => <option key={item.id} value={item.id}>{item.fullName}</option>)}
            </select>
          </label>
          <label className="aop-field"><span>Selected month</span><input className="adash-select" type="month" value={month} onChange={(event) => event.target.value && setMonth(event.target.value)} /></label>
        </div>
      </section>

      <section className="adash-panel aop-section">
        <div className="aop-section-head">
          <div><h2>Performance Analytics</h2><p>Completion rates, six-month trend and auditor-level workload, filtered by the workspace controls.</p></div>
          <button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" onClick={exportAnalytics}><Download size={14} aria-hidden="true" /> Export CSV</button>
        </div>
        <div className="aop-summary-cards">
          {[
            { label: "Inspection Completion", rate: analytics?.inspection.completionRate, detail: `${analytics?.inspection.completed ?? 0} of ${analytics?.inspection.assigned ?? 0} inspections`, color: "#2563eb" },
            { label: "Attendance Completion", rate: analytics?.attendance.completionRate, detail: `${analytics?.attendance.attended ?? 0} of ${analytics?.attendance.scheduled ?? 0} scheduled visits`, color: "#16a34a" },
            { label: "Report Generation", rate: analytics?.reporting.generationRate, detail: `${analytics?.reporting.generated ?? 0} generated · ${analytics?.reporting.pending ?? 0} pending · ${analytics?.reporting.issued ?? 0} issued`, color: "#7c3aed" }
          ].map((card) => {
            const pct = card.rate ?? 0;
            return (
              <article key={card.label} className="aop-summary-card">
                <div className="aop-summary-top"><span className="aop-summary-label">{card.label}</span><strong className="aop-summary-rate">{percent(card.rate)}</strong></div>
                <div className="aop-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${card.label} ${percent(card.rate)}`}><i style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: card.color }} /></div>
                <small className="aop-summary-detail">{card.detail}</small>
              </article>
            );
          })}
        </div>
        <div className="aop-analytics-detail">
          <div className="aop-chart-panel">
            <h3>Six-month inspection trend</h3>
            <div className="aop-trend-list">
              {(analytics?.inspection.monthlyTrend ?? []).map((item) => {
                const completion = item.assigned ? Math.round((item.completed / item.assigned) * 100) : 0;
                return (
                  <div className="aop-trend-row" key={item.month} title={`${monthLabel(item.month)}: ${item.completed} completed of ${item.assigned} total (${completion}%)`}>
                    <span className="aop-trend-month">{monthLabel(item.month)}</span>
                    <div className="aop-trend-track" aria-hidden="true">
                      <i className="aop-trend-total" style={{ width: `${item.assigned ? 100 : 0}%` }} />
                      <i className="aop-trend-completed" style={{ width: `${completion}%` }} />
                    </div>
                    <strong className="aop-trend-value">{item.completed}/{item.assigned}</strong>
                  </div>
                );
              })}
            </div>
            <div className="aop-legend"><span><i className="aop-legend-dot completed" /> Completed</span><span><i className="aop-legend-dot total" /> Total</span></div>
          </div>
          <div className="aop-table-panel">
            <h3>Auditor Workload</h3>
            {!analytics?.auditors.length ? <div className="aop-empty">No auditor workload in this period.</div> : (
              <div className="aop-table-wrap"><table className="aop-table"><thead><tr><th>Auditor</th><th>Assigned</th><th>Completed</th><th>Attendance</th></tr></thead><tbody>{analytics.auditors.map((item) => (
                <tr key={item.employeeId}><td>{item.auditorName}</td><td>{item.assigned}</td><td>{item.completed}</td><td>{item.attended}/{item.scheduled}</td></tr>
              ))}</tbody></table></div>
            )}
          </div>
        </div>
      </section>

      {dataIssues.length ? (
        <section className="adash-panel aop-section aop-data-quality" role="status">
          <div className="aop-section-head"><div><h2>Data quality notes</h2><p>Records are preserved; these issues are surfaced for follow-up only.</p></div></div>
          <ul className="aop-quality-list">{dataIssues.map((issue) => <li key={issue}><AlertTriangle size={14} aria-hidden="true" /> {issue}</li>)}</ul>
        </section>
      ) : null}

      <section className="adash-panel aop-section">
        <div className="aop-section-head">
          <div><h2>Auditor Directory</h2><p>Search, sort, paginate and open a single auditor profile.</p></div>
          <button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" onClick={exportDirectory}><Download size={14} aria-hidden="true" /> Export CSV</button>
        </div>
        <div className="aop-filter-grid aop-filter-grid-4">
          <label className="aop-field aop-field-search"><span>Search</span><div className="aop-search"><Search size={15} aria-hidden="true" /><input className="adash-select" value={directorySearch} onChange={(event) => setDirectorySearch(event.target.value)} placeholder="Name, email or phone" /></div></label>
          <label className="aop-field"><span>Status</span>
            <select className="adash-select" value={directoryStatus} onChange={(event) => setDirectoryStatus(event.target.value)}>
              <option value="all">All statuses</option><option value="Active">Active</option><option value="Pending Activation">Pending Activation</option><option value="Inactive">Inactive</option><option value="Suspended">Suspended</option>
            </select>
          </label>
          <label className="aop-field"><span>Sort</span>
            <select className="adash-select" value={directorySort} onChange={(event) => setDirectorySort(event.target.value)}>
              <option value="name">Name</option><option value="status">Status</option><option value="assignedInspections">Assigned inspections</option><option value="completedInspections">Completed inspections</option><option value="pendingInspections">Pending inspections</option><option value="lastActivityAt">Last activity</option>
            </select>
          </label>
          <label className="aop-field"><span>Direction</span>
            <select className="adash-select" value={directoryDirection} onChange={(event) => setDirectoryDirection(event.target.value as "asc" | "desc")}><option value="asc">Ascending</option><option value="desc">Descending</option></select>
          </label>
        </div>
        {!directory?.items.length ? <div className="aop-empty"><h3>No auditors found</h3><p>Adjust search or filters to see results.</p></div> : (
          <div className="aop-table-wrap"><table className="aop-table">
            <thead><tr><th>Auditor</th><th>Email</th><th>Contact</th><th>Status</th><th>Assigned</th><th>Ongoing</th><th>Completed</th><th>Pending</th><th>Last Activity</th><th>Action</th></tr></thead>
                        <tbody>{directory.items.map((item) => (
              <tr key={item.id}>
                <td><div className="aop-cell-main">{item.fullName}{item.dataIssue ? <small className="aop-issue">{item.dataIssue}</small> : null}</div></td>
                <td>{item.workEmail}</td><td>{item.phone ?? "—"}</td>
                <td><span className={"aop-badge aop-badge-${statusClass(item.status)}"}>{item.status}</span></td>
                <td>{item.assignedInspections}</td><td>{item.ongoingInspections}</td><td>{item.completedInspections}</td><td>{item.pendingInspections}</td>
                <td>{item.lastActivityAt ? formatDate(item.lastActivityAt) : "—"}</td>
                <td><button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" onClick={() => void openProfile(item)}>Profile</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <div className="aop-pagination">
          <button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" disabled={directoryPage <= 1} onClick={() => setDirectoryPage((page) => Math.max(1, page - 1))}>Previous</button>
          <span>Page {directory?.page ?? 1} of {Math.max(1, Math.ceil((directory?.total ?? 0) / 10))} · {directory?.total ?? 0} auditors</span>
          <button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" disabled={!directory || directoryPage * 10 >= directory.total} onClick={() => setDirectoryPage((page) => page + 1)}>Next</button>
        </div>
      </section>

      {profile ? (
        <section className="adash-panel aop-section aop-profile">
          <div className="aop-section-head">
            <div><h2>{profile.auditor.fullName}</h2><p>{profile.auditor.workEmail} · {profile.auditor.status}</p></div>
            <button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" onClick={() => setProfile(null)}>Close profile</button>
          </div>
          <div className="aop-tabs" role="tablist">{PROFILE_TABS.map((tab) => (
            <button key={tab} type="button" role="tab" aria-selected={profileTab === tab} className={profileTab === tab ? "aop-tab active" : "aop-tab"} onClick={() => setProfileTab(tab)}>{tab}</button>
          ))}</div>
          <div className="aop-tab-content">
            {profileTab === "Overview" ? <div className="aop-profile-grid">
              {[["Status", profile.auditor.status], ["Assignable", profile.auditor.isAssignable ? "Yes" : "No"], ["Assigned sites", String(profile.auditor.assignedSites)], ["Visits", String(profile.auditor.totalVisits)], ["Inspections", String(profile.auditor.assignedInspections)], ["Last activity", profile.auditor.lastActivityAt ? formatDate(profile.auditor.lastActivityAt) : "—"]].map(([label, value]) => (
                <article key={label}><span>{label}</span><strong>{value}</strong></article>
              ))}
            </div> : null}
            {profileTab === "Assignments" ? (profile.assignments.length ? <div className="aop-table-wrap"><table className="aop-table"><thead><tr><th>Client</th><th>Site</th><th>Status</th><th>Effective</th></tr></thead><tbody>{profile.assignments.map((item) => <tr key={item.id}><td>{item.clientName}</td><td>{item.siteName}</td><td>{item.status}</td><td>{item.effectiveFrom ? formatDate(item.effectiveFrom) : "—"}</td></tr>)}</tbody></table></div> : <div className="aop-empty">No assignments.</div>) : null}
            {profileTab === "Attendance" ? (profile.attendance.length ? <div className="aop-table-wrap"><table className="aop-table"><thead><tr><th>Date</th><th>Client</th><th>Site</th><th>Check-in</th><th>Check-out</th><th>Evidence</th></tr></thead><tbody>{profile.attendance.map((item) => <tr key={item.checkinEventId}><td>{formatDate(item.checkInAt)}</td><td>{item.clientName}</td><td>{item.siteName}</td><td>{formatTime(item.checkInAt)}</td><td>{formatTime(item.checkOutAt)}</td><td>{item.checkInEvidenceId ? <button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" onClick={() => void openEvidence(item.checkInEvidenceId as number, `Arrival evidence #${item.checkInEvidenceId}`)}>View</button> : "—"}</td></tr>)}</tbody></table></div> : <div className="aop-empty">No attendance records.</div>) : null}
            {profileTab === "Inspections" ? (profile.inspections.length ? <div className="aop-table-wrap"><table className="aop-table"><thead><tr><th>ID</th><th>Date</th><th>Site</th><th>Inspection</th><th>Report</th></tr></thead><tbody>{profile.inspections.map((item) => <tr key={item.id}><td>{item.id}</td><td>{formatDate(item.inspectionDate)}</td><td>{item.siteName}</td><td>{item.inspectionStatus}</td><td>{item.reportDisplayStatus}</td></tr>)}</tbody></table></div> : <div className="aop-empty">No inspections.</div>) : null}
            {profileTab === "Reports" ? (profile.reports.length ? <div className="aop-table-wrap"><table className="aop-table"><thead><tr><th>Report</th><th>Inspection</th><th>Site</th><th>Status</th></tr></thead><tbody>{profile.reports.map((item) => <tr key={item.reportId as number}><td>{item.reportNumber ?? "—"}</td><td>{item.id}</td><td>{item.siteName}</td><td>{item.reportDisplayStatus}</td></tr>)}</tbody></table></div> : <div className="aop-empty">No reports generated.</div>) : null}
            {profileTab === "Activity" ? (profile.activity.length ? <ul className="aop-activity">{profile.activity.map((item) => <li key={item.id}><time>{formatDateTime(item.occurredAt)}</time><span>{item.eventType}</span><small>{item.targetType}{item.targetId ? ` #${item.targetId}` : ""}</small></li>)}</ul> : <div className="aop-empty">No activity recorded.</div>) : null}
          </div>
        </section>
      ) : null}

      <section className="adash-panel aop-section">
        <div className="aop-section-head">
          <div><h2>Monthly Attendance Register</h2><p>KPIs and rows share the same month, client, site and status filters.</p></div>
          <button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" onClick={exportAttendance}><Download size={14} aria-hidden="true" /> Export CSV</button>
        </div>
        <div className="aop-attendance-kpis">
          {[
            ["Total Scheduled Visits", attendance?.summary.totalScheduledVisits ?? 0],
            ["Completed Attendances", attendance?.summary.completedAttendances ?? 0],
            ["Currently Checked-in Visits", attendance?.summary.currentlyCheckedIn ?? 0],
            ["Incomplete Visits", attendance?.summary.incompleteVisits ?? 0],
            ["Cancelled Visits", attendance?.summary.cancelledVisits ?? 0],
            ["Missed Visits", attendance?.summary.missedVisits ?? 0],
            ["Off-cycle Attendance Records", attendance?.summary.offCycleAttendanceRecords ?? 0],
            ["Auditors with Attendance Records", attendance?.summary.auditorsWithAttendance ?? 0]
          ].map(([label, value]) => (
            <article key={String(label)} className="aop-attendance-kpi"><strong>{Number(value).toLocaleString("en-IN")}</strong><span>{label}</span></article>
          ))}
        </div>
        <div className="aop-filter-grid aop-filter-grid-1">
          <label className="aop-field"><span>Status</span>
            <select className="adash-select" value={attendanceStatus} onChange={(event) => setAttendanceStatus(event.target.value)}>
              <option value="">All statuses</option><option value="Checked In">Checked In</option><option value="Checked Out">Checked Out</option><option value="Incomplete">Incomplete</option>
            </select>
          </label>
        </div>
        {!attendance?.items.length ? <div className="aop-empty"><h3>No attendance records</h3></div> : (
          <div className="aop-table-wrap"><table className="aop-table">
            <thead><tr><th>Date</th><th>Auditor</th><th>Client</th><th>Site</th><th>Check-in</th><th>Check-out</th><th>Duration</th><th>Status</th><th>Evidence</th></tr></thead>
            <tbody>{attendance.items.map((item) => (
              <tr key={item.checkinEventId}>
                <td><div className="aop-cell-main">{formatDate(item.checkInAt)}{item.dataIssue ? <small className="aop-issue">{item.dataIssue}</small> : null}</div></td>
                <td>{item.auditorName}</td><td>{item.clientName}</td><td>{item.siteName}</td>
                <td>{formatDateTime(item.checkInAt)}</td><td>{formatDateTime(item.checkOutAt)}</td><td>{duration(item.durationMinutes)}</td>
                <td><span className={`aop-badge aop-badge-${statusClass(item.attendanceStatus)}`}>{item.attendanceStatus}</span></td>
                <td className="aop-action-cell">
                  {item.checkInEvidenceId ? <button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" onClick={() => void openEvidence(item.checkInEvidenceId as number, `Arrival evidence #${item.checkInEvidenceId}`)}>Arrival</button> : null}
                  {item.checkOutEvidenceId ? <button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" onClick={() => void openEvidence(item.checkOutEvidenceId as number, `Departure evidence #${item.checkOutEvidenceId}`)}>Departure</button> : null}
                  {item.missingEvidence ? <span className="aop-issue-inline">Evidence missing</span> : null}
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <section className="adash-panel aop-section">
        <div className="aop-section-head"><div><h2>Scheduled Visits</h2><p>Visit state comes from the visit record; inspection and report states stay separate.</p></div></div>
        {canSchedule ? (
          <form className="aop-schedule-form" onSubmit={(event) => void handleSchedule(event)}>
            <label className="aop-field"><span>Client</span><select className="adash-select" required value={scheduleForm.clientId} onChange={(event) => setScheduleForm({ ...scheduleForm, clientId: event.target.value, siteId: "" })}><option value="">Select client</option>{(options?.clients ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label className="aop-field"><span>Site</span><select className="adash-select" required value={scheduleForm.siteId} onChange={(event) => setScheduleForm({ ...scheduleForm, siteId: event.target.value })}><option value="">Select site</option>{siteChoices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label className="aop-field"><span>Auditor</span><select className="adash-select" required value={scheduleForm.employeeId} onChange={(event) => setScheduleForm({ ...scheduleForm, employeeId: event.target.value })}><option value="">Select active auditor</option>{(options?.auditors ?? []).map((item) => <option key={item.id} value={item.id}>{item.fullName}</option>)}</select></label>
            <label className="aop-field"><span>Start date</span><input className="adash-select" required type="datetime-local" value={scheduleForm.start} onChange={(event) => setScheduleForm({ ...scheduleForm, start: event.target.value })} /></label>
            <label className="aop-field"><span>End date</span><input className="adash-select" required type="datetime-local" value={scheduleForm.end} onChange={(event) => setScheduleForm({ ...scheduleForm, end: event.target.value })} /></label>
            <label className="aop-field aop-field-purpose"><span>Purpose</span><input className="adash-select" value={scheduleForm.purpose} onChange={(event) => setScheduleForm({ ...scheduleForm, purpose: event.target.value })} placeholder="Inspection type" /></label>
            <div className="aop-schedule-action"><button type="submit" className="adash-btn adash-btn-primary" disabled={busy}><CalendarClock size={14} aria-hidden="true" /> {busy ? "Scheduling…" : "Schedule Visit"}</button></div>
          </form>
        ) : <p className="aop-muted">You do not have permission to schedule visits.</p>}
        <div className="aop-filter-grid aop-filter-grid-1">
          <label className="aop-field"><span>Visit status</span>
            <select className="adash-select" value={visitStatus} onChange={(event) => setVisitStatus(event.target.value)}>
              <option value="all">All statuses</option><option value="Scheduled">Scheduled</option><option value="In Progress">In Progress</option><option value="Completed">Completed</option><option value="Missed">Missed</option><option value="Cancelled">Cancelled</option>
            </select>
          </label>
        </div>
        {!visits?.items.length ? <div className="aop-empty"><h3>No visits found</h3></div> : (
          <div className="aop-table-wrap"><table className="aop-table">
            <thead><tr><th>ID</th><th>Auditor</th><th>Client / Site</th><th>Scheduled</th><th>Visit status</th><th>Inspection status</th><th>Report status</th><th>Actions</th></tr></thead>
            <tbody>{visits.items.map((item) => (
              <tr key={item.id}>
                <td>{item.id}</td><td>{item.auditorName}</td><td>{item.clientName} / {item.siteName}</td>
                <td><div className="aop-cell-main">{formatDateTime(item.plannedStart)}{item.dataIssue ? <small className="aop-issue">{item.dataIssue}</small> : null}</div></td>
                <td><span className={`aop-badge aop-badge-${statusClass(item.displayStatus)}`}>{item.displayStatus}</span></td>
                <td>{item.inspectionStatus ?? "Not started"}</td>
                <td>{item.reportNumber ?? item.reportDisplayStatus}</td>
                <td>{item.canCancel ? <button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" disabled={busy} onClick={() => void cancelScheduledVisit(item)}>Cancel visit</button> : "—"}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <section className="adash-panel aop-section">
        <div className="aop-section-head"><div><h2>Inspections &amp; Reports</h2><p>Inspection submission and report generation are shown as separate statuses.</p></div></div>
        <div className="aop-filter-grid aop-filter-grid-1">
          <label className="aop-field"><span>Inspection status</span>
            <select className="adash-select" value={inspectionStatus} onChange={(event) => setInspectionStatus(event.target.value)}>
              <option value="all">All statuses</option><option value="Draft">Draft</option><option value="In Progress">In Progress</option><option value="Submitted">Submitted</option><option value="Amended">Amended</option>
            </select>
          </label>
        </div>
        <div className="aop-inspection-summary">
          {[
            ["Draft", inspections?.summary.draft ?? 0],
            ["In Progress", inspections?.summary.inProgress ?? 0],
            ["Submitted", inspections?.summary.submitted ?? 0],
            ["Amended", inspections?.summary.amended ?? 0],
            ["Reports generated", inspections?.summary.reportsGenerated ?? 0],
            ["Reports pending", inspections?.summary.reportsPending ?? 0]
          ].map(([label, value]) => <span key={String(label)} className="aop-summary-pill">{label} <strong>{value}</strong></span>)}
        </div>
        {!inspections?.items.length ? <div className="aop-empty"><h3>No inspections found</h3></div> : (
          <div className="aop-table-wrap"><table className="aop-table">
            <thead><tr><th>Inspection</th><th>Auditor</th><th>Site</th><th>Inspection status</th><th>Report status</th><th>Report actions</th></tr></thead>
            <tbody>{inspections.items.map((item) => (
              <tr key={item.id}>
                <td><div className="aop-cell-main">#{item.id}<small className="aop-cell-sub">{formatDate(item.inspectionDate)}</small></div></td>
                <td>{item.auditorName}</td><td>{item.clientName} / {item.siteName}</td>
                <td><span className={`aop-badge aop-badge-${statusClass(item.inspectionDisplayStatus)}`}>{item.inspectionDisplayStatus}</span></td>
                <td><span className={`aop-badge aop-badge-${statusClass(item.reportDisplayStatus)}`}>{item.reportDisplayStatus}</span></td>
                <td className="aop-action-cell">
                  {item.canGenerateReport ? <button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" disabled={busy} onClick={() => void generateInspectionReport(item)}>Generate report</button> : null}
                  {item.canViewReport && item.reportRevisionId ? <><button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" onClick={() => void downloadReport(item, "pdf")}>PDF</button> <button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" onClick={() => void downloadReport(item, "word")}>Word</button></> : null}
                  {!item.canGenerateReport && !(item.canViewReport && item.reportRevisionId) ? "—" : null}
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      {preview ? (
        <div className="aop-preview-backdrop" role="presentation" onClick={() => setPreview(null)}>
          <section className="aop-preview" role="dialog" aria-label={preview.label} onClick={(event) => event.stopPropagation()}>
            <header><strong>{preview.label}</strong><button type="button" className="adash-btn adash-btn-secondary adash-btn-sm" onClick={() => setPreview(null)}>Close</button></header>
            <img src={preview.url} alt={preview.label} />
          </section>
        </div>
      ) : null}
    </div>
  );
}

