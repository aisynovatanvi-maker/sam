import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle, ArrowRight, Building2, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight,
  ClipboardCheck, Clock3, Copy, Download, Eye, FileText, Filter, History, KeyRound, Mail, MapPin,
  Pencil, Plus, Power, RotateCcw, Search, ShieldAlert, Trash2, UserPlus, UserRound, Users, X
} from "lucide-react";
import {
  createEmployee, createEmployeeAssignment, downloadEmployeesCsv, getEmployeeProfile,
  getWorkforceOverview, updateEmployeeAssignment, updateEmployeeRecord, updateEmployeeStatus,
  type Employee, type EmployeeProfile, type EmployeeProfileCapabilities, type EmployeeProfileKpis,
  type ProfileRow, type WorkforceOverview, type WorkforceQuery
} from "../services/employees.js";
import { listSites, type Site } from "../services/registry.js";
import { provisionAccount, generateAuditorCredentials, resetAuditorPassword, setAuditorAccountStatus } from "../services/account.js";
import { fetchCsrfToken, API_BASE } from "../services/api.js";

type KpiKey = "total" | "active" | "inactive" | "auditors";
type ProfileTabKey = "overview" | "assignments" | "operations" | "additional" | "auditor" | "activity";

type EmployeeForm = {
  firstName: string;
  lastName: string;
  employeeCode: string;
  workEmail: string;
  phone: string;
  address: string;
  designation: string;
  department: string;
  joiningDate: string;
  employmentStatus: "active" | "inactive";
  roleKey: string;
  auditorEligible: boolean;
  initialPassword: string;
  confirmPassword: string;
};

type ProfileField = { label: string; value: React.ReactNode; copyValue?: string; copyLabel?: string };

const emptyForm: EmployeeForm = {
  firstName: "", lastName: "", employeeCode: "", workEmail: "", phone: "", address: "",
  designation: "", department: "", joiningDate: "", employmentStatus: "active",
  roleKey: "auditor", auditorEligible: false, initialPassword: "", confirmPassword: ""
};

const PROFILE_TABS: Array<{ key: ProfileTabKey; label: string; target: string; icon: React.ReactNode }> = [
  { key: "overview", label: "Overview", target: "overview", icon: <UserRound size={15} /> },
  { key: "assignments", label: "Assignments", target: "assignments", icon: <MapPin size={15} /> },
  { key: "operations", label: "Operations", target: "operations", icon: <ClipboardCheck size={15} /> },
  { key: "additional", label: "Additional Info", target: "additional-information", icon: <FileText size={15} /> },
  { key: "auditor", label: "Auditor", target: "auditor-performance", icon: <ShieldAlert size={15} /> },
  { key: "activity", label: "Activity", target: "recent-activity", icon: <History size={15} /> }
];

function display(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.length ? value.map((item) => String(item)).join(", ") : "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function initials(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function formatDate(value: unknown): string {
  const text = display(value);
  return text === "—" ? text : text.replace("T", " ").slice(0, 16);
}

function humanize(value: unknown): string {
  const text = display(value);
  return text === "—" ? text : text.replace(/[_-]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function rowText(row: ProfileRow, ...keys: string[]): string {
  for (const key of keys) {
    const value = row[key];
    if (value !== null && value !== undefined && value !== "") return String(value);
  }
  return "—";
}

function rowNumber(row: ProfileRow, ...keys: string[]): number {
  const value = Number(rowText(row, ...keys));
  return Number.isFinite(value) ? value : 0;
}

function formatProfileDate(value: unknown, includeTime = true): string {
  const text = display(value);
  if (text === "—") return text;
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return humanize(text);
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric", month: "short", day: "2-digit",
    ...(includeTime ? { hour: "2-digit", minute: "2-digit" } : {})
  }).format(parsed);
}

function formatMinutes(value: unknown): string {
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || minutes <= 0) return "—";
  return `${Math.round(minutes)} min`;
}

function statusTone(value: unknown): string {
  const status = String(value ?? "").toLowerCase();
  if (["active", "completed", "checked_out", "submitted", "amended", "approved", "issued", "verified", "closed"].includes(status)) return "success";
  if (["pending_activation", "in_progress", "checked_in", "draft", "under_review", "changes_requested", "amendment_requested"].includes(status)) return "warning";
  if (["inactive", "suspended", "disabled", "locked", "cancelled", "no_show", "missed", "rejected"].includes(status)) return "danger";
  if (["scheduled", "open", "not_provisioned", "incomplete"].includes(status)) return "info";
  return "neutral";
}

function StatusPill({ value }: { value: unknown }) {
  return <span className={`ep-pill ep-pill-${statusTone(value)}`}>{humanize(value)}</span>;
}

function EmployeeStatusBadge({ value }: { value: unknown }) {
  return <span className={`adash-status adash-status-${statusTone(value)} em-status`}>{String(value ?? "—")}</span>;
}

function EmployeeActions({ employee, canManage, canProvision, busy, onView, onAssignments, onEdit, onStatus, onProvision, onGenerateCredentials, onResetCredentials, onDelete }: {
  employee: Employee;
  canManage: boolean;
  canProvision: boolean;
  busy: boolean;
  onView: () => void;
  onAssignments: () => void;
  onEdit: () => void;
  onStatus: (status: "active" | "inactive") => void;
  onProvision: () => void;
  onGenerateCredentials: () => void;
  onResetCredentials: () => void;
  onDelete: () => void;
}) {
  const nextStatus = employee.effectiveStatus === "active" ? "inactive" : "active";
  const isAuditor = employee.roleKeys.includes("auditor") || employee.auditorEligible;
  return (
    <div className="em-actions" role="group" aria-label={`Actions for ${employee.fullName}`}>
      <button type="button" className="adash-btn adash-btn-xs em-action" aria-label={`View profile for ${employee.fullName}`} title="View Auditor" onClick={onView}><Eye size={14} /></button>
      {canManage ? <button type="button" className="adash-btn adash-btn-xs em-action" aria-label={`Edit ${employee.fullName}`} title="Edit Auditor" onClick={onEdit}><Pencil size={14} /></button> : null}
      <button type="button" className="adash-btn adash-btn-xs em-action" aria-label={`View assignments for ${employee.fullName}`} title="View Assignments" onClick={onAssignments}><ClipboardCheck size={14} /></button>
      {canManage ? (
        <button
          type="button"
          className="adash-btn adash-btn-xs em-action"
          aria-label={`${nextStatus === "active" ? "Activate" : "Deactivate"} ${employee.fullName}`}
          title={nextStatus === "active" ? "Activate auditor" : "Deactivate auditor"}
          disabled={busy}
          onClick={() => onStatus(nextStatus)}
        ><Power size={14} /></button>
      ) : null}
      {canProvision && !employee.userId ? (
        <button type="button" className="adash-btn adash-btn-xs em-action" aria-label={`Provision login for ${employee.fullName}`} title="Provision account" disabled={busy} onClick={onProvision}><KeyRound size={14} /></button>
      ) : null}
      {canManage && isAuditor ? (
        <button type="button" className="adash-btn adash-btn-xs em-action" aria-label={`Generate credentials for ${employee.fullName}`} title="Generate auditor credentials" disabled={busy} onClick={onGenerateCredentials}><KeyRound size={14} /></button>
      ) : null}
      {canManage && employee.userId && isAuditor ? (
        <button type="button" className="adash-btn adash-btn-xs em-action" aria-label={`Reset password for ${employee.fullName}`} title="Reset auditor password" disabled={busy} onClick={onResetCredentials}><KeyRound size={14} /></button>
      ) : null}
      {canManage && isAuditor ? (
        <button type="button" className="adash-btn adash-btn-xs em-action em-action-danger" aria-label={`Delete ${employee.fullName}`} title="Delete auditor" disabled={busy} onClick={onDelete}><Trash2 size={14} /></button>
      ) : null}
    </div>
  );
}

function useCompactLayout(): boolean {
  const query = "(max-width: 768px)";
  const [compact, setCompact] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query).matches : false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    const update = () => setCompact(media.matches);
    update();
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", update);
      return () => media.removeEventListener("change", update);
    }
    media.addListener(update);
    return () => media.removeListener(update);
  }, []);
  return compact;
}

function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="ep-empty"><AlertCircle size={14} />{children}</p>;
}

async function copyProfileValue(onNotification: (message: string) => void, label: string, value: unknown) {
  const text = display(value);
  if (text === "—" || !navigator.clipboard?.writeText) {
    onNotification(`Unable to copy ${label}.`);
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    onNotification(`${label} copied to clipboard.`);
  } catch {
    onNotification(`Unable to copy ${label}.`);
  }
}

function FieldGrid({ fields, onCopy }: { fields: ProfileField[]; onCopy: (message: string) => void }) {
  return (
    <div className="ep-field-grid">
      {fields.map((field) => (
        <div key={field.label}>
          <span>{field.label}</span>
          <div className="ep-field-value">
            <strong>{field.value}</strong>
            {field.copyValue ? (
              <button type="button" className="ep-copy" aria-label={`Copy ${field.copyLabel ?? field.label}`} title={`Copy ${field.copyLabel ?? field.label}`} onClick={() => copyProfileValue(onCopy, field.copyLabel ?? field.label, field.copyValue)}>
                <Copy size={13} />
              </button>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

function RecordCard({ title, subtitle, badges = [], fields = [], action, onCopy }: {
  title: string;
  subtitle?: string;
  badges?: React.ReactNode[];
  fields?: ProfileField[];
  action?: React.ReactNode;
  onCopy: (message: string) => void;
}) {
  return (
    <article className="ep-record">
      <div className="ep-record-head">
        <div><strong>{title}</strong>{subtitle ? <small>{subtitle}</small> : null}</div>
        {badges.length ? <div className="ep-badges">{badges}</div> : null}
      </div>
      {fields.length ? <FieldGrid fields={fields} onCopy={onCopy} /> : null}
      {action ? <div className="ep-record-actions">{action}</div> : null}
    </article>
  );
}

function ProfileSection({ id, title, icon, description, children }: {
  id: string;
  title: string;
  icon: React.ReactNode;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="ep-section" data-profile-section={id}>
      <header><h3>{icon}{title}</h3>{description ? <p>{description}</p> : null}</header>
      {children}
    </section>
  );
}

function legacyCapabilities(canManageAssignments: boolean): EmployeeProfileCapabilities {
  return {
    personal: true, account: true, assignments: true, visits: true, attendance: true,
    inspections: true, reports: true, activity: true, auditor: true, manageAssignments: canManageAssignments
  };
}

function deriveProfileKpis(profile: EmployeeProfile | null): EmployeeProfileKpis {
  if (!profile) return { clients: 0, sites: 0, upcomingVisits: 0, inspections: 0, attendanceRecords: 0, openFindings: 0, completionRate: 0 };
  const completed = profile.inspectionHistory.filter((row) => ["submitted", "amended"].includes(String(row.inspectionStatus ?? row.status ?? ""))).length;
  return {
    clients: profile.clientAssignments.length,
    sites: profile.siteAssignments.filter((row) => row.assignmentStatus === "active").length,
    upcomingVisits: profile.scheduledVisits.length,
    inspections: profile.inspectionHistory.length,
    attendanceRecords: profile.attendanceHistory.length,
    openFindings: profile.inspectionHistory.reduce((sum, row) => sum + rowNumber(row, "openFindingsCount"), 0),
    completionRate: profile.inspectionHistory.length ? Math.round((completed / profile.inspectionHistory.length) * 100) : 0
  };
}

function rowFromEmployee(employee: Employee): EmployeeForm {
  return {
    firstName: employee.firstName,
    lastName: employee.lastName,
    employeeCode: employee.employeeCode,
    workEmail: employee.workEmail,
    phone: employee.phone ?? "",
    address: employee.address ?? "",
    designation: employee.designation ?? employee.jobTitle ?? "",
    department: employee.department ?? "",
    joiningDate: employee.joiningDate ?? "",
    employmentStatus: employee.employmentStatus,
    roleKey: employee.roleKeys[0] ?? (employee.auditorEligible ? "auditor" : ""),
    auditorEligible: employee.auditorEligible,
    initialPassword: "",
    confirmPassword: ""
  };
}

interface Props {
  hasPermission: (permission: string) => boolean;
  search: string;
  onSearchChange: (value: string) => void;
  createOpen: boolean;
  onCloseCreate: () => void;
  onFormExit?: (outcome: "cancel" | "saved") => void;
  onEmployeesChange: (items: Employee[]) => void;
  onNotification: (message: string) => void;
  auditorOnly?: boolean;
}

export default function EmployeesModule({
  hasPermission, search, onSearchChange, createOpen, onCloseCreate, onFormExit, onEmployeesChange, onNotification, auditorOnly = false
}: Props) {
  const [filters, setFilters] = useState<WorkforceQuery>({ q: search, status: "all", role: auditorOnly ? "auditor" : "", page: 1, pageSize: 10 });
  const [overview, setOverview] = useState<WorkforceOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [profileId, setProfileId] = useState<number | null>(null);
  const [profile, setProfile] = useState<EmployeeProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileReloadKey, setProfileReloadKey] = useState(0);
  const [profileTab, setProfileTab] = useState<ProfileTabKey>("overview");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [form, setForm] = useState<EmployeeForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{ employee: Employee; status: "active" | "inactive" } | null>(null);
  const [busyEmployeeId, setBusyEmployeeId] = useState<number | null>(null);
  const [sites, setSites] = useState<Site[]>([]);
  const [assignmentSiteId, setAssignmentSiteId] = useState("");
  const [siteSearch, setSiteSearch] = useState("");
  const [assignmentBusy, setAssignmentBusy] = useState(false);
  const [confirmAssignment, setConfirmAssignment] = useState<{ assignmentId: number; siteName: string; status: "active" | "inactive" } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [credModal, setCredModal] = useState<{ username: string; temporaryPassword: string; name: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [credBusy, setCredBusy] = useState(false);
  const profileModalRef = useRef<HTMLElement | null>(null);

  const canManage = hasPermission("employees.manage");
  const canProvision = hasPermission("accounts.provision");
  const canManageAssignments = hasPermission("site_assignments.manage");
  const compact = useCompactLayout();

  useEffect(() => {
    setFilters((current) => current.q === search ? current : { ...current, q: search, page: 1 });
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getWorkforceOverview(filters)
      .then((data) => {
        if (cancelled) return;
        setOverview(data);
        onEmployeesChange(data.items);
      })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load employees."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [filters, reloadKey, onEmployeesChange]);

  useEffect(() => {
    if (canManageAssignments) listSites().then(setSites).catch(() => setSites([]));
  }, [canManageAssignments]);

  useEffect(() => {
    if (!createOpen) return;
    setEditing(null);
    setForm(emptyForm);
    setFormOpen(true);
    onCloseCreate();
  }, [createOpen, onCloseCreate]);

  useEffect(() => {
    if (profileId === null) { setProfile(null); return; }
    let cancelled = false;
    setProfileLoading(true);
    getEmployeeProfile(profileId)
      .then((data) => { if (!cancelled) setProfile(data); })
      .catch((err: unknown) => { if (!cancelled) onNotification(err instanceof Error ? err.message : "Failed to load auditor profile."); })
      .finally(() => { if (!cancelled) setProfileLoading(false); });
    return () => { cancelled = true; };
  }, [profileId, profileReloadKey, onNotification]);

  useEffect(() => {
    setAssignmentSiteId("");
    setSiteSearch("");
    setConfirmAssignment(null);
  }, [profileId]);

  const page = overview?.page ?? filters.page ?? 1;
  const pageSize = overview?.pageSize ?? filters.pageSize ?? 10;
  const total = overview?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const kpis = useMemo(() => [
    { key: "total" as const, icon: <Users size={20} />, label: overview?.definitions[0]?.description ?? "All registered employee records.", value: overview?.kpis.totalEmployees ?? 0, title: "Total Auditors", action: "View all", accent: "#4f46e5", soft: "#e0e7ff" },
    { key: "active" as const, icon: <CheckCircle2 size={20} />, label: overview?.definitions[1]?.description ?? "Active employment and account.", value: overview?.kpis.activeEmployees ?? 0, title: "Active Auditors", action: "Active only", accent: "#16a34a", soft: "#dcfce7" },
    { key: "inactive" as const, icon: <Power size={20} />, label: overview?.definitions[2]?.description ?? "Inactive employment or account.", value: overview?.kpis.inactiveEmployees ?? 0, title: "Inactive Auditors", action: "Inactive only", accent: "#b91c1c", soft: "#fee2e2" },
    { key: "auditors" as const, icon: <ShieldAlert size={20} />, label: overview?.definitions[3]?.description ?? "Active employees with Auditor role.", value: overview?.kpis.auditors ?? 0, title: "Auditors", action: "Auditor role", accent: "#7c3aed", soft: "#ede9fe" }
  ], [overview]);

  const caps = profile?.capabilities ?? legacyCapabilities(canManageAssignments);
  const profileKpis = profile?.kpis ?? deriveProfileKpis(profile);
  const isProfileAuditor = Boolean(profile && (profile.employee.roleKeys.includes("auditor") || profile.employee.auditorEligible));
  const profileStats = [
    { key: "clients", label: "Clients", value: caps.assignments ? profileKpis.clients : "—", icon: <Building2 size={16} />, target: "client-assignments", tab: "assignments" as ProfileTabKey, disabled: !caps.assignments },
    { key: "sites", label: "Sites", value: caps.assignments ? profileKpis.sites : "—", icon: <MapPin size={16} />, target: "site-assignments", tab: "assignments" as ProfileTabKey, disabled: !caps.assignments },
    { key: "visits", label: "Upcoming visits", value: caps.visits ? profileKpis.upcomingVisits : "—", icon: <CalendarDays size={16} />, target: "scheduled-visits", tab: "operations" as ProfileTabKey, disabled: !caps.visits },
    { key: "inspections", label: "Inspections", value: caps.inspections ? profileKpis.inspections : "—", icon: <FileText size={16} />, target: "inspection-history", tab: "operations" as ProfileTabKey, disabled: !caps.inspections },
    { key: "attendance", label: "Attendance", value: caps.attendance ? profileKpis.attendanceRecords : "—", icon: <History size={16} />, target: "attendance-history", tab: "operations" as ProfileTabKey, disabled: !caps.attendance },
    { key: "findings", label: "Open findings", value: caps.inspections ? profileKpis.openFindings : "—", icon: <AlertCircle size={16} />, target: "inspection-history", tab: "operations" as ProfileTabKey, disabled: !caps.inspections }
  ];

  const siteOptions = sites.filter((site) => !profile?.siteAssignments.some((row) => Number(row.siteId) === site.id && row.assignmentStatus === "active"));
  const filteredSiteOptions = siteOptions.filter((site) => `${site.name} ${site.siteCode} ${site.clientName}`.toLowerCase().includes(siteSearch.toLowerCase()));

  function updateFilter<K extends keyof WorkforceQuery>(key: K, value: WorkforceQuery[K]) {
    setFilters((current) => ({ ...current, [key]: value, page: 1 }));
  }

  function applyKpiFilter(key: KpiKey) {
    setFilters((current) => ({
      ...current,
      status: key === "active" || key === "inactive" ? key : "all",
      role: key === "auditors" ? "auditor" : "",
      page: 1
    }));
  }

  function resetFilters() {
    onSearchChange("");
    setFilters({ q: "", status: "all", department: "", designation: "", role: auditorOnly ? "auditor" : "", page: 1, pageSize });
  }

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setFormOpen(true);
  }

  function openEdit(employee: Employee) {
    setEditing(employee);
    setForm(rowFromEmployee(employee));
    setFormOpen(true);
  }

  function closeEmployeeForm(): void {
    setFormOpen(false);
    onFormExit?.("cancel");
  }

  function openProfile(id: number, tab: ProfileTabKey = "overview") {
    setProfileTab(tab);
    setProfileId(id);
  }

  function goToProfileSection(tab: ProfileTabKey, target?: string) {
    setProfileTab(tab);
    const section = PROFILE_TABS.find((item) => item.key === tab);
    const selector = `[data-profile-section="${target ?? section?.target ?? tab}"]`;
    profileModalRef.current?.querySelector<HTMLElement>(selector)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }

  async function saveEmployee(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!form.firstName.trim() || !form.lastName.trim() || !form.employeeCode.trim() || !/^\S+@\S+\.\S+$/.test(form.workEmail)) {
      setMessage("First name, last name, auditor ID and a valid email are required.");
      return;
    }
    if (form.phone && form.phone.replace(/\D/g, "").length < 7) {
      setMessage("Enter a valid phone number or leave it blank.");
      return;
    }
    if (!editing && form.initialPassword && form.initialPassword !== form.confirmPassword) {
      setMessage("Passwords do not match.");
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const payload: Record<string, unknown> = {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        employeeCode: form.employeeCode.trim(),
        workEmail: form.workEmail.trim(),
        phone: form.phone || undefined,
        address: form.address || undefined,
        designation: form.designation || undefined,
        department: form.department || undefined,
        joiningDate: form.joiningDate || undefined,
        auditorEligible: form.auditorEligible
      };
      if (editing) {
        payload.employmentStatus = form.employmentStatus;
        if (form.roleKey) payload.roleKey = form.roleKey;
        await updateEmployeeRecord(editing.id, payload);
        setMessage("Auditor updated.");
      } else {
        payload.employmentStatus = form.employmentStatus;
        payload.roleKey = form.roleKey || "auditor";
        payload.initialPassword = form.initialPassword || undefined;
        await createEmployee(payload);
        setMessage("Auditor created.");
      }
      setFormOpen(false);
      onFormExit?.("saved");
      setReloadKey((key) => key + 1);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to save auditor.");
    } finally {
      setSaving(false);
    }
  }

  async function confirmStatusChange() {
    if (!confirmAction || busyEmployeeId) return;
    setBusyEmployeeId(confirmAction.employee.id);
    setMessage(null);
    try {
      await updateEmployeeStatus(confirmAction.employee.id, confirmAction.status);
      setMessage(`Employee ${confirmAction.status === "active" ? "activated" : "deactivated"}.`);
      setConfirmAction(null);
      setProfileId(null);
      setReloadKey((key) => key + 1);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to update auditor status.");
    } finally {
      setBusyEmployeeId(null);
    }
  }

  async function provision(employee: Employee) {
    setBusyEmployeeId(employee.id);
    try {
      const roleKey = employee.roleKeys[0] ?? (employee.auditorEligible ? "auditor" : "hr");
      const result = await provisionAccount(employee.id, roleKey);
      setMessage(`Login account provisioned.${result.activationToken ? ` Dev token: ${result.activationToken}` : ""}`);
      setReloadKey((key) => key + 1);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to provision account.");
    } finally {
      setBusyEmployeeId(null);
    }
  }

  async function generateCredentials(employee: Employee) {
    if (credBusy) return;
    setCredBusy(true);
    try {
      const csrfToken = await fetchCsrfToken();
      const result = await generateAuditorCredentials(employee.id, csrfToken);
      setCredModal({ username: result.username, temporaryPassword: result.temporaryPassword, name: employee.fullName });
      setReloadKey((key) => key + 1);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to generate credentials.");
    } finally {
      setCredBusy(false);
    }
  }

  async function resetAuditorCreds(employee: Employee) {
    if (credBusy) return;
    setCredBusy(true);
    try {
      const csrfToken = await fetchCsrfToken();
      const result = await resetAuditorPassword(employee.id, csrfToken);
      setCredModal({ username: result.username, temporaryPassword: result.temporaryPassword, name: employee.fullName });
      setReloadKey((key) => key + 1);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to reset password.");
    } finally {
      setCredBusy(false);
    }
  }

  async function deleteAuditor(employee: Employee) {
    if (deleteBusy) return;
    setDeleteBusy(true);
    try {
      const csrfToken = await fetchCsrfToken();
      const response = await fetch(`${API_BASE}/api/employees/${employee.id}`, { method: "DELETE", credentials: "include", headers: { "X-CSRF-Token": csrfToken } });
      if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error((body as { error?: { message?: string } }).error?.message ?? "Failed to delete."); }
      setDeleteTarget(null);
      setMessage("Auditor deleted.");
      setReloadKey((key) => key + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete auditor.";
      if (msg.includes("historical records")) setMessage("Unable to permanently delete this auditor because historical records are associated with this account. You can deactivate the auditor instead.");
      else setMessage(msg);
    } finally {
      setDeleteBusy(false);
    }
  }

  async function addAssignment() {
    if (profileId === null || !assignmentSiteId) return;
    setAssignmentBusy(true);
    try {
      await createEmployeeAssignment(profileId, { siteId: Number(assignmentSiteId) });
      setAssignmentSiteId("");
      setSiteSearch("");
      setProfileReloadKey((key) => key + 1);
      onNotification("Site assignment added.");
    } catch (err) {
      onNotification(err instanceof Error ? err.message : "Failed to add assignment.");
    } finally {
      setAssignmentBusy(false);
    }
  }

  async function changeAssignment(assignmentId: number, status: "active" | "inactive") {
    setAssignmentBusy(true);
    try {
      await updateEmployeeAssignment(assignmentId, { status });
      setProfileReloadKey((key) => key + 1);
      onNotification(`Assignment ${status}.`);
    } catch (err) {
      onNotification(err instanceof Error ? err.message : "Failed to update assignment.");
    } finally {
      setAssignmentBusy(false);
    }
  }

  async function applyAssignmentChange() {
    if (!confirmAssignment) return;
    const target = confirmAssignment;
    setConfirmAssignment(null);
    await changeAssignment(target.assignmentId, target.status);
  }

  return (
    <div className="wm-page adash">
      <section className="wm-header adash-hero">
        <div className="adash-hero-copy">
          <p className="adash-eyebrow">Auditor administration</p>
          <h1>Auditor Management</h1>
          <p className="adash-sub">Manage your workforce, employee information and assignments from one place.</p>
          <div className="adash-meta em-header-meta">
            <span><Users size={14} /> {total.toLocaleString("en-IN")} directory records</span>
            <span><ShieldAlert size={14} /> {(overview?.kpis.auditors ?? 0).toLocaleString("en-IN")} with auditor role</span>
          </div>
        </div>
        {canManage ? <div className="adash-hero-actions"><div className="adash-action-row"><button type="button" className="adash-btn adash-btn-primary" onClick={openCreate}><UserPlus size={15} /> Add Auditor</button></div></div> : null}
      </section>

      <section className="wm-kpi-grid adash-kpi-grid em-kpi-grid" aria-label="Workforce statistics">
        {kpis.map((kpi) => (
          <button
            key={kpi.key}
            type="button"
            className="adash-kpi em-kpi"
            title={kpi.label}
            aria-label={`${kpi.title}: ${kpi.value.toLocaleString("en-IN")}. ${kpi.label}`}
            style={{ "--adash-accent": kpi.accent, "--adash-accent-soft": kpi.soft } as CSSProperties}
            onClick={() => applyKpiFilter(kpi.key)}
          >
            <span className="adash-kpi-top">
              <span className="adash-kpi-icon">{kpi.icon}</span>
              <ArrowRight size={16} className="adash-kpi-arrow" />
            </span>
            <span className="adash-kpi-main">
              <span className="adash-kpi-value">{kpi.value.toLocaleString("en-IN")}</span>
              <span className="adash-kpi-label">{kpi.title}</span>
            </span>
            <span className="adash-kpi-desc">{kpi.label}</span>
            <span className="adash-kpi-link">{kpi.action} <ArrowRight size={12} /></span>
          </button>
        ))}
      </section>

      <section className="adash-panel em-filter-panel" aria-label="Auditor filters">
        <div className="adash-panel-head">
          <div><h2>Directory Filters</h2><p>Refine the live register by status and employment details.</p></div>
          <span className="adash-count">{overview ? `${overview.total.toLocaleString("en-IN")} records` : "Live"}</span>
        </div>
        <div className="em-filter-grid">
          <label className="em-filter-field"><span>Employment status</span>
            <select className="em-control" aria-label="Employment status" value={filters.status ?? "all"} onChange={(event) => updateFilter("status", event.target.value as WorkforceQuery["status"])}>
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <label className="em-filter-field"><span>Department</span>
            <select className="em-control" aria-label="Department" value={filters.department ?? ""} onChange={(event) => updateFilter("department", event.target.value)}>
              <option value="">All departments</option>
              {(overview?.filters.departments ?? []).map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="em-filter-field"><span>Designation</span>
            <select className="em-control" aria-label="Designation" value={filters.designation ?? ""} onChange={(event) => updateFilter("designation", event.target.value)}>
              <option value="">All designations</option>
              {(overview?.filters.designations ?? []).map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          {!auditorOnly ? (
          <label className="em-filter-field"><span>Role</span>
            <select className="em-control" aria-label="Role" value={filters.role ?? ""} onChange={(event) => updateFilter("role", event.target.value)}>
              <option value="">All roles</option>
              {(overview?.filters.roles ?? []).map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          ) : null}
          <div className="em-filter-actions">
            <button type="button" className="adash-btn" onClick={resetFilters}><RotateCcw size={15} /> Reset</button>
            <button type="button" className="adash-btn" onClick={() => downloadEmployeesCsv(filters).catch((err: unknown) => onNotification(err instanceof Error ? err.message : "Export failed."))}><Download size={15} /> Export CSV</button>
          </div>
        </div>
      </section>

      {error ? <div className="adash-alert" role="alert"><AlertCircle size={16} /><span>{error}</span></div> : null}
      {message ? <div className="adash-notice" role="status"><CheckCircle2 size={16} /><span>{message}</span></div> : null}

      {credModal ? (
        <div className="adash-modal-backdrop" role="presentation" onClick={() => setCredModal(null)}>
          <section className="adash-modal" role="dialog" aria-modal="true" aria-label="Generated credentials" onClick={(e) => e.stopPropagation()}>
            <h2>Generated Credentials</h2>
            <p>Auditor: {credModal.name}</p>
            <p><strong>Username:</strong> {credModal.username}</p>
            <p><strong>Temporary Password:</strong> {credModal.temporaryPassword}</p>
            <p style={{ color: "#b91c1c" }}>Save these credentials securely. The temporary password will only be displayed once. The auditor must change it during their first login.</p>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" onClick={() => navigator.clipboard?.writeText(credModal.username)}>Copy Username</button>
              <button type="button" onClick={() => navigator.clipboard?.writeText(credModal.temporaryPassword)}>Copy Password</button>
              <button type="button" onClick={() => navigator.clipboard?.writeText(`Username: ${credModal.username}
Password: ${credModal.temporaryPassword}`)}>Copy All</button>
              <button type="button" onClick={() => setCredModal(null)}>Done</button>
            </div>
          </section>
        </div>
      ) : null}

      {deleteTarget ? (
        <div className="adash-modal-backdrop" role="presentation" onClick={() => { if (!deleteBusy) setDeleteTarget(null); }} onKeyDown={(e) => { if (e.key === "Escape" && !deleteBusy) setDeleteTarget(null); }} tabIndex={-1}>
          <section className="adash-modal" role="dialog" aria-modal="true" aria-label="Delete Auditor" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
              <span style={{ color: "#b91c1c", fontSize: 24 }}>🗑</span>
              <div>
                <h2 style={{ margin: 0 }}>Delete Auditor?</h2>
                <p style={{ margin: 0, color: "#555" }}>Are you sure you want to permanently delete this auditor account? Please review the details and understand the impact before continuing.</p>
              </div>
            </div>
            <div style={{ background: "#f9f9f9", padding: 12, borderRadius: 8, marginBottom: 12 }}>
              <p style={{ margin: 0 }}><strong>Name:</strong> {deleteTarget.fullName}</p>
              <p style={{ margin: 0 }}><strong>Auditor ID:</strong> {deleteTarget.employeeCode}</p>
              <p style={{ margin: 0 }}><strong>Email:</strong> {deleteTarget.workEmail}</p>
            </div>
            <div style={{ background: "#fff4e5", padding: 12, borderRadius: 8, marginBottom: 12 }}>
              <strong>Important: Before deleting</strong>
              <ul style={{ margin: "8px 0 0", paddingLeft: 20 }}>
                <li>The auditor may lose access to the SAM system.</li>
                <li>Active site assignments and login access may be affected.</li>
                <li>Historical inspections, attendance and reports must remain preserved.</li>
                <li>Permanent deletion will be blocked if protected historical records exist.</li>
              </ul>
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="adash-btn" disabled={deleteBusy} onClick={() => setDeleteTarget(null)}>Cancel</button>
              <button type="button" className="adash-btn adash-btn-danger" disabled={deleteBusy} onClick={() => void deleteAuditor(deleteTarget)}>
                {deleteBusy ? "Deleting..." : "Delete Auditor"}
              </button>
            </div>
            {deleteTarget.userId ? (
              <div style={{ marginTop: 8 }}>
                <button type="button" className="adash-btn adash-btn-secondary" disabled={deleteBusy} onClick={async () => {
                  try {
                    const csrfToken = await fetchCsrfToken();
                    await setAuditorAccountStatus(deleteTarget.id, "disabled", csrfToken);
                    setDeleteTarget(null);
                    setMessage("Auditor deactivated.");
                    setReloadKey((k) => k + 1);
                  } catch (err) {
                    setMessage(err instanceof Error ? err.message : "Failed to deactivate.");
                  }
                }}>Deactivate Auditor instead</button>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {loading && !overview ? <section className="adash-panel em-loading">Loading employees…</section> : null}

      {!loading && overview && overview.items.length === 0 ? (
        <section className="adash-empty em-empty">
          <Users size={30} />
          <h2>No auditors found</h2>
          <p>No employee records match the current filters.</p>
          {canManage ? <button type="button" className="adash-btn adash-btn-primary" onClick={openCreate}><UserPlus size={15} /> Add Auditor</button> : null}
        </section>
      ) : null}

      {overview && overview.items.length ? (
        <section className="adash-panel em-register-panel">
          <div className="adash-panel-head">
            <div><h2>Auditor Directory</h2><p>Live workforce records with role-aware actions.</p></div>
            <span className="adash-count">{overview.total.toLocaleString("en-IN")} auditors</span>
          </div>
          <div className="em-register-toolbar">
            <div className="em-register-summary">
              <span><Filter size={14} /> Showing {overview.items.length} of {overview.total} auditors</span>
              <span><Clock3 size={14} /> Updated {formatDate(overview.generatedAt)}</span>
            </div>
            <label className="em-search"><Search size={15} /><input aria-label="Search auditors" placeholder="Search auditors" value={search} onChange={(event) => onSearchChange(event.target.value)} /></label>
          </div>
          {!compact ? (
            <div className="adash-table-wrap em-table-wrap">
              <table className="adash-table em-table">
                <thead>
                  <tr>
                    <th scope="col">Employee</th><th scope="col">Auditor ID</th><th scope="col">Designation</th><th scope="col">Department</th>
                    <th scope="col">Contact</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.items.map((employee) => (
                    <tr key={employee.id}>
                      <td>
                        <div className="em-person">
                          <span className="em-avatar">{initials(employee.fullName)}</span>
                          <span><strong>{employee.fullName}</strong><small><a href={`mailto:${employee.workEmail}`}>{employee.workEmail}</a></small></span>
                        </div>
                      </td>
                      <td>{employee.employeeCode}</td>
                      <td>{display(employee.designation ?? employee.jobTitle)}</td>
                      <td>{display(employee.department)}</td>
                      <td>{display(employee.phone)}</td>
                      <td>{display(employee.roleKeys.join(", ") || (employee.auditorEligible ? "auditor" : null))}</td>
                      <td><EmployeeStatusBadge value={employee.effectiveStatus} /></td>
                      <td><EmployeeActions
                        employee={employee}
                        canManage={canManage}
                        canProvision={canProvision}
                        busy={busyEmployeeId === employee.id}
                        onView={() => openProfile(employee.id)}
                        onAssignments={() => openProfile(employee.id, "assignments")}
                        onEdit={() => openEdit(employee)}
                        onStatus={(status) => setConfirmAction({ employee, status })}
                        onProvision={() => provision(employee)}
                        onGenerateCredentials={() => generateCredentials(employee)}
                        onResetCredentials={() => resetAuditorCreds(employee)}
                        onDelete={() => setDeleteTarget(employee)}
                      /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {compact ? (
            <div className="em-record-list">
              {overview.items.map((employee) => (
                <article className="em-record-card" key={employee.id}>
                  <div className="em-record-card-head">
                    <div className="em-person">
                      <span className="em-avatar">{initials(employee.fullName)}</span>
                      <span><strong>{employee.fullName}</strong><small><a href={`mailto:${employee.workEmail}`}>{employee.workEmail}</a></small></span>
                    </div>
                    <EmployeeStatusBadge value={employee.effectiveStatus} />
                  </div>
                  <dl className="em-record-fields">
                    <div><dt>Auditor ID</dt><dd>{employee.employeeCode}</dd></div>
                    <div><dt>Designation</dt><dd>{display(employee.designation ?? employee.jobTitle)}</dd></div>
                    <div><dt>Department</dt><dd>{display(employee.department)}</dd></div>
                    <div><dt>Contact</dt><dd>{display(employee.phone)}</dd></div>
                    <div><dt>Role</dt><dd>{display(employee.roleKeys.join(", ") || (employee.auditorEligible ? "auditor" : null))}</dd></div>
                  </dl>
                  <EmployeeActions
                    employee={employee}
                    canManage={canManage}
                    canProvision={canProvision}
                    busy={busyEmployeeId === employee.id}
                    onView={() => openProfile(employee.id)}
                    onAssignments={() => openProfile(employee.id, "assignments")}
                    onEdit={() => openEdit(employee)}
                    onStatus={(status) => setConfirmAction({ employee, status })}
                    onProvision={() => provision(employee)}
                    onGenerateCredentials={() => generateCredentials(employee)}
                    onResetCredentials={() => resetAuditorCreds(employee)}
                    onDelete={() => setDeleteTarget(employee)}
                  />
                </article>
              ))}
            </div>
          ) : null}
          <div className="em-pagination">
            <label>
              Rows per page
              <select className="em-control" value={pageSize} onChange={(event) => setFilters((current) => ({ ...current, pageSize: Number(event.target.value), page: 1 }))}>
                <option value={10}>10</option><option value={20}>20</option><option value={50}>50</option><option value={100}>100</option>
              </select>
            </label>
            <span>Page {page} of {totalPages}</span>
            <button type="button" className="adash-btn" disabled={page <= 1} onClick={() => setFilters((current) => ({ ...current, page: page - 1 }))}><ChevronLeft size={15} /> Previous</button>
            <button type="button" className="adash-btn" disabled={page >= totalPages} onClick={() => setFilters((current) => ({ ...current, page: page + 1 }))}>Next <ChevronRight size={15} /></button>
          </div>
        </section>
      ) : null}

      {formOpen && canManage ? (
        <div className="wm-backdrop" role="presentation" onClick={() => { if (!saving) closeEmployeeForm(); }}>
          <section className="wm-modal" role="dialog" aria-modal="true" aria-label={editing ? "Edit Auditor" : "Add Auditor"} onClick={(event) => event.stopPropagation()}>
            <header><div><h2>{editing ? "Edit Auditor" : "Add Auditor"}</h2><p>Keep workforce, employment and account details together.</p></div><button type="button" className="wm-close" aria-label="Close" onClick={closeEmployeeForm}>×</button></header>
            <form onSubmit={saveEmployee}>
              <section className="wm-form-section"><h3>Personal Information</h3><div className="wm-form-grid">
                <label>First Name<input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required /></label>
                <label>Last Name<input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required /></label>
                <label>Email<input type="email" value={form.workEmail} onChange={(e) => setForm({ ...form, workEmail: e.target.value })} required /></label>
                <label>Phone<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
                <label className="wm-wide">Address<input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
              </div></section>
              <section className="wm-form-section"><h3>Employment Information</h3><div className="wm-form-grid">
                <label>Auditor ID<input value={form.employeeCode} onChange={(e) => setForm({ ...form, employeeCode: e.target.value })} required /></label>
                <label>Designation<input value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} /></label>
                <label>Department<input value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} /></label>
                <label>Joining Date<input type="date" value={form.joiningDate} onChange={(e) => setForm({ ...form, joiningDate: e.target.value })} /></label>
                <label>Employment Status<select value={form.employmentStatus} onChange={(e) => setForm({ ...form, employmentStatus: e.target.value as EmployeeForm["employmentStatus"] })}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
              </div></section>
              <section className="wm-form-section"><h3>Account Information</h3><div className="wm-form-grid">
                <label>Login email<input value={form.workEmail} readOnly /></label>
                <label>Role<select value={form.roleKey} onChange={(e) => setForm({ ...form, roleKey: e.target.value })}><option value="">No specific role</option><option value="auditor">Auditor</option><option value="hr">HR</option><option value="site_coordinator">Site Coordinator</option><option value="audit_manager">Audit Manager</option></select></label>
                <label>Account activation status<select value={editing ? (editing.accountStatus ?? "not_provisioned") : (form.initialPassword ? "active" : "not_provisioned")} onChange={(e) => setForm({ ...form, initialPassword: e.target.value === "active" ? form.initialPassword : "" })} disabled={Boolean(editing)}><option value="not_provisioned">Not provisioned</option><option value="active">Active with initial password</option></select></label>
                {!editing ? <>
                  <label>Initial password<input type={showPassword ? "text" : "password"} value={form.initialPassword} onChange={(e) => setForm({ ...form, initialPassword: e.target.value })} /></label>
                  <label>Confirm password<input type={showPassword ? "text" : "password"} value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} /></label>
                  <button type="button" className="wm-link" onClick={() => setShowPassword((value) => !value)}>{showPassword ? "Hide passwords" : "Show passwords"}</button>
                </> : null}
                <label className="wm-check"><input type="checkbox" checked={form.auditorEligible} onChange={(e) => setForm({ ...form, auditorEligible: e.target.checked })} /> Auditor eligible</label>
              </div></section>
              <footer><button type="button" className="adash-btn" onClick={closeEmployeeForm}>Cancel</button><button type="submit" className="adash-btn adash-btn-primary" disabled={saving}>{saving ? "Saving…" : editing ? "Update Employee" : "Add Auditor"}</button></footer>
            </form>
          </section>
        </div>
      ) : null}

      {confirmAction ? (
        <div className="wm-backdrop" role="presentation" onClick={() => setConfirmAction(null)}>
          <section className="wm-modal wm-confirm" role="dialog" aria-modal="true" aria-label="Confirm status change" onClick={(e) => e.stopPropagation()}>
            <h2>{confirmAction.status === "active" ? "Activate auditor?" : "Deactivate auditor?"}</h2>
            <p>{confirmAction.status === "active"
              ? `This will reactivate ${confirmAction.employee.fullName} and, where applicable, restore a disabled login account.`
              : `${confirmAction.employee.fullName} will be marked inactive, linked logins will be disabled, and active sessions revoked. Historical records are preserved.`}</p>
            <footer><button type="button" className="adash-btn" onClick={() => setConfirmAction(null)}>Cancel</button><button type="button" className="adash-btn adash-btn-primary" disabled={busyEmployeeId !== null} onClick={confirmStatusChange}>Confirm</button></footer>
          </section>
        </div>
      ) : null}

      {profileId !== null ? (
        <div className="wm-backdrop ep-backdrop" role="presentation" onClick={() => setProfileId(null)}>
          <section ref={profileModalRef} className="wm-modal ep-modal" role="dialog" aria-modal="true" aria-label="Auditor profile" onClick={(event) => event.stopPropagation()}>
            <header className="ep-header">
              <div className="ep-identity">
                <span className="ep-avatar">{initials(profile?.employee.fullName ?? "Employee")}</span>
                <div className="ep-identity-copy">
                  <span className="ep-eyebrow">Auditor directory / profile</span>
                  <h2>{profile?.employee.fullName ?? "Auditor Profile"}</h2>
                  <p><Mail size={13} /> {profile?.employee.workEmail ?? "Loading profile…"}</p>
                  <div className="ep-badges">
                    {profile ? <>
                      <StatusPill value={profile.employee.effectiveStatus} />
                      <StatusPill value={profile.employee.employmentStatus} />
                      <StatusPill value={profile.accountInformation.accountStatus ?? "not_provisioned"} />
                      {isProfileAuditor ? <span className="ep-pill ep-pill-info">Auditor</span> : null}
                    </> : null}
                  </div>
                </div>
              </div>
              <div className="ep-quick-actions">
                {canManage && profile ? <button type="button" className="ep-action" onClick={() => { setProfileId(null); openEdit(profile.employee); }}><Pencil size={14} /> Edit Auditor</button> : null}
                {canManageAssignments && caps.assignments ? <button type="button" className="ep-action" onClick={() => goToProfileSection("assignments", "assignments-manager")}><ClipboardCheck size={14} /> Manage Assignments</button> : null}
                <button type="button" className="ep-action" onClick={() => goToProfileSection("activity")}><ArrowRight size={14} /> View Activity</button>
                <button type="button" className="wm-close" aria-label="Close profile" onClick={() => setProfileId(null)}><X size={16} /></button>
              </div>
            </header>

            {profileLoading && !profile ? <div className="ep-loading">Loading auditor profile…</div> : null}

            {profile ? <>
              <div className="ep-stat-strip" aria-label="Auditor profile summary">
                {profileStats.map((stat) => (
                  <button key={stat.key} type="button" className="ep-stat" disabled={stat.disabled} onClick={() => goToProfileSection(stat.tab, stat.target)} title={stat.disabled ? "Restricted by your role" : `Go to ${stat.label}`}>
                    <span className="ep-stat-icon">{stat.icon}</span>
                    <strong>{stat.value}</strong>
                    <small>{stat.label}</small>
                  </button>
                ))}
              </div>

              <nav className="ep-tabs" aria-label="Auditor profile sections">
                {PROFILE_TABS.map((tab) => (
                  <button key={tab.key} type="button" className={profileTab === tab.key ? "active" : ""} aria-current={profileTab === tab.key ? "true" : undefined} onClick={() => goToProfileSection(tab.key)}>{tab.icon}{tab.label}</button>
                ))}
              </nav>

              <div className="ep-profile-body">
                <ProfileSection id="overview" title="Auditor overview" icon={<UserRound size={16} />} description="Personal, employment and login details from live auditor records.">
                  <div className="ep-card-grid">
                    <article className="ep-card">
                      <h4>Personal Information</h4>
                      <FieldGrid fields={[
                        { label: "Full name", value: display(profile.personalInformation.fullName) },
                         { label: "Work email", value: display(profile.personalInformation.workEmail), copyValue: display(profile.personalInformation.workEmail), copyLabel: "email" },
                        { label: "Phone", value: display(profile.personalInformation.phone), copyValue: display(profile.personalInformation.phone), copyLabel: "phone" },
                        { label: "Address", value: display(profile.personalInformation.address) },
                        { label: "First name", value: display(profile.personalInformation.firstName) },
                        { label: "Last name", value: display(profile.personalInformation.lastName) }
                      ]} onCopy={onNotification} />
                    </article>
                    <article className="ep-card">
                      <h4>Employment Details</h4>
                      <FieldGrid fields={[
                        { label: "Auditor ID", value: display(profile.employmentDetails.employeeId), copyValue: display(profile.employmentDetails.employeeId), copyLabel: "auditor ID" },
                        { label: "Designation", value: display(profile.employmentDetails.designation ?? profile.employmentDetails.jobTitle) },
                         { label: "Department", value: display(profile.employmentDetails.department) },
                         { label: "Role", value: display(profile.employee.roleKeys.join(", ") || profile.accountInformation.roles || (profile.employee.auditorEligible ? "auditor" : null)) },
                         { label: "Joining date", value: formatProfileDate(profile.employmentDetails.joiningDate, false) },
                        { label: "Employment status", value: <StatusPill value={profile.employmentDetails.employmentStatus} /> },
                        { label: "Effective status", value: <StatusPill value={profile.employmentDetails.effectiveStatus} /> },
                        { label: "Auditor eligible", value: profile.employmentDetails.auditorEligible ? "Yes" : "No" }
                      ]} onCopy={onNotification} />
                    </article>
                    <article className="ep-card">
                      <h4>Account Information</h4>
                      {caps.account ? <FieldGrid fields={[
                        { label: "Login email", value: display(profile.accountInformation.loginEmail), copyValue: display(profile.accountInformation.loginEmail), copyLabel: "login email" },
                        { label: "User ID", value: display(profile.accountInformation.userId) },
                        { label: "Account status", value: <StatusPill value={profile.accountInformation.accountStatus ?? "not_provisioned"} /> },
                        { label: "Roles", value: display(profile.accountInformation.roles) },
                        { label: "Last login", value: formatProfileDate(profile.accountInformation.lastLoginAt) },
                        { label: "Active sessions", value: display(profile.accountInformation.activeSessions ?? 0) },
                        { label: "Failed logins", value: display(profile.accountInformation.failedLoginCount ?? 0) },
                        { label: "Locked until", value: formatProfileDate(profile.accountInformation.lockedUntil) }
                      ]} onCopy={onNotification} /> : <EmptyNote>Account details are restricted for your role.</EmptyNote>}
                    </article>
                  </div>
                </ProfileSection>

                <ProfileSection id="assignments" title="Client and site assignments" icon={<MapPin size={16} />} description="Active clients and the full site assignment history.">
                  <div className="ep-card-grid ep-card-grid-2">
                    <article className="ep-card" data-profile-section="client-assignments">
                      <h4>Client Assignments</h4>
                      {caps.assignments ? (profile.clientAssignments.length ? <div className="ep-records">{profile.clientAssignments.map((row, index) => (
                        <RecordCard
                          key={`${row.clientId ?? index}`}
                          title={rowText(row, "clientName")}
                          subtitle={rowText(row, "clientCode")}
                          badges={[<StatusPill key="client" value={Number(row.isActive) === 0 ? "inactive" : "active"} />]}
                          fields={[{ label: "Client ID", value: display(row.clientId) }]}
                          onCopy={onNotification}
                        />
                      ))}</div> : <EmptyNote>No active client assignments recorded.</EmptyNote>) : <EmptyNote>Assignments are restricted for your role.</EmptyNote>}
                    </article>
                    <article className="ep-card" data-profile-section="site-assignments">
                      <h4>Site Assignments</h4>
                      {caps.assignments ? (profile.siteAssignments.length ? <div className="ep-records">{profile.siteAssignments.map((row, index) => {
                        const assignmentId = rowNumber(row, "assignmentId");
                        const status = rowText(row, "assignmentStatus") === "active" ? "active" : "inactive";
                        return (
                          <RecordCard
                            key={`${assignmentId || index}`}
                            title={rowText(row, "siteName")}
                            subtitle={`${rowText(row, "siteCode")} · ${rowText(row, "clientName")}`}
                            badges={[<StatusPill key="assignment" value={status} />]}
                            fields={[
                              { label: "Assignment ID", value: display(row.assignmentId) },
                              { label: "Client", value: rowText(row, "clientName") },
                              { label: "Effective from", value: formatProfileDate(row.effectiveFrom, false) },
                              { label: "Effective to", value: formatProfileDate(row.effectiveTo, false) }
                            ]}
                            onCopy={onNotification}
                            action={canManageAssignments && caps.manageAssignments && assignmentId ? <>
                              <StatusPill value={status} />
                              {status === "active" ? (
                                <button type="button" className="ep-link danger" disabled={assignmentBusy} onClick={() => setConfirmAssignment({ assignmentId, siteName: rowText(row, "siteName"), status: "inactive" })}>Remove assignment</button>
                              ) : (
                                <button type="button" className="ep-link" disabled={assignmentBusy} onClick={() => changeAssignment(assignmentId, "active")}>Reactivate assignment</button>
                              )}
                            </> : undefined}
                          />
                        );
                      })}</div> : <EmptyNote>No site assignments recorded.</EmptyNote>) : <EmptyNote>Assignments are restricted for your role.</EmptyNote>}
                      {canManageAssignments && caps.manageAssignments ? (
                        <div className="ep-assignment-manager" data-profile-section="assignments-manager">
                          <h5>Add a site assignment</h5>
                          <label><Search size={14} /><input aria-label="Search sites" placeholder="Search sites or clients" value={siteSearch} onChange={(event) => setSiteSearch(event.target.value)} /></label>
                          <div className="ep-assignment-controls">
                            <select aria-label="Assign site" value={assignmentSiteId} onChange={(event) => setAssignmentSiteId(event.target.value)} disabled={!filteredSiteOptions.length}>
                              <option value="">Select a site</option>
                              {filteredSiteOptions.map((site) => <option key={site.id} value={site.id}>{site.name} ({site.siteCode}) · {site.clientName}</option>)}
                            </select>
                            <button type="button" className="ep-action primary" disabled={!assignmentSiteId || assignmentBusy} onClick={addAssignment}><Plus size={14} /> Add site assignment</button>
                          </div>
                          {!siteOptions.length ? <EmptyNote>Every available site is already assigned.</EmptyNote> : null}
                        </div>
                      ) : null}
                    </article>
                  </div>
                </ProfileSection>

                <ProfileSection id="operations" title="Field operations" icon={<ClipboardCheck size={16} />} description="Scheduled visits, inspection history and attendance evidence.">
                  <div className="ep-card-stack">
                    <article className="ep-card" data-profile-section="scheduled-visits">
                      <h4>Scheduled Visits</h4>
                      {caps.visits ? (profile.scheduledVisits.length ? <div className="ep-records">{profile.scheduledVisits.map((row, index) => (
                        <RecordCard
                          key={`${row.visitId ?? index}`}
                          title={rowText(row, "siteName")}
                          subtitle={rowText(row, "clientName")}
                          badges={[<StatusPill key="visit" value={row.visitStatus} />]}
                          fields={[
                            { label: "Visit ID", value: display(row.visitId) },
                            { label: "Starts", value: formatProfileDate(row.plannedStart) },
                            { label: "Ends", value: formatProfileDate(row.plannedEnd) },
                            { label: "Purpose", value: display(row.purpose) }
                          ]}
                          onCopy={onNotification}
                        />
                      ))}</div> : <EmptyNote>No upcoming visits scheduled.</EmptyNote>) : <EmptyNote>Visits are restricted for your role.</EmptyNote>}
                    </article>
                    <article className="ep-card" data-profile-section="inspection-history">
                      <h4>Inspection History</h4>
                      {caps.inspections ? (profile.inspectionHistory.length ? <div className="ep-records">{profile.inspectionHistory.map((row, index) => (
                        <RecordCard
                          key={`${row.inspectionId ?? index}`}
                          title={`Inspection #${rowText(row, "inspectionId")}`}
                          subtitle={`${rowText(row, "siteName")} · ${rowText(row, "clientName")}`}
                          badges={[
                            <StatusPill key="status" value={row.inspectionStatus} />,
                            row.reviewStatus ? <StatusPill key="review" value={row.reviewStatus} /> : null,
                            row.reportStatus ? <StatusPill key="report" value={row.reportStatus} /> : null
                          ].filter(Boolean) as React.ReactNode[]}
                          fields={[
                            { label: "Inspection date", value: formatProfileDate(row.inspectionDate) },
                            { label: "Submitted", value: formatProfileDate(row.submittedAt) },
                            { label: "Visit ID", value: display(row.visitId) },
                            { label: "Findings", value: display(row.findingsCount ?? 0) },
                            { label: "Open findings", value: display(row.openFindingsCount ?? 0) },
                            { label: "Evidence files", value: display(row.evidenceCount ?? 0) },
                            ...(caps.reports ? [{ label: "Report", value: rowText(row, "reportNumber") }] : [])
                          ]}
                          onCopy={onNotification}
                        />
                      ))}</div> : <EmptyNote>No inspections recorded.</EmptyNote>) : <EmptyNote>Inspections are restricted for your role.</EmptyNote>}
                    </article>
                    <article className="ep-card" data-profile-section="attendance-history">
                      <h4>Attendance History</h4>
                      {caps.attendance ? (profile.attendanceHistory.length ? <div className="ep-records">{profile.attendanceHistory.map((row, index) => {
                        const evidenceMissing = Boolean(row.missingEvidence);
                        return (
                          <RecordCard
                            key={`${row.visitId ?? index}`}
                            title={rowText(row, "siteName")}
                            subtitle={rowText(row, "clientName")}
                            badges={[
                              <StatusPill key="attendance" value={row.attendanceStatus} />,
                              <StatusPill key="visit" value={row.visitStatus} />,
                              evidenceMissing ? <span key="evidence" className="ep-pill ep-pill-warning">Evidence missing</span> : <span key="evidence" className="ep-pill ep-pill-success">Evidence attached</span>
                            ]}
                            fields={[
                              { label: "Planned start", value: formatProfileDate(row.plannedStart) },
                              { label: "Check-in", value: formatProfileDate(row.checkInAt) },
                              { label: "Check-out", value: formatProfileDate(row.checkOutAt) },
                              { label: "Duration", value: formatMinutes(row.durationMinutes) },
                              { label: "Location", value: row.locationVerified ? "Verified" : "Not verified" },
                              { label: "Geofence", value: display(row.geofenceStatus) }
                            ]}
                            onCopy={onNotification}
                          />
                        );
                      })}</div> : <EmptyNote>No attendance records found.</EmptyNote>) : <EmptyNote>Attendance is restricted for your role.</EmptyNote>}
                    </article>
                  </div>
                </ProfileSection>

                <ProfileSection id="additional-information" title="Additional Information" icon={<FileText size={16} />} description="Assignment footprint and record timestamps from live SAM records.">
                  <div className="ep-card-grid">
                    <article className="ep-card">
                      <h4>Assignment Footprint</h4>
                      <FieldGrid fields={[
                        { label: "Assigned clients", value: caps.assignments ? profileKpis.clients.toLocaleString("en-IN") : "—" },
                        { label: "Assigned sites", value: caps.assignments ? profileKpis.sites.toLocaleString("en-IN") : "—" },
                        { label: "Upcoming visits", value: caps.visits ? profileKpis.upcomingVisits.toLocaleString("en-IN") : "—" }
                      ]} onCopy={onNotification} />
                    </article>
                    <article className="ep-card">
                      <h4>Record Timeline</h4>
                      <FieldGrid fields={[
                        { label: "Created date", value: formatProfileDate(profile.employee.createdAt) },
                        { label: "Last updated date", value: formatProfileDate(profile.employee.updatedAt) },
                        { label: "Generated at", value: formatProfileDate(profile.generatedAt) }
                      ]} onCopy={onNotification} />
                    </article>
                  </div>
                </ProfileSection>

                <ProfileSection id="auditor-performance" title="Auditor Performance" icon={<ShieldAlert size={16} />} description="All-time inspection and field activity totals.">
                  {profile.auditor && caps.auditor ? <div className="ep-metric-grid">
                    <article><span>Assigned clients</span><strong>{display(profile.auditor.assignedClients)}</strong></article>
                    <article><span>Assigned sites</span><strong>{display(profile.auditor.assignedSites)}</strong></article>
                    <article><span>Upcoming visits</span><strong>{display(profile.auditor.upcomingVisits)}</strong></article>
                    <article><span>Completed inspections</span><strong>{display(profile.auditor.performance.completedInspections)}</strong></article>
                    <article><span>Pending inspections</span><strong>{display(profile.auditor.performance.pendingInspections)}</strong></article>
                    <article><span>Completion rate</span><strong>{display(profile.auditor.performance.completionRate)}%</strong></article>
                    <article><span>Total findings</span><strong>{display(profile.auditor.performance.totalFindings)}</strong></article>
                    <article><span>Open findings</span><strong>{display(profile.auditor.performance.openFindings ?? 0)}</strong></article>
                  </div> : <EmptyNote>{isProfileAuditor ? "Performance data is restricted for your role." : "Auditor performance is not applicable to this auditor."}</EmptyNote>}
                </ProfileSection>

                <ProfileSection id="recent-activity" title="Recent Activity" icon={<ArrowRight size={16} />} description="Genuine audit events linked to this employee and their records.">
                  {caps.activity ? (profile.recentActivity.length ? <div className="ep-activity">
                    {profile.recentActivity.map((row, index) => (
                      <article key={`${row.eventId ?? index}`}>
                        <span className="ep-activity-dot" />
                        <div>
                          <strong>{rowText(row, "title")}</strong>
                          <small>{display(row.actorEmail)} · {rowText(row, "targetType")} #{rowText(row, "targetId")}</small>
                        </div>
                        <time>{formatProfileDate(row.occurredAt)}</time>
                      </article>
                    ))}
                  </div> : <EmptyNote>No audit activity recorded.</EmptyNote>) : <EmptyNote>Activity is restricted for your role.</EmptyNote>}
                </ProfileSection>
              </div>

              <footer className="ep-footer">
                <CheckCircle2 size={14} /> Profile generated from live SAM records at {formatProfileDate(profile.generatedAt)}. Restricted sections are hidden by role.
              </footer>
            </> : null}
          </section>
        </div>
      ) : null}

      {confirmAssignment ? (
        <div className="wm-backdrop ep-confirm-backdrop" role="presentation" onClick={() => setConfirmAssignment(null)}>
          <section className="wm-modal wm-confirm" role="dialog" aria-modal="true" aria-label="Confirm assignment change" onClick={(event) => event.stopPropagation()}>
            <h2>Remove site assignment?</h2>
            <p>{confirmAssignment.siteName} will be deactivated for this employee. Historical visits, inspections and attendance remain intact.</p>
            <footer><button type="button" className="adash-btn" onClick={() => setConfirmAssignment(null)}>Cancel</button><button type="button" className="adash-btn adash-btn-primary" disabled={assignmentBusy} onClick={applyAssignmentChange}>Remove assignment</button></footer>
          </section>
        </div>
      ) : null}
    </div>
  );
}
