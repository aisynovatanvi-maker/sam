import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import {
  Activity, Building2, CalendarDays, ClipboardCheck, Download, Eye, FileText,
  LoaderCircle, MapPin, MoreHorizontal, Pencil, Plus, Power, RefreshCw, Search,
  ShieldCheck, Users, X
} from "lucide-react";
import {
  listClients, listSiteClients, listSiteDirectory, listSites, createSite, getSite,
  updateSite, updateSiteStatus, type Client, type Site, type SiteClientOption,
  type SiteListParams, type SiteListResponse, type SiteSummary
} from "../services/registry.js";
import { createAssignment, listAssignments, type Assignment } from "../services/scheduling.js";
import { listEmployees, type Employee } from "../services/employees.js";

type Props = {
  hasPermission: (permission: string) => boolean;
  search: string;
  onSearchChange: (value: string) => void;
  createOpen: boolean;
  onCloseCreate: () => void;
  onFormExit?: (outcome: "cancel" | "saved") => void;
  onSitesChange: (items: Site[]) => void;
  editSiteId?: number | null;
  onCloseEdit?: () => void;
  onOpenProfile: (siteId: number, tab?: "overview" | "inspections" | "reports") => void;
  onOpenSchedule: (siteId: number) => void;
  onViewClient: (clientId: number) => void;
  onNotification: (message: string) => void;
};

type SearchField = "all" | "siteName" | "siteRef" | "location" | "clientName";
type StatusFilter = "all" | "active" | "inactive";
type GeofenceFilter = "all" | "configured" | "unconfigured";

type SiteFormData = {
  siteCode: string; name: string; clientId: string; address: string; city: string; state: string;
  postalCode: string; country: string; timeZone: string; contactName: string; contactEmail: string;
  contactPhone: string; notes: string; latitude: string; longitude: string; geofenceRadiusMeters: string;
};

const emptyForm: SiteFormData = {
  siteCode: "", name: "", clientId: "", address: "", city: "", state: "",
  postalCode: "", country: "", timeZone: "", contactName: "", contactEmail: "",
  contactPhone: "", notes: "", latitude: "", longitude: "", geofenceRadiusMeters: "100"
};

const emptySummary: SiteSummary = { totalSites: 0, activeSites: 0, inactiveSites: 0, clientsWithSites: 0 };

function display(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

function initials(value: string): string {
  return value.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function locationText(site: Site): string {
  return [site.address, site.city, site.state, site.postalCode, site.country].filter((part) => part && part.trim()).join(", ") || "—";
}

function formFromSite(site: Site): SiteFormData {
  return {
    siteCode: site.siteCode, name: site.name, clientId: String(site.clientId),
    address: site.address ?? "", city: site.city ?? "", state: site.state ?? "",
    postalCode: site.postalCode ?? "", country: site.country ?? "", timeZone: site.timeZone ?? "",
    contactName: site.contactName ?? "", contactEmail: site.contactEmail ?? "", contactPhone: site.contactPhone ?? "",
    notes: site.notes ?? "", latitude: site.latitude === null ? "" : String(site.latitude),
    longitude: site.longitude === null ? "" : String(site.longitude),
    geofenceRadiusMeters: String(site.geofenceRadiusMeters ?? 100)
  };
}

function Input({ label, value, onChange, type = "text", required = false, placeholder, step }: {
  label: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean; placeholder?: string; step?: string;
}) {
  return (
    <label>
      <span>{label}</span>
      <input type={type} value={value} step={step} placeholder={placeholder} required={required} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function KpiCard({ label, value, active, onClick, icon, accent, soft, description }: {
  label: string; value: number; active: boolean; onClick: () => void; icon: ReactNode; accent: string; soft: string; description: string;
}) {
  return (
    <button type="button" className={`adash-kpi sw-kpi${active ? " active" : ""}`}
      aria-label={`${label}: ${value}`} title={description} onClick={onClick}
      style={{ "--adash-accent": accent, "--adash-accent-soft": soft } as CSSProperties}>
      <span className="adash-kpi-top">
        <span className="adash-kpi-icon">{icon}</span>
        <span className="adash-kpi-arrow" aria-hidden="true">→</span>
      </span>
      <span className="adash-kpi-main">
        <span className="adash-kpi-value">{value.toLocaleString("en-IN")}</span>
        <span className="adash-kpi-label">{label}</span>
        <span className="adash-kpi-desc">{description}</span>
      </span>
      <span className="adash-kpi-link">View <span aria-hidden="true">→</span></span>
    </button>
  );
}

export default function SitesModule({
  hasPermission, search, onSearchChange, createOpen, onCloseCreate, onFormExit, onSitesChange,
  editSiteId, onCloseEdit, onOpenProfile, onOpenSchedule, onViewClient, onNotification
}: Props) {
  const [response, setResponse] = useState<SiteListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [searchField, setSearchField] = useState<SearchField>("all");
  const [clientId, setClientId] = useState<number | "">("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [geofence, setGeofence] = useState<GeofenceFilter>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [clients, setClients] = useState<Client[]>([]);
  const [siteClients, setSiteClients] = useState<SiteClientOption[]>([]);
  const [view, setView] = useState<"directory" | "map">("directory");
  const [openMenu, setOpenMenu] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Site | null>(null);
  const [form, setForm] = useState<SiteFormData>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState<Site | null>(null);
  const [busyStatusId, setBusyStatusId] = useState<number | null>(null);
  const [assignmentSite, setAssignmentSite] = useState<Site | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [assignmentForm, setAssignmentForm] = useState({ employeeId: "", effectiveFrom: "", effectiveTo: "" });
  const [savingAssignment, setSavingAssignment] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [mapSites, setMapSites] = useState<Site[]>([]);

  const canManage = hasPermission("sites.manage");
  const canAssign = hasPermission("site_assignments.manage");

  const params = useMemo<SiteListParams>(() => {
    const field = search.trim();
    const next: SiteListParams = {
      page, pageSize,
      clientId: clientId === "" ? undefined : clientId,
      active: status === "all" ? undefined : status === "active",
      geofenced: geofence === "all" ? undefined : geofence === "configured"
    };
    if (field) {
      if (searchField === "all") next.q = field;
      else if (searchField === "siteName") next.siteName = field;
      else if (searchField === "siteRef") next.siteRef = field;
      else if (searchField === "location") next.location = field;
      else next.clientName = field;
    }
    return next;
  }, [page, pageSize, clientId, status, geofence, search, searchField]);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try { setResponse(await listSiteDirectory(params)); }
    catch (err) { setError(err instanceof Error ? err.message : "Failed to load sites."); setResponse(null); }
    finally { setLoading(false); }
  }, [params]);

  useEffect(() => { void loadDirectory(); }, [loadDirectory, reloadKey]);
  useEffect(() => { listClients().then(setClients).catch(() => setClients([])); listSiteClients().then(setSiteClients).catch(() => setSiteClients([])); }, [reloadKey]);

  useEffect(() => {
    if (view !== "map") return;
    let cancelled = false;
    void (async () => {
      try {
        const first = await listSiteDirectory({ geofenced: true, pageSize: 100 });
        const items = [...first.items];
        for (let nextPage = 2; items.length < first.total; nextPage += 1) {
          const next = await listSiteDirectory({ geofenced: true, pageSize: 100, page: nextPage });
          if (!next.items.length) break;
          items.push(...next.items);
        }
        if (!cancelled) setMapSites(items);
      } catch { if (!cancelled) setMapSites([]); }
    })();
    return () => { cancelled = true; };
  }, [view, reloadKey]);

  useEffect(() => {
    if (!createOpen) return;
    setEditing(null); setForm({ ...emptyForm, siteCode: `SITE-${Date.now().toString().slice(-6)}` }); setFormOpen(true); onCloseCreate();
  }, [createOpen, onCloseCreate]);

  useEffect(() => {
    if (editSiteId === null || editSiteId === undefined) return;
    let cancelled = false;
    getSite(editSiteId).then((site) => {
      if (cancelled) return;
      setEditing(site); setForm(formFromSite(site)); setFormOpen(true); setOpenMenu(null);
    }).catch((err: unknown) => { if (!cancelled) onNotification(err instanceof Error ? err.message : "Failed to load site."); })
      .finally(() => { if (!cancelled) onCloseEdit?.(); });
    return () => { cancelled = true; };
  }, [editSiteId, onCloseEdit, onNotification]);

  useEffect(() => {
    if (!assignmentSite) return;
    void Promise.all([listEmployees().then(setEmployees).catch(() => setEmployees([])), listAssignments().then(setAssignments).catch(() => setAssignments([]))]);
  }, [assignmentSite]);

  const items = response?.items ?? [];
  const summary = response?.summary ?? emptySummary;
  const total = response?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const activeFilters = Boolean(search || clientId !== "" || status !== "all" || geofence !== "all");

  function updateParams(change: Partial<{ search: string; searchField: SearchField; clientId: number | ""; status: StatusFilter; geofence: GeofenceFilter; page: number; pageSize: number }>) {
    if (change.search !== undefined) onSearchChange(change.search);
    if (change.searchField !== undefined) setSearchField(change.searchField);
    if (change.clientId !== undefined) setClientId(change.clientId);
    if (change.status !== undefined) setStatus(change.status);
    if (change.geofence !== undefined) setGeofence(change.geofence);
    if (change.pageSize !== undefined) { setPageSize(change.pageSize); setPage(1); }
    else if (change.page !== undefined) setPage(change.page);
    else setPage(1);
  }

  function resetFilters() { onSearchChange(""); setSearchField("all"); setClientId(""); setStatus("all"); setGeofence("all"); setPage(1); }
  function openSiteForm(site: Site | null) { setEditing(site); setForm(site ? formFromSite(site) : { ...emptyForm, siteCode: `SITE-${Date.now().toString().slice(-6)}` }); setFormOpen(true); setOpenMenu(null); }
  function closeSiteForm(): void { setFormOpen(false); onFormExit?.("cancel"); }
  function setField(key: keyof SiteFormData, value: string) { setForm((current) => ({ ...current, [key]: value })); }

  async function saveSite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setError(null);
    const numericOrNull = (value: string) => value.trim() === "" ? null : Number(value);
    const payload: Record<string, unknown> = {
      siteCode: form.siteCode.trim(), name: form.name.trim(), address: form.address || null, city: form.city || null,
      state: form.state || null, postalCode: form.postalCode || null, country: form.country || null, timeZone: form.timeZone || null,
      contactName: form.contactName || null, contactEmail: form.contactEmail || null, contactPhone: form.contactPhone || null,
      notes: form.notes || null, latitude: numericOrNull(form.latitude), longitude: numericOrNull(form.longitude),
      geofenceRadiusMeters: form.geofenceRadiusMeters.trim() === "" ? 100 : Number(form.geofenceRadiusMeters)
    };
    if (!editing) payload.clientId = Number(form.clientId);
    try {
      if (editing) await updateSite(editing.id, payload); else await createSite(payload);
      onSitesChange(await listSites());
      setFormOpen(false); onFormExit?.("saved"); setReloadKey((value) => value + 1);
      onNotification(editing ? "Site updated." : "Site created.");
    } catch (err) { setError(err instanceof Error ? err.message : "Failed to save site."); }
    finally { setSaving(false); }
  }

  async function changeStatus(site: Site, isActive: boolean) {
    setBusyStatusId(site.id); setError(null);
    try {
      await updateSiteStatus(site.id, isActive);
      onSitesChange(await listSites()); setConfirmDeactivate(null); setReloadKey((value) => value + 1);
      onNotification(isActive ? "Site activated." : "Site deactivated. Historical records were preserved.");
    } catch (err) { setError(err instanceof Error ? err.message : "Failed to update site status."); }
    finally { setBusyStatusId(null); }
  }

  async function saveAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!assignmentSite || savingAssignment) return;
    setSavingAssignment(true);
    try {
      await createAssignment({ employeeId: Number(assignmentForm.employeeId), siteId: assignmentSite.id, effectiveFrom: assignmentForm.effectiveFrom || undefined, effectiveTo: assignmentForm.effectiveTo || undefined });
      setAssignmentSite(null); setAssignmentForm({ employeeId: "", effectiveFrom: "", effectiveTo: "" }); setReloadKey((value) => value + 1);
      onNotification("Auditor assigned to site.");
    } catch (err) { setError(err instanceof Error ? err.message : "Failed to assign auditor."); }
    finally { setSavingAssignment(false); }
  }

  async function exportCsv() {
    setExporting(true); setError(null);
    try {
      const first = await listSiteDirectory({ ...params, page: 1, pageSize: 100 });
      const rows = [...first.items];
      for (let nextPage = 2; rows.length < first.total; nextPage += 1) {
        const next = await listSiteDirectory({ ...params, page: nextPage, pageSize: 100 });
        if (!next.items.length) break;
        rows.push(...next.items);
      }
      const cell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
      const lines = [
        ["Site Name", "Site ID", "Client Name", "Location", "Status", "Geofencing"].map(cell).join(","),
        ...rows.map((site) => [site.name, site.siteCode, site.clientName, locationText(site), site.isActive ? "active" : "inactive", site.latitude !== null && site.longitude !== null ? "configured" : "not configured"].map(cell).join(","))
      ];
      const url = URL.createObjectURL(new Blob([`\uFEFF${lines.join("\r\n")}\r\n`], { type: "text/csv;charset=utf-8;" }));
      const link = document.createElement("a"); link.href = url; link.download = "sites-directory.csv"; link.click(); URL.revokeObjectURL(url);
      onNotification(`Exported ${rows.length} site${rows.length === 1 ? "" : "s"}.`);
    } catch (err) { setError(err instanceof Error ? err.message : "Failed to export sites."); }
    finally { setExporting(false); }
  }

  const assignedEmployeeIds = useMemo(() => {
    if (!assignmentSite) return new Set<number>();
    return new Set(assignments.filter((assignment) => assignment.siteId === assignmentSite.id && assignment.status === "active").map((assignment) => assignment.employeeId));
  }, [assignmentSite, assignments]);

  const mapRows = mapSites.filter((site) => {
    if (clientId !== "" && site.clientId !== clientId) return false;
    if (status !== "all" && site.isActive !== (status === "active")) return false;
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return site.name.toLowerCase().includes(term) || site.siteCode.toLowerCase().includes(term) || site.clientName.toLowerCase().includes(term);
  });

  const hasAnyClients = clients.length > 0;
  const clientFilterOptions = hasAnyClients ? clients : [];

  return (
    <div className="sw-page adash">
      <header className="adash-hero sw-header">
        <div className="adash-hero-copy">
          <p className="adash-eyebrow">Site management workspace</p>
          <h1>Site Management</h1>
          <p className="adash-sub">Manage project locations, monitor site information and organize sites across your registered clients.</p>
        </div>
        <div className="adash-hero-actions">
          <div className="adash-action-row">
            <button type="button" className="adash-btn" onClick={() => setView((current) => current === "directory" ? "map" : "directory")}>
              <MapPin size={16} /> {view === "directory" ? "Map View" : "Directory"}
            </button>
            {canManage ? <button type="button" className="adash-btn adash-btn-primary" onClick={() => openSiteForm(null)}><Plus size={16} /> Add Site</button> : null}
          </div>
        </div>
      </header>

      <section className="adash-kpi-grid sw-kpis" aria-label="Site statistics">
        <KpiCard label="Total Sites" value={summary.totalSites} icon={<Building2 size={20} aria-hidden="true" />} active={!activeFilters} onClick={resetFilters} accent="#2563eb" soft="#dbeafe" description="All registered project locations" />
        <KpiCard label="Active Sites" value={summary.activeSites} icon={<ShieldCheck size={20} aria-hidden="true" />} active={status === "active"} onClick={() => updateParams({ status: status === "active" ? "all" : "active", page: 1 })} accent="#059669" soft="#d1fae5" description="Sites currently operational" />
        <KpiCard label="Inactive Sites" value={summary.inactiveSites} icon={<Power size={20} aria-hidden="true" />} active={status === "inactive"} onClick={() => updateParams({ status: status === "inactive" ? "all" : "inactive", page: 1 })} accent="#dc2626" soft="#fee2e2" description="Sites not currently active" />
        <KpiCard label="Clients with Sites" value={summary.clientsWithSites} icon={<Users size={20} aria-hidden="true" />} active={clientId !== ""} onClick={() => { const first = siteClients[0]; updateParams({ clientId: clientId !== "" ? "" : (first ? first.id : ""), page: 1 }); }} accent="#7c3aed" soft="#ede9fe" description="Clients with linked project sites" />
      </section>

      <section className="adash-panel sw-toolbar" aria-label="Site directory controls">
        <div className="sw-toolbar-main">
          <label className="sw-search"><Search size={16} aria-hidden="true" /><input aria-label="Search sites" placeholder="Search by name, ID, location, client or other supported fields" value={search} onChange={(event) => updateParams({ search: event.target.value })} /></label>
          <label className="sw-filter"><span>Search in</span><select aria-label="Search field" value={searchField} onChange={(event) => updateParams({ searchField: event.target.value as SearchField })}><option value="all">All fields</option><option value="siteName">Site name</option><option value="siteRef">Site ID</option><option value="location">Location</option><option value="clientName">Client name</option></select></label>
          <label className="sw-filter"><span>Client</span><select aria-label="Client filter" value={clientId === "" ? "" : String(clientId)} onChange={(event) => updateParams({ clientId: event.target.value ? Number(event.target.value) : "" })}><option value="">All clients</option>{clientFilterOptions.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label>
          <label className="sw-filter"><span>Status</span><select aria-label="Status filter" value={status} onChange={(event) => updateParams({ status: event.target.value as StatusFilter })}><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
          <label className="sw-filter"><span>Geofencing</span><select aria-label="Geofencing filter" value={geofence} onChange={(event) => updateParams({ geofence: event.target.value as GeofenceFilter })}><option value="all">All sites</option><option value="configured">Configured</option><option value="unconfigured">Not configured</option></select></label>
        </div>
        <div className="sw-toolbar-actions">
          <button type="button" className="adash-btn" onClick={() => void exportCsv()} disabled={exporting}>{exporting ? <LoaderCircle size={15} className="sw-spin" /> : <Download size={15} />} Export CSV</button>
          <button type="button" className="adash-btn" onClick={resetFilters} disabled={!activeFilters}><RefreshCw size={15} /> Reset filters</button>
        </div>
      </section>
      {error ? <p className="adash-alert sw-message" role="alert"><span>{error}</span></p> : null}

      {view === "map" ? (
        <section className="adash-panel sw-map-panel">
          <div className="adash-panel-head">
            <div><h2>Site operations map</h2><p>Sites with valid stored coordinates and configured geofence boundaries.</p></div>
            <span className="adash-count">{mapRows.length} located site{mapRows.length === 1 ? "" : "s"}</span>
          </div>
          {mapRows.length === 0 ? (
            <div className="sw-empty"><MapPin size={32} /><h3>No mapped sites available</h3><p>No sites with valid latitude and longitude match the current filters. A geographic map is not rendered because this deployment has no map integration configured.</p></div>
          ) : (
            <>
              <div className="sw-map-notice"><ShieldCheck size={16} /> Coordinates are taken from live site records. No approximate or generated locations are shown.</div>
              <div className="sw-site-cards">
                {mapRows.map((site) => (
                  <article className="sw-site-card" key={site.id}>
                    <div className="sw-site-card-head">
                      <span className="sw-avatar">{initials(site.name)}</span>
                      <div><strong>{site.name}</strong><small>{site.siteCode} · {display(site.clientName)}</small></div>
                      <span className={`sw-status ${site.isActive ? "active" : "inactive"}`}>{site.isActive ? "active" : "inactive"}</span>
                    </div>
                    <p className="sw-coordinates"><MapPin size={13} /> {display(site.latitude)}, {display(site.longitude)}</p>
                    <p className="sw-muted">Radius: {site.geofenceRadiusMeters} m · {locationText(site)}</p>
                    <button type="button" className="adash-btn adash-btn-xs" onClick={() => onOpenProfile(site.id)}>Open site details</button>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      ) : loading ? (
        <section className="adash-panel sw-empty"><LoaderCircle size={28} className="sw-spin" /><h3>Loading sites…</h3></section>
      ) : items.length === 0 ? (
        <section className="adash-panel sw-empty">
          <Building2 size={34} />
          <h3>No sites found</h3>
          <p>{activeFilters ? "No sites match the selected filters. Reset the filters to view the full directory." : "No sites have been registered yet."}</p>
          <div className="sw-empty-actions">
            {canManage ? <button type="button" className="adash-btn adash-btn-primary" onClick={() => openSiteForm(null)}><Plus size={16} /> Add Site</button> : null}
            {activeFilters ? <button type="button" className="adash-btn" onClick={resetFilters}>Reset filters</button> : null}
          </div>
        </section>
      ) : (
        <section className="adash-panel sw-register-panel">
          <div className="adash-panel-head">
            <div><h2>Site Register</h2><p>Live site records, client relationships, locations and geofencing status.</p></div>
            <span className="adash-count">Showing {items.length} of {total}</span>
          </div>
          <div className="adash-table-wrap sw-table-wrap sw-directory-wrap">
            <table className="adash-table sw-table sw-directory-table">
              <thead><tr>
                <th>Site</th><th>Site ID</th><th>Associated Client</th><th>Location</th><th>Status</th><th className="sw-actions-heading">Actions</th>
              </tr></thead>
              <tbody>
                {items.map((site) => (
                  <tr className="sw-site-row" key={site.id}>
                    <td data-label="Site">
                      <div className="sw-site-cell">
                        <span className="sw-avatar">{initials(site.name)}</span>
                        <div>
                          <button type="button" className="sw-link sw-cell-text" title={site.name} onClick={() => onOpenProfile(site.id)}>{site.name}</button>
                          <small className="sw-cell-text" title={site.siteCode}>{site.siteCode}</small>
                        </div>
                      </div>
                    </td>
                    <td data-label="Site ID"><span className="sw-id sw-cell-text" title={site.siteCode}>{site.siteCode}</span></td>
                    <td data-label="Associated Client"><button type="button" className="sw-link sw-cell-text" title={site.clientName} onClick={() => onViewClient(site.clientId)}>{site.clientName}</button></td>
                    <td data-label="Location">
                      <span className="sw-cell-text sw-location" title={locationText(site)}>{locationText(site)}</span>
                      {site.latitude !== null && site.longitude !== null ? <small className="sw-sub"><MapPin size={12} /> Geofenced</small> : <small className="sw-sub muted">Geofence not configured</small>}
                    </td>
                    <td data-label="Status"><span className={`sw-status ${site.isActive ? "active" : "inactive"}`}>{site.isActive ? "Active" : "Inactive"}</span></td>
                    <td data-label="Actions" className="sw-actions-cell">
                      <div className="sw-menu-wrap">
                        <button type="button" className="adash-btn adash-btn-xs sw-action-button" title="More actions" aria-label={`More actions for ${site.name}`} aria-expanded={openMenu === site.id} onClick={() => setOpenMenu(openMenu === site.id ? null : site.id)}>
                          <MoreHorizontal size={15} aria-hidden="true" />
                        </button>
                        {openMenu === site.id ? (
                          <div className="sw-menu" role="menu" aria-label={`Actions for ${site.name}`}>
                            <button type="button" role="menuitem" onClick={() => { setOpenMenu(null); onOpenProfile(site.id); }}><Eye size={14} /> View Site</button>
                            {canManage ? <button type="button" role="menuitem" onClick={() => openSiteForm(site)}><Pencil size={14} /> Edit Site</button> : null}
                            <button type="button" role="menuitem" onClick={() => { setOpenMenu(null); onViewClient(site.clientId); }}><Building2 size={14} /> View Associated Client</button>
                            <button type="button" role="menuitem" onClick={() => { setOpenMenu(null); onOpenSchedule(site.id); }}><CalendarDays size={14} /> View Schedule</button>
                            {site.latitude !== null && site.longitude !== null ? <button type="button" role="menuitem" onClick={() => { setOpenMenu(null); setView("map"); }}><MapPin size={14} /> View on Map</button> : null}
                            {canAssign ? <button type="button" role="menuitem" onClick={() => { setOpenMenu(null); setAssignmentSite(site); }}><Users size={14} /> Assign Auditor</button> : null}
                            <button type="button" role="menuitem" onClick={() => { setOpenMenu(null); onOpenProfile(site.id, "inspections"); }}><ClipboardCheck size={14} /> View Inspections</button>
                            <button type="button" role="menuitem" onClick={() => { setOpenMenu(null); onOpenProfile(site.id, "reports"); }}><FileText size={14} /> View Reports</button>
                            {canManage ? (
                              <button type="button" role="menuitem" className={site.isActive ? "sw-menu-danger" : ""} disabled={busyStatusId === site.id}
                                onClick={() => { setOpenMenu(null); if (site.isActive) setConfirmDeactivate(site); else void changeStatus(site, true); }}>
                                <Power size={14} /> {site.isActive ? "Deactivate Site" : "Activate Site"}
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="sw-pagination">
            <label>Rows per page
              <select aria-label="Rows per page" value={pageSize} onChange={(event) => updateParams({ pageSize: Number(event.target.value) })}>
                <option value={10}>10</option><option value={20}>20</option><option value={50}>50</option><option value={100}>100</option>
              </select>
            </label>
            <span>Page {page} of {totalPages} · {total} site{total === 1 ? "" : "s"}</span>
            <div className="sw-pagination-actions">
              <button type="button" className="adash-btn adash-btn-xs" disabled={page <= 1} onClick={() => updateParams({ page: page - 1 })}>Previous</button>
              <button type="button" className="adash-btn adash-btn-xs" disabled={page >= totalPages} onClick={() => updateParams({ page: page + 1 })}>Next</button>
            </div>
          </div>
        </section>
      )}
      {formOpen ? (
        <div className="sw-modal-backdrop" role="presentation" onClick={() => { if (!saving) closeSiteForm(); }}>
          <section className="sw-modal" role="dialog" aria-modal="true" aria-label={editing ? "Edit Site" : "Add Site"} onClick={(event) => event.stopPropagation()}>
            <div className="sw-modal-header"><div><h2>{editing ? "Edit Site" : "Add Site"}</h2><p>Client assignment, location details and geofence configuration.</p></div><button type="button" className="sw-modal-close" aria-label="Close" onClick={closeSiteForm}><X size={18} /></button></div>
            <form onSubmit={(event) => void saveSite(event)}>
              <div className="sw-modal-body">
                <fieldset><legend>Site information</legend>
                  <div className="sw-form-grid">
                    <Input label="Site code" value={form.siteCode} required onChange={(value) => setField("siteCode", value)} />
                    <Input label="Site name" value={form.name} required onChange={(value) => setField("name", value)} />
                    <label><span>Client</span><select value={form.clientId} disabled={Boolean(editing)} required={!editing} onChange={(event) => setField("clientId", event.target.value)}>
                      <option value="">Select a client</option>
                      {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
                    </select></label>
                    <Input label="Time zone" value={form.timeZone} onChange={(value) => setField("timeZone", value)} />
                  </div>
                </fieldset>
                <fieldset><legend>Location</legend>
                  <div className="sw-form-grid">
                    <Input label="Address" value={form.address} onChange={(value) => setField("address", value)} />
                    <Input label="City" value={form.city} onChange={(value) => setField("city", value)} />
                    <Input label="State" value={form.state} onChange={(value) => setField("state", value)} />
                    <Input label="Postal code" value={form.postalCode} onChange={(value) => setField("postalCode", value)} />
                    <Input label="Country" value={form.country} onChange={(value) => setField("country", value)} />
                  </div>
                </fieldset>
                <fieldset><legend>Site contact</legend>
                  <div className="sw-form-grid">
                    <Input label="Contact name" value={form.contactName} onChange={(value) => setField("contactName", value)} />
                    <Input label="Contact email" type="email" value={form.contactEmail} onChange={(value) => setField("contactEmail", value)} />
                    <Input label="Contact phone" value={form.contactPhone} onChange={(value) => setField("contactPhone", value)} />
                  </div>
                </fieldset>
                <fieldset><legend>Geofencing</legend>
                  <div className="sw-form-grid">
                    <Input label="Latitude" type="number" step="any" value={form.latitude} onChange={(value) => setField("latitude", value)} placeholder="-90 to 90" />
                    <Input label="Longitude" type="number" step="any" value={form.longitude} onChange={(value) => setField("longitude", value)} placeholder="-180 to 180" />
                    <Input label="Radius (metres)" type="number" value={form.geofenceRadiusMeters} onChange={(value) => setField("geofenceRadiusMeters", value)} />
                  </div>
                </fieldset>
                <label className="sw-full"><span>Notes</span><textarea value={form.notes} onChange={(event) => setField("notes", event.target.value)} /></label>
              </div>
              <div className="sw-modal-footer">
                <button type="button" className="adash-btn" disabled={saving} onClick={closeSiteForm}>Cancel</button>
                <button type="submit" className="adash-btn adash-btn-primary" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Save Site"}</button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {confirmDeactivate ? (
        <div className="sw-modal-backdrop" role="presentation" onClick={() => setConfirmDeactivate(null)}>
          <section className="sw-modal sw-confirm" role="alertdialog" aria-modal="true" aria-label="Deactivate site" onClick={(event) => event.stopPropagation()}>
            <h2>Deactivate {confirmDeactivate.name}?</h2>
            <p>The site will be marked inactive. Existing visits, inspections, findings and reports remain available in history.</p>
            <div className="sw-modal-footer">
              <button type="button" className="adash-btn" onClick={() => setConfirmDeactivate(null)}>Cancel</button>
              <button type="button" className="adash-btn adash-btn-danger" disabled={busyStatusId === confirmDeactivate.id} onClick={() => void changeStatus(confirmDeactivate, false)}>Deactivate site</button>
            </div>
          </section>
        </div>
      ) : null}

      {assignmentSite ? (
        <div className="sw-modal-backdrop" role="presentation" onClick={() => setAssignmentSite(null)}>
          <section className="sw-modal sw-confirm" role="dialog" aria-modal="true" aria-label="Assign Auditor" onClick={(event) => event.stopPropagation()}>
            <div className="sw-modal-header"><div><h2>Assign Auditor</h2><p>{assignmentSite.name} · {display(assignmentSite.clientName)}</p></div><button type="button" className="sw-modal-close" aria-label="Close" onClick={() => setAssignmentSite(null)}><X size={18} /></button></div>
            <form onSubmit={(event) => void saveAssignment(event)}>
              <div className="sw-modal-body">
                <label><span>Auditor</span><select value={assignmentForm.employeeId} required onChange={(event) => setAssignmentForm({ ...assignmentForm, employeeId: event.target.value })}>
                  <option value="">Select an auditor</option>
                  {employees.filter((employee) => employee.employmentStatus === "active" && (employee.auditorEligible || employee.roleKeys.some((role) => role.includes("auditor")))).map((employee) => (
                    <option key={employee.id} value={employee.id} disabled={assignedEmployeeIds.has(employee.id)}>
                      {employee.fullName} ({employee.employeeCode}){assignedEmployeeIds.has(employee.id) ? " — already assigned" : ""}
                    </option>
                  ))}
                </select></label>
                <div className="sw-form-grid">
                  <Input label="Effective from" type="date" value={assignmentForm.effectiveFrom} onChange={(value) => setAssignmentForm({ ...assignmentForm, effectiveFrom: value })} />
                  <Input label="Effective to" type="date" value={assignmentForm.effectiveTo} onChange={(value) => setAssignmentForm({ ...assignmentForm, effectiveTo: value })} />
                </div>
                <p className="sw-muted"><Activity size={14} /> Duplicate active assignments are blocked by the backend. Historical assignments are preserved.</p>
              </div>
              <div className="sw-modal-footer">
                <button type="button" className="adash-btn" onClick={() => setAssignmentSite(null)}>Cancel</button>
                <button type="submit" className="adash-btn adash-btn-primary" disabled={savingAssignment}>{savingAssignment ? "Assigning…" : "Assign auditor"}</button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </div>
  );
}
