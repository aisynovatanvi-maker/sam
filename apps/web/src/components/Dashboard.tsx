import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  Building2, MapPin, Users, CalendarDays, FileText, ShieldAlert, ArrowRight,
  Clock, PlayCircle, CheckCircle2, FileClock, AlertTriangle, Clock3,
  Calendar, Activity, UserPlus, ClipboardCheck, FilePlus2,
  Filter, RefreshCw, Plus, ChevronRight, Database, CheckCheck
} from "lucide-react";
import type { ActivityEvent, DashboardOverview, DashboardQuery } from "../services/dashboard.js";
import type { Visit } from "../services/scheduling.js";

export type QuickActionKey = "add-client" | "add-site" | "add-employee" | "schedule-visit" | "review-inspections" | "review-findings" | "review-reports";
export type RecoveryAction = "generate" | "revoke";

export interface DashboardFilters {
  from: string;
  to: string;
}

interface Props {
  hasPermission: (permission: string) => boolean;
  loading: boolean;
  error: string | null;
  overview: DashboardOverview | null;
  visits?: Visit[];
  siteVisits?: Visit[];
  siteVisitVisits?: Visit[];
  inspections?: unknown[];
  inspectionStatus?: Array<{ label: string; total: number }>;
  findings?: unknown[];
  findingStatus?: Array<{ label: string; total: number }>;
  findingsStatus?: Array<{ label: string; total: number }>;
  findingSeverity?: Array<{ label: string; total: number }>;
  findingsOverview?: Array<{ label: string; total: number }>;
  userEmail?: string | null;
  filters: DashboardFilters;
  activityType: string;
  onFiltersChange: (filters: DashboardFilters) => void;
  onActivityTypeChange: (type: string) => void;
  onLoadMore: () => void;
  onRefresh: () => void;
  onNavigate: (page: string, options?: { search?: string; id?: number; status?: string }) => void;
  onQuickAction: (action: QuickActionKey) => void;
  onRecoveryAction: (id: number, action: RecoveryAction) => Promise<void>;
  recoveryBusyId: number | null;
  recoveryMessage: string | null;
}

const ACTIVITY_FILTERS = [
  { key: "all", label: "All" },
  { key: "inspection", label: "Inspections" },
  { key: "report", label: "Reports" },
  { key: "visit", label: "Site Visits" },
  { key: "employee", label: "Employees" }
];

const KPI_SUMMARIES: Record<string, string> = {
  totalClients: "Registered client organisations.",
  totalSites: "Sites across all clients.",
  totalEmployees: "Active employee profiles.",
  totalSiteVisits: "Recorded site visits.",
  totalInspectionReports: "Generated inspection reports.",
  pendingRecoveryRequests: "Recovery requests awaiting action."
};

const OP_SUMMARIES: Record<string, string> = {
  upcomingVisits: "Scheduled or in-progress visits.",
  ongoingInspections: "Draft inspections in progress.",
  completedInspections: "Submitted inspections.",
  pendingReports: "Reports awaiting completion or approval.",
  openFindings: "Findings open or awaiting verification.",
  overdueCorrectiveActions: "Corrective actions past target date."
};

const QUICK_ACTIONS: Array<{ key: QuickActionKey; label: string; icon: ReactNode; permission: string; tone: string }> = [
  { key: "add-client", label: "Add Client", icon: <Building2 size={17} />, permission: "clients.manage", tone: "blue" },
  { key: "add-site", label: "Add Site", icon: <MapPin size={17} />, permission: "sites.manage", tone: "teal" },
  { key: "add-employee", label: "Add Employee", icon: <UserPlus size={17} />, permission: "employees.manage", tone: "indigo" },
  { key: "schedule-visit", label: "Schedule Visit", icon: <CalendarDays size={17} />, permission: "site_visits.manage", tone: "cyan" },
  { key: "review-inspections", label: "Review Inspections", icon: <ClipboardCheck size={17} />, permission: "inspections.read", tone: "amber" },
  { key: "review-findings", label: "Review Findings", icon: <AlertTriangle size={17} />, permission: "findings.read", tone: "orange" },
  { key: "review-reports", label: "Review Reports", icon: <FileText size={17} />, permission: "reports.read", tone: "violet" }
];

const APP_TIME_ZONE = "Asia/Kolkata";

function fmtDateTime(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  }).format(date);
  return `${formatted} IST`;
}

function adminGreeting(): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function titleCase(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function statusTone(value?: string | null): string {
  const status = String(value ?? "").toLowerCase();
  if (["issued", "approved", "completed", "verified", "closed"].includes(status)) return "success";
  if (["changes_requested", "rejected", "expired", "overdue", "no_show"].includes(status)) return "danger";
  if (["submitted", "review", "in_review", "in_progress", "pending", "draft", "scheduled"].includes(status)) return "warning";
  return "neutral";
}

function PanelHeader({ title, description, aside }: { title: string; description: string; aside?: ReactNode }) {
  return (
    <div className="adash-panel-head">
      <div><h2>{title}</h2><p>{description}</p></div>
      {aside != null ? <span className="adash-count">{aside}</span> : null}
    </div>
  );
}

function StatusBadge({ status, variant = "status", tone }: { status: string; variant?: "status" | "badge"; tone?: string }) {
  const prefix = variant === "badge" ? "adash-badge" : "adash-status";
  return <span className={`${prefix} ${prefix}-${tone ?? statusTone(status)}`}>{titleCase(status)}</span>;
}

function EmptyState({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <div className="adash-empty">{icon}<p>{children}</p></div>;
}

function activityIcon(type: string): ReactNode {
  if (type === "client") return <Building2 size={15} />;
  if (type === "site") return <MapPin size={15} />;
  if (type === "employee") return <UserPlus size={15} />;
  if (type === "visit") return <CalendarDays size={15} />;
  if (type === "inspection") return <ClipboardCheck size={15} />;
  if (type === "report") return <FilePlus2 size={15} />;
  return <Activity size={15} />;
}

const SITE_VISIT_STATUSES = [
  { key: "upcoming", label: "Upcoming Visits", color: "#2563eb", aliases: ["scheduled", "upcoming", "planned", "upcoming_visits", "upcoming visits"] },
  { key: "inProgress", label: "In Progress Visits", color: "#0f766e", aliases: ["in_progress", "inprogress", "ongoing", "active", "in_progress_visits", "in progress visits"] },
  { key: "completed", label: "Completed Visits", color: "#047857", aliases: ["completed", "done", "finished", "completed_visits", "completed visits"] },
  { key: "missed", label: "Missed Visits", color: "#c2410c", aliases: ["no_show", "missed", "missed_visit", "missed visits", "no-show", "noshow"] },
  { key: "cancelled", label: "Cancelled Visits", color: "#b91c1c", aliases: ["cancelled", "canceled", "cancelled_visits", "cancelled visits"] }
];

function normaliseVisitStatus(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function siteVisitStatusRows(overview: DashboardOverview | null, visits?: Visit[]): Array<{ label: string; total: number }> {
  const analytics = (overview?.analytics ?? {}) as Record<string, unknown>;
  const candidates = [
    analytics.siteVisitStatus,
    analytics.siteVisits,
    analytics.visitStatus,
    analytics.siteVisitOverview,
    analytics.visitOverview,
    analytics.visitsByStatus,
    analytics.siteVisitCounts,
    (overview as unknown as Record<string, unknown> | null)?.siteVisitStatus,
    (overview as unknown as Record<string, unknown> | null)?.siteVisits,
    (overview as unknown as Record<string, unknown> | null)?.visitStatus
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate) && candidate.length > 0) {
      return candidate.map((item) => {
        const row = (item ?? {}) as Record<string, unknown>;
        return {
          label: String(row.label ?? row.status ?? row.key ?? row.name ?? ""),
          total: Number(row.total ?? row.count ?? row.value ?? row.visits ?? 0)
        };
      });
    }
  }
  if (visits && visits.length > 0) {
    const counts = new Map<string, number>();
    for (const visit of visits) {
      const key = normaliseVisitStatus(visit.status);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].map(([label, total]) => ({ label, total }));
  }
  return [];
}

function SiteVisitOverviewChart({ overview, visits, loading }: { overview: DashboardOverview | null; visits?: Visit[]; loading: boolean }) {
  const rows = siteVisitStatusRows(overview, visits);
  const counts = SITE_VISIT_STATUSES.reduce<Record<string, number>>((accumulator, status) => {
    accumulator[status.key] = rows.reduce((sum, row) => status.aliases.includes(normaliseVisitStatus(row.label)) ? sum + row.total : sum, 0);
    return accumulator;
  }, {});
  const total = SITE_VISIT_STATUSES.reduce((sum, status) => sum + (counts[status.key] ?? 0), 0);
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  let cursor = 0;
  const slices = SITE_VISIT_STATUSES.map((status) => {
    const value = counts[status.key] ?? 0;
    const length = total > 0 ? (value / total) * circumference : 0;
    const slice = { ...status, value, length, offset: cursor };
    cursor += length;
    return slice;
  });

  if (loading && !overview) {
    return <div className="adash-skel adash-skel-wide" aria-busy="true" />;
  }

  if (total === 0) {
    return <EmptyState icon={<CalendarDays size={20} />}>No site visits recorded.</EmptyState>;
  }

  return (
    <div className="adash-svo-layout" data-testid="site-visit-overview-chart">
      <svg className="adash-svo-svg" viewBox="0 0 120 120" role="img" aria-label="Site Visit Overview chart">
        <circle cx="60" cy="60" r={radius} fill="none" stroke="rgba(148, 163, 184, 0.18)" strokeWidth="12" />
        {slices.filter((slice) => slice.value > 0).map((slice) => (
          <circle
            key={slice.key}
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke={slice.color}
            strokeWidth="12"
            strokeLinecap="butt"
            strokeDasharray={`${slice.length} ${circumference - slice.length}`}
            strokeDashoffset={-slice.offset}
            transform="rotate(-90 60 60)"
          >
            <title>{`${slice.label}: ${slice.value}`}</title>
          </circle>
        ))}
        <text x="60" y="55" textAnchor="middle" className="adash-svo-total">{total}</text>
        <text x="60" y="72" textAnchor="middle" className="adash-svo-total-label">visits</text>
      </svg>
      <ul className="adash-svo-legend">
        {SITE_VISIT_STATUSES.map((status) => (
            <li key={status.key} className="adash-svo-legend-item" title={`${status.label}: ${counts[status.key] ?? 0} (${total > 0 ? Math.round(((counts[status.key] ?? 0) / total) * 100) : 0}%)`}>
            <span className="adash-svo-dot" style={{ background: status.color }} />
            <span className="adash-svo-label">{status.label}</span>
            <strong className="adash-svo-value">{counts[status.key] ?? 0}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

const INSPECTION_STATUS_COLORS: Record<string, string> = {
  completed: "#047857",
  submitted: "#2563eb",
  in_progress: "#0f766e",
  pending: "#c2410c",
  draft: "#94a3b8",
  approved: "#047857",
  rejected: "#b91c1c",
  under_review: "#d97706",
  amended: "#7c3aed"
};
const INSPECTION_STATUS_FALLBACK = ["#2563eb", "#0f766e", "#047857", "#c2410c", "#b91c1c", "#7c3aed"];

function inspectionStatusRows(
  overview: DashboardOverview | null,
  inspections?: unknown[],
  direct?: Array<{ label: string; total: number }>
): Array<{ label: string; total: number }> {
  if (Array.isArray(direct) && direct.length > 0) {
    return direct.map((item) => ({ label: String(item.label), total: Number(item.total) }));
  }
  const analytics = (overview?.analytics ?? {}) as Record<string, unknown>;
  const candidate = analytics.inspectionStatus;
  if (Array.isArray(candidate) && candidate.length > 0) {
    return candidate.map((item) => {
      const row = (item ?? {}) as Record<string, unknown>;
      return { label: String(row.label ?? row.status ?? row.key ?? ""), total: Number(row.total ?? row.count ?? row.value ?? 0) };
    });
  }
  if (Array.isArray(inspections) && inspections.length > 0) {
    const counts = new Map<string, number>();
    for (const item of inspections) {
      const row = (item ?? {}) as Record<string, unknown>;
      const raw = String(row.status ?? row.displayStatus ?? "pending").toLowerCase();
      const label = raw === "submitted" || raw === "amended" ? "completed" : raw === "draft" ? "pending" : raw;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts.entries()].map(([label, total]) => ({ label, total }));
  }
  return [];
}

function InspectionStatusChart({ overview, inspections, direct, loading }: { overview: DashboardOverview | null; inspections?: unknown[]; direct?: Array<{ label: string; total: number }>; loading: boolean }) {
  const rows = inspectionStatusRows(overview, inspections, direct);
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  let cursor = 0;
  const slices = rows.map((row, index) => {
    const key = row.label.toLowerCase().replace(/[\s-]+/g, "_");
    const color = INSPECTION_STATUS_COLORS[key] ?? INSPECTION_STATUS_FALLBACK[index % INSPECTION_STATUS_FALLBACK.length];
    const length = total > 0 ? (row.total / total) * circumference : 0;
    const slice = { label: row.label, total: row.total, color, length, offset: cursor };
    cursor += length;
    return slice;
  });

  if (loading && !overview && !direct && (!inspections || inspections.length === 0)) {
    return <div className="adash-skel adash-skel-wide" aria-busy="true" />;
  }
  if (total === 0) {
    return <EmptyState icon={<ClipboardCheck size={20} />}>No inspections recorded.</EmptyState>;
  }

  return (
    <div className="adash-is-layout" data-testid="inspection-status-chart">
      <svg className="adash-is-svg" viewBox="0 0 120 120" role="img" aria-label="Inspection Status chart">
        <circle cx="60" cy="60" r={radius} fill="none" stroke="rgba(148, 163, 184, 0.18)" strokeWidth="12" />
        {slices.filter((slice) => slice.total > 0).map((slice) => (
          <circle
            key={slice.label}
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke={slice.color}
            strokeWidth="12"
            strokeLinecap="butt"
            strokeDasharray={`${slice.length} ${circumference - slice.length}`}
            strokeDashoffset={-slice.offset}
            transform="rotate(-90 60 60)"
          >
            <title>{`${titleCase(slice.label)}: ${slice.total}`}</title>
          </circle>
        ))}
        <text x="60" y="55" textAnchor="middle" className="adash-is-total">{total}</text>
        <text x="60" y="72" textAnchor="middle" className="adash-is-total-label">inspections</text>
      </svg>
      <ul className="adash-is-legend">
        {slices.map((slice) => (
            <li key={slice.label} className="adash-is-legend-item" title={`${titleCase(slice.label)}: ${slice.total} (${total > 0 ? Math.round((slice.total / total) * 100) : 0}%)`}>
            <span className="adash-is-dot" style={{ background: slice.color }} />
            <span className="adash-is-label">{titleCase(slice.label)}</span>
            <strong className="adash-is-value">{slice.total}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

const FINDING_STATUS_COLORS: Record<string, string> = {
  open: "#b91c1c",
  in_progress: "#c2410c",
  resolved_pending_verification: "#2563eb",
  resolved: "#2563eb",
  verified: "#0f766e",
  closed: "#047857"
};
const FINDING_STATUS_FALLBACK = ["#b91c1c", "#c2410c", "#2563eb", "#0f766e", "#047857", "#7c3aed"];

function findingStatusRows(
  overview: DashboardOverview | null,
  findings?: unknown[],
  direct?: Array<{ label: string; total: number }>
): Array<{ label: string; total: number }> {
  if (Array.isArray(direct) && direct.length > 0) {
    return direct.map((item) => ({ label: String(item.label), total: Number(item.total) }));
  }
  const analytics = (overview?.analytics ?? {}) as Record<string, unknown>;
  for (const key of ["findingResolution", "findings", "findingStatus", "findingsStatus"]) {
    const candidate = analytics[key];
    if (Array.isArray(candidate) && candidate.length > 0) {
      return candidate.map((item) => {
        const row = (item ?? {}) as Record<string, unknown>;
        return { label: String(row.label ?? row.status ?? row.key ?? ""), total: Number(row.total ?? row.count ?? row.value ?? 0) };
      });
    }
  }
  if (Array.isArray(findings) && findings.length > 0) {
    const counts = new Map<string, number>();
    for (const item of findings) {
      const row = (item ?? {}) as Record<string, unknown>;
      const label = String(row.status ?? "open").toLowerCase();
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts.entries()].map(([label, total]) => ({ label, total }));
  }
  return [];
}

function FindingsOverviewChart({ overview, findings, direct, loading }: { overview: DashboardOverview | null; findings?: unknown[]; direct?: Array<{ label: string; total: number }>; loading: boolean }) {
  const rows = findingStatusRows(overview, findings, direct);
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  let cursor = 0;
  const slices = rows.map((row, index) => {
    const key = row.label.toLowerCase().replace(/[\s-]+/g, "_");
    const color = FINDING_STATUS_COLORS[key] ?? FINDING_STATUS_FALLBACK[index % FINDING_STATUS_FALLBACK.length];
    const length = total > 0 ? (row.total / total) * circumference : 0;
    const slice = { label: row.label, total: row.total, color, length, offset: cursor };
    cursor += length;
    return slice;
  });

  if (loading && !overview && !direct && (!findings || findings.length === 0)) {
    return <div className="adash-skel adash-skel-wide" aria-busy="true" />;
  }
  if (total === 0) {
    return <EmptyState icon={<AlertTriangle size={20} />}>No findings recorded.</EmptyState>;
  }

  return (
    <div className="adash-fo-layout" data-testid="findings-overview-chart">
      <svg className="adash-fo-svg" viewBox="0 0 120 120" role="img" aria-label="Findings Overview chart">
        <circle cx="60" cy="60" r={radius} fill="none" stroke="rgba(148, 163, 184, 0.18)" strokeWidth="12" />
        {slices.filter((slice) => slice.total > 0).map((slice) => (
          <circle
            key={slice.label}
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke={slice.color}
            strokeWidth="12"
            strokeLinecap="butt"
            strokeDasharray={`${slice.length} ${circumference - slice.length}`}
            strokeDashoffset={-slice.offset}
            transform="rotate(-90 60 60)"
          >
            <title>{`${titleCase(slice.label)}: ${slice.total}`}</title>
          </circle>
        ))}
        <text x="60" y="55" textAnchor="middle" className="adash-fo-total">{total}</text>
        <text x="60" y="72" textAnchor="middle" className="adash-fo-total-label">findings</text>
      </svg>
      <ul className="adash-fo-legend">
        {slices.map((slice) => (
            <li key={slice.label} className="adash-fo-legend-item" title={`${titleCase(slice.label)}: ${slice.total} (${total > 0 ? Math.round((slice.total / total) * 100) : 0}%)`}>
            <span className="adash-fo-dot" style={{ background: slice.color }} />
            <span className="adash-fo-label">{titleCase(slice.label)}</span>
            <strong className="adash-fo-value">{slice.total}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Dashboard({
  hasPermission, loading, error, overview, visits, siteVisits, siteVisitVisits, inspections, inspectionStatus, findings, findingStatus, findingsStatus, findingSeverity: _findingSeverity, findingsOverview, userEmail, filters, activityType,
  onFiltersChange, onActivityTypeChange, onLoadMore, onRefresh, onNavigate,
  onQuickAction, onRecoveryAction, recoveryBusyId, recoveryMessage
}: Props) {
  const [from, setFrom] = useState(filters.from);
  const [to, setTo] = useState(filters.to);
  const [dateError, setDateError] = useState<string | null>(null);
  const activityScrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { setFrom(filters.from); setTo(filters.to); }, [filters.from, filters.to]);
  useEffect(() => {
    if (from && to && from > to) setDateError("From date must be on or before To date.");
    else setDateError(null);
  }, [from, to]);
  useEffect(() => { if (activityScrollRef.current) activityScrollRef.current.scrollTop = 0; }, [activityType]);

  const today = new Date();
  const day = today.toLocaleDateString("en-GB", { weekday: "long" });
  const date = today.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const definitions = overview?.definitions ?? {};

  const kpis = useMemo(() => [
    { key: "totalClients", label: "Total Clients", value: overview?.kpis.totalClients ?? 0, desc: definitions.totalClients, icon: <Building2 size={20} />, page: "clients", show: hasPermission("clients.read") || hasPermission("clients.manage"), accent: "#2563eb", soft: "#dbeafe", search: "", status: "" },
    { key: "totalSites", label: "Total Sites", value: overview?.kpis.totalSites ?? 0, desc: definitions.totalSites, icon: <MapPin size={20} />, page: "sites", show: hasPermission("sites.read") || hasPermission("sites.manage"), accent: "#0f766e", soft: "#ccfbf1", search: "", status: "" },
    { key: "totalEmployees", label: "Total Employees", value: overview?.kpis.totalEmployees ?? 0, desc: definitions.totalEmployees, icon: <Users size={20} />, page: "employees", show: hasPermission("employees.read") || hasPermission("employees.manage"), accent: "#4f46e5", soft: "#e0e7ff", search: "", status: "" },
    { key: "totalSiteVisits", label: "Total Site Visits", value: overview?.kpis.totalSiteVisits ?? 0, desc: definitions.totalSiteVisits, icon: <CalendarDays size={20} />, page: "schedule", show: hasPermission("site_visits.read") || hasPermission("site_assignments.read"), accent: "#0891b2", soft: "#cffafe", search: "", status: "" },
    { key: "totalInspectionReports", label: "Inspection Reports", value: overview?.kpis.totalInspectionReports ?? 0, desc: definitions.totalInspectionReports, icon: <FileText size={20} />, page: "reports", show: hasPermission("reports.read") || hasPermission("reports.create"), accent: "#7c3aed", soft: "#ede9fe", search: "", status: "" },
    { key: "pendingRecoveryRequests", label: "Pending Recovery Requests", value: overview?.kpis.pendingRecoveryRequests ?? 0, desc: definitions.pendingRecoveryRequests, icon: <ShieldAlert size={20} />, page: "dashboard", show: hasPermission("recovery.requests.read"), accent: "#dc2626", soft: "#fee2e2", search: "", status: "" }
  ].filter((k) => k.show), [overview, definitions, hasPermission]);

  const ops = useMemo(() => [
    { key: "upcomingVisits", label: "Upcoming Visits", value: overview?.operational.upcomingVisits ?? 0, icon: <Clock size={18} />, page: "schedule", show: hasPermission("site_visits.read"), tone: "blue", status: "scheduled" },
    { key: "ongoingInspections", label: "Ongoing Inspections", value: overview?.operational.ongoingInspections ?? 0, icon: <PlayCircle size={18} />, page: "inspections", show: hasPermission("inspections.read"), tone: "amber", status: "draft" },
    { key: "completedInspections", label: "Completed Inspections", value: overview?.operational.completedInspections ?? 0, icon: <CheckCircle2 size={18} />, page: "admin-submitted-inspections", show: hasPermission("inspections.read"), tone: "green", status: "" },
    { key: "pendingReports", label: "Pending Reports", value: overview?.operational.pendingReports ?? 0, icon: <FileClock size={18} />, page: "reports", show: hasPermission("reports.read"), tone: "violet", status: "pending" },
    { key: "openFindings", label: "Open Findings", value: overview?.operational.openFindings ?? 0, icon: <AlertTriangle size={18} />, page: "inspections", show: hasPermission("findings.read") || hasPermission("inspections.read"), tone: "orange", status: "" },
    { key: "overdueCorrectiveActions", label: "Overdue Corrective Actions", value: overview?.operational.overdueCorrectiveActions ?? 0, icon: <Clock3 size={18} />, page: "inspections", show: hasPermission("corrective_actions.read") || hasPermission("inspections.read"), tone: (overview?.operational.overdueCorrectiveActions ?? 0) > 0 ? "red" : "neutral", status: "" }
  ].filter((o) => o.show), [overview, hasPermission]);

  const modules = useMemo(() => [
    { key: "clients", title: "Clients", desc: "Manage client organisations, contacts, and account access.", icon: <Building2 size={20} />, count: overview?.workspaceCounts.clients ?? 0, show: hasPermission("clients.read") || hasPermission("clients.read_own") },
    { key: "sites", title: "Sites", desc: "Maintain site records, locations, and operational details.", icon: <MapPin size={20} />, count: overview?.workspaceCounts.sites ?? 0, show: hasPermission("sites.read") || hasPermission("sites.read_own") },
    { key: "employees", title: "Employees", desc: "Oversee employee profiles, roles, and provisioning.", icon: <Users size={20} />, count: overview?.workspaceCounts.employees ?? 0, show: hasPermission("employees.read") || hasPermission("employees.read_self") },
    { key: "schedule", title: "Scheduling / Visits", desc: "Plan visits, assign auditors, and monitor schedules.", icon: <CalendarDays size={20} />, count: overview?.workspaceCounts.visits ?? 0, show: hasPermission("site_visits.read") || hasPermission("site_visits.read_self") },
    { key: "inspections", title: "Inspections", desc: "Track inspection execution, evidence, and submissions.", icon: <ClipboardCheck size={20} />, count: overview?.workspaceCounts.inspections ?? 0, show: hasPermission("inspections.read") || hasPermission("inspections.read_self") },
    { key: "inspections", title: "Findings / Corrective Actions", desc: "Review findings and follow corrective action progress.", icon: <AlertTriangle size={20} />, count: overview?.workspaceCounts.findings ?? 0, show: hasPermission("findings.read") || hasPermission("corrective_actions.read") },
    { key: "reports", title: "Reports", desc: "Generate, review, approve, and issue audit reports.", icon: <FileText size={20} />, count: overview?.workspaceCounts.reports ?? 0, show: hasPermission("reports.read") || hasPermission("reports.read_own") }
  ].filter((m) => m.show), [overview, hasPermission]);

  const openActivity = (item: ActivityEvent) => {
    if (item.type === "client") { onNavigate("clients", { search: item.entityName ?? "" }); return; }
    if (item.type === "site") { onNavigate("sites", { search: item.entityName ?? "" }); return; }
    if (item.type === "employee") { onNavigate("employees", { search: item.entityName ?? "" }); return; }
    if (item.type === "visit") { onNavigate("schedule", { search: String(item.entityId) }); return; }
    if (item.type === "inspection") {
      if ((item.status === "submitted" || item.status === "amended") && hasPermission("auditor.admin.read")) {
        onNavigate("admin-submitted-inspections", { id: item.entityId });
      } else if (hasPermission("auditor.module.read")) {
        onNavigate("auditor-inspections", { id: item.entityId });
      } else {
        onNavigate("inspections");
      }
      return;
    }
    if (item.type === "report") { onNavigate("reports", { search: item.entityName ?? String(item.entityId) }); return; }
  };

  const canManageRecovery = hasPermission("recovery.requests.manage");

  const openKpi = (kpi: { page: string; status: string }) => {
    if (kpi.page === "dashboard") {
      document.getElementById("adash-recovery")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    onNavigate(kpi.page, kpi.status ? { status: kpi.status } : undefined);
  };

  const openOperational = (op: { page: string; status: string }) => {
    onNavigate(op.page, op.status ? { status: op.status } : undefined);
  };

  return (
    <div className="adash">
      <section className="adash-hero">
        <div className="adash-hero-copy">
          <p className="adash-eyebrow">Administration</p>
          <h1>{adminGreeting()}, Administrator</h1>
          <p className="adash-sub">Monitor site audits, inspections and operational performance. Signed in as {userEmail ?? "Administrator"}.</p>
          <div className="adash-meta">
            <span><Calendar size={14} /> {day}, {date}</span>
            <span><Filter size={14} /> Reporting window: {filters.from} to {filters.to}</span>
            {overview?.systemHealth ? <span className="adash-health"><Database size={14} /> Live data · {fmtDateTime(overview.generatedAt)}</span> : null}
          </div>
        </div>
        <div className="adash-hero-actions">
          <div className="adash-period">
            <label>From<input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} /></label>
            <label>To<input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} /></label>
            {dateError ? <span className="adash-period-error" role="alert">{dateError}</span> : null}
            <button type="button" className="adash-btn adash-btn-primary" disabled={loading || Boolean(dateError)} onClick={() => { if (dateError) return; onFiltersChange({ from, to }); }}><Filter size={15} /> Apply</button>
          </div>
          <div className="adash-action-row">
            <button type="button" className="adash-btn" onClick={onRefresh} disabled={loading}><RefreshCw size={15} className={loading ? "adash-spin" : ""} /> Refresh</button>
          </div>
        </div>
      </section>

      {error ? <div className="adash-alert" role="alert"><AlertTriangle size={16} /><span>{error}</span><button type="button" onClick={onRefresh}>Retry</button></div> : null}
      {recoveryMessage ? <div className="adash-notice" role="status"><CheckCheck size={16} /><span>{recoveryMessage}</span></div> : null}

      {loading && !overview ? (
        <div className="adash-skeletons" aria-live="polite" aria-busy="true">
          <div className="adash-skel-grid">{Array.from({ length: 6 }).map((_, index) => <div key={index} className="adash-skel adash-skel-kpi" />)}</div>
          <div className="adash-skel adash-skel-wide" />
        </div>
      ) : (
        <>
          {kpis.length ? (
            <section aria-label="Key performance indicators" className="adash-kpi-grid adash-admin-kpi-grid">
              {kpis.map((kpi) => (
                <button key={kpi.key} type="button" className="adash-kpi" title={kpi.desc} aria-label={`${kpi.label}: ${kpi.value.toLocaleString()}. ${kpi.desc}`} onClick={() => openKpi(kpi)} style={{ "--adash-accent": kpi.accent, "--adash-accent-soft": kpi.soft } as CSSProperties}>
                  <span className="adash-kpi-top">
                    <span className="adash-kpi-icon">{kpi.icon}</span>
                    <ArrowRight size={16} className="adash-kpi-arrow" />
                  </span>
                  <span className="adash-kpi-main">
                    <span className="adash-kpi-value">{kpi.value.toLocaleString("en-IN")}</span>
                    <span className="adash-kpi-label">{kpi.label}</span>
                  </span>
                  <span className="adash-kpi-desc">{KPI_SUMMARIES[kpi.key] ?? kpi.desc ?? "Live value from the current reporting window."}</span>
                  <span className="adash-kpi-link">Open Details <ArrowRight size={12} /></span>
                </button>
              ))}
            </section>
          ) : <EmptyState icon={<ShieldAlert size={20} />}>No authorised dashboard metrics are available for this account.</EmptyState>}

          {ops.length > 0 ? (
            <section className="adash-panel">
              <PanelHeader title="Operational Overview" description="Real-time status across visits, inspections, reports, and corrective actions." aside="Live" />
              <div className="adash-ops-grid">
                {ops.map((op) => (
                  <button key={op.key} type="button" className={`adash-op adash-op-${op.tone}`} title={definitions[op.key]} aria-label={`${op.label}: ${op.value.toLocaleString()}. ${definitions[op.key] ?? ""}`} onClick={() => openOperational(op)}>
                    <span className="adash-op-top">
                      <span className="adash-op-icon">{op.icon}</span>
                      <ArrowRight size={15} className="adash-op-arrow" />
                    </span>
                    <span className="adash-op-body">
                      <span className="adash-op-value">{op.value.toLocaleString("en-IN")}</span>
                      <span className="adash-op-label">{op.label}</span>
                      <span className="adash-op-desc">{OP_SUMMARIES[op.key] ?? definitions[op.key] ?? "Live operational metric."}</span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          <div className="adash-chart-row">
            <section className="adash-panel adash-glass-panel adash-chart-grid adash-chart-panel adash-site-visit-overview" aria-label="Site Visit Overview" data-testid="site-visit-overview">
              <PanelHeader title="Site Visit Overview" description="Distribution of site visits by status across the reporting period." aside="Status mix" />
              <SiteVisitOverviewChart overview={overview} visits={visits ?? siteVisits ?? siteVisitVisits} loading={loading} />
            </section>

            <section className="adash-panel adash-glass-panel adash-chart-panel adash-inspection-status" aria-label="Inspection Status" data-testid="inspection-status">
              <PanelHeader title="Inspection Status" description="Distribution of inspections by current status." aside="Status mix" />
              <InspectionStatusChart overview={overview} inspections={inspections} direct={inspectionStatus} loading={loading} />
            </section>

            <section className="adash-panel adash-glass-panel adash-chart-panel adash-findings-overview" aria-label="Findings Overview" data-testid="findings-overview">
              <PanelHeader title="Findings Overview" description="Distribution of findings by status." aside="Status mix" />
              <FindingsOverviewChart
                overview={overview}
                findings={findings}
                direct={findingStatus ?? findingsStatus ?? findingsOverview}
                loading={loading}
              />
            </section>
          </div>

          <div className="adash-two-col">
            <section className="adash-panel">
              <PanelHeader title="Management Workspace" description="Navigate core administration modules and operational workflows." aside={`${modules.length} modules`} />
              <div className="adash-module-grid">
                {modules.map((module) => (
                  <button key={`${module.key}-${module.title}`} type="button" className="adash-module" aria-label={`Open ${module.title} (${module.count} records)`} onClick={() => onNavigate(module.key)}>
                    <span className="adash-module-icon">{module.icon}</span>
                    <span className="adash-module-body"><span className="adash-module-title">{module.title}</span><span className="adash-module-desc">{module.desc}</span></span>
                    <span className="adash-module-count">{module.count}</span>
                    <ArrowRight size={16} className="adash-module-arrow" />
                  </button>
                ))}
              </div>
            </section>

            <section className="adash-panel adash-activity-panel">
              <PanelHeader title="Operational Activity" description="Latest operational events from live system records." aside={`${overview?.activity.total ?? 0} events`} />
              <div className="adash-activity-filters" aria-label="Activity filters">
                {ACTIVITY_FILTERS.map((filter) => (
                  <button key={filter.key} type="button" className={activityType === filter.key ? "active" : ""} aria-pressed={activityType === filter.key} onClick={() => onActivityTypeChange(filter.key)}>{filter.label}</button>
                ))}
              </div>
              {overview && overview.activity.items.length ? (
                <div className="adash-activity-scroll" ref={activityScrollRef}>
                  <ul className="adash-activity">{overview.activity.items.map((item) => (
                    <li key={item.id} className="adash-activity-item">
                      <button type="button" onClick={() => openActivity(item)} aria-label={`Open ${item.title}`}>
                        <span className="adash-activity-icon">{activityIcon(item.type)}</span>
                        <span className="adash-activity-body">
                          <span className="adash-activity-line">
                            <strong>{item.title}</strong>
                            {item.status ? <StatusBadge status={item.status} /> : null}
                          </span>
                          <small>{item.detail ? `${item.detail} · ` : ""}{fmtDateTime(item.occurredAt)}</small>
                        </span>
                        <ChevronRight size={15} aria-hidden="true" />
                      </button>
                    </li>
                  ))}</ul>
                </div>
              ) : <EmptyState icon={<Activity size={20} />}>No activity recorded for this filter.</EmptyState>}
              {overview && overview.activity.items.length && overview.activity.hasMore ? <button type="button" className="adash-load-more" onClick={onLoadMore}>Load more activity</button> : null}
            </section>
          </div>

          <section className="adash-panel">
            <PanelHeader title="Quick Actions" description="Launch authorised workflows without leaving the command centre." />
            <div className="adash-quick-grid">
              {QUICK_ACTIONS.filter((action) => hasPermission(action.permission)).map((action) => (
                <button key={action.key} type="button" className={`adash-quick adash-quick-${action.tone}`} title={`${action.label} — authorised workflow shortcut`} onClick={() => onQuickAction(action.key)}>
                  <span className="adash-quick-icon">{action.icon}</span>
                  <span>{action.label}</span>
                  <Plus size={14} />
                </button>
              ))}
            </div>
          </section>

          {overview?.recovery ? (
            <section className="adash-panel" id="adash-recovery">
              <PanelHeader title="Recovery Requests" description="Review eligible, unexpired recovery requests and recent decisions." aside={`${overview.recovery.counts.pending} pending · ${overview.recovery.counts.approved} approved · ${overview.recovery.counts.rejected} rejected`} />
              <div className="adash-recovery-grid">
                <div>
                  <h3 className="adash-subhead">Pending Requests</h3>
                  {overview.recovery.pendingRequests.length === 0 ? <EmptyState icon={<ShieldAlert size={20} />}>No pending recovery requests.</EmptyState> : (
                    <div className="adash-table-wrap"><table className="adash-table"><thead><tr><th>Email</th><th>Requested</th><th>Expires</th><th>Status</th>{canManageRecovery ? <th>Action</th> : null}</tr></thead><tbody>
                      {overview.recovery.pendingRequests.map((request) => (
                        <tr key={request.id}>
                          <td>{request.email}</td>
                          <td>{fmtDateTime(request.createdAt)}</td>
                          <td>{fmtDateTime(request.expiresAt)}</td>
                          <td><span className="adash-badge adash-badge-eligible">Eligible</span></td>
                          {canManageRecovery ? (
                            <td>
                              <div className="adash-recovery-actions">
                                <button type="button" className="adash-btn adash-btn-xs" disabled={recoveryBusyId === request.id} onClick={() => void onRecoveryAction(request.id, "generate")}>Reset link</button>
                                <button type="button" className="adash-btn adash-btn-xs adash-btn-danger" disabled={recoveryBusyId === request.id} onClick={() => void onRecoveryAction(request.id, "revoke")}>Revoke</button>
                              </div>
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody></table></div>
                  )}
                </div>
                <div>
                  <h3 className="adash-subhead">Recent Recovery Activity</h3>
                  {overview.recovery.recentDecisions.length === 0 ? <EmptyState icon={<Activity size={20} />}>No recent recovery decisions.</EmptyState> : (
                    <ul className="adash-recovery-list">
                      {overview.recovery.recentDecisions.map((decision) => (
                        <li key={decision.id}>
                          <div><strong>{decision.email}</strong><small>{fmtDateTime(decision.occurredAt)}{decision.outcome ? ` · ${titleCase(decision.outcome)}` : ""}</small></div>
                          <StatusBadge status={decision.requestStatus} variant="badge" tone={decision.requestStatus === "expired" ? "neutral" : statusTone(decision.requestStatus)} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

export function dashboardQuery(filters: DashboardFilters, activityType: string, offset: number, limit = 12): DashboardQuery {
  return { from: filters.from, to: filters.to, activityType, activityLimit: limit, activityOffset: offset };
}
