import { useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import {
  Activity, AlertTriangle, ArrowRight, BriefcaseBusiness, ArrowDown, ArrowUp, Building2, CalendarDays,
  CalendarClock, ChevronLeft, ChevronRight, ClipboardCheck, ClipboardList, Download, ExternalLink, Eye,
  FileText, Filter, Link2, Mail, MessageSquare, Pencil, Plus, Power,
  RotateCcw, Search, Users
} from "lucide-react";
import {
  attachWorkspaceSite, createWorkspaceClient, createWorkspaceSite, downloadClientsCsv, getClientProfile,
  getClientWorkspaceOverview, listAvailableWorkspaceSites, setWorkspaceClientStatus, setWorkspaceSiteStatus,
  updateWorkspaceClient, updateWorkspaceSite,
  type AvailableSite, type ClientAuditSummary, type ClientFormInput, type ClientListItem, type ClientOverview,
  type ClientProfile, type ClientSortBy, type ClientWorkspaceQuery, type ProfileRow, type SiteFormInput, type WorkspaceSite
} from "../services/client-workspace.js";
import { listEmployees, type Employee } from "../services/employees.js";
import { listAssignments, createVisit, type Assignment } from "../services/scheduling.js";

type ProfileTab = "overview" | "sites" | "visits" | "inspections" | "findings" | "reports" | "activity";

type ClientForm = {
  clientCode: string;
  name: string;
  contactPerson: string;
  industry: string;
  website: string;
  email: string;
  phone: string;
  address: string;
  notes: string;
};

type SiteForm = {
  siteCode: string;
  name: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  timeZone: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  notes: string;
};

type VisitForm = { siteId: string; employeeId: string; plannedStart: string; plannedEnd: string; purpose: string };

const emptyClientForm: ClientForm = {
  clientCode: "", name: "", contactPerson: "", industry: "", website: "", email: "", phone: "", address: "", notes: ""
};

const emptySiteForm: SiteForm = {
  siteCode: "", name: "", address: "", city: "", state: "", postalCode: "", country: "", timeZone: "",
  contactName: "", contactEmail: "", contactPhone: "", notes: ""
};

const emptyVisitForm: VisitForm = { siteId: "", employeeId: "", plannedStart: "", plannedEnd: "", purpose: "" };

const profileTabs: Array<[ProfileTab, string]> = [
  ["overview", "Overview"], ["sites", "Sites"], ["visits", "Visits"], ["inspections", "Inspections"],
  ["findings", "Findings"], ["reports", "Reports"], ["activity", "Activity"]
];

function display(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.length ? value.map((item) => String(item)).join(", ") : "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function formatDate(value: unknown): string {
  const text = display(value);
  if (text === "—") return text;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? text : date.toLocaleString();
}


function idFrom(row: ProfileRow, keys: string[]): number | null {
  for (const key of keys) {
    const raw = row[key];
    if (raw === null || raw === undefined || raw === "") continue;
    const value = Number(raw);
    if (Number.isFinite(value) && value > 0) return value;
  }
  return null;
}

function statusOf(row: ProfileRow): "active" | "inactive" {
  const raw = row.isActive ?? row.status ?? row.active;
  if (typeof raw === "boolean") return raw ? "active" : "inactive";
  const text = String(raw ?? "").toLowerCase();
  return text === "active" || text === "true" ? "active" : "inactive";
}

function siteNameOf(row: ProfileRow): string {
  return display(row.siteName ?? row.name ?? row.site ?? row.id);
}

function locationOf(row: ProfileRow): string {
  if (typeof row.location === "string" && row.location.trim()) return row.location;
  const parts = [row.city, row.country, row.address]
    .map((value) => value === null || value === undefined ? "" : String(value).trim())
    .filter(Boolean);
  return parts.length ? parts.join(", ") : "—";
}

function isSubmittedStatus(value: unknown): boolean {
  const text = String(value ?? "").toLowerCase();
  return text === "submitted" || text === "amended";
}

function formFromClient(client: ClientListItem): ClientForm {
  return {
    clientCode: client.clientCode,
    name: client.name,
    contactPerson: client.contactPerson ?? "",
    industry: client.industry ?? "",
    website: client.website ?? "",
    email: client.email ?? "",
    phone: client.phone ?? "",
    address: client.address ?? "",
    notes: client.notes ?? ""
  };
}

function formFromSite(site: WorkspaceSite | ProfileRow): SiteForm {
  const row = site as ProfileRow;
  return {
    siteCode: String(row.siteCode ?? ""),
    name: String(row.name ?? row.siteName ?? ""),
    address: String(row.address ?? ""),
    city: String(row.city ?? ""),
    state: String(row.state ?? ""),
    postalCode: String(row.postalCode ?? ""),
    country: String(row.country ?? ""),
    timeZone: String(row.timeZone ?? ""),
    contactName: String(row.contactName ?? ""),
    contactEmail: String(row.contactEmail ?? ""),
    contactPhone: String(row.contactPhone ?? ""),
    notes: String(row.notes ?? "")
  };
}

function Section({ title, icon, description, children }: { title: string; icon: ReactNode; description?: string; children: ReactNode }) {
  return (
    <section className="cw-section">
      <h3>{icon}{title}</h3>
      {description ? <p className="cw-section-sub">{description}</p> : null}
      {children}
    </section>
  );
}

function ProfileFields({ row, columns = 2 }: { row: ProfileRow; columns?: number }) {
  const entries = Object.entries(row);
  if (!entries.length) return <p className="cw-empty-note">No records found.</p>;
  return (
    <div className="cw-field-grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {entries.map(([key, value]) => (
        <div key={key} className="cw-field-item">
          <span className="cw-field-label">{key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())}</span>
          <span className="cw-field-separator"> - </span>
          <strong className="cw-field-value">{key.toLowerCase().includes("at") || key.toLowerCase().includes("date") ? formatDate(value) : display(value)}</strong>
        </div>
      ))}
    </div>
  );
}

function ProfileList({ rows, empty, label, onOpen }: {
  rows: ProfileRow[];
  empty: string;
  label?: (row: ProfileRow, index: number) => string;
  onOpen?: (row: ProfileRow) => void;
}) {
  if (!rows.length) return <p className="cw-empty-note">{empty}</p>;
  return (
    <div className="cw-list">
      {rows.map((row, index) => {
        const key = `${String(row.siteId ?? row.inspectionId ?? row.reportId ?? row.visitId ?? row.findingId ?? row.conversationId ?? row.userId ?? row.eventId ?? index)}-${index}`;
        if (!onOpen) return <article className="cw-list-row" key={key}><ProfileFields row={row} columns={3} /></article>;
        return (
          <button type="button" className="cw-list-row cw-list-row-link" key={key}
            aria-label={label?.(row, index) ?? `Open record ${index + 1}`} onClick={() => onOpen(row)}>
            <ProfileFields row={row} columns={3} />
          </button>
        );
      })}
    </div>
  );
}

function KpiCard({ label, value, active, onClick, icon, accent, soft, description }: {
  label: string;
  value: number;
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  accent: string;
  soft: string;
  description: string;
}) {
  return (
    <button type="button" className={`adash-kpi cw-kpi${active ? " active" : ""}`}
      aria-label={`${label}: ${value}`} title={description} onClick={onClick}
      style={{ "--adash-accent": accent, "--adash-accent-soft": soft } as CSSProperties}>
      <span className="adash-kpi-top">
        <span className="adash-kpi-icon">{icon}</span>
        <ArrowRight size={14} className="adash-kpi-arrow" aria-hidden="true" />
      </span>
      <span className="adash-kpi-main">
        <span className="adash-kpi-value">{value.toLocaleString("en-IN")}</span>
        <span className="adash-kpi-label">{label}</span>
        <span className="adash-kpi-desc">{description}</span>
      </span>
      <span className="adash-kpi-link">Open Details <ArrowRight size={12} aria-hidden="true" /></span>
    </button>
  );
}


interface Props {
  hasPermission: (permission: string) => boolean;
  search: string;
  onSearchChange: (value: string) => void;
  createOpen: boolean;
  onCloseCreate: () => void;
  onFormExit?: (outcome: "cancel" | "saved") => void;
  focusClientId?: number | null;
  onProfileChange?: (id: number | null) => void;
  onNotification: (message: string) => void;
  onOpenSite?: (siteId: number) => void;
  onOpenVisit?: (visitId: number) => void;
  onOpenInspection?: (inspectionId: number, submitted: boolean) => void;
  onOpenFinding?: (inspectionId: number, findingId: number) => void;
  onOpenReport?: (reportId: number, reportNumber: string) => void;
  onOpenActivity?: (targetType: string, targetId: number) => void;
}

function SortHeader({ label, column, query, onSort }: { label: string; column: ClientSortBy; query: ClientWorkspaceQuery; onSort: (column: ClientSortBy) => void }) {
  const active = query.sortBy === column;
  const Icon = active ? (query.sortDir === "desc" ? ArrowDown : ArrowUp) : ArrowUp;
  return (
    <button type="button" className={`cw-sort${active ? " active" : ""}`} onClick={() => onSort(column)}>
      {label}<Icon size={12} aria-hidden="true" />
    </button>
  );
}

function initials(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function siteCountLabel(count: number): string {
  return `${count} ${count === 1 ? "site" : "sites"}`;
}

function activityTitle(eventType: unknown): string {
  const raw = String(eventType ?? "").trim();
  if (!raw) return "Activity";
  const map: Record<string, string> = {
    "client.created": "Client Created",
    "client.activated": "Client Activated",
    "client.deactivated": "Client Deactivated",
    "site.created": "Site Created",
    "site.activated": "Site Activated",
    "site.deactivated": "Site Deactivated",
    "visit.scheduled": "Site Visit Scheduled",
    "visit.updated": "Site Visit Updated",
    "visit.cancelled": "Site Visit Cancelled",
    "visit.checked_in": "Auditor Checked In",
    "visit.checked_out": "Auditor Checked Out",
  };
  if (map[raw.toLowerCase()]) return map[raw.toLowerCase()] as string;
  return raw.replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
function parseMetadata(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === "string") {
    try { const parsed = JSON.parse(value); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>; } catch { /* ignore */ }
  }
  return {};
}
function formatActivityDate(value: unknown): string {
  const text = display(value);
  if (text === "—") return text;
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return text;
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).format(parsed);
}
function activityCategory(eventType: unknown): string {
  const raw = String(eventType ?? "").toLowerCase();
  if (raw.startsWith("client.")) return "client";
  if (raw.startsWith("site.")) return "sites";
  if (raw.startsWith("visit.")) return "visits";
  if (raw.startsWith("inspection.")) return "inspections";
  if (raw.startsWith("report.")) return "reports";
  return "all";
}
function activityDescription(row: ProfileRow): string {
  const type = String(row.eventType ?? row.type ?? "").toLowerCase();
  if (type === "client.created") return "Client account was created.";
  if (type === "client.activated") return "Client account was activated.";
  if (type === "client.deactivated") return "Client account was deactivated.";
  if (type === "site.created") return "A site associated with this client was created.";
  if (type === "site.activated") return "A site associated with this client was activated.";
  if (type === "site.deactivated") return "A site associated with this client was deactivated.";
  if (type === "visit.scheduled") return "A site visit was scheduled.";
  if (type === "visit.updated") return "A site visit was updated.";
  if (type === "visit.cancelled") return "A site visit was cancelled.";
  if (type === "visit.checked_in") return "Auditor checked in for a scheduled site visit.";
  if (type === "visit.checked_out") return "Auditor checked out from the site visit.";
  return "Activity recorded for this client.";
}
export default function ClientsModule({
  hasPermission, search, onSearchChange, createOpen, onCloseCreate, onFormExit, focusClientId, onProfileChange, onNotification,
  onOpenSite, onOpenVisit, onOpenInspection, onOpenFinding, onOpenReport, onOpenActivity: _onOpenActivity
}: Props) {
  const [filters, setFilters] = useState<ClientWorkspaceQuery>({ q: search, status: "all", sortBy: "name", sortDir: "asc", page: 1, pageSize: 10 });
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [overview, setOverview] = useState<ClientOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<number | null>(null);
  const [profile, setProfile] = useState<ClientProfile | null>(null);
  const [profileTab, setProfileTab] = useState<ProfileTab>("overview");
  const [activityFilter, setActivityFilter] = useState("all");
  const [activitySearch, setActivitySearch] = useState("");
  const [profileLoading, setProfileLoading] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ClientListItem | null>(null);
  const [clientForm, setClientForm] = useState<ClientForm>(emptyClientForm);
  const [clientFormError, setClientFormError] = useState<string | null>(null);
  const [savingClient, setSavingClient] = useState(false);
  const [confirmStatus, setConfirmStatus] = useState<{ client: ClientListItem; isActive: boolean } | null>(null);
  const [busyStatusId, setBusyStatusId] = useState<number | null>(null);
  const [siteFormOpen, setSiteFormOpen] = useState(false);
  const [editingSite, setEditingSite] = useState<WorkspaceSite | ProfileRow | null>(null);
  const [siteForm, setSiteForm] = useState<SiteForm>(emptySiteForm);
  const [siteFormError, setSiteFormError] = useState<string | null>(null);
  const [savingSite, setSavingSite] = useState(false);
  const [visitOpen, setVisitOpen] = useState(false);
  const [visitForm, setVisitForm] = useState<VisitForm>(emptyVisitForm);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [savingVisit, setSavingVisit] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [availableSites, setAvailableSites] = useState<AvailableSite[]>([]);
  const [availableSearch, setAvailableSearch] = useState("");
  const [attachLoading, setAttachLoading] = useState(false);
  const [pendingAttach, setPendingAttach] = useState<AvailableSite | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);

  const canManage = hasPermission("clients.manage");
  const canManageSites = hasPermission("sites.manage");
  const canSchedule = hasPermission("site_visits.manage");
  const canExport = hasPermission("clients.read");
  const canReadInspections = hasPermission("inspections.read") || hasPermission("inspections.read_self");
  const canReadReports = hasPermission("reports.read") || hasPermission("reports.read_own");

  useEffect(() => {
    setFilters((current) => current.q === search ? current : { ...current, q: search, page: 1 });
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getClientWorkspaceOverview(filters)
      .then((data) => { if (!cancelled) setOverview(data); })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load clients."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [filters, reloadKey]);

  useEffect(() => {
    if (!createOpen) return;
    setEditing(null);
    setClientForm(emptyClientForm);
    setClientFormError(null);
    setFormOpen(true);
    onCloseCreate();
  }, [createOpen, onCloseCreate]);

  useEffect(() => {
    if (focusClientId === null || focusClientId === undefined || focusClientId === profileId) return;
    setProfile(null);
    setProfileId(focusClientId);
    setProfileTab("overview");
  }, [focusClientId, profileId]);

  useEffect(() => {
    if (profileId === null) { setProfile(null); return; }
    let cancelled = false;
    setProfile(null);
    setProfileLoading(true);
    getClientProfile(profileId)
      .then((data) => { if (!cancelled) setProfile(data); })
      .catch((err: unknown) => {
        if (!cancelled) onNotification(err instanceof Error ? err.message : "Failed to load client profile.");
      })
      .finally(() => { if (!cancelled) setProfileLoading(false); });
    return () => { cancelled = true; };
  }, [profileId, reloadKey, onNotification]);

  useEffect(() => {
    if (!visitOpen) return;
    Promise.all([listEmployees().catch(() => []), listAssignments().catch(() => [])])
      .then(([employeeItems, assignmentItems]) => { setEmployees(employeeItems); setAssignments(assignmentItems); });
  }, [visitOpen]);

  useEffect(() => {
    if (!attachOpen || !profile) return;
    let cancelled = false;
    setAttachLoading(true);
    setAttachError(null);
    listAvailableWorkspaceSites(profile.client.id, availableSearch)
      .then((data) => { if (!cancelled) setAvailableSites(data.items ?? []); })
      .catch((err: unknown) => { if (!cancelled) setAttachError(err instanceof Error ? err.message : "Failed to load available sites."); })
      .finally(() => { if (!cancelled) setAttachLoading(false); });
    return () => { cancelled = true; };
  }, [attachOpen, profile, availableSearch, reloadKey]);

  const page = overview?.page ?? filters.page ?? 1;
  const pageSize = overview?.pageSize ?? filters.pageSize ?? 10;
  const total = overview?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const items = overview?.items ?? [];
  const sites = profile?.associatedSites ?? [];
  const visits = profile?.visitHistory ?? profile?.scheduledVisits ?? [];
  const findings = profile?.findings ?? [];
  const audit = profile?.auditSummary as ClientAuditSummary | undefined;
  const availableEmployees = employees.filter((employee) => assignedEmployeeIds.has(employee.id));
  const attachedSiteIds = useMemo(() => new Set(
    sites.map((site) => idFrom(site, ["siteId", "id"])).filter((id): id is number => id !== null)
  ), [sites]);

  function toggleSort(column: ClientSortBy): void {
    setFilters((current) => ({
      ...current,
      sortBy: column,
      sortDir: current.sortBy === column && current.sortDir === "desc" ? "asc" : "desc",
      page: 1
    }));
  }

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: keyof ClientWorkspaceQuery; label: string }> = [];
    if (filters.q) chips.push({ key: "q", label: `Search: ${filters.q}` });
    if (filters.status && filters.status !== "all") chips.push({ key: "status", label: `Status: ${filters.status}` });
    if (filters.clientRef) chips.push({ key: "clientRef", label: `Client ID: ${filters.clientRef}` });
    if (filters.contactPerson) chips.push({ key: "contactPerson", label: `Contact person: ${filters.contactPerson}` });
    if (filters.email) chips.push({ key: "email", label: `Email: ${filters.email}` });
    if (filters.phone) chips.push({ key: "phone", label: `Phone: ${filters.phone}` });
    if (filters.minSites !== undefined) chips.push({ key: "minSites", label: `Min sites: ${filters.minSites}` });
    if (filters.maxSites !== undefined) chips.push({ key: "maxSites", label: `Max sites: ${filters.maxSites}` });
    if (filters.registeredFrom) chips.push({ key: "registeredFrom", label: `Registered from: ${filters.registeredFrom}` });
    if (filters.registeredTo) chips.push({ key: "registeredTo", label: `Registered to: ${filters.registeredTo}` });
    if (filters.auditActivity && filters.auditActivity !== "all") chips.push({ key: "auditActivity", label: `Audit activity: ${filters.auditActivity}` });
    if (filters.inspectionStatus && filters.inspectionStatus !== "all") chips.push({ key: "inspectionStatus", label: `Inspection status: ${filters.inspectionStatus}` });
    if (filters.visitStatus && filters.visitStatus !== "all") chips.push({ key: "visitStatus", label: `Visit status: ${filters.visitStatus}` });
    return chips;
  }, [filters]);

  const activeFilters = activeFilterChips.length > 0
    || (filters.auditActivity !== undefined && filters.auditActivity !== "all")
    || (filters.inspectionStatus !== undefined && filters.inspectionStatus !== "all")
    || (filters.visitStatus !== undefined && filters.visitStatus !== "all");

  const assignedEmployeeIds = useMemo(() => {
    const siteId = Number(visitForm.siteId);
    return new Set(assignments.filter((item) => item.status === "active" && item.siteId === siteId).map((item) => item.employeeId));
  }, [assignments, visitForm.siteId]);

  function updateFilter<K extends keyof ClientWorkspaceQuery>(key: K, value: ClientWorkspaceQuery[K]): void {
    setFilters((current) => ({ ...current, [key]: value, page: 1 }));
    if (key === "q") onSearchChange(String(value ?? ""));
  }


  function resetFilters(): void {
    setFilters({
      q: "", status: "all", clientRef: undefined, contactPerson: undefined, email: undefined, phone: undefined,
      minSites: undefined, maxSites: undefined, registeredFrom: undefined, registeredTo: undefined,
      auditActivity: "all", inspectionStatus: "all", visitStatus: "all",
      sortBy: "name", sortDir: "asc", page: 1, pageSize
    });
    onSearchChange("");
    setAdvancedOpen(false);
  }

  function clearFilters(): void {
    setFilters((current) => ({
      q: current.q,
      pageSize: current.pageSize,
      status: "all",
      clientRef: undefined,
      contactPerson: undefined,
      email: undefined,
      phone: undefined,
      minSites: undefined,
      maxSites: undefined,
      registeredFrom: undefined,
      registeredTo: undefined,
      auditActivity: "all",
      inspectionStatus: "all",
      visitStatus: "all",
      sortBy: "name",
      sortDir: "asc",
      page: 1
    }));
    setAdvancedOpen(false);
  }

  function removeFilter(key: keyof ClientWorkspaceQuery): void {
    if (key === "q") {
      updateFilter("q", "");
      return;
    }
    setFilters((current) => ({
      ...current,
      [key]: key === "status" ? "all" : undefined,
      page: 1
    }));
  }

  function closeProfile(): void {
    setProfileId(null);
    setAttachOpen(false);
    onProfileChange?.(null);
  }

  function openClientForm(client: ClientListItem | null): void {
    setEditing(client);
    setClientForm(client ? formFromClient(client) : emptyClientForm);
    setClientFormError(null);
    setFormOpen(true);
  }

  function closeClientForm(): void {
    setFormOpen(false);
    onFormExit?.("cancel");
  }

  function editClientFromProfile(client: ClientListItem): void {
    setProfileId(null);
    onProfileChange?.(null);
    openClientForm(client);
  }

  function openProfile(id: number, tab: ProfileTab = "overview"): void {
    setProfile(null);
    setProfileId(id);
    setProfileTab(tab);
    onProfileChange?.(id);
  }

  function openSiteForm(site: WorkspaceSite | ProfileRow | null): void {
    setEditingSite(site);
    setSiteForm(site ? formFromSite(site) : { ...emptySiteForm, siteCode: `SITE-${Date.now().toString().slice(-6)}` });
    setSiteFormError(null);
    setSiteFormOpen(true);
  }

  function openAttachModal(): void {
    setAvailableSearch("");
    setAvailableSites([]);
    setPendingAttach(null);
    setAttachError(null);
    setAttachOpen(true);
  }


  async function saveClient(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (savingClient) return;
    setSavingClient(true);
    setMessage(null);
    setClientFormError(null);
    const input: ClientFormInput = {
      clientCode: clientForm.clientCode.trim(),
      name: clientForm.name.trim(),
      contactPerson: clientForm.contactPerson,
      industry: clientForm.industry,
      website: clientForm.website,
      email: clientForm.email,
      phone: clientForm.phone,
      address: clientForm.address,
      notes: clientForm.notes
    };
    try {
      if (editing) await updateWorkspaceClient(editing.id, input);
      else await createWorkspaceClient(input);
      setFormOpen(false);
      onFormExit?.("saved");
      setReloadKey((value) => value + 1);
      setMessage(editing ? "Client updated." : "Client created.");
      onNotification(editing ? "Client updated." : "Client created.");
    } catch (err) {
      const text = err instanceof Error ? err.message : "Failed to save client.";
      setClientFormError(text);
      setMessage(text);
    } finally {
      setSavingClient(false);
    }
  }

  async function applyStatus(): Promise<void> {
    if (!confirmStatus) return;
    setBusyStatusId(confirmStatus.client.id);
    try {
      await setWorkspaceClientStatus(confirmStatus.client.id, confirmStatus.isActive);
      setReloadKey((value) => value + 1);
      setMessage(`Client ${confirmStatus.isActive ? "activated" : "deactivated"}.`);
      setConfirmStatus(null);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to update client status.");
    } finally {
      setBusyStatusId(null);
    }
  }

  async function saveSite(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!profile || savingSite) return;
    setSavingSite(true);
    setMessage(null);
    setSiteFormError(null);
    try {
      const payload: Omit<SiteFormInput, "clientId"> = {
        siteCode: siteForm.siteCode.trim(),
        name: siteForm.name.trim(),
        address: siteForm.address,
        city: siteForm.city,
        state: siteForm.state,
        postalCode: siteForm.postalCode,
        country: siteForm.country,
        timeZone: siteForm.timeZone,
        contactName: siteForm.contactName,
        contactEmail: siteForm.contactEmail,
        contactPhone: siteForm.contactPhone,
        notes: siteForm.notes
      };
      const editingSiteId = editingSite ? idFrom(editingSite as ProfileRow, ["siteId", "id"]) : null;
      if (editingSiteId !== null) await updateWorkspaceSite(profile.client.id, editingSiteId, payload);
      else await createWorkspaceSite(profile.client.id, payload);
      setSiteFormOpen(false);
      setProfileTab("sites");
      setReloadKey((value) => value + 1);
      setMessage("Client site saved.");
    } catch (err) {
      const text = err instanceof Error ? err.message : "Failed to save site.";
      setSiteFormError(text);
      setMessage(text);
    } finally {
      setSavingSite(false);
    }
  }

  async function toggleSite(site: ProfileRow): Promise<void> {
    if (!profile) return;
    const siteId = idFrom(site, ["siteId", "id"]);
    if (siteId === null) return;
    try {
      await setWorkspaceSiteStatus(profile.client.id, siteId, statusOf(site) !== "active");
      setReloadKey((value) => value + 1);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to update site status.");
    }
  }

  async function applyAttach(): Promise<void> {
    if (!profile || !pendingAttach || attaching) return;
    setAttaching(true);
    setAttachError(null);
    try {
      await attachWorkspaceSite(profile.client.id, pendingAttach.id);
      const text = `${pendingAttach.name} moved to ${profile.client.name}. Its history was preserved.`;
      setAttachOpen(false);
      setPendingAttach(null);
      setAvailableSearch("");
      setProfileTab("sites");
      setReloadKey((value) => value + 1);
      setMessage(text);
      onNotification(text);
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : "Failed to attach site.");
    } finally {
      setAttaching(false);
    }
  }

  async function saveVisit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (savingVisit) return;
    setSavingVisit(true);
    setMessage(null);
    try {
      await createVisit({
        siteId: Number(visitForm.siteId),
        employeeId: Number(visitForm.employeeId),
        plannedStart: visitForm.plannedStart,
        plannedEnd: visitForm.plannedEnd,
        purpose: visitForm.purpose
      });
      setVisitOpen(false);
      setVisitForm(emptyVisitForm);
      setProfileTab("visits");
      setReloadKey((value) => value + 1);
      setMessage("Site visit scheduled.");
      onNotification("Site visit scheduled.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to schedule site visit.");
    } finally {
      setSavingVisit(false);
    }
  }

  async function exportCsv(): Promise<void> {
    try {
      await downloadClientsCsv(filters);
      setMessage("Filtered client CSV exported.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to export clients.");
    }
  }

  const profileStats = [
    { label: "Associated Sites", value: audit?.totalSites ?? 0 },
    { label: "Total Visits", value: audit?.totalVisits ?? 0 },
    { label: "Completed Inspections", value: audit?.submittedInspections ?? 0 },
    { label: "Pending Inspections", value: audit?.pendingInspections ?? 0 },
    { label: "Reports", value: audit?.totalReports ?? 0 },
    { label: "Open Findings", value: audit?.openFindings ?? 0 }
  ];
  const currentClientLocation = profile
    ? display(profile.client.address ?? profile.businessInformation.address)
    : "—";

  return (
    <div className="cw-page adash">
      <header className="adash-hero cw-header">
        <div className="adash-hero-copy">
          <p className="adash-eyebrow">Client relationship management</p>
          <h1>Client Management</h1>
          <p className="adash-sub">Manage client organisations, contacts, associated sites, and audit history from one workspace.</p>
        </div>
        <div className="adash-hero-actions">
          <div className="adash-action-row">
            {canManage ? <button type="button" className="adash-btn adash-btn-primary" onClick={() => openClientForm(null)}><Plus size={16} /> Add Client</button> : null}
          </div>
        </div>
      </header>

      <section className="adash-kpi-grid cw-kpis" aria-label="Client key performance indicators">
        <KpiCard label="Total Clients" value={overview?.kpis.totalClients ?? 0} active={(filters.status ?? "all") === "all" && filters.minSites === undefined} onClick={() => setFilters((current) => ({ ...current, status: "all", minSites: undefined, page: 1 }))} icon={<Building2 size={20} aria-hidden="true" />} accent="#2563eb" soft="#dbeafe" description="All registered relationship clients" />
        <KpiCard label="Active Clients" value={overview?.kpis.activeClients ?? 0} active={filters.status === "active"} onClick={() => updateFilter("status", "active")} icon={<Activity size={20} aria-hidden="true" />} accent="#059669" soft="#d1fae5" description="Clients currently available for work" />
        <KpiCard label="Inactive Clients" value={overview?.kpis.inactiveClients ?? 0} active={filters.status === "inactive"} onClick={() => updateFilter("status", "inactive")} icon={<Power size={20} aria-hidden="true" />} accent="#dc2626" soft="#fee2e2" description="Clients with access suspended" />
        <KpiCard label="Total Associated Sites" value={overview?.kpis.totalSites ?? 0} active={filters.minSites === 1} onClick={() => setFilters((current) => ({ ...current, status: "all", minSites: current.minSites === 1 ? undefined : 1, page: 1 }))} icon={<Link2 size={20} aria-hidden="true" />} accent="#7c3aed" soft="#ede9fe" description="Sites linked across the client directory" />
      </section>

      <section className="adash-panel cw-toolbar" aria-label="Client directory controls">
        <div className="cw-toolbar-main">
          <label className="cw-search"><Search size={16} aria-hidden="true" /><input aria-label="Search clients" placeholder="Search by name, company, contact, email, phone or client ID" value={filters.q ?? ""} onChange={(event) => updateFilter("q", event.target.value)} /></label>
          <label className="cw-status-filter"><span>Status</span><select aria-label="Client status filter" value={filters.status ?? "all"} onChange={(event) => updateFilter("status", event.target.value as "all" | "active" | "inactive")}><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
        </div>
        <div className="cw-toolbar-actions">
          <button type="button" className="adash-btn" aria-expanded={advancedOpen} onClick={() => setAdvancedOpen((value) => !value)}><Filter size={15} /> Advanced Filters</button>
          {canExport ? <button type="button" className="adash-btn" onClick={exportCsv}><Download size={15} /> Export CSV</button> : null}
          <button type="button" className="adash-btn" onClick={clearFilters}>Clear Filters</button>
          <button type="button" className="adash-btn" onClick={resetFilters}><RotateCcw size={15} /> Reset</button>
        </div>
      </section>

      {activeFilterChips.length ? (
        <div className="cw-filter-chips" aria-label="Active filters">
          {activeFilterChips.map((chip) => (
            <span className="cw-filter-chip" key={String(chip.key)}>
              {chip.label}
              <button type="button" aria-label={`Remove ${chip.key} filter`} onClick={() => removeFilter(chip.key)}>Ã¢Å“—</button>
            </span>
          ))}
        </div>
      ) : null}

      {advancedOpen ? (
        <section className="adash-panel cw-advanced" aria-label="Advanced client filters">
          <p className="adash-subhead cw-advanced-title">Advanced filters</p>
          <label>Client ID<input aria-label="Client ID filter" value={filters.clientRef ?? ""} onChange={(event) => updateFilter("clientRef", event.target.value)} placeholder="ID or code" /></label>
          <label>Contact Person<input aria-label="Contact person filter" value={filters.contactPerson ?? ""} onChange={(event) => updateFilter("contactPerson", event.target.value)} placeholder="Contact name" /></label>
          <label>Email<input aria-label="Email filter" value={filters.email ?? ""} onChange={(event) => updateFilter("email", event.target.value)} placeholder="Email" /></label>
          <label>Phone<input aria-label="Phone filter" value={filters.phone ?? ""} onChange={(event) => updateFilter("phone", event.target.value)} placeholder="Phone" /></label>
          <label>Min Sites<input aria-label="Minimum sites filter" type="number" min="0" value={filters.minSites ?? ""} onChange={(event) => updateFilter("minSites", event.target.value === "" ? undefined : Number(event.target.value))} /></label>
          <label>Max Sites<input aria-label="Maximum sites filter" type="number" min="0" value={filters.maxSites ?? ""} onChange={(event) => updateFilter("maxSites", event.target.value === "" ? undefined : Number(event.target.value))} /></label>
          <label>Registered From<input aria-label="Registered from" type="date" value={filters.registeredFrom ?? ""} onChange={(event) => updateFilter("registeredFrom", event.target.value || undefined)} /></label>
          <label>Registered To<input aria-label="Registered to" type="date" value={filters.registeredTo ?? ""} onChange={(event) => updateFilter("registeredTo", event.target.value || undefined)} /></label>
          <label>Audit Activity<select aria-label="Audit activity filter" value={filters.auditActivity ?? "all"} onChange={(event) => updateFilter("auditActivity", event.target.value as ClientWorkspaceQuery["auditActivity"])}>
            <option value="all">All clients</option><option value="with_audits">With audit records</option><option value="without_audits">Without audit records</option><option value="visits">Has visits</option><option value="inspections">Has inspections</option><option value="reports">Has reports</option>
          </select></label>
          <label>Inspection Status<select aria-label="Inspection status filter" value={filters.inspectionStatus ?? "all"} onChange={(event) => updateFilter("inspectionStatus", event.target.value as ClientWorkspaceQuery["inspectionStatus"])}>
            <option value="all">Any status</option><option value="draft">Draft</option><option value="submitted">Submitted</option><option value="amended">Amended</option>
          </select></label>
          <label>Visit Status<select aria-label="Visit status filter" value={filters.visitStatus ?? "all"} onChange={(event) => updateFilter("visitStatus", event.target.value as ClientWorkspaceQuery["visitStatus"])}>
            <option value="all">Any status</option><option value="scheduled">Scheduled</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="no_show">No show</option>
          </select></label>
          <label>Sort By<select aria-label="Client sort field" value={filters.sortBy ?? "name"} onChange={(event) => updateFilter("sortBy", event.target.value as ClientSortBy)}>
            <option value="name">Client Name</option><option value="clientCode">Client ID</option><option value="siteCount">Associated Sites</option><option value="status">Status</option><option value="createdAt">Registration Date</option>
          </select></label>
          <label>Sort Direction<select aria-label="Client sort direction" value={filters.sortDir ?? "asc"} onChange={(event) => updateFilter("sortDir", event.target.value as ClientWorkspaceQuery["sortDir"])}>
            <option value="asc">Ascending</option><option value="desc">Descending</option>
          </select></label>
        </section>
      ) : null}

      {message ? <p className="adash-notice cw-message" role="status">{message}</p> : null}
      {error ? <p className="adash-alert cw-message cw-message-error" role="alert">{error}</p> : null}

      {loading ? (
        <section className="adash-panel cw-skeleton" aria-label="Loading clients" aria-busy="true">
          {[0, 1, 2, 3].map((row) => (
            <div className="cw-skeleton-row" key={row}>
              <span className="cw-skeleton-avatar" />
              <span className="cw-skeleton-line" />
              <span className="cw-skeleton-line short" />
              <span className="cw-skeleton-line" />
              <span className="cw-skeleton-line short" />
              <span className="cw-skeleton-line" />
            </div>
          ))}
        </section>
      ) : items.length === 0 ? (
        <section className="adash-panel cw-empty"><Building2 size={34} /><h2>No clients found</h2><p>{activeFilters ? "No clients match the selected filters. Reset the filters to view the full directory." : "Add a client to start building the client directory."}</p></section>
      ) : (
        <section className="adash-panel cw-register-panel">
          <div className="adash-panel-head">
          <div>
            <h2>Client Register</h2>
            <p>Manage client contact information and communication details.</p>
          </div>
            <span className="adash-count">Showing {items.length} of {total}</span>
          </div>
          <div className="adash-table-wrap cw-table-wrap cw-directory-wrap">
          <table className="adash-table cw-table cw-directory-table">
            <thead><tr>
              <th><SortHeader label="Client" column="name" query={filters} onSort={toggleSort} /></th>
              <th><SortHeader label="Client ID" column="clientCode" query={filters} onSort={toggleSort} /></th>
              <th>Email Address</th>
              <th>Phone Number</th>
              <th><SortHeader label="Associated Sites" column="siteCount" query={filters} onSort={toggleSort} /></th>
              <th><SortHeader label="Status" column="status" query={filters} onSort={toggleSort} /></th>
              <th className="cw-actions-heading">Actions</th>
            </tr></thead>
            <tbody>
               {items.map((client) => (
                <tr className="cw-client-card" key={client.id}>
                  <td data-label="Client"><div className="cw-client-cell"><span className="cw-avatar">{initials(client.name)}</span><div><button type="button" className="cw-link cw-cell-text" title={client.name} onClick={() => openProfile(client.id)}>{client.name}</button><small className="cw-cell-text" title={display(client.industry)}>{display(client.industry)}</small></div></div></td>
                  <td data-label="Client ID"><span className="cw-id cw-cell-text" title={client.clientCode}>{client.clientCode}</span></td>
                  <td data-label="Email Address"><span className="cw-cell-text cw-email-text" title={display(client.email)}>{display(client.email)}</span></td>
                  <td data-label="Phone Number"><span className="cw-phone">{display(client.phone)}</span></td>
                  <td data-label="Associated Sites"><button type="button" className="cw-site-badge" title={`Sites for ${client.name}`} aria-label={`Sites for ${client.name}`} onClick={() => openProfile(client.id, "sites")}>{siteCountLabel(client.siteCount)}</button></td>
                  <td data-label="Status"><span className={`cw-status ${client.status}`} title={client.status}>{client.status}</span></td>
                   <td data-label="Actions" className="cw-actions-cell">
                     <div className="client-register-actions">
                       <button type="button" className="adash-btn adash-btn-xs cw-action-button" title="View Client" aria-label={`View client ${client.name}`} onClick={() => openProfile(client.id)}><Eye size={13} aria-hidden="true" /></button>
                       {canManage ? <button type="button" className="adash-btn adash-btn-xs cw-action-button" title="Edit Client" aria-label={`Edit client ${client.name}`} onClick={() => openClientForm(client)}><Pencil size={13} aria-hidden="true" /></button> : null}
                       {canManageSites ? <button type="button" className="adash-btn adash-btn-xs cw-action-button" title="Manage Sites" aria-label={`Manage sites for ${client.name}`} onClick={() => openProfile(client.id, "sites")}><Building2 size={13} aria-hidden="true" /></button> : null}
                       {canSchedule ? <button type="button" className="adash-btn adash-btn-xs cw-action-button" title="Site Visits" aria-label={`Site visits for ${client.name}`} onClick={() => openProfile(client.id, "visits")}><CalendarDays size={13} aria-hidden="true" /></button> : null}
                       {canReadInspections ? <button type="button" className="adash-btn adash-btn-xs cw-action-button" title="Inspections" aria-label={`Inspections for ${client.name}`} onClick={() => openProfile(client.id, "inspections")}><ClipboardCheck size={13} aria-hidden="true" /></button> : null}
                       {canReadReports ? <button type="button" className="adash-btn adash-btn-xs cw-action-button" title="Reports" aria-label={`Reports for ${client.name}`} onClick={() => openProfile(client.id, "reports")}><FileText size={13} aria-hidden="true" /></button> : null}
                       {canManage ? <button type="button" className="adash-btn adash-btn-xs cw-action-button cw-action-danger" title={client.status === "active" ? "Deactivate" : "Activate"} aria-label={client.status === "active" ? "Deactivate client" : "Activate client"} disabled={busyStatusId === client.id} onClick={() => setConfirmStatus({ client, isActive: client.status !== "active" })}><Power size={13} aria-hidden="true" /></button> : null}
                     </div>
                   </td>
                </tr>
               ))}
            </tbody>
          </table>
          </div>
          <div className="cw-pagination">
            <span>Showing {items.length} of {total} clients</span>
            <label>Rows <select aria-label="Page size" value={pageSize} onChange={(event) => setFilters((current) => ({ ...current, pageSize: Number(event.target.value), page: 1 }))}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option></select></label>
            <button type="button" className="adash-btn adash-btn-xs" disabled={page <= 1} onClick={() => setFilters((current) => ({ ...current, page: page - 1 }))}><ChevronLeft size={14} /> Previous</button>
            <span>Page {page} of {totalPages}</span>
            <button type="button" className="adash-btn adash-btn-xs" disabled={page >= totalPages} onClick={() => setFilters((current) => ({ ...current, page: page + 1 }))}>Next <ChevronRight size={14} /></button>
          </div>
        </section>
      )}

      {formOpen ? (
        <div className="cw-modal-backdrop" role="presentation" onClick={() => { if (!savingClient) closeClientForm(); }}>
          <section className="cw-modal" role="dialog" aria-modal="true" aria-label={editing ? "Edit Client" : "Add Client"} onClick={(event) => event.stopPropagation()}>
            <div className="cw-modal-header"><div><h2>{editing ? "Edit Client" : "Add Client"}</h2><p>Use explicit business and contact fields for reliable client records.</p></div><button type="button" className="sam-modal-close" onClick={closeClientForm} aria-label="Close">✕</button></div>
            <form onSubmit={saveClient}>
              <div className="cw-form-section"><h3>Business Information</h3><div className="cw-form-grid">
                <label>Client ID<input aria-label="Client ID" value={clientForm.clientCode} onChange={(event) => setClientForm({ ...clientForm, clientCode: event.target.value })} required /></label>
                <label>Client Name<input aria-label="Client Name" value={clientForm.name} onChange={(event) => setClientForm({ ...clientForm, name: event.target.value })} required /></label>
                <label>Industry<input aria-label="Industry" value={clientForm.industry} onChange={(event) => setClientForm({ ...clientForm, industry: event.target.value })} /></label>
                <label>Website<input aria-label="Website" value={clientForm.website} onChange={(event) => setClientForm({ ...clientForm, website: event.target.value })} /></label>
                <label className="cw-span-2">Address<input aria-label="Business Address" value={clientForm.address} onChange={(event) => setClientForm({ ...clientForm, address: event.target.value })} /></label>
              </div></div>
              <div className="cw-form-section"><h3>Contact Information</h3><div className="cw-form-grid">
                <label>Contact Person<input aria-label="Contact Person" value={clientForm.contactPerson} onChange={(event) => setClientForm({ ...clientForm, contactPerson: event.target.value })} /></label>
                <label>Email<input type="email" aria-label="Client Email" value={clientForm.email} onChange={(event) => setClientForm({ ...clientForm, email: event.target.value })} /></label>
                <label>Phone<input aria-label="Client Phone" value={clientForm.phone} onChange={(event) => setClientForm({ ...clientForm, phone: event.target.value })} /></label>
                <label className="cw-span-2">Notes<textarea aria-label="Client Notes" value={clientForm.notes} onChange={(event) => setClientForm({ ...clientForm, notes: event.target.value })} /></label>
              </div></div>
              {clientFormError ? <p className="cw-message cw-message-error cw-form-error" role="alert">{clientFormError}</p> : null}
              <div className="cw-modal-footer"><button type="button" className="adash-btn" onClick={closeClientForm}>Cancel</button><button type="submit" className="adash-btn adash-btn-primary" disabled={savingClient}>{savingClient ? "SavingÃ¢…·" : "Save Client"}</button></div>
            </form>
          </section>
        </div>
      ) : null}

      {confirmStatus ? (
        <div className="cw-modal-backdrop" role="presentation">
          <section className="cw-modal cw-confirm" role="dialog" aria-modal="true" aria-label="Confirm client status change">
            <h2>{confirmStatus.isActive ? "Activate client" : "Deactivate client"}</h2>
            <p>{confirmStatus.isActive ? "Restore access for" : "Deactivate"} <strong>{confirmStatus.client.name}</strong>? Historical sites, visits, inspections and reports remain intact.</p>
            <div className="cw-modal-footer"><button type="button" className="adash-btn" onClick={() => setConfirmStatus(null)}>Cancel</button><button type="button" className="adash-btn adash-btn-primary" onClick={applyStatus} disabled={busyStatusId === confirmStatus.client.id}>Confirm</button></div>
          </section>
        </div>
      ) : null}

      {profile ? (
        <div className="cw-modal-backdrop" role="presentation" onClick={() => { if (!siteFormOpen && !visitOpen && !attachOpen) closeProfile(); }}>
          <section className="cw-modal cw-profile-modal" role="dialog" aria-modal="true" aria-label={`${profile.client.name} profile`} onClick={(event) => event.stopPropagation()}>
            <div className="cw-modal-header cw-profile-header">
               <div className="cw-profile-heading">
                 <div>
                   <h2>{profile.client.name}</h2>
                   <p className="cw-profile-sub">Client ID {profile.client.clientCode}</p>
                   <div className="cw-profile-meta">
                     <span className={`cw-status ${profile.client.status}`}>{profile.client.status}</span>
                     <span className="cw-profile-separator">·</span>
                     <span>Primary contact: {display(profile.client.contactPerson)}</span>
                   </div>
                 </div>
                 {canManage ? <button type="button" className="adash-btn adash-btn-xs" onClick={() => editClientFromProfile(profile.client)}><Pencil size={13} /> Edit</button> : null}
               </div>
               <button type="button" className="sam-modal-close" onClick={closeProfile} aria-label="Close">✕</button>
            </div>
            <div className="cw-profile-stats" aria-label="Client 360 statistics">
              {profileStats.map((stat) => (
                <div className="cw-profile-stat" key={stat.label}><span>{stat.label}</span><strong>{stat.value}</strong></div>
              ))}
            </div>
            <nav className="cw-tabs" aria-label="Client profile sections">
              {profileTabs.map(([key, label]) => (
                <button type="button" key={key} className={profileTab === key ? "cw-tab active" : "cw-tab"} onClick={() => setProfileTab(key)}>{label}</button>
              ))}
            </nav>
            <p className="cw-scope-note">Scoped to {profile.client.name} ({profile.client.clientCode}).</p>
             {profileLoading ? <p className="cw-empty-note">Loading profile…</p> : (
              <div className="cw-profile-body">
                {profileTab === "overview" ? (
                  <>
                    <Section title="Client Information" icon={<Building2 size={16} />} description="Current client record and primary contact.">
                      <ProfileFields row={{
                        clientName: profile.client.name,
                        clientCode: profile.client.clientCode,
                        accountStatus: profile.client.status,
                        contactPerson: profile.client.contactPerson ?? "—",
                        emailAddress: profile.client.email ?? "—",
                        phoneNumber: profile.client.phone ?? "—",
                        industry: profile.client.industry ?? "—"
                      }} columns={2} />
                    </Section>
                    <Section title="Business Information" icon={<BriefcaseBusiness size={16} />}><ProfileFields row={profile.businessInformation} /></Section>
                    <Section title="Contact Information" icon={<Mail size={16} />}><ProfileFields row={profile.contactInformation} /></Section>
                    <Section title="Audit History" icon={<Activity size={16} />} description="Live audit activity across this client's sites.">
                      <div className="cw-audit-groups">
                        <div className="cw-audit-group">
                          <h4>Site Activity</h4>
                          <div className="cw-metric-grid">
                            <div><span>Total Sites</span><strong>{audit?.totalSites ?? 0}</strong></div>
                            <div><span>Active Sites</span><strong>{audit?.activeSites ?? 0}</strong></div>
                          </div>
                        </div>
                        <div className="cw-audit-group">
                          <h4>Visit Activity</h4>
                          <div className="cw-metric-grid">
                            <div><span>Total Visits</span><strong>{audit?.totalVisits ?? 0}</strong></div>
                            <div><span>Scheduled Visits</span><strong>{audit?.scheduledVisits ?? 0}</strong></div>
                            <div><span>Completed Visits</span><strong>{audit?.completedVisits ?? 0}</strong></div>
                          </div>
                        </div>
                        <div className="cw-audit-group">
                          <h4>Inspection Activity</h4>
                          <div className="cw-metric-grid">
                            <div><span>Total Inspections</span><strong>{audit?.totalInspections ?? 0}</strong></div>
                            <div><span>Submitted Inspections</span><strong>{audit?.submittedInspections ?? 0}</strong></div>
                            <div><span>Pending Inspections</span><strong>{audit?.pendingInspections ?? 0}</strong></div>
                          </div>
                        </div>
                        <div className="cw-audit-group">
                          <h4>Findings &amp; Corrective Actions</h4>
                          <div className="cw-metric-grid">
                            <div><span>Total Findings</span><strong>{audit?.totalFindings ?? 0}</strong></div>
                            <div><span>Open Findings</span><strong>{audit?.openFindings ?? 0}</strong></div>
                            <div><span>Corrective Actions</span><strong>{audit?.correctiveActions ?? 0}</strong></div>
                            <div><span>Open Corrective Actions</span><strong>{audit?.openCorrectiveActions ?? 0}</strong></div>
                            <div><span>Overdue Corrective Actions</span><strong>{audit?.overdueCorrectiveActions ?? 0}</strong></div>
                          </div>
                        </div>
                        <div className="cw-audit-group">
                          <h4>Reports</h4>
                          <div className="cw-metric-grid">
                            <div><span>Total Reports</span><strong>{audit?.totalReports ?? 0}</strong></div>
                            <div><span>Issued Reports</span><strong>{audit?.issuedReports ?? 0}</strong></div>
                          </div>
                        </div>
                      </div>
                    </Section>
                  </>
                ) : null}
                {profileTab === "sites" ? (
                  <Section title="Associated Sites" icon={<Building2 size={16} />}>
                    <div className="cw-section-actions">
                      {canManageSites ? <button type="button" className="adash-btn adash-btn-xs" onClick={() => openSiteForm(null)}><Plus size={13} /> Add Site</button> : null}
                      {canManageSites ? <button type="button" className="adash-btn adash-btn-xs" onClick={openAttachModal}><Link2 size={13} /> Attach existing site</button> : null}
                      {canSchedule ? <button type="button" className="adash-btn adash-btn-xs" onClick={() => { setVisitForm({ ...emptyVisitForm, siteId: String(idFrom(sites[0] ?? {}, ["siteId", "id"]) ?? "") }); setVisitOpen(true); }}><CalendarDays size={13} /> Schedule Visit</button> : null}
                    </div>
                    <div className="cw-table-wrap cw-site-table-wrap">
                      <table className="adash-table cw-table cw-site-table">
                        <thead><tr><th>Site</th><th>Site ID</th><th>Location</th><th>Status</th><th className="cw-actions-heading">Actions</th></tr></thead>
                        <tbody>
                          {sites.map((site, index) => {
                            const siteId = idFrom(site, ["siteId", "id"]);
                            const status = statusOf(site);
                            return (
                              <tr key={`${siteId ?? "site"}-${index}`}>
                                <td data-label="Site"><strong>{siteNameOf(site)}</strong></td>
                                <td data-label="Site ID"><span className="cw-id">{display(site.siteCode ?? siteId ?? "")}</span></td>
                                <td data-label="Location">{locationOf(site)}</td>
                                <td data-label="Status"><span className={`cw-status ${status}`}>{status}</span></td>
                                <td data-label="Actions" className="cw-actions-cell"><div className="cw-actions">
                                  <button type="button" className="adash-btn adash-btn-xs cw-action-button" title="Open site details" aria-label="Open details" disabled={siteId === null} onClick={() => siteId !== null && onOpenSite?.(siteId)}><ExternalLink size={13} aria-hidden="true" /></button>
                                  {canManageSites ? <button type="button" className="adash-btn adash-btn-xs cw-action-button" title="Edit site" aria-label="Edit" onClick={() => openSiteForm(site)}><Pencil size={13} aria-hidden="true" /></button> : null}
                                  {canManageSites ? <button type="button" className="adash-btn adash-btn-xs cw-action-button" title={status === "active" ? "Deactivate site" : "Activate site"} aria-label={status === "active" ? "Deactivate" : "Activate"} disabled={siteId === null} onClick={() => void toggleSite(site)}><Power size={13} aria-hidden="true" /></button> : null}
                                </div></td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {sites.length === 0 ? <p className="cw-empty-note">No sites are linked to this client.</p> : null}
                  </Section>
                ) : null}
                {profileTab === "visits" ? (
                  <Section title="Visit History" icon={<CalendarClock size={16} />}>
                    <div className="cw-section-actions">
                      {canSchedule ? <button type="button" className="adash-btn adash-btn-xs" onClick={() => { setVisitForm({ ...emptyVisitForm }); setVisitOpen(true); }}><Plus size={13} /> Schedule Visit</button> : null}
                    </div>
                    <ProfileList rows={visits} empty="No visits are scheduled for this client's sites."
                      label={(row) => `Visit #${display(idFrom(row, ["visitId", "id"]) ?? "")}`}
                      onOpen={(row) => { const visitId = idFrom(row, ["visitId", "id"]); if (visitId !== null) onOpenVisit?.(visitId); }} />
                  </Section>
                ) : null}
                {profileTab === "inspections" ? (
                  <Section title="Inspection History" icon={<ClipboardCheck size={16} />}>
                    <ProfileList rows={profile.inspectionHistory} empty="No inspections for this client's sites."
                      label={(row) => `Inspection #${display(idFrom(row, ["inspectionId", "id"]) ?? "")}`}
                      onOpen={(row) => {
                        const inspectionId = idFrom(row, ["inspectionId", "id"]);
                        if (inspectionId !== null) onOpenInspection?.(inspectionId, isSubmittedStatus(row.status ?? row.inspectionStatus));
                      }} />
                  </Section>
                ) : null}
                {profileTab === "findings" ? (
                  <>
                    <Section title="Findings" icon={<AlertTriangle size={16} />}>
                      <ProfileList rows={findings} empty="No findings recorded for this client's sites."
                        label={(row) => `Finding #${display(idFrom(row, ["findingId", "id"]) ?? "")}`}
                        onOpen={(row) => {
                          const findingId = idFrom(row, ["findingId", "id"]);
                          const inspectionId = idFrom(row, ["inspectionId", "inspectionRef"]) ?? idFrom(profile.inspectionHistory[0] ?? {}, ["inspectionId", "id"]);
                          if (findingId !== null && inspectionId !== null) onOpenFinding?.(inspectionId, findingId);
                        }} />
                    </Section>
                    <Section title="Corrective Actions" icon={<ClipboardList size={16} />}>
                      <div className="cw-metric-grid">
                        <div><span>Corrective actions</span><strong>{audit?.correctiveActions ?? 0}</strong></div>
                        <div><span>Open corrective actions</span><strong>{audit?.openCorrectiveActions ?? 0}</strong></div>
                        <div><span>Overdue corrective actions</span><strong>{audit?.overdueCorrectiveActions ?? 0}</strong></div>
                      </div>
                      <ProfileList rows={profile.correctiveActions ?? []} empty="No corrective actions recorded for this client." />
                    </Section>
                  </>
                ) : null}
                {profileTab === "reports" ? (
                  <Section title="Client Reports" icon={<FileText size={16} />}>
                    <ProfileList rows={profile.reports} empty="No reports for this client."
                      label={(row) => `Report number ${display(row.reportNumber ?? row.reportCode ?? idFrom(row, ["reportId", "id"]) ?? "")}`}
                      onOpen={(row) => {
                        const reportId = idFrom(row, ["reportId", "id"]);
                        if (reportId !== null) onOpenReport?.(reportId, String(row.reportNumber ?? row.reportCode ?? reportId));
                      }} />
                  </Section>
                ) : null}
                {profileTab === "activity" ? (
                  <>
                    <Section title="Conversations" icon={<MessageSquare size={16} />} description="Communication history between this client and management.">
                      {profile.conversations.length === 0 ? <p className="cw-empty-note">No client conversations found.</p> : (
                        <div className="cw-conversation-list">
                          {profile.conversations.map((row, index) => {
                            const id = row.id ?? row.conversationId ?? row.conversation_id;
                            const subject = display(row.subject ?? row.title ?? "No subject");
                            const status = String(row.status ?? row.conversationStatus ?? "open");
                            const site = display(row.siteName ?? row.site_name ?? "—");
                            const latest = display(row.latestMessage ?? row.latest_message ?? row.lastMessage ?? "");
                            const updated = formatActivityDate(row.updatedAt ?? row.updated_at ?? row.createdAt ?? row.created_at);
                            return (
                              <div className="cw-conversation-card" key={String(id ?? index)}>
                                <div className="cw-conversation-main">
                                  <strong className="cw-conversation-subject">{subject}</strong>
                                  <small className="cw-conversation-meta">Conversation ID: {display(id)}</small>
                                  <small className="cw-conversation-meta">Site: {site}</small>
                                  {latest !== "—" && latest !== "" ? <p className="cw-conversation-preview">{latest}</p> : null}
                                </div>
                                <div className="cw-conversation-side">
                                  <span className={`cw-status ${status}`}>{status}</span>
                                  <small className="cw-conversation-time">{updated}</small>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </Section>
                    <Section title="Client Users" icon={<Users size={16} />} description="User accounts associated with this client.">
                      {profile.clientUsers.length === 0 ? <p className="cw-empty-note">No user accounts are linked to this client.</p> : (
                        <div className="cw-table-wrap">
                          <table className="adash-table cw-table cw-client-users-table">
                            <thead><tr><th>User</th><th>User ID</th><th>Email Address</th><th>Role</th><th>Account Status</th></tr></thead>
                            <tbody>
                              {profile.clientUsers.map((row, index) => {
                                const uid = row.id ?? row.userId ?? row.user_id;
                                const email = display(row.email ?? row.workEmail ?? row.userEmail);
                                const role = display(row.role ?? row.roles ?? row.roleName ?? "Client");
                                const status = String(row.status ?? row.accountStatus ?? row.employmentStatus ?? "active");
                                const name = display(row.name ?? row.fullName ?? row.username ?? "Client User");
                                return (
                                  <tr key={String(uid ?? index)}>
                                    <td>{name}</td>
                                    <td><span className="cw-id">{display(uid)}</span></td>
                                    <td className="cw-email-cell">{email}</td>
                                    <td><span className="cw-role-badge">{role}</span></td>
                                    <td><span className={`cw-status ${status}`}>{status}</span></td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </Section>
                    <Section title="Activity History" icon={<Activity size={16} />} description="Live audit activity across this client's sites.">
                      <div className="cw-activity-filters">
                        <button type="button" className={activityFilter === "all" ? "cw-tab active" : "cw-tab"} onClick={() => setActivityFilter("all")}>All Activities</button>
                        <button type="button" className={activityFilter === "client" ? "cw-tab active" : "cw-tab"} onClick={() => setActivityFilter("client")}>Client</button>
                        <button type="button" className={activityFilter === "sites" ? "cw-tab active" : "cw-tab"} onClick={() => setActivityFilter("sites")}>Sites</button>
                        <button type="button" className={activityFilter === "visits" ? "cw-tab active" : "cw-tab"} onClick={() => setActivityFilter("visits")}>Visits</button>
                        <button type="button" className={activityFilter === "inspections" ? "cw-tab active" : "cw-tab"} onClick={() => setActivityFilter("inspections")}>Inspections</button>
                        <button type="button" className={activityFilter === "reports" ? "cw-tab active" : "cw-tab"} onClick={() => setActivityFilter("reports")}>Reports</button>
                        <input className="cw-activity-search" type="search" placeholder="Search activities" value={activitySearch} onChange={(e) => setActivitySearch(e.target.value)} />
                      </div>
                      {(() => {
                        const filtered = (profile.activityHistory ?? []).filter((row) => {
                          if (activityFilter !== "all" && activityCategory(row.eventType ?? row.type) !== activityFilter) return false;
                          if (activitySearch.trim()) {
                            const q = activitySearch.toLowerCase();
                            const meta = parseMetadata(row.metadata ?? row.eventMetadata ?? row.details);
                            const hay = [row.eventType, row.type, row.targetType, row.targetId, row.actorEmail, row.actorName, Object.values(meta).join(" ")].join(" ").toLowerCase();
                            if (!hay.includes(q)) return false;
                          }
                          return true;
                        });
                        const summary = {
                          total: profile.activityHistory?.length ?? 0,
                          client: (profile.activityHistory ?? []).filter((r) => activityCategory(r.eventType ?? r.type) === "client").length,
                          sites: (profile.activityHistory ?? []).filter((r) => activityCategory(r.eventType ?? r.type) === "sites").length,
                          visits: (profile.activityHistory ?? []).filter((r) => activityCategory(r.eventType ?? r.type) === "visits").length,
                        };
                        return (
                          <>
                            <div className="cw-activity-summary">
                              <div><span>Total Activities</span><strong>{summary.total}</strong></div>
                              <div><span>Client Activities</span><strong>{summary.client}</strong></div>
                              <div><span>Site Activities</span><strong>{summary.sites}</strong></div>
                              <div><span>Visit Activities</span><strong>{summary.visits}</strong></div>
                            </div>
                            {filtered.length === 0 ? <p className="cw-empty-note">No activity recorded.</p> : (
                              <div className="cw-activity-timeline">
                                {filtered.map((row, index) => {
                                  const meta = parseMetadata(row.metadata ?? row.eventMetadata ?? row.details);
                                  const entries = Object.entries(meta).filter(([, v]) => v !== null && v !== undefined && v !== "");
                                  const id = row.id ?? row.eventId;
                                  const target = row.targetType && row.targetId ? `${String(row.targetType)} #${row.targetId}` : (row.targetId ? `#${row.targetId}` : "");
                                  return (
                                    <div className="cw-activity-item" key={String(id ?? index)}>
                                      <div className="cw-activity-dot" aria-hidden="true" />
                                      <div className="cw-activity-content">
                                        <div className="cw-activity-head">
                                          <strong>{activityTitle(row.eventType ?? row.type)}</strong>
                                          <small>{formatActivityDate(row.occurredAt ?? row.occurred_at ?? row.createdAt ?? row.created_at)}</small>
                                        </div>
                                        <p className="cw-activity-desc">{activityDescription(row)}</p>
                                        <div className="cw-activity-details">
                                          {target ? <div><span>Related Record</span><strong>{target}</strong></div> : null}
                                          {meta.siteCode ? <div><span>Site Code</span><strong>{String(meta.siteCode)}</strong></div> : null}
                                          {meta.clientId !== undefined ? <div><span>Client ID</span><strong>{String(meta.clientId)}</strong></div> : null}
                                          {meta.siteId !== undefined ? <div><span>Site ID</span><strong>{String(meta.siteId)}</strong></div> : null}
                                          {meta.employeeId !== undefined ? <div><span>Assigned Employee ID</span><strong>{String(meta.employeeId)}</strong></div> : null}
                                          {meta.plannedStart ? <div><span>Planned Start</span><strong>{formatActivityDate(meta.plannedStart)}</strong></div> : null}
                                          {meta.plannedEnd ? <div><span>Planned End</span><strong>{formatActivityDate(meta.plannedEnd)}</strong></div> : null}
                                          {meta.evidenceId !== undefined ? <div><span>Evidence ID</span><strong>{String(meta.evidenceId)}</strong></div> : null}
                                          {meta.locationSource ? <div><span>Location Source</span><strong>{String(meta.locationSource)}</strong></div> : null}
                                          {meta.geofenceStatus ? <div><span>Geofence Status</span><strong>{String(meta.geofenceStatus)}</strong></div> : null}
                                          {meta.distance !== undefined ? <div><span>Distance from Site</span><strong>{String(meta.distance)}</strong></div> : null}
                                          <div><span>Actor</span><strong>{display(row.actorName ?? row.actorEmail ?? row.actor ?? "—")}</strong></div>
                                          {entries.length > 0 ? (
                                            <details className="cw-activity-tech">
                                              <summary>Technical Details</summary>
                                              <pre>{JSON.stringify(meta, null, 2)}</pre>
                                            </details>
                                          ) : null}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </Section>
                  </>
                ) : null}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {attachOpen && profile ? (
        <div className="cw-modal-backdrop" role="presentation" onClick={() => { if (!attaching) setAttachOpen(false); }}>
          <section className="cw-modal cw-attach-modal" role="dialog" aria-modal="true" aria-label="Attach existing site" onClick={(event) => event.stopPropagation()}>
            <div className="cw-modal-header"><div><h2>Attach existing site</h2><p>Current client: {profile.client.name} Ã‚· Location: {currentClientLocation}</p></div><button type="button" className="sam-modal-close" onClick={() => setAttachOpen(false)} aria-label="Close">✕</button></div>
            <div className="cw-attach-body">
              <label className="cw-attach-search"><Search size={15} /><input aria-label="Search available sites" placeholder="Search site name, code, client or location" value={availableSearch} onChange={(event) => setAvailableSearch(event.target.value)} /></label>
              <p className="cw-attach-note">This moves an existing site to {profile.client.name} and preserves its full history of visits, inspections, findings, corrective actions and reports.</p>
              {attachError ? <p className="cw-message cw-message-error" role="alert">{attachError}</p> : null}
              {attachLoading ? <p className="cw-empty-note">Loading available sitesÃ¢…·</p> : availableSites.length === 0 ? (
                <p className="cw-empty-note">No available sites match this search.</p>
              ) : (
                <div className="cw-attach-list">
                  {availableSites.map((site) => {
                    const attached = attachedSiteIds.has(site.id) || site.clientId === profile.client.id;
                    return (
                      <button type="button" className="cw-attach-site" key={site.id} disabled={attached || attaching}
                        aria-label={`Attach ${site.siteCode} ${site.name}`} onClick={() => { setAttachError(null); setPendingAttach(site); }}>
                        <span><strong>{site.name}</strong><small>{site.siteCode} Ã‚· {site.clientName} Ã‚· {site.location}</small></span>
                        {attached ? <span className="cw-status inactive">Already associated</span> : <Plus size={15} />}
                      </button>
                    );
                  })}
                </div>
              )}
              {pendingAttach ? (
                <div className="cw-attach-confirm">
                  <h3>Confirm site move</h3>
                  <p>Moving <strong>{pendingAttach.name}</strong> from <strong>{pendingAttach.clientName}</strong> to <strong>{profile.client.name}</strong> reassigns the existing site. Its complete history — visits, inspections, findings, corrective actions and reports — is preserved.</p>
                  <div className="cw-modal-footer">
                    <button type="button" className="adash-btn" onClick={() => setPendingAttach(null)}>Cancel</button>
                    <button type="button" className="adash-btn adash-btn-primary" disabled={attaching} onClick={applyAttach}>{attaching ? "AttachingÃ¢…·" : "Confirm attach"}</button>
                  </div>
                </div>
              ) : null}
            </div>
          </section>
        </div>
      ) : null}

      {siteFormOpen ? (
        <div className="cw-modal-backdrop" role="presentation" onClick={() => { if (!savingSite) setSiteFormOpen(false); }}>
          <section className="cw-modal cw-site-modal" role="dialog" aria-modal="true" aria-label={editingSite ? "Edit Site" : "Add Site"} onClick={(event) => event.stopPropagation()}>
            <div className="cw-modal-header"><div><h2>{editingSite ? "Edit Site" : "Add Site"}</h2><p>Sites are always attached to the selected client.</p></div><button type="button" className="sam-modal-close" onClick={() => setSiteFormOpen(false)} aria-label="Close">✕</button></div>
            <form onSubmit={saveSite}>
              <div className="cw-form-grid">
                <label>Site ID<input aria-label="Site ID" value={siteForm.siteCode} onChange={(event) => setSiteForm({ ...siteForm, siteCode: event.target.value })} required /></label>
                <label>Site Name<input aria-label="Site Name" value={siteForm.name} onChange={(event) => setSiteForm({ ...siteForm, name: event.target.value })} required /></label>
                <label>Address<input aria-label="Site Address" value={siteForm.address} onChange={(event) => setSiteForm({ ...siteForm, address: event.target.value })} /></label>
                <label>City<input aria-label="Site City" value={siteForm.city} onChange={(event) => setSiteForm({ ...siteForm, city: event.target.value })} /></label>
                <label>State<input aria-label="Site State" value={siteForm.state} onChange={(event) => setSiteForm({ ...siteForm, state: event.target.value })} /></label>
                <label>Postal Code<input aria-label="Site Postal Code" value={siteForm.postalCode} onChange={(event) => setSiteForm({ ...siteForm, postalCode: event.target.value })} /></label>
                <label>Country<input aria-label="Site Country" value={siteForm.country} onChange={(event) => setSiteForm({ ...siteForm, country: event.target.value })} /></label>
                <label>Time Zone<input aria-label="Site Time Zone" value={siteForm.timeZone} onChange={(event) => setSiteForm({ ...siteForm, timeZone: event.target.value })} /></label>
                <label>Contact Name<input aria-label="Site Contact Name" value={siteForm.contactName} onChange={(event) => setSiteForm({ ...siteForm, contactName: event.target.value })} /></label>
                <label>Contact Email<input type="email" aria-label="Site Contact Email" value={siteForm.contactEmail} onChange={(event) => setSiteForm({ ...siteForm, contactEmail: event.target.value })} /></label>
                <label>Contact Phone<input aria-label="Site Contact Phone" value={siteForm.contactPhone} onChange={(event) => setSiteForm({ ...siteForm, contactPhone: event.target.value })} /></label>
                <label className="cw-span-2">Notes<textarea aria-label="Site Notes" value={siteForm.notes} onChange={(event) => setSiteForm({ ...siteForm, notes: event.target.value })} /></label>
              </div>
              {siteFormError ? <p className="cw-message cw-message-error cw-form-error" role="alert">{siteFormError}</p> : null}
              <div className="cw-modal-footer"><button type="button" className="adash-btn" onClick={() => setSiteFormOpen(false)}>Cancel</button><button type="submit" className="adash-btn adash-btn-primary" disabled={savingSite}>{savingSite ? "SavingÃ¢…·" : "Save Site"}</button></div>
            </form>
          </section>
        </div>
      ) : null}

      {visitOpen && profile ? (
        <div className="cw-modal-backdrop" role="presentation" onClick={() => { if (!savingVisit) setVisitOpen(false); }}>
          <section className="cw-modal" role="dialog" aria-modal="true" aria-label="Schedule Site Visit" onClick={(event) => event.stopPropagation()}>
            <div className="cw-modal-header"><div><h2>Schedule Site Visit</h2><p>Choose a site and an actively assigned auditor.</p></div><button type="button" className="sam-modal-close" onClick={() => setVisitOpen(false)} aria-label="Close">✕</button></div>
            <form onSubmit={saveVisit}>
              <div className="cw-form-grid">
                <label>Site<select aria-label="Visit Site" value={visitForm.siteId} onChange={(event) => setVisitForm({ ...visitForm, siteId: event.target.value, employeeId: "" })} required><option value="">Select site</option>{sites.filter((site) => statusOf(site) === "active").map((site, index) => <option key={`${String(idFrom(site, ["siteId", "id"]))}-${index}`} value={String(idFrom(site, ["siteId", "id"]) ?? "")}>{siteNameOf(site)}</option>)}</select></label>
                <label>Auditor<select aria-label="Visit Auditor" value={visitForm.employeeId} onChange={(event) => setVisitForm({ ...visitForm, employeeId: event.target.value })} required><option value="">Select auditor</option>{availableEmployees.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName}</option>)}</select></label>
                <label>Start<input type="datetime-local" aria-label="Visit Start" value={visitForm.plannedStart} onChange={(event) => setVisitForm({ ...visitForm, plannedStart: event.target.value })} required /></label>
                <label>End<input type="datetime-local" aria-label="Visit End" value={visitForm.plannedEnd} onChange={(event) => setVisitForm({ ...visitForm, plannedEnd: event.target.value })} required /></label>
                <label className="cw-span-2">Purpose<input aria-label="Visit Purpose" value={visitForm.purpose} onChange={(event) => setVisitForm({ ...visitForm, purpose: event.target.value })} /></label>
              </div>
              {visitForm.siteId && availableEmployees.length === 0 ? <p className="cw-message cw-message-error">No active auditor assignment is available for this site.</p> : null}
              <div className="cw-modal-footer"><button type="button" className="adash-btn" onClick={() => setVisitOpen(false)}>Cancel</button><button type="submit" className="adash-btn adash-btn-primary" disabled={savingVisit || availableEmployees.length === 0}>{savingVisit ? "SchedulingÃ¢…·" : "Schedule Visit"}</button></div>
            </form>
          </section>
        </div>
      ) : null}
    </div>
  );
}
