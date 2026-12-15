import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SAM_APP_NAME } from "@sam/shared";
import { useAuth } from "./auth/AuthContext.js";
import ForcedPasswordChange from "./components/ForcedPasswordChange.js";
import { Mail, Lock, Eye, EyeOff, ShieldCheck, ClipboardCheck, Building2, TrendingUp, LayoutDashboard, UserRoundCheck, UsersRound, MapPinned, CalendarOff, CalendarDays, ClipboardList, FileCheck, ChartColumnIncreasing, MessageSquare, MessagesSquare, Menu, X, ChevronRight } from "lucide-react";
import { listEmployees, type Employee } from "./services/employees.js";
import { listClients, listSiteDirectory, type Client, type Site } from "./services/registry.js";
import { listVisits, type Visit } from "./services/scheduling.js";
import type { ScheduleStatusFilter } from "./services/schedule-workspace.js";
import { checkIn, checkOut, getCheckinStatus, type CheckinStatus } from "./services/checkin.js";
import { listInspections, startInspection, submitInspection, amendInspection, listEvidenceRegister, uploadInspectionEvidence, downloadInspectionDocx, getInspection, getInspectionItems, createInspectionItem, updateInspectionItem, listAcknowledgements, createAcknowledgement, getInspectionWorkspace, getInspectionWorkspaceDetail, type Inspection, type Acknowledgement, type InspectionWorkspaceFilters, type InspectionWorkspaceResult, type InspectionWorkspaceRow, type InspectionWorkspaceDetail } from "./services/inspections.js";
import { createReport, type Report } from "./services/reports.js";
import { getPortalProfile, getPortalSites, getPortalReports, getPortalVisits, type PortalProfile, type PortalSite, type PortalReport, type PortalVisit } from "./services/portal.js";
import { fetchCsrfToken, ApiError } from "./services/api.js";
import Dashboard, { dashboardQuery, type DashboardFilters, type QuickActionKey, type RecoveryAction } from "./components/Dashboard.js";
import EmployeesModule from "./components/EmployeesModule.js";
import ClientsModule from "./components/ClientsModule.js";
import LeaveModule from "./components/LeaveModule.js";
import { getDashboardOverview, type DashboardOverview as DashboardOverviewData } from "./services/dashboard.js";
import AuditorModule, { type AuditorSection } from "./components/AuditorModule.js";
import AuditorOperations from "./components/AuditorOperations.js";
import SubmittedInspections from "./components/SubmittedInspections.js";
import ReportsModule from "./components/ReportsModule.js";
import NotificationInbox from "./components/NotificationInbox.js";
import SitesModule from "./components/SitesModule.js";
import SiteProfile from "./components/SiteProfile.js";
import SiteSchedule from "./components/SiteSchedule.js";
import { forgotPassword, resetPassword, activateAccount, generateRecoveryResetLink, revokeRecoveryRequest } from "./services/account.js";
import { getUnreadCount } from "./services/messages.js";
import MessagesCentre from "./components/MessagesCentre.js";



type Page = "dashboard" | "employees" | "clients" | "sites" | "site-profile" | "leave" | "schedule" | "inspections" | "inspection-detail" | "reports" | "portal" | "checkin" | "auditor-dashboard" | "auditor-calendar" | "auditor-clients" | "auditor-inspections" | "auditor-admin" | "admin-submitted-inspections" | "client-submitted-inspections" | "auditor-submitted-inspections" | "messages";

type CreateFormExit = "cancel" | "saved";

type NavItem = { key: string; label: string; icon: string; show: boolean; badge?: number; children?: NavItem[] };

const auditorPageBySection: Record<AuditorSection, Page> = {
  dashboard: "auditor-dashboard",
  calendar: "auditor-calendar",
  clients: "auditor-clients",
  inspections: "auditor-inspections",
  admin: "auditor-admin"
};

const auditorSectionByPage: Partial<Record<Page, AuditorSection>> = {
  "auditor-dashboard": "dashboard",
  "auditor-calendar": "calendar",
  "auditor-clients": "clients",
  "auditor-inspections": "inspections",
  "auditor-admin": "admin"
};

function inspectionDetailIdFromPath(): number | null {
  const match = window.location.pathname.match(/^\/auditor\/inspections\/(\d+)\/?$/);
  return match ? Number(match[1]) : null;
}

function submittedInspectionDetailFromPath(): { viewer: "admin" | "client" | "auditor"; id: number | null } | null {
  const match = window.location.pathname.match(/^\/(admin|client|auditor)\/submitted-inspections(?:\/(\d+))?\/?$/);
  if (!match) return null;
  return { viewer: match[1] as "admin" | "client" | "auditor", id: match[2] ? Number(match[2]) : null };
}

function submittedInspectionPage(viewer: "admin" | "client" | "auditor"): Page {
  return viewer === "admin" ? "admin-submitted-inspections" : viewer === "client" ? "client-submitted-inspections" : "auditor-submitted-inspections";
}

function siteIdFromPath(): number | null {
  const match = window.location.pathname.match(/^\/sites\/(\d+)\/?$/);
  return match ? Number(match[1]) : null;
}

function clientIdFromPath(): number | null {
  const match = window.location.pathname.match(/^\/clients\/(\d+)\/?$/);
  return match ? Number(match[1]) : null;
}

function messageIdFromPath(): number | null {
  const match = window.location.pathname.match(/^\/messages\/(\d+)\/?$/);
  return match ? Number(match[1]) : null;
}

function initialPageFromPath(): Page {
  const submitted = submittedInspectionDetailFromPath();
  if (submitted) return submittedInspectionPage(submitted.viewer);
  if (inspectionDetailIdFromPath() !== null) return "auditor-inspections";
  if (siteIdFromPath() !== null) return "site-profile";
  if (clientIdFromPath() !== null) return "clients";
  return messageIdFromPath() !== null ? "messages" : "dashboard";
}

function localDateString(date: Date): string {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function defaultDashboardPeriod(): DashboardFilters {
  const to = new Date();
  const from = new Date(to.getFullYear() - 1, to.getMonth(), to.getDate());
  return { from: localDateString(from), to: localDateString(to) };
}

function inspectionDateLabel(value: string | null | undefined, includeTime = false): string {
  if (!value) return "Ã¢·¬·";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && !/(Z|[+-]\d{2}:\d{2})$/.test(value)) {
    return includeTime ? `${value.slice(0, 10)} ${value.slice(11, 16)} IST` : value.slice(0, 10);
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  if (!includeTime) return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(parsed);
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).format(parsed);
}

type InspectionRegisterRow = { itemId?: number; description: string; status: string; remarks: string; existingPhotos: string[]; pendingFiles: { file: File; method: "camera" | "gallery"; browserLat?: number | null; browserLon?: number | null; browserAcc?: number | null; browserTs?: string | null }[]; captureMethod: "camera" | "gallery" };

const inspectionDetailTabs = [
  { key: "overview", label: "Overview" },
  { key: "checklist", label: "Inspection Checklist" },
  { key: "findings", label: "Findings" },
  { key: "evidence", label: "Photographs and Evidence" },
  { key: "actions", label: "Corrective Actions" },
  { key: "report", label: "Inspection Report" },
  { key: "activity", label: "Activity History" }
] as const;

type InspectionTab = typeof inspectionDetailTabs[number]["key"];

export default function App() {
  const { user, loading, error, login, logout, hasPermission } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const params = new URLSearchParams(window.location.search);
  const [authView, setAuthView] = useState<"login" | "activate" | "reset" | "forgot">(
    params.get("activate") || window.location.pathname === "/activate" ? "activate" :
    params.get("reset") || window.location.pathname === "/reset" || params.get("token") ? "reset" :
    "login"
  );
  const [token, setToken] = useState(params.get("token") ?? "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [accountMessage, setAccountMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loginCooldownUntil, setLoginCooldownUntil] = useState<number | null>(null);
  const [page, setPage] = useState<Page>(initialPageFromPath);
  const [siteProfileId, setSiteProfileId] = useState<number | null>(() => siteIdFromPath());
  const [siteEditId, setSiteEditId] = useState<number | null>(null);
  const [registryMessage, setRegistryMessage] = useState<string | null>(null);
  const [auditorInspectionDetailId, setAuditorInspectionDetailId] = useState<number | null>(inspectionDetailIdFromPath);
  const [notificationRefreshKey, setNotificationRefreshKey] = useState(0);
  const [submittedInspectionDetailId, setSubmittedInspectionDetailId] = useState<number | null>(() => submittedInspectionDetailFromPath()?.id ?? null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  useEffect(() => {
    if (!mobileNavOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileNavOpen(false);
    };
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleEscape);
    };
  }, [mobileNavOpen]);
  useEffect(() => {
    if (!profileMenuOpen) return;
    const close = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && !(target as Element).closest?.(".sam-profile-menu")) setProfileMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProfileMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [profileMenuOpen]);
  const [auditorNavOpen, setAuditorNavOpen] = useState(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem("sam.sidebar.collapsed") === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem("sam.sidebar.collapsed", String(sidebarCollapsed));
    } catch {
      // Ignore storage failures.
    }
  }, [sidebarCollapsed]);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [dashboardOverview, setDashboardOverview] = useState<DashboardOverviewData | null>(null);
  const [dashboardRefreshKey, setDashboardRefreshKey] = useState(0);
  const [dashboardFilters, setDashboardFilters] = useState<DashboardFilters>(defaultDashboardPeriod);
  const [dashboardActivityType, setDashboardActivityType] = useState("all");
  const [dashboardActivityOffset, setDashboardActivityOffset] = useState(0);
  const [reportInitialSearch, setReportInitialSearch] = useState("");
  const [reportInitialStatus, setReportInitialStatus] = useState("");
  const handleModuleNotification = useCallback((message: string) => { window.alert(message); }, []);
  const [recoveryBusyId, setRecoveryBusyId] = useState<number | null>(null);
  const [recoveryMessage, setRecoveryMessage] = useState<string | null>(null);

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [leaveSearch, setLeaveSearch] = useState("");
  const [showCreateEmployee, setShowCreateEmployee] = useState(false);
  const [openSection, setOpenSection] = useState<string | null>(null);
  const [createFormOrigin, setCreateFormOrigin] = useState<Page | null>(null);

  const [clients, setClients] = useState<Client[]>([]);
  const [clientSearch, setClientSearch] = useState("");
  const [sites, setSites] = useState<Site[]>([]);
  const [siteSearch, setSiteSearch] = useState("");
  const [focusClientId, setFocusClientId] = useState<number | null>(() => clientIdFromPath());

  const [visits, setVisits] = useState<Visit[]>([]);
  const [scheduleInitialSiteId, setScheduleInitialSiteId] = useState<number | null>(null);
  const [scheduleInitialSearch, setScheduleInitialSearch] = useState("");
  const [scheduleInitialStatus, setScheduleInitialStatus] = useState<ScheduleStatusFilter>("all");
  const [scheduleCreateRequestKey, setScheduleCreateRequestKey] = useState(0);



  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [activeInspection, setActiveInspection] = useState<Inspection | null>(null);
  const inspectionStartFormRef = useRef<HTMLFormElement | null>(null);
  const [acknowledgements, setAcknowledgements] = useState<Acknowledgement[]>([]);
  const [ackType, setAckType] = useState<"acknowledged" | "objection">("acknowledged");
  const [ackComment, setAckComment] = useState("");
  const [registerSiteId, setRegisterSiteId] = useState("");
  const [registerDate, setRegisterDate] = useState("");
  const [registerBusy, setRegisterBusy] = useState(false);
  const [registerRows, setRegisterRows] = useState<InspectionRegisterRow[]>([]);
  const [registerMessage, setRegisterMessage] = useState<string | null>(null);
  const [registerConfirmInspection, setRegisterConfirmInspection] = useState<Inspection | null>(null);
  const [registerForceNew, setRegisterForceNew] = useState(false);
  const [registerClientId, setRegisterClientId] = useState("");
  const [registerVisitId, setRegisterVisitId] = useState("");
  const [registerAuditorEmployeeId, setRegisterAuditorEmployeeId] = useState("");
  const [inspectionWorkspace, setInspectionWorkspace] = useState<InspectionWorkspaceResult | null>(null);
  const [inspectionWorkspaceLoading, setInspectionWorkspaceLoading] = useState(false);
  const [inspectionWorkspaceError, setInspectionWorkspaceError] = useState<string | null>(null);
  const [inspectionWorkspaceRefreshKey, setInspectionWorkspaceRefreshKey] = useState(0);
  const [inspectionFilters, setInspectionFilters] = useState<InspectionWorkspaceFilters>({ search: "", clientId: undefined, siteId: undefined, employeeId: undefined, status: "", reportStatus: "", from: "", to: "", page: 1, pageSize: 20, sort: "inspectionDate", direction: "desc" });
  const [activeInspectionTab, setActiveInspectionTab] = useState<InspectionTab>("overview");
  const [inspectionDetailWorkspace, setInspectionDetailWorkspace] = useState<InspectionWorkspaceDetail | null>(null);

  const [_reports, setReports] = useState<Report[]>([]);
  const [_reportLoading, setReportLoading] = useState(false);

  const [portalProfile, setPortalProfile] = useState<PortalProfile | null>(null);
  const [portalSites, setPortalSites] = useState<PortalSite[]>([]);
  const [portalReports, setPortalReports] = useState<PortalReport[]>([]);
  const [portalVisits, setPortalVisits] = useState<PortalVisit[]>([]);
  const [portalSiteSearch, setPortalSiteSearch] = useState("");
  const [portalReportSearch, setPortalReportSearch] = useState("");

  const [messageUnreadCount, setMessageUnreadCount] = useState(0);
  const [messageConversationId, setMessageConversationId] = useState<number | null>(() => messageIdFromPath());
  const [portalLoading, setPortalLoading] = useState(false);

  const [checkinVisitId, setCheckinVisitId] = useState<number | null>(null);
  const [checkinFile, setCheckinFile] = useState<File | null>(null);
  const [checkoutFile, setCheckoutFile] = useState<File | null>(null);
  const [checkinMessage, setCheckinMessage] = useState<string | null>(null);
  const [checkinStatuses, setCheckinStatuses] = useState<Record<number, CheckinStatus>>({});

  const isSamAdmin = Boolean(user?.roles?.includes("sam_administrator"));
  const isAuditor = Boolean(user?.roles?.includes("auditor")) && !isSamAdmin;
  const isClient = Boolean(user?.roles?.includes("client")) && !isSamAdmin && !user?.roles?.includes("auditor");
  const canViewInspectionDetail = hasPermission("auditor.module.read");
  const canEditInspection = activeInspection !== null && (activeInspection.status === "draft" || activeInspection.status === "amended");
  const defaultLandingPage: Page = isAuditor ? "auditor-dashboard" : isClient ? "portal" : "dashboard";
  const roleLabel = isSamAdmin ? "Administrator" : isAuditor ? "Auditor" : isClient ? "Client" : "User";
  const userInitials = (user?.email ?? "U").slice(0, 2).toUpperCase();
  useEffect(() => {
    if (!user) return;
    const adminLandingPages = new Set<Page>(["dashboard", "employees", "clients", "sites", "site-profile", "leave", "schedule", "inspections", "inspection-detail", "reports", "admin-submitted-inspections", "auditor-admin", "messages"]);
    const auditorLandingPages = new Set<Page>(["auditor-dashboard", "auditor-calendar", "auditor-clients", "auditor-inspections", "auditor-submitted-inspections", "leave", "reports", "messages"]);
    const clientLandingPages = new Set<Page>(["portal", "client-submitted-inspections", "messages"]);
    const allowedPages = isAuditor ? auditorLandingPages : isClient ? clientLandingPages : adminLandingPages;
    const pathSubmitted = submittedInspectionDetailFromPath();
    const pathInspectionId = inspectionDetailIdFromPath();
    const pathSiteId = siteIdFromPath();
    const hasStaleInspectionPath = pathInspectionId !== null && !hasPermission("auditor.module.read");
    const hasStaleSubmittedPath = pathSubmitted !== null && (
      (pathSubmitted.viewer === "admin" && !hasPermission("auditor.admin.read")) ||
      (pathSubmitted.viewer === "client" && !(isClient && hasPermission("client_portal.read")))
    );
    const hasStaleSitePath = pathSiteId !== null && !(hasPermission("sites.read") || hasPermission("sites.read_own"));
    const pathClientId = clientIdFromPath();
    const hasStaleClientPath = pathClientId !== null && !(hasPermission("clients.read") || hasPermission("clients.read_own"));

    if (hasStaleInspectionPath || hasStaleSubmittedPath || hasStaleSitePath || hasStaleClientPath || !allowedPages.has(page) || page === "checkin" || (page === "dashboard" && (isAuditor || isClient))) {
      setCreateFormOrigin(null);
      if (auditorInspectionDetailId !== null) setAuditorInspectionDetailId(null);
      if (submittedInspectionDetailId !== null) setSubmittedInspectionDetailId(null);
      if (hasStaleSitePath) setSiteProfileId(null);
      if (hasStaleClientPath) setFocusClientId(null);
      const defaultPage: Page = isAuditor ? "auditor-dashboard" : isClient ? "portal" : "dashboard";
      if (page !== defaultPage) setPage(defaultPage);
    }
  }, [user, isAuditor, isClient, page, hasPermission, auditorInspectionDetailId, submittedInspectionDetailId]);

  useEffect(() => {
    if (!user) return;
    if (isAuditor || isClient) {
      setDashboardLoading(false);
      return;
    }
    const tasks: Promise<unknown>[] = [];
    const track = (task: Promise<unknown>) => { tasks.push(task); };

    if (hasPermission("employees.read")) {
      track(listEmployees(employeeSearch).then((items) => { setEmployees(items); }).catch(() => { setEmployees([]); }));
    }
    if (hasPermission("clients.read") || hasPermission("clients.read_own")) {
      track(listClients().then(setClients).catch(() => setClients([])));
    }
    if (hasPermission("sites.read") || hasPermission("sites.read_own")) {
      track(listSiteDirectory({ pageSize: 100 }).then((result) => setSites(result.items)).catch(() => setSites([])));
    }
    if (hasPermission("site_visits.read") || hasPermission("site_visits.read_self")) {
      track(listVisits({ pageSize: 100 }).then(setVisits).catch(() => setVisits([])));
    }
    if (hasPermission("inspections.read") || hasPermission("inspections.read_self")) {
      track(listInspections().then(setInspections).catch(() => setInspections([])));
    }
    if (hasPermission("reports.read") || hasPermission("reports.read_own")) {
      setReportLoading(true);
      track(import("./services/reports.js").then(({ listReports }) => listReports({ pageSize: 100 })).then((r) => { setReports(r.items); setReportLoading(false); }).catch(() => { setReports([]); setReportLoading(false); }));
    }
    if (hasPermission("client_portal.read")) {
      setPortalLoading(true);
      getPortalProfile().then(setPortalProfile).catch(() => setPortalProfile(null));
      getPortalSites().then(setPortalSites).catch(() => setPortalSites([]));
      getPortalReports().then(setPortalReports).catch(() => setPortalReports([])).finally(() => setPortalLoading(false));
      getPortalVisits().then(setPortalVisits).catch(() => setPortalVisits([]));
    }

    Promise.all(tasks).catch(() => {});
  }, [user, hasPermission, employeeSearch, isAuditor, isClient]);

  useEffect(() => {
    if (!user || isAuditor || isClient || page !== "dashboard") return;
    let cancelled = false;
    setDashboardActivityOffset(0);
    setDashboardLoading(true);
    setDashboardError(null);
    getDashboardOverview(dashboardQuery(dashboardFilters, dashboardActivityType, 0))
      .then((overview) => { if (!cancelled) setDashboardOverview(overview); })
      .catch((err: unknown) => { if (!cancelled) setDashboardError(err instanceof Error ? err.message : "Failed to load dashboard data."); })
      .finally(() => { if (!cancelled) setDashboardLoading(false); });
    return () => { cancelled = true; };
  }, [user, isAuditor, isClient, page, hasPermission, dashboardRefreshKey, dashboardFilters, dashboardActivityType]);

  useEffect(() => {
    if (!user || page !== "inspections") return;
    if (!hasPermission("inspections.read") && !hasPermission("inspections.read_self")) return;
    let cancelled = false;
    setInspectionWorkspaceLoading(true);
    setInspectionWorkspaceError(null);
    if (clients.length === 0 && (hasPermission("clients.read") || hasPermission("clients.read_own"))) {
      listClients().then((items) => { if (!cancelled) setClients(items); }).catch(() => {});
    }
    if (sites.length === 0 && (hasPermission("sites.read") || hasPermission("sites.read_own"))) {
      listSiteDirectory({ pageSize: 100 }).then((result) => { if (!cancelled) setSites(result.items); }).catch(() => {});
    }
    if (visits.length === 0 && (hasPermission("site_visits.read") || hasPermission("site_visits.read_self"))) {
      listVisits({ pageSize: 100 }).then((items) => { if (!cancelled) setVisits(items); }).catch(() => {});
    }
    getInspectionWorkspace(inspectionFilters)
      .then((result) => { if (!cancelled) setInspectionWorkspace(result); })
      .catch((err: unknown) => { if (!cancelled) setInspectionWorkspaceError(err instanceof Error ? err.message : "Failed to load inspections."); })
      .finally(() => { if (!cancelled) setInspectionWorkspaceLoading(false); });
    return () => { cancelled = true; };
  }, [user, page, hasPermission, inspectionFilters, inspectionWorkspaceRefreshKey, clients.length, sites.length, visits.length]);

  useEffect(() => {
    if (!user || isAuditor || isClient || page !== "dashboard" || dashboardActivityOffset === 0) return;
    let cancelled = false;
    setDashboardLoading(true);
    getDashboardOverview(dashboardQuery(dashboardFilters, dashboardActivityType, dashboardActivityOffset))
      .then((next) => {
        if (cancelled) return;
        setDashboardOverview((current) => current ? {
          ...current,
          activity: {
            ...current.activity,
            items: [...current.activity.items, ...next.activity.items],
            total: next.activity.total,
            offset: next.activity.offset,
            hasMore: next.activity.hasMore
          }
        } : next);
      })
      .catch((err: unknown) => { if (!cancelled) setDashboardError(err instanceof Error ? err.message : "Failed to load more activity."); })
      .finally(() => { if (!cancelled) setDashboardLoading(false); });
    return () => { cancelled = true; };
  }, [user, isAuditor, isClient, page, dashboardFilters, dashboardActivityType, dashboardActivityOffset]);

  useEffect(() => {
    if (!user) return;
    getUnreadCount().then(setMessageUnreadCount).catch(() => setMessageUnreadCount(0));
    const timer = window.setInterval(() => {
      getUnreadCount().then(setMessageUnreadCount).catch(() => undefined);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [user]);

  useEffect(() => {
    if (page !== "checkin" || visits.length === 0) return;
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(visits.map(async (visit) => {
        try {
          const status = await getCheckinStatus(visit.id);
          return [visit.id, status] as const;
        } catch {
          return [visit.id, null] as const;
        }
      }));
      if (cancelled) return;
      const next: Record<number, CheckinStatus> = {};
      for (const [id, status] of entries) {
        if (status) next[id] = status;
      }
      setCheckinStatuses(next);
    })();
    return () => { cancelled = true; };
  }, [page, visits]);

  useEffect(() => {
    if (!user) return;
    const syncInspectionRoute = () => {
      setCreateFormOrigin(null);
      const defaultPage: Page = isAuditor ? "auditor-dashboard" : isClient ? "portal" : "dashboard";
      const sitePathId = siteIdFromPath();
      if (sitePathId !== null) {
        if (hasPermission("sites.read") || hasPermission("sites.read_own")) {
          setSiteProfileId(sitePathId);
          setPage("site-profile");
        } else {
          setSiteProfileId(null);
          setPage(defaultPage);
          window.history.replaceState({}, "", "/");
        }
        return;
      }
      const clientPathId = clientIdFromPath();
      if (clientPathId !== null) {
        if (hasPermission("clients.read") || hasPermission("clients.read_own")) {
          setPage("clients");
          setFocusClientId(clientPathId);
          setSiteProfileId(null);
        } else {
          setFocusClientId(null);
          setPage(defaultPage);
          window.history.replaceState({}, "", "/");
        }
        return;
      }
      if (window.location.pathname === "/clients" && focusClientId !== null) setFocusClientId(null);
      const submitted = submittedInspectionDetailFromPath();
      if (submitted) {
        const allowed = (submitted.viewer === "admin" && hasPermission("auditor.admin.read"))
          || (submitted.viewer === "client" && isClient && hasPermission("client_portal.read"))
          || (submitted.viewer === "auditor" && hasPermission("inspections.read_self"));
        if (!allowed) {
          setAuditorInspectionDetailId(null);
          setSubmittedInspectionDetailId(null);
          setPage(defaultPage);
          if (window.location.pathname !== "/") window.history.replaceState({}, "", "/");
          return;
        }
        setPage(submittedInspectionPage(submitted.viewer));
        setSubmittedInspectionDetailId(submitted.id);
        setAuditorInspectionDetailId(null);
        return;
      }
      const inspectionId = inspectionDetailIdFromPath();
      if (inspectionId === null) {
        setAuditorInspectionDetailId(null);
        setSubmittedInspectionDetailId(null);
        return;
      }
      if (!hasPermission("auditor.module.read")) {
        setAuditorInspectionDetailId(null);
        setSubmittedInspectionDetailId(null);
        setPage(defaultPage);
        if (window.location.pathname !== "/") window.history.replaceState({}, "", "/");
        return;
      }
      setPage("auditor-inspections");
      setAuditorInspectionDetailId(inspectionId);
      setSubmittedInspectionDetailId(null);
    };
    window.addEventListener("popstate", syncInspectionRoute);
    return () => window.removeEventListener("popstate", syncInspectionRoute);
  }, [user, hasPermission, isAuditor, isClient, focusClientId]);

  const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";
  const eligibleAuditors = employees.filter((employee) => employee.auditorEligible && employee.effectiveStatus === "active");
  const canSelectAuditor = hasPermission("inspections.read") && (isSamAdmin || isSamAdmin);
  const startSites = registerClientId ? sites.filter((site) => String(site.clientId) === registerClientId) : sites;
  const startVisits = visits.filter((visit) => {
    const visitDate = visit.plannedStart ? inspectionDateLabel(visit.plannedStart) : "";
    return (!registerSiteId || String(visit.siteId) === registerSiteId) &&
      (!registerAuditorEmployeeId || String(visit.employeeId) === registerAuditorEmployeeId) &&
      (!registerDate || !visitDate || visitDate === registerDate.slice(0, 10)) &&
      visit.status !== "cancelled" && visit.status !== "no_show";
  });

  function downloadInspectionCsv() {
    const columns: Array<[string, (row: InspectionWorkspaceResult["items"][number]) => string | number]> = [
      ["Inspection ID", (row) => row.id],
      ["Client", (row) => row.clientName],
      ["Site", (row) => `${row.siteName} (${row.siteCode})`],
      ["Auditor", (row) => row.auditorName],
      ["Inspection Date", (row) => inspectionDateLabel(row.inspectionDateIst, true)],
      ["Findings", (row) => row.findingsCount],
      ["Inspection Status", (row) => row.displayStatus],
      ["Report Status", (row) => row.reportStatusLabel],
      ["Last Updated", (row) => inspectionDateLabel(row.updatedAtIst, true)]
    ];
    const escapeCsv = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
    const csv = [columns.map(([label]) => escapeCsv(label)).join(","), ...(inspectionWorkspace?.items ?? []).map((row) => columns.map(([, read]) => escapeCsv(read(row))).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "site-inspections.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function loadInspectionRegister(inspectionOrId: Inspection | number) {
    const inspection = typeof inspectionOrId === "number" ? await getInspection(inspectionOrId) : inspectionOrId;
    const items = await getInspectionItems(inspection.id);
    const register = await listEvidenceRegister(inspection.id);
    const rows: Array<{ itemId?: number; description: string; status: string; remarks: string; existingPhotos: string[]; pendingFiles: { file: File; method: "camera" | "gallery"; browserLat?: number | null; browserLon?: number | null; browserAcc?: number | null; browserTs?: string | null }[]; captureMethod: "camera" | "gallery" }> = items.map((item) => ({
      itemId: item.id,
      description: item.description,
      status: item.result,
      remarks: item.notes ?? "",
      existingPhotos: register.filter((e) => e.inspectionItemId === item.id).map((e) => `${API_BASE}/api/evidence/${e.evidenceFileId}`),
      pendingFiles: [] as { file: File; method: "camera" | "gallery" }[],
      captureMethod: "gallery" as const
    }));
    if (rows.length === 0) rows.push({ description: "", status: "requires_review", remarks: "", existingPhotos: [], pendingFiles: [], captureMethod: "gallery", itemId: undefined as number | undefined });
    setActiveInspection(inspection);
    setRegisterRows(rows);
    setActiveInspectionTab("overview");
    setInspectionDetailWorkspace(await getInspectionWorkspaceDetail(inspection.id).catch(() => null));
    setInspections(await listInspections().catch(() => inspections));
  }

  function refreshInspectionWorkspace() {
    setInspectionWorkspaceRefreshKey((key) => key + 1);
  }

  async function reloadInspectionDetail(id: number) {
    setInspectionDetailWorkspace(await getInspectionWorkspaceDetail(id).catch(() => null));
  }

  async function openInspectionDetailPage(inspectionId: number, tab: InspectionTab = "overview") {
    setRegisterMessage(null);
    try {
      await loadInspectionRegister(inspectionId);
      setActiveInspectionTab(tab);
      setPage("inspection-detail");
      setMobileNavOpen(false);
    } catch (err) {
      setRegisterMessage(err instanceof Error ? err.message : "Failed to open inspection.");
    }
  }

  function backToInspectionRegister() {
    setActiveInspection(null);
    setRegisterRows([]);
    setRegisterMessage(null);
    setInspectionDetailWorkspace(null);
    setActiveInspectionTab("overview");
    setPage("inspections");
    refreshInspectionWorkspace();
  }

  function focusInspectionStartForm() {
    if (page !== "inspections") setPage("inspections");
    window.setTimeout(() => {
      inspectionStartFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      const firstControl = inspectionStartFormRef.current?.querySelector("select, input");
      if (firstControl instanceof HTMLElement) firstControl.focus({ preventScroll: true });
    }, 0);
  }

  function inspectionKpi(label: string, value: number | undefined, hint: string, tone: "primary" | "info" | "warning" | "success" = "primary") {
    return (
      <article className={`sam-inspections-kpi sam-inspections-kpi-${tone}`}>
        <span className="sam-inspections-kpi-value">{value ?? 0}</span>
        <strong className="sam-inspections-kpi-label">{label}</strong>
        <small className="sam-inspections-kpi-hint">{hint}</small>
      </article>
    );
  }

  async function generateRegisterReport(row: InspectionWorkspaceRow) {
    setRegisterBusy(true);
    setRegisterMessage(null);
    try {
      const result = await createReport(row.id);
      setRegisterMessage(`Report ${result.report.reportNumber} generated for inspection #${row.id}.`);
      refreshInspectionWorkspace();
    } catch (err) {
      setRegisterMessage(err instanceof Error ? err.message : "Failed to generate report.");
    } finally {
      setRegisterBusy(false);
    }
  }

  function addRegisterFiles(index: number, files: File[], method: "camera" | "gallery", location?: { latitude: number; longitude: number; accuracy: number; timestamp: number } | null) {
    const updated = registerRows.map((row, rowIndex) => rowIndex === index ? {
      ...row,
      pendingFiles: [...row.pendingFiles, ...files.map((file) => ({
        file,
        method,
        browserLat: location?.latitude ?? null,
        browserLon: location?.longitude ?? null,
        browserAcc: location?.accuracy ?? null,
        browserTs: location ? new Date(location.timestamp).toISOString() : null
      }))]
    } : row);
    setRegisterRows(updated);
  }

  async function addRegisterCameraFiles(index: number, files: File[]) {
    let location: { latitude: number; longitude: number; accuracy: number; timestamp: number } | null = null;
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 10000 });
      });
      location = { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy, timestamp: position.timestamp };
    } catch {
      location = null;
    }
    addRegisterFiles(index, files, "camera", location);
  }

  async function saveDetailInspection() {
    if (!activeInspection) return;
    setRegisterBusy(true);
    try {
      await saveInspectionRegister();
      setRegisterMessage("Draft saved.");
      await reloadInspectionDetail(activeInspection.id);
      refreshInspectionWorkspace();
    } catch (err) { setRegisterMessage(err instanceof Error ? err.message : "Failed to save."); }
    finally { setRegisterBusy(false); }
  }

  async function submitDetailInspection() {
    if (!activeInspection) return;
    setRegisterBusy(true);
    try {
      await saveInspectionRegister();
      await submitInspection(activeInspection.id);
      const updated = await getInspection(activeInspection.id);
      setActiveInspection(updated);
      setRegisterMessage("Inspection submitted.");
      await reloadInspectionDetail(activeInspection.id);
      refreshInspectionWorkspace();
    } catch (err) { setRegisterMessage(err instanceof Error ? err.message : "Failed to submit."); }
    finally { setRegisterBusy(false); }
  }

  async function amendDetailInspection() {
    if (!activeInspection) return;
    setRegisterBusy(true);
    try {
      const updated = await amendInspection(activeInspection.id);
      setActiveInspection(updated);
      setRegisterMessage("Inspection reopened for updates.");
      await reloadInspectionDetail(activeInspection.id);
      refreshInspectionWorkspace();
    } catch (err) { setRegisterMessage(err instanceof Error ? err.message : "Failed to amend inspection."); }
    finally { setRegisterBusy(false); }
  }

  async function generateDetailReport() {
    if (!activeInspection) return;
    setRegisterBusy(true);
    try {
      const result = await createReport(activeInspection.id);
      setRegisterMessage(`Report ${result.report.reportNumber} generated.`);
      await reloadInspectionDetail(activeInspection.id);
      refreshInspectionWorkspace();
    } catch (err) { setRegisterMessage(err instanceof Error ? err.message : "Failed to generate report."); }
    finally { setRegisterBusy(false); }
  }

  async function downloadDetailDocx() {
    if (!activeInspection) return;
    try {
      const file = await downloadInspectionDocx(activeInspection.id);
      const url = URL.createObjectURL(file.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) { setRegisterMessage(err instanceof Error ? err.message : "Failed to download report."); }
  }

  function openDetailReport(search: string) {
    setReportInitialSearch(search);
    navigateToPage("reports");
  }

  async function saveInspectionRegister() {
    if (!activeInspection) return;
    for (const row of registerRows) {
      const desc = row.description.trim() || "Observation";
      let itemId = row.itemId;
      if (itemId) {
        await updateInspectionItem(activeInspection.id, itemId, { description: desc, result: row.status, notes: row.remarks.trim() || null });
      } else {
        const created = await createInspectionItem(activeInspection.id, { description: desc, result: row.status, notes: row.remarks.trim() || undefined });
        itemId = created.id;
        row.itemId = itemId;
      }
      for (const entry of row.pendingFiles) {
        await uploadInspectionEvidence(activeInspection.id, { file: entry.file, description: desc, remark: row.remarks.trim() || undefined, inspectionItemId: itemId ?? null, captureMethod: entry.method, browserLatitude: entry.browserLat ?? null, browserLongitude: entry.browserLon ?? null, browserAccuracy: entry.browserAcc ?? null, browserCaptureTimestamp: entry.browserTs ?? null });
      }
      row.pendingFiles = [];
    }
    const items = await getInspectionItems(activeInspection.id);
    const register = await listEvidenceRegister(activeInspection.id);
    const rows: Array<{ itemId?: number; description: string; status: string; remarks: string; existingPhotos: string[]; pendingFiles: { file: File; method: "camera" | "gallery"; browserLat?: number | null; browserLon?: number | null; browserAcc?: number | null; browserTs?: string | null }[]; captureMethod: "camera" | "gallery" }> = items.map((item) => ({
      itemId: item.id,
      description: item.description,
      status: item.result,
      remarks: item.notes ?? "",
      existingPhotos: register.filter((e) => e.inspectionItemId === item.id).map((e) => `${API_BASE}/api/evidence/${e.evidenceFileId}`),
      pendingFiles: [] as { file: File; method: "camera" | "gallery" }[],
      captureMethod: "gallery" as const
    }));
    if (rows.length === 0) rows.push({ description: "", status: "requires_review", remarks: "", existingPhotos: [], pendingFiles: [], captureMethod: "gallery", itemId: undefined as number | undefined });
    setRegisterRows(rows);
  }

  if (loading) {
    return (
      <div className="sam-auth-page sam-auth-page-centered">
        <section className="sam-auth-card">
          <div className="sam-auth-loading">
            <span className="sam-auth-spinner" aria-hidden="true" />
            <h2>Loading SAM</h2>
            <p className="sam-muted">Restoring your session...</p>
          </div>
        </section>
      </div>
    );
  }

  if (authView === "reset" || authView === "activate") {
    return (
      <div className="sam-shell">
        <header className="sam-header">
          <div className="sam-brand">
            <span className="sam-logo" aria-hidden="true">SAM</span>
            <div><h1>{SAM_APP_NAME}</h1><p className="sam-tagline">Site Audit Management System</p></div>
          </div>
        </header>
        <main className="sam-main">
          {authView === "activate" ? (
            <section className="sam-card">
              <h2>Activate account</h2>
              <form onSubmit={async (e) => {
                e.preventDefault();
                if (newPassword !== confirmPassword) { setAccountMessage("Passwords do not match."); return; }
                setSubmitting(true);
                try {
                  const result = await activateAccount(token, newPassword);
                  setAccountMessage(result.message);
                  setAuthView("login");
                } catch (err) { setAccountMessage(err instanceof Error ? err.message : "Activation failed."); }
                finally { setSubmitting(false); }
              }}>
                <label>Token<input value={token} onChange={(e) => setToken(e.target.value)} required /></label>
                <label>New password<input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required /></label>
                <label>Confirm password<input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required /></label>
                <button type="submit" disabled={submitting}>{submitting ? "ActivatingÃ¢·¬·" : "Activate"}</button>
              </form>
              {accountMessage ? <p className="sam-muted">{accountMessage}</p> : null}
            </section>
          ) : (
            <section className="sam-card">
              <h2>Reset password</h2>
              {newPassword && confirmPassword && newPassword !== confirmPassword ? <p className="sam-muted">Passwords do not match.</p> : null}
              <form onSubmit={async (e) => {
                e.preventDefault();
                if (newPassword !== confirmPassword) { setAccountMessage("Passwords do not match."); return; }
                setSubmitting(true);
                try {
                  const result = await resetPassword(token, newPassword);
                  setAccountMessage(result.message);
                  setAuthView("login");
                } catch (err) {
                  const message = err instanceof Error ? err.message : "Reset failed.";
                  setAccountMessage(message === "INVALID_TOKEN" ? "This reset link is invalid or has expired. Please request a new one." : message);
                }
                finally { setSubmitting(false); }
              }}>
                <label>Token<input value={token} onChange={(e) => setToken(e.target.value)} required /></label>
                <label>New password<input type={showNewPassword ? "text" : "password"} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required /></label>
                <label><input type="checkbox" checked={showNewPassword} onChange={(e) => setShowNewPassword(e.target.checked)} /> Show password</label>
                <label>Confirm password<input type={showConfirmPassword ? "text" : "password"} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required /></label>
                <label><input type="checkbox" checked={showConfirmPassword} onChange={(e) => setShowConfirmPassword(e.target.checked)} /> Show password</label>
                <button type="submit" disabled={submitting || newPassword !== confirmPassword}>{submitting ? "ResettingÃ¢·¬·" : "Set password"}</button>
              </form>
              {accountMessage ? <p className="sam-muted">{accountMessage}</p> : null}
            </section>
          )}
        </main>
      </div>
    );
  }

  if (!user) {
    const isForgot = authView === "forgot";
    const cooldownActive = Boolean(loginCooldownUntil && Date.now() < loginCooldownUntil);
    return (
      <div className="sam-auth-page">
        <div className="sam-auth-shapes" aria-hidden="true">
          <span className="sam-auth-shape sam-auth-shape-1" />
          <span className="sam-auth-shape sam-auth-shape-2" />
          <span className="sam-auth-shape sam-auth-shape-3" />
        </div>
        <section className="sam-auth-left">
          <div className="sam-auth-brand">
            <span className="sam-auth-logo" aria-hidden="true">SAM</span>
            <div>
              <h1 className="sam-auth-brand-name">{SAM_APP_NAME}</h1>
              <p className="sam-auth-brand-tag">Site Audit Management System</p>
            </div>
          </div>
          <div className="sam-auth-hero">
            <h2 className="sam-auth-hero-title">Smarter Site Audits. Better Compliance.</h2>
            <p className="sam-auth-hero-text">Manage site inspections, track findings, monitor corrective actions and maintain complete operational visibility from one centralized platform.</p>
          </div>
          <div className="sam-auth-illustration" aria-hidden="true">
            <div className="sam-auth-ill-card sam-auth-ill-card-main">
              <div className="sam-auth-ill-icon"><ClipboardCheck size={26} /></div>
              <div className="sam-auth-ill-lines">
                <span className="sam-auth-ill-line sam-auth-ill-line-lg" />
                <span className="sam-auth-ill-line" />
                <span className="sam-auth-ill-line sam-auth-ill-line-sm" />
              </div>
            </div>
            <div className="sam-auth-ill-card sam-auth-ill-card-side">
              <div className="sam-auth-ill-icon sam-auth-ill-icon-blue"><Building2 size={20} /></div>
              <div className="sam-auth-ill-meta">
                <span className="sam-auth-ill-meta-value">98%</span>
                <span className="sam-auth-ill-meta-label">Compliance</span>
              </div>
            </div>
            <div className="sam-auth-ill-card sam-auth-ill-card-bottom">
              <div className="sam-auth-ill-icon sam-auth-ill-icon-green"><TrendingUp size={20} /></div>
              <div className="sam-auth-ill-bars">
                <span style={{ height: "40%" }} />
                <span style={{ height: "65%" }} />
                <span style={{ height: "50%" }} />
                <span style={{ height: "80%" }} />
                <span style={{ height: "70%" }} />
              </div>
            </div>
          </div>
          <footer className="sam-auth-left-footer">Built for smarter site management.</footer>
        </section>
        <section className="sam-auth-right">
          <div className="sam-auth-card">
            <header className="sam-auth-card-header">
              <span className="sam-auth-card-logo" aria-hidden="true">SAM</span>
              <h2 className="sam-auth-card-title">Welcome Back</h2>
              <p className="sam-auth-card-subtitle">Sign in to access your audit management workspace.</p>
            </header>
            {isForgot ? (
              <form className="sam-auth-form" onSubmit={async (e) => {
                e.preventDefault();
                setSubmitting(true);
                try {
                  const result = await forgotPassword(email.trim());
                  setAccountMessage(result.message + (result.devToken ? ` (dev token: ${result.devToken})` : ""));
                } catch (err) { setAccountMessage(err instanceof Error ? err.message : "Request failed."); }
                finally { setSubmitting(false); }
              }}>
                <div className="sam-auth-field">
                  <label className="sam-auth-label" htmlFor="forgot-email">Email Address</label>
                  <div className="sam-auth-input-wrap">
                    <Mail size={18} className="sam-auth-input-icon" aria-hidden="true" />
                    <input id="forgot-email" className="sam-auth-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Enter your email address" required autoComplete="email" />
                  </div>
                </div>
                <button className="sam-auth-btn" type="submit" disabled={submitting}>{submitting ? "Submitting..." : "Request reset"}</button>
                {accountMessage ? <p className="sam-auth-message" role="status">{accountMessage}</p> : null}
                <button type="button" className="sam-auth-link-btn" onClick={() => setAuthView("login")}>Back to sign in</button>
              </form>
            ) : (
              <form className="sam-auth-form" onSubmit={async (e) => {
                e.preventDefault();
                if (submitting || cooldownActive) return;
                setSubmitting(true);
                try { await login(email.trim(), password); setLoginCooldownUntil(null); } catch (err) { if (err instanceof ApiError && err.status === 429) { const ms = (err.retryAfterSeconds && err.retryAfterSeconds > 0 ? err.retryAfterSeconds : 60) * 1000; setLoginCooldownUntil(Date.now() + ms); } } finally { setSubmitting(false); }
              }}>
                <div className="sam-auth-field">
                  <label className="sam-auth-label" htmlFor="login-email">Email Address</label>
                  <div className="sam-auth-input-wrap">
                    <Mail size={18} className="sam-auth-input-icon" aria-hidden="true" />
                    <input id="login-email" className="sam-auth-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Enter your email address" required autoComplete="email" />
                  </div>
                </div>
                <div className="sam-auth-field">
                  <label className="sam-auth-label" htmlFor="login-password">Password</label>
                  <div className="sam-auth-input-wrap">
                    <Lock size={18} className="sam-auth-input-icon" aria-hidden="true" />
                    <input id="login-password" className="sam-auth-input sam-auth-input-password" type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter your password" required autoComplete="current-password" />
                    <button type="button" className="sam-auth-toggle" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}>
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>
                <div className="sam-auth-row">
                  <span />
                  <button type="button" className="sam-auth-forgot" onClick={() => setAuthView("forgot")}>Forgot password?</button>
                </div>
                <button className="sam-auth-btn" type="submit" disabled={submitting || cooldownActive}>
                  {submitting ? (
                    <span className="sam-auth-btn-content"><span className="sam-auth-spinner" aria-hidden="true" /> Signing in...</span>
                  ) : cooldownActive ? (
                    "Please wait"
                  ) : (
                    "Sign in"
                  )}
                </button>
                {error ? <p className="sam-auth-error" role="alert">{error}{cooldownActive ? ` Please wait ${Math.max(1, Math.ceil((loginCooldownUntil! - Date.now()) / 1000))} seconds before trying again.` : ""}</p> : null}
              </form>
            )}
            <footer className="sam-auth-card-footer">
              <ShieldCheck size={16} aria-hidden="true" />
              <span>Secure access to your Site Audit Management workspace.</span>
            </footer>
          </div>
        </section>
      </div>
    );
  }

  function navigateToPage(nextPage: Page, options?: { preserveCreateOrigin?: boolean }): void {
    if (!options?.preserveCreateOrigin) setCreateFormOrigin(null);
    setPage(nextPage);
    setSiteProfileId(null);
    setSiteEditId(null);
    setFocusClientId(null);
    setAuditorInspectionDetailId(null);
    setSubmittedInspectionDetailId(null);
    if (nextPage !== "schedule") { setScheduleInitialSiteId(null); setScheduleInitialSearch(""); setScheduleInitialStatus("all"); }
    if (nextPage !== "reports") { setReportInitialSearch(""); setReportInitialStatus(""); }
    if (nextPage !== "inspections") setInspectionFilters((current) => ({ ...current, status: "", reportStatus: "", page: 1 }));
    if (nextPage !== "inspection-detail") {
      setActiveInspection(null);
      setRegisterRows([]);
      setInspectionDetailWorkspace(null);
    }
    if (nextPage !== "messages") setMessageConversationId(null);
    if (window.location.pathname !== "/") window.history.pushState({}, "", "/");
  }

  function handleCreateFormExit(outcome: CreateFormExit): void {
    if (outcome === "saved") {
      setCreateFormOrigin(null);
      return;
    }
    if (createFormOrigin !== null) {
      const destination = createFormOrigin;
      setCreateFormOrigin(null);
      navigateToPage(destination);
    }
  }

  function openScheduleForSite(siteId: number): void {
    setCreateFormOrigin(null);
    setPage("schedule");
    setScheduleInitialSiteId(siteId);
    setScheduleInitialSearch("");
    setScheduleInitialStatus("all");
    setSiteProfileId(null);
    setSiteEditId(null);
    setFocusClientId(null);
    setAuditorInspectionDetailId(null);
    setSubmittedInspectionDetailId(null);
    if (window.location.pathname !== "/") window.history.pushState({}, "", "/");
  }

  async function refreshVisits(): Promise<void> {
    try { setVisits(await listVisits({ pageSize: 100 })); }
    catch { setVisits([]); }
  }

  const clientNameById = (id: number) => sites.find((site) => site.clientId === id)?.clientName
    ?? clients.find((client) => client.id === id)?.name
    ?? "Client record unavailable";

  function openSiteProfile(siteId: number): void {
    setCreateFormOrigin(null);
    setPage("site-profile");
    setSiteProfileId(siteId);
    setSiteEditId(null);
    setAuditorInspectionDetailId(null);
    setSubmittedInspectionDetailId(null);
    window.history.pushState({}, "", `/sites/${siteId}`);
  }

  function openSiteDirectory(editId: number | null = null): void {
    setCreateFormOrigin(null);
    setPage("sites");
    setSiteProfileId(null);
    setSiteEditId(editId);
    if (window.location.pathname !== "/") window.history.pushState({}, "", "/");
  }

  function openClientProfile(clientId: number | null): void {
    setCreateFormOrigin(null);
    setPage("clients");
    setSiteProfileId(null);
    setSiteEditId(null);
    setFocusClientId(clientId);
    window.history.pushState({}, "", clientId === null ? "/" : `/clients/${clientId}`);
  }

  function viewSiteClient(clientId: number): void {
    openClientProfile(clientId);
  }

  function openAuditorInspection(inspectionId: number): void {
    setCreateFormOrigin(null);
    setPage("auditor-inspections");
    setAuditorInspectionDetailId(inspectionId);
    setSubmittedInspectionDetailId(null);
    setMobileNavOpen(false);
    window.history.pushState({}, "", `/auditor/inspections/${inspectionId}`);
  }

  function closeAuditorInspection(): void {
    setCreateFormOrigin(null);
    const fallback: Page = isAuditor ? "auditor-inspections" : "dashboard";
    setAuditorInspectionDetailId(null);
    setPage(fallback);
    window.history.replaceState({}, "", "/");
  }

  function openSubmittedInspection(viewer: "admin" | "client" | "auditor", inspectionId: number): void {
    setCreateFormOrigin(null);
    setPage(submittedInspectionPage(viewer));
    setSubmittedInspectionDetailId(inspectionId);
    setAuditorInspectionDetailId(null);
    setMobileNavOpen(false);
    window.history.pushState({}, "", `/${viewer}/submitted-inspections/${inspectionId}`);
  }

  function closeSubmittedInspection(): void {
    setCreateFormOrigin(null);
    const fallback: Page = isClient ? "portal" : isAuditor ? "auditor-dashboard" : "dashboard";
    setSubmittedInspectionDetailId(null);
    setPage(fallback);
    window.history.replaceState({}, "", "/");
  }

  function openNotificationInspection(inspectionId: number): void {
    if (isClient) {
      openSubmittedInspection("client", inspectionId);
      return;
    }
    if (hasPermission("auditor.admin.read")) {
      openSubmittedInspection("admin", inspectionId);
      return;
    }
    openAuditorInspection(inspectionId);
  }

  function openNotificationRecovery(): void {
    navigateToPage("dashboard");
    window.setTimeout(() => document.getElementById("adash-recovery")?.scrollIntoView({ behavior: "smooth" }), 0);
  }

  function handleDashboardNavigate(key: string, options?: { search?: string; id?: number; status?: string }): void {
    if (key === "admin-submitted-inspections" && options?.id !== undefined) {
      openSubmittedInspection("admin", options.id);
      return;
    }
    if (key === "auditor-inspections" && options?.id !== undefined) {
      openAuditorInspection(options.id);
      return;
    }
    if (key === "messages") {
      setMessageConversationId(options?.id ?? null);
      window.history.pushState({}, "", options?.id !== undefined ? `/messages/${options.id}` : "/messages");
    }
    const status = options?.status ?? "";
    if (key === "reports") {
      setReportInitialSearch(options?.search ?? "");
      setReportInitialStatus(status);
    }
    if (key === "schedule") {
      setScheduleInitialSearch(options?.search ?? "");
      setScheduleInitialStatus((status || "all") as ScheduleStatusFilter);
    }
    if (key === "inspections") {
      setInspectionFilters((current) => ({ ...current, search: options?.search ?? "", status, page: 1 }));
    }
    if (options?.search !== undefined) {
      if (key === "clients") setClientSearch(options.search);
      if (key === "sites") setSiteSearch(options.search);
      if (key === "employees") setEmployeeSearch(options.search);
    }
    if (key !== "dashboard") navigateToPage(key as Page);
  }

  function handleQuickAction(action: QuickActionKey): void {
    if (action === "add-client" && hasPermission("clients.manage")) {
      setCreateFormOrigin(page);
      navigateToPage("clients", { preserveCreateOrigin: true });
      setOpenSection("client");
      return;
    }
    if (action === "add-site" && hasPermission("sites.manage")) {
      setCreateFormOrigin(page);
      navigateToPage("sites", { preserveCreateOrigin: true });
      setOpenSection("site");
      return;
    }
    if (action === "add-employee" && hasPermission("employees.manage")) {
      setCreateFormOrigin(page);
      navigateToPage("employees", { preserveCreateOrigin: true });
      setShowCreateEmployee(true);
      return;
    }
    if (action === "schedule-visit" && hasPermission("site_visits.manage")) {
      setCreateFormOrigin(page);
      setScheduleInitialSiteId(null);
      setScheduleInitialSearch("");
      setScheduleInitialStatus("all");
      navigateToPage("schedule", { preserveCreateOrigin: true });
      setScheduleCreateRequestKey((value) => value + 1);
      return;
    }
    if (action === "review-inspections") { navigateToPage(hasPermission("auditor.admin.read") ? "admin-submitted-inspections" : "inspections"); return; }
    if (action === "review-findings") { navigateToPage("inspections"); return; }
    if (action === "review-reports") { setReportInitialSearch(""); setReportInitialStatus(""); navigateToPage("reports"); }
  }

  async function handleRecoveryAction(id: number, action: RecoveryAction): Promise<void> {
    setRecoveryBusyId(id);
    setRecoveryMessage(null);
    try {
      if (action === "generate") {
        const result = await generateRecoveryResetLink(id);
        if (result.resetUrl) {
          const url = `${window.location.origin}${result.resetUrl}`;
          const opened = window.open(url, "_blank", "noopener,noreferrer");
          setRecoveryMessage(opened ? "Reset link generated and opened in a new tab." : `Reset link generated. Open it manually: ${url}`);
        } else {
          setRecoveryMessage("Reset link generated.");
        }
      } else {
        await revokeRecoveryRequest(id);
        setRecoveryMessage("Recovery request revoked.");
      }
      setDashboardRefreshKey((key) => key + 1);
    } catch (err) {
      setRecoveryMessage(err instanceof Error ? err.message : "Recovery action failed.");
    } finally {
      setRecoveryBusyId(null);
    }
  }

  function loadMoreDashboardActivity(): void {
    if (!dashboardOverview?.activity.hasMore || dashboardLoading) return;
    setDashboardActivityOffset(dashboardOverview.activity.offset + dashboardOverview.activity.limit);
  }

  const navItems: NavItem[] = [
    { key: "dashboard", label: "Dashboard", icon: "dashboard", show: true },
    { key: "employees", label: isSamAdmin ? "Auditors" : "Employees", icon: "employees", show: hasPermission("employees.read") || hasPermission("employees.read_self") },
    { key: "clients", label: "Clients", icon: "clients", show: hasPermission("clients.read") || hasPermission("clients.read_own") },
    { key: "sites", label: "Sites", icon: "sites", show: hasPermission("sites.read") || hasPermission("sites.read_own") },
    { key: "leave", label: isSamAdmin ? "Leave Management" : "Leave", icon: "leave", show: hasPermission("leave.read") || hasPermission("leave.read_self") || hasPermission("leave.create") },
    { key: "schedule", label: isSamAdmin ? "Schedule Management" : "Schedule", icon: "schedule", show: hasPermission("site_visits.read") || hasPermission("site_visits.read_self") || hasPermission("site_assignments.read") || hasPermission("site_assignments.read_self") },
    // Admin sidebar: hide Check-in (Auditor check-in/check-out remains in Auditor module)
    { key: "checkin", label: isSamAdmin ? "Check-in Monitoring" : "Check-in", icon: "checkin", show: hasPermission("site_visits.read_self") && !isSamAdmin },
    {
      key: "auditor-menu",
      label: "Auditor",
      icon: "auditor",
      show: hasPermission("auditor.module.read"),
      children: [
        { key: "auditor-dashboard", label: "Auditor Dashboard", icon: "auditor-dashboard", show: true },
        { key: "auditor-calendar", label: "Auditor Calendar", icon: "auditor-calendar", show: true },
        { key: "auditor-clients", label: "Assigned Clients & Sites", icon: "auditor-clients", show: true },
        { key: "auditor-inspections", label: "My Inspections", icon: "auditor-inspections", show: true },
        { key: "auditor-submitted-inspections", label: "Review Results", icon: "inspections", show: isAuditor },
        { key: "reports", label: "Reports", icon: "reports", show: hasPermission("reports.read") || hasPermission("reports.read_own") },
        { key: "leave", label: "Leave", icon: "leave", show: hasPermission("leave.read") || hasPermission("leave.read_self") || hasPermission("leave.create") },
        { key: "messages", label: "Messages", icon: "messages", show: hasPermission("client_portal.read") || hasPermission("clients.read") }
      ]
    },
    { key: "auditor-admin", label: isSamAdmin ? "Auditor Monitoring" : "Auditor Monitor", icon: "auditor-admin", show: hasPermission("auditor.admin.read") },
    { key: "inspections", label: isSamAdmin ? "Inspection Management" : "Inspections", icon: "inspections", show: hasPermission("inspections.read") || hasPermission("inspections.read_self") },
    { key: "admin-submitted-inspections", label: "Submitted Inspections", icon: "inspections", show: hasPermission("auditor.admin.read") },
    { key: "reports", label: isSamAdmin ? "Reports & Analytics" : "Reports", icon: "reports", show: (hasPermission("reports.read") || hasPermission("reports.read_own")) && !isAuditor },
    { key: "portal", label: "Client portal", icon: "portal", show: hasPermission("client_portal.read") && isClient },
    { key: "client-submitted-inspections", label: "Submitted Inspections", icon: "inspections", show: isClient && hasPermission("client_portal.read") },
    { key: "messages", label: "Messages", icon: "message-circle", show: hasPermission("client_portal.read") || hasPermission("clients.read"), badge: messageUnreadCount }
  ].filter((item) => item.show);

  const auditorHiddenNavKeys = new Set(["dashboard", "employees", "clients", "sites", "schedule", "checkin", "inspections", "leave", "messages"]);
  const hiddenNavKeys = isAuditor
    ? auditorHiddenNavKeys
    : isClient
      ? new Set(["dashboard"])
      : new Set<string>();
  const visibleNavItems = hiddenNavKeys.size
    ? navItems.filter((item) => !hiddenNavKeys.has(item.key))
    : navItems;

  const renderNavItem = (item: NavItem) => {
    const children = (item.children ?? []).filter((child) => child.show);
    const isChildActive = children.some((child) => child.key === page);
    return (
      <div className="sam-nav-group" key={item.key}>
        <button
          className={`${page === item.key || isChildActive ? "active" : ""} ${children.length > 0 ? "sam-nav-parent" : ""}`}
          onClick={() => {
            if (children.length > 0) {
              if (!isChildActive) {
                navigateToPage(children[0]?.key as Page);
                setMobileNavOpen(false);
              }
              setAuditorNavOpen((open) => isChildActive ? !open : true);
              return;
            }
            navigateToPage(item.key as Page);
            setMobileNavOpen(false);
          }}
          title={sidebarCollapsed ? item.label : undefined}
          aria-expanded={children.length > 0 ? auditorNavOpen : undefined}
        >
          <span className="sam-sidebar-icon">{sidebarIcons[item.icon]}</span>
          <span className="sam-sidebar-label">{item.label}</span>
          {item.badge && item.badge > 0 ? <span className="sam-nav-badge">{item.badge > 99 ? "99+" : item.badge}</span> : null}
          {children.length > 0 ? <span className="sam-nav-caret" aria-hidden="true">{auditorNavOpen ? "\u25BE" : "\u25B8"}</span> : null}
        </button>
        {children.length > 0 && auditorNavOpen && !sidebarCollapsed ? (
          <div className="sam-nav-children">
            {children.map((child) => (
              <button
                key={child.key}
                className={page === child.key ? "active" : ""}
                onClick={() => { navigateToPage(child.key as Page); setMobileNavOpen(false); }}
                title={child.label}
              >
                <span className="sam-sidebar-icon">{sidebarIcons[child.icon]}</span>
                <span className="sam-sidebar-label">{child.label}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  };

  const flatNavItems = visibleNavItems.flatMap((item) => item.children ? [item, ...item.children] : [item]);
  const activeAuditorSection = auditorSectionByPage[page]
    ? (auditorSectionByPage[page] === "admin" ? hasPermission("auditor.admin.read") : canViewInspectionDetail)
      ? auditorSectionByPage[page]
      : undefined
    : undefined;

  const currentNavLabel = flatNavItems.find((item) => item.key === page)?.label ?? "Dashboard";
  const siteName = siteProfileId ? sites.find((site) => site.id === siteProfileId)?.name ?? `Site #${siteProfileId}` : null;
  const clientName = focusClientId ? clients.find((client) => client.id === focusClientId)?.name ?? `Client #${focusClientId}` : null;
  const breadcrumbs: Array<{ label: string; target?: Page }> = [{ label: "Home", target: defaultLandingPage }];
  if (page === "site-profile") {
    breadcrumbs.push({ label: "Sites", target: "sites" });
    if (siteName) breadcrumbs.push({ label: siteName });
  } else if (page === "inspection-detail") {
    breadcrumbs.push({ label: "Inspections", target: "inspections" });
    breadcrumbs.push({ label: activeInspection ? `Inspection #${activeInspection.id}` : "Inspection Detail" });
  } else if (page === "auditor-inspections" && auditorInspectionDetailId !== null) {
    breadcrumbs.push({ label: "My Inspections", target: "auditor-inspections" });
    breadcrumbs.push({ label: `Inspection #${auditorInspectionDetailId}` });
  } else if ((page === "admin-submitted-inspections" || page === "client-submitted-inspections" || page === "auditor-submitted-inspections") && submittedInspectionDetailId !== null) {
    breadcrumbs.push({ label: "Submitted Inspections", target: page });
    breadcrumbs.push({ label: `Inspection #${submittedInspectionDetailId}` });
  } else if (page === "messages" && messageConversationId !== null) {
    breadcrumbs.push({ label: "Messages", target: "messages" });
    breadcrumbs.push({ label: `Conversation #${messageConversationId}` });
  } else if (page === "clients" && focusClientId !== null && clientName) {
    breadcrumbs.push({ label: "Clients", target: "clients" });
    breadcrumbs.push({ label: clientName });
  } else if (page !== defaultLandingPage) {
    breadcrumbs.push({ label: currentNavLabel, target: page });
  }

  const sidebarIcons: Record<string, JSX.Element> = {
    dashboard: <LayoutDashboard size={18} />,
    employees: <UserRoundCheck size={18} />,
    clients: <UsersRound size={18} />,
    sites: <MapPinned size={18} />,
    leave: <CalendarOff size={18} />,
    schedule: <CalendarDays size={18} />,
    checkin: <MapPinned size={18} />,
    inspections: <ClipboardList size={18} />,
    reports: <ChartColumnIncreasing size={18} />,
    portal: <Building2 size={18} />,
    auditor: <UserRoundCheck size={18} />,
    "auditor-dashboard": <LayoutDashboard size={18} />,
    "auditor-calendar": <CalendarDays size={18} />,
    "auditor-clients": <Building2 size={18} />,
    "auditor-inspections": <ClipboardCheck size={18} />,
    "auditor-admin": <ClipboardCheck size={18} />,
    messages: <MessagesSquare size={18} />,
    "message-circle": <MessageSquare size={18} />,
    "admin-submitted-inspections": <FileCheck size={18} />
  };

  return (
    <div className={`sam-app ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}> 
      {user?.mustChangePassword ? <ForcedPasswordChange onDone={() => window.location.reload()} /> : null}
      <aside className={`sam-sidebar ${mobileNavOpen ? "open" : ""} ${sidebarCollapsed ? "collapsed" : ""}`}>
        <div className="sam-sidebar-brand">
          <span className="sam-sidebar-brand-mark" aria-hidden="true">SAM</span>
          {!sidebarCollapsed ? (
            <div className="sam-sidebar-brand-copy">
              <strong>Site Audit Management</strong>
              <small>AUDIT MANAGEMENT PLATFORM</small>
            </div>
          ) : null}
          <button
            type="button"
            className="sam-sidebar-toggle"
            onClick={() => setSidebarCollapsed((v) => !v)}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {sidebarCollapsed ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M9 3v18" /><path d="m14 9 3 3-3 3" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M9 3v18" /><path d="m16 9-3 3 3 3" /></svg>
            )}
          </button>
        </div>
        <nav>
          {isSamAdmin ? (
            <>
              <div className="sam-nav-section">
                {!sidebarCollapsed ? <div className="sam-nav-section-title">Dashboard</div> : null}
                {renderNavItem(navItems.find((item) => item.key === "dashboard") as NavItem)}
              </div>
              <div className="sam-nav-section">
                {!sidebarCollapsed ? <div className="sam-nav-section-title">Organisation Management</div> : null}
                {["employees", "clients", "sites", "leave"].map((key) => {
                  const item = navItems.find((entry) => entry.key === key);
                  return item ? renderNavItem(item) : null;
                })}
              </div>
              <div className="sam-nav-section">
                {!sidebarCollapsed ? <div className="sam-nav-section-title">Operations Management</div> : null}
                {["schedule", "checkin", "auditor-admin", "inspections"].map((key) => {
                  const item = navItems.find((entry) => entry.key === key);
                  return item ? renderNavItem(item) : null;
                })}
              </div>
               <div className="sam-nav-section">
                {!sidebarCollapsed ? <div className="sam-nav-section-title">Analytics</div> : null}
                {["admin-submitted-inspections", "reports"].map((key) => {
                  const item = navItems.find((entry) => entry.key === key);
                  return item ? renderNavItem(item) : null;
                })}
              </div>
              <div className="sam-nav-section">
                {!sidebarCollapsed ? <div className="sam-nav-section-title">Communication</div> : null}
                {["messages"].map((key) => {
                  const item = navItems.find((entry) => entry.key === key);
                  return item ? renderNavItem(item) : null;
                })}
              </div>
            </>
          ) : (
            visibleNavItems.map((item) => renderNavItem(item))
          )}
        </nav>
        <button className="sam-signout" onClick={() => void logout()} title={sidebarCollapsed ? "Sign out" : undefined}>
          <span className="sam-sidebar-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></svg>
          </span>
          <span className="sam-sidebar-label">Sign out</span>
        </button>
      </aside>

      {mobileNavOpen ? <div className="sam-sidebar-backdrop open" onClick={() => setMobileNavOpen(false)} /> : null}

      <div className="sam-main-wrap">
        <header className={`sam-topbar ${page === "dashboard" ? "sam-topbar-dashboard" : ""}`}>
          <button className="sam-menu" onClick={() => setMobileNavOpen((v) => !v)} aria-label={mobileNavOpen ? "Close navigation" : "Open navigation"} aria-expanded={mobileNavOpen}>
            {mobileNavOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="sam-topbar-title-block">
            <h1>{flatNavItems.find((n) => n.key === page)?.label ?? "Dashboard"}</h1>
            <p>{user.email}</p>
            <nav className="sam-breadcrumbs" aria-label="Breadcrumb">
              {breadcrumbs.map((crumb, index) => (
                <span className="sam-breadcrumb-item" key={`${crumb.label}-${index}`}>
                  {index > 0 ? <ChevronRight size={14} className="sam-breadcrumb-separator" aria-hidden="true" /> : null}
                  {crumb.target && index < breadcrumbs.length - 1 ? (
                    <button type="button" className="sam-breadcrumb-link" onClick={() => navigateToPage(crumb.target as Page)}>{crumb.label}</button>
                  ) : (
                    <span className="sam-breadcrumb-current" aria-current={index === breadcrumbs.length - 1 ? "page" : undefined}>{crumb.label}</span>
                  )}
                </span>
              ))}
            </nav>
          </div>
          <div className="sam-topbar-actions">
            <NotificationInbox
              refreshKey={notificationRefreshKey}
              onOpenInspection={openNotificationInspection}
              onNavigate={handleDashboardNavigate}
              onOpenRecovery={openNotificationRecovery}
            />
            <div className={`sam-profile-menu ${profileMenuOpen ? "open" : ""}`}>
              <button type="button" className="sam-profile-trigger" onClick={() => setProfileMenuOpen((value) => !value)} aria-expanded={profileMenuOpen} aria-haspopup="menu" aria-label="Open profile menu">
                <span className="sam-profile-avatar">{userInitials}</span>
                <span className="sam-profile-meta">
                  <strong>{user.email}</strong>
                  <small>{roleLabel}</small>
                </span>
                <ChevronRight size={16} className={`sam-profile-caret ${profileMenuOpen ? "open" : ""}`} aria-hidden="true" />
              </button>
              {profileMenuOpen ? (
                <div className="sam-profile-dropdown" role="menu">
                  <div className="sam-profile-dropdown-header">
                    <span className="sam-profile-avatar sam-profile-avatar-lg">{userInitials}</span>
                    <div>
                      <strong>{user.email}</strong>
                      <small>{roleLabel}</small>
                    </div>
                  </div>
                  <button type="button" className="sam-profile-menu-item" role="menuitem" onClick={() => { setProfileMenuOpen(false); void logout(); }}>
                    Sign out
                  </button>
                </div>
              ) : null}
            </div>
          </div>

        </header>


        <main className={`sam-main ${page === "dashboard" ? "sam-dashboard-main" : ""} ${page === "employees" ? "sam-workforce-main" : ""} ${page === "clients" ? "sam-clients-main" : ""} ${page === "sites" ? "sam-sites-main" : ""}`}>
          {page === "dashboard" ? (
            <Dashboard
              hasPermission={hasPermission}
              loading={dashboardLoading}
              error={dashboardError}
              overview={dashboardOverview}
              visits={visits}
              userEmail={user?.email}
              filters={dashboardFilters}
              activityType={dashboardActivityType}
              onFiltersChange={(next) => { setDashboardFilters(next); setDashboardActivityOffset(0); }}
              onActivityTypeChange={(type) => { setDashboardActivityType(type); setDashboardActivityOffset(0); }}
              onLoadMore={loadMoreDashboardActivity}
              onRefresh={() => setDashboardRefreshKey((key) => key + 1)}
              onNavigate={handleDashboardNavigate}
              onQuickAction={handleQuickAction}
              onRecoveryAction={handleRecoveryAction}
              recoveryBusyId={recoveryBusyId}
              recoveryMessage={recoveryMessage}
            />
          ) : null}

          {activeAuditorSection === "admin" ? (
            <AuditorOperations canSchedule={hasPermission("site_visits.manage")} />
          ) : activeAuditorSection ? (
            <AuditorModule
              section={activeAuditorSection}
              onNavigate={(nextSection) => navigateToPage(auditorPageBySection[nextSection])}
              detailInspectionId={canViewInspectionDetail ? auditorInspectionDetailId : null}
              canManageFindings={hasPermission("findings.manage")}
              onOpenInspection={openAuditorInspection}
              onCloseInspection={closeAuditorInspection}
              onInspectionSubmitted={() => setNotificationRefreshKey((key) => key + 1)}
            />
          ) : null}
          {auditorInspectionDetailId !== null && !canViewInspectionDetail ? (
            <section className="sam-card sam-auditor-error" role="alert">You do not have permission to view this inspection.</section>
          ) : null}

          {(page === "admin-submitted-inspections" || page === "client-submitted-inspections" || page === "auditor-submitted-inspections") ? (
            page === "admin-submitted-inspections" && hasPermission("auditor.admin.read") ? (
              <SubmittedInspections
                viewer="admin"
                selectedId={submittedInspectionDetailId}
                onOpen={(id) => openSubmittedInspection("admin", id)}
                onClose={closeSubmittedInspection}
                onReviewChanged={() => setNotificationRefreshKey((key) => key + 1)}
              />
            ) : page === "client-submitted-inspections" && isClient && hasPermission("client_portal.read") ? (
              <SubmittedInspections
                viewer="client"
                selectedId={submittedInspectionDetailId}
                onOpen={(id) => openSubmittedInspection("client", id)}
                onClose={closeSubmittedInspection}
              />
            ) : page === "auditor-submitted-inspections" && hasPermission("inspections.read_self") ? (
              <SubmittedInspections
                viewer="auditor"
                selectedId={submittedInspectionDetailId}
                onOpen={(id) => openSubmittedInspection("auditor", id)}
                onClose={closeSubmittedInspection}
                onReviewChanged={() => setNotificationRefreshKey((key) => key + 1)}
              />
            ) : (
              <section className="sam-card sam-auditor-error" role="alert">You do not have permission to view submitted inspections.</section>
            )
          ) : null}

          {page === "employees" ? (
            <EmployeesModule
              auditorOnly
              hasPermission={hasPermission}
              search={employeeSearch}
              onSearchChange={setEmployeeSearch}
              createOpen={showCreateEmployee}
              onCloseCreate={() => setShowCreateEmployee(false)}
              onFormExit={handleCreateFormExit}
              onEmployeesChange={setEmployees}
              onNotification={handleModuleNotification}
            />
          ) : null}

          {page === "clients" ? (
            <ClientsModule
              hasPermission={hasPermission}
              search={clientSearch}
              onSearchChange={setClientSearch}
              createOpen={openSection === "client"}
              onCloseCreate={() => setOpenSection(null)}
              onFormExit={handleCreateFormExit}
              focusClientId={focusClientId}
              onProfileChange={openClientProfile}
              onNotification={handleModuleNotification}
              onOpenSite={openSiteProfile}
              onOpenVisit={(visitId) => { setCreateFormOrigin(null); setScheduleInitialSiteId(null); setScheduleInitialSearch(String(visitId)); setScheduleInitialStatus("all"); setPage("schedule"); }}
              onOpenInspection={(inspectionId) => openNotificationInspection(inspectionId)}
              onOpenFinding={(inspectionId) => openNotificationInspection(inspectionId)}
              onOpenReport={(reportId, reportNumber) => { setReportInitialSearch(reportNumber || String(reportId)); setReportInitialStatus(""); navigateToPage("reports"); }}
              onOpenActivity={(targetType, targetId) => {
                if (targetType === "site") { openSiteProfile(targetId); return; }
                if (targetType === "inspection") { openNotificationInspection(targetId); return; }
                if (targetType === "report") { setReportInitialSearch(String(targetId)); navigateToPage("reports"); }
              }}
            />
          ) : null}

          {page === "sites" ? (
            <SitesModule
              hasPermission={hasPermission}
              search={siteSearch}
              onSearchChange={setSiteSearch}
              createOpen={openSection === "site"}
              onCloseCreate={() => setOpenSection(null)}
              onFormExit={handleCreateFormExit}
              onSitesChange={setSites}
              editSiteId={siteEditId}
              onCloseEdit={() => setSiteEditId(null)}
              onOpenProfile={openSiteProfile}
              onOpenSchedule={(siteId) => openScheduleForSite(siteId)}
              onViewClient={viewSiteClient}
              onNotification={setRegistryMessage}
            />
          ) : null}

          {page === "site-profile" && siteProfileId !== null ? (
            <SiteProfile
              siteId={siteProfileId}
              hasPermission={hasPermission}
              onBack={() => openSiteDirectory()}
              onOpenSchedule={(siteId) => openScheduleForSite(siteId)}
              onEditSite={(siteId) => openSiteDirectory(siteId)}
              onViewClient={viewSiteClient}
            />
          ) : null}

          {registryMessage && (page === "sites" || page === "site-profile") ? <p className="sam-muted">{registryMessage}</p> : null}

          {page === "schedule" ? (
            <SiteSchedule
              hasPermission={hasPermission}
              clients={clients}
              sites={sites}
              employees={employees}
              initialSiteId={scheduleInitialSiteId}
              initialSearch={scheduleInitialSearch}
              initialStatus={scheduleInitialStatus}
              createRequestKey={scheduleCreateRequestKey}
              onCloseCreate={() => setScheduleCreateRequestKey(0)}
              onFormExit={handleCreateFormExit}
              onVisitsChange={refreshVisits}

            />
          ) : null}
          {page === "checkin" ? (
            <div className="sam-checkin-page">
              <section className="sam-checkin-header">
                <div>
                  <h1>Site Check-in</h1>
                  <p>Record site visit attendance, manage check-in and check-out activities, and access visit evidence from one centralized workspace.</p>
                </div>
              </section>

              <section className="sam-checkin-kpi-grid">
                <article className="sam-checkin-kpi">
                  <span>{visits.filter((v) => v.plannedStart.slice(0, 10) === new Date().toISOString().slice(0, 10)).length}</span>
                  <small>Today's Scheduled Visits</small>
                </article>
                <article className="sam-checkin-kpi">
                  <span>{Object.values(checkinStatuses).filter((s) => s.checkIn).length}</span>
                  <small>Checked-in Visits</small>
                </article>
                <article className="sam-checkin-kpi">
                  <span>{Object.values(checkinStatuses).filter((s) => s.checkOut).length}</span>
                  <small>Checked-out Visits</small>
                </article>
                <article className="sam-checkin-kpi">
                  <span>{visits.filter((v) => v.status === "scheduled" && !checkinStatuses[v.id]?.checkIn).length}</span>
                  <small>Pending Check-ins</small>
                </article>
              </section>

              {visits.length === 0 ? (
                <section className="sam-card sam-checkin-empty">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                    <circle cx="12" cy="10" r="3" />
                  </svg>
                  <h2>No visits available</h2>
                  <p>There are currently no eligible scheduled visits available for check-in.</p>
                </section>
              ) : (
                <>
                  <section className="sam-card sam-checkin-visit-card">
                    <h2>Visit Selection</h2>
                    <select value={checkinVisitId ?? ""} onChange={(e) => setCheckinVisitId(e.target.value ? Number(e.target.value) : null)}>
                      <option value="">Select a visit</option>
                      {visits.map((visit) => {
                        const site = sites.find((s) => s.id === visit.siteId);
                        return (
                          <option key={visit.id} value={visit.id}>
                            Visit #{visit.id} Ã¢·¬·œ {site?.name ?? `Site ${visit.siteId}`} Ã¢·¬·œ {visit.plannedStart}
                          </option>
                        );
                      })}
                    </select>
                    {checkinVisitId ? (
                      <div className="sam-checkin-visit-details">
                        {(() => {
                          const visit = visits.find((v) => v.id === checkinVisitId);
                          const site = visit ? sites.find((s) => s.id === visit.siteId) : null;
                          const status = checkinStatuses[checkinVisitId];
                          return (
                            <>
                              <div><strong>Visit ID:</strong> #{checkinVisitId}</div>
                              <div><strong>Site:</strong> {site?.name ?? "Ã¢·¬·"}</div>
                              <div><strong>Client:</strong> {site ? clientNameById(site.clientId) : "Ã¢·¬·"}</div>
                              <div><strong>Auditor:</strong> {visit ? employees.find((e) => e.id === visit.employeeId)?.fullName ?? `Employee ${visit.employeeId}` : "Ã¢·¬·"}</div>
                              <div><strong>Scheduled:</strong> {visit?.plannedStart ?? "Ã¢·¬·"} to {visit?.plannedEnd ?? "Ã¢·¬·"}</div>
                              <div><strong>Status:</strong> <span className="sam-checkin-status">{visit?.status ?? "Ã¢·¬·"}</span></div>
                              {status?.checkIn ? <div><strong>Checked in:</strong> Record #{status.checkIn.id}</div> : null}
                              {status?.checkOut ? <div><strong>Checked out:</strong> Record #{status.checkOut.id}</div> : null}
                            </>
                          );
                        })()}
                      </div>
                    ) : (
                      <div className="sam-checkin-empty-inline">
                        <h3>Select a Visit</h3>
                        <p>Choose a scheduled site visit to view attendance details and manage check-in or check-out.</p>
                      </div>
                    )}
                  </section>

                  {checkinVisitId ? (
                    <section className="sam-card">
                      <h2>Attendance Actions</h2>
                       <input type="file" accept="image/jpeg,image/png,image/webp" capture="user" onChange={(e) => {
                         const file = e.target.files?.[0] ?? null;
                         if (!file) { setCheckinFile(null); return; }
                         if (file.size > 5 * 1024 * 1024) { setCheckinMessage("Photograph must be 5 MB or smaller."); setCheckinFile(null); return; }
                         if (!["image/jpeg","image/png","image/webp"].includes(file.type)) { setCheckinMessage("Photograph must be JPEG, PNG or WebP."); setCheckinFile(null); return; }
                         setCheckinMessage(null);
                         setCheckinFile(file);
                       }} />
                        {checkinFile ? <p className="sam-muted">Selected file: {checkinFile.name}</p> : null}
                        <label className="sam-btn-secondary">
                          {checkoutFile ? `Departure photograph: ${checkoutFile.name}` : "Upload Departure Photograph"}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            hidden
                            onChange={(e) => {
                              const file = e.target.files?.[0] ?? null;
                              e.target.value = "";
                              if (!file) { setCheckoutFile(null); return; }
                              if (file.size > 5 * 1024 * 1024) { setCheckinMessage("Photograph must be 5 MB or smaller."); setCheckoutFile(null); return; }
                              if (!["image/jpeg","image/png","image/webp"].includes(file.type)) { setCheckinMessage("Photograph must be JPEG, PNG or WebP."); setCheckoutFile(null); return; }
                              setCheckinMessage(null);
                              setCheckoutFile(file);
                            }}
                          />
                        </label>
                       <div className="sam-actions">

                        <button
                          type="button"
                          className="sam-btn-primary"
                          disabled={!checkinFile || Boolean(checkinStatuses[checkinVisitId]?.checkIn)}
                          onClick={async () => {
                            if (!checkinVisitId || !checkinFile) return;
                            try {
                              const token = await fetchCsrfToken();
                              let latitude: number | undefined;
                              let longitude: number | undefined;
                              let accuracy: number | undefined;
                              try {
                                const position = await new Promise<GeolocationPosition>((resolve, reject) => {
                                  navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 10000 });
                                });
                                latitude = position.coords.latitude;
                                longitude = position.coords.longitude;
                                accuracy = position.coords.accuracy;
                              } catch {
                                // Location permission denied or unavailable; check-in can still proceed.
                              }
                              await checkIn(checkinVisitId, token, checkinFile, latitude, longitude, accuracy);
                              setCheckinMessage("Check-in recorded.");
                              const status = await getCheckinStatus(checkinVisitId);
                              setCheckinStatuses((prev) => ({ ...prev, [checkinVisitId]: status }));
                            } catch (err) {
                              setCheckinMessage(err instanceof Error ? err.message : "Check-in failed.");
                            }
                          }}
                        >
                          Check In
                        </button>
                        <button
                          type="button"
                          className="sam-btn-secondary"
                          disabled={!checkinStatuses[checkinVisitId]?.checkIn || Boolean(checkinStatuses[checkinVisitId]?.checkOut) || !checkoutFile}
                            onClick={async () => {
                             if (!checkinVisitId || !checkoutFile || !window.confirm("Are you sure you want to check out?")) return;
                             try {
                               const token = await fetchCsrfToken();
                               await checkOut(checkinVisitId, token, checkoutFile);
                               setCheckoutFile(null);
                               setCheckinMessage("Check-out recorded.");
                               const status = await getCheckinStatus(checkinVisitId);
                               setCheckinStatuses((prev) => ({ ...prev, [checkinVisitId]: status }));
                            } catch (err) {
                              setCheckinMessage(err instanceof Error ? err.message : "Check-out failed.");
                            }
                          }}
                        >
                          Check Out
                        </button>
                      </div>
                      {checkinMessage ? <p className="sam-muted">{checkinMessage}</p> : null}
                    </section>
                  ) : null}

                  {checkinVisitId ? (
                    <section className="sam-card">
                      <h2>Visit Attendance Timeline</h2>
                      <div className="sam-checkin-timeline">
                        <div className="sam-checkin-step sam-checkin-step-complete">
                          <span>Visit Scheduled</span>
                        </div>
                        <div className={`sam-checkin-step ${checkinStatuses[checkinVisitId]?.checkIn ? "sam-checkin-step-complete" : ""}`}>
                          <span>Auditor Checked In</span>
                          {checkinStatuses[checkinVisitId]?.checkIn ? <small>Record #{checkinStatuses[checkinVisitId].checkIn.id}</small> : null}
                        </div>
                        <div className={`sam-checkin-step ${checkinStatuses[checkinVisitId]?.checkOut ? "sam-checkin-step-complete" : ""}`}>
                          <span>Auditor Checked Out</span>
                          {checkinStatuses[checkinVisitId]?.checkOut ? <small>Record #{checkinStatuses[checkinVisitId].checkOut.id}</small> : null}
                        </div>
                      </div>
                    </section>
                  ) : null}

                  {checkinVisitId ? (
                    <section className="sam-card">
                      <h2>Evidence Management</h2>
                      {checkinStatuses[checkinVisitId]?.evidence?.length ? (
                        <ul className="sam-checkin-evidence-list">
                          {checkinStatuses[checkinVisitId].evidence.map((evidence) => (
                            <li key={evidence.id}>
                              Evidence #{evidence.id}
                              <button
                                type="button"
                                className="sam-btn-secondary sam-btn-xs"
                                onClick={() => window.open(`${import.meta.env.VITE_API_URL ?? "http://localhost:4000"}/api/evidence/${evidence.id}`, "_blank")}
                              >
                                Download
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="sam-checkin-empty-inline">
                          <h3>No evidence available</h3>
                          <p>No evidence files are currently associated with this visit.</p>
                        </div>
                      )}
                      <details>
                        <summary>Download by Evidence ID</summary>
                        <form onSubmit={(e) => {
                          e.preventDefault();
                          const id = (e.currentTarget.elements.namedItem("evidenceId") as HTMLInputElement).value;
                          window.open(`${import.meta.env.VITE_API_URL ?? "http://localhost:4000"}/api/evidence/${id}`, "_blank");
                        }}>
                          <label>Evidence ID<input name="evidenceId" required /></label>
                          <button type="submit">Download</button>
                        </form>
                      </details>
                    </section>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
            {(page === "inspections" || page === "inspection-detail") ? (
             <div className={page === "inspection-detail" ? "sam-inspection-detail-page" : "sam-inspections-page"}>
              {page === "inspections" ? (
               <>
                <section className="adash-hero sam-inspections-header">
                  <div className="adash-hero-copy">
                    <p className="adash-eyebrow">Inspection management workspace</p>
                    <h1>Inspection Management</h1>
                    <p className="adash-sub">Create, manage and monitor site inspections, track findings and corrective actions, and manage inspection submissions.</p>
                  </div>
                  <div className="adash-hero-actions">
                    <div className="adash-action-row">
                      <button type="button" className="adash-btn" onClick={refreshInspectionWorkspace}>Refresh</button>
                      <button type="button" className="adash-btn adash-btn-primary" onClick={focusInspectionStartForm}>New Inspection</button>
                    </div>
                  </div>
                </section>

               <section className="sam-inspections-metric-section">
                 <div className="sam-inspections-section-head">
                   <div>
                     <h2>Inspection Metrics</h2>
                     <p className="sam-muted">Counts are calculated from inspection records that match the active filters.</p>
                   </div>
                 </div>
                 <div className="sam-inspections-kpi-grid">
                   {inspectionKpi("Total Inspections", inspectionWorkspace?.kpis.totalInspections, "All inspections in scope", "primary")}
                   {inspectionKpi("Draft", inspectionWorkspace?.kpis.draftInspections, "Ready for fieldwork", "info")}
                   {inspectionKpi("In Progress", inspectionWorkspace?.kpis.inProgressInspections, "Check-in started", "warning")}
                   {inspectionKpi("Submitted", inspectionWorkspace?.kpis.submittedInspections, "Awaiting report or review", "success")}
                   {inspectionKpi("Amended", inspectionWorkspace?.kpis.amendedInspections, "Reopened after submission", "info")}
                 </div>
               </section>

               <section className="sam-inspections-metric-section">
                 <div className="sam-inspections-section-head">
                   <div>
                     <h2>Report Metrics</h2>
                     <p className="sam-muted">Report counts are derived from linked report records and remain separate from inspections.</p>
                   </div>
                 </div>
                 <div className="sam-inspections-kpi-grid">
                   {inspectionKpi("Total Reports", inspectionWorkspace?.kpis.totalReports, "All linked report records", "primary")}
                   {inspectionKpi("Draft Reports", inspectionWorkspace?.kpis.draftReports, "Not yet submitted", "info")}
                   {inspectionKpi("Generated Reports", inspectionWorkspace?.kpis.generatedReports, "Inspections with a report", "warning")}
                   {inspectionKpi("Approved Reports", inspectionWorkspace?.kpis.approvedReports, "Approved and ready to issue", "success")}
                   {inspectionKpi("Issued Reports", inspectionWorkspace?.kpis.issuedReports, "Released to recipients", "success")}
                 </div>
               </section>

               <section className="sam-card sam-inspections-support-card">
                 <div className="sam-inspections-section-head">
                   <div>
                     <h2>Findings and Corrective Actions</h2>
                     <p className="sam-muted">Operational follow-through is tracked separately from inspection and report status.</p>
                   </div>
                 </div>
                 <div className="sam-inspection-summary-grid">
                   <div><strong>{inspectionWorkspace?.kpis.totalFindings ?? 0}</strong><span>Total Findings</span></div>
                   <div><strong>{inspectionWorkspace?.kpis.openFindings ?? 0}</strong><span>Open Findings</span></div>
                   <div><strong>{inspectionWorkspace?.kpis.resolvedFindings ?? 0}</strong><span>Resolved Findings</span></div>
                   <div><strong>{inspectionWorkspace?.kpis.totalCorrectiveActions ?? 0}</strong><span>Corrective Actions</span></div>
                   <div><strong>{inspectionWorkspace?.kpis.openCorrectiveActions ?? 0}</strong><span>Actions Open</span></div>
                   <div><strong>{inspectionWorkspace?.kpis.verifiedCorrectiveActions ?? 0}</strong><span>Actions Verified</span></div>
                 </div>
               </section>

               <section className="sam-card sam-inspection-start-card">
                 <div className="sam-inspections-section-head">
                   <div>
                     <h2>Start New Inspection</h2>
                     <p className="sam-muted">Select the site, schedule and auditor for a new inspection register.</p>
                   </div>
                 </div>
                 <form ref={inspectionStartFormRef} className="sam-inspection-start-form" onSubmit={async (e) => {
                   e.preventDefault();
                   if (!Number.isInteger(Number(registerSiteId)) || Number(registerSiteId) <= 0) { setRegisterMessage("Select a valid site."); return; }
                   if (!registerDate) { setRegisterMessage("Select an inspection date and time."); return; }
                   setRegisterBusy(true);
                   try {
                     const result = await startInspection({
                       clientId: registerClientId ? Number(registerClientId) : undefined,
                       siteId: Number(registerSiteId),
                       inspectionDate: registerDate,
                       visitId: registerVisitId ? Number(registerVisitId) : undefined,
                       auditorEmployeeId: canSelectAuditor && registerAuditorEmployeeId ? Number(registerAuditorEmployeeId) : undefined,
                       forceNew: registerForceNew
                     });
                     if (result.requiresConfirmation && !registerForceNew) {
                       setRegisterConfirmInspection(result.inspection);
                       setRegisterMessage(result.message ?? "An inspection already exists for this site and date.");
                       return;
                     }
                     await openInspectionDetailPage(result.inspection.id);
                     setRegisterConfirmInspection(null);
                     setRegisterForceNew(false);
                     setRegisterMessage("Inspection detail opened.");
                     refreshInspectionWorkspace();
                   } catch (err) { setRegisterMessage(err instanceof Error ? err.message : "Failed to start inspection."); }
                   finally { setRegisterBusy(false); }
                 }}>
                   <label className="sam-inspection-form-field">Client
                     <select value={registerClientId} onChange={(e) => { setRegisterClientId(e.target.value); setRegisterSiteId(""); setRegisterVisitId(""); setRegisterConfirmInspection(null); }}>
                       <option value="">All clients</option>
                       {clients.map((client) => <option key={client.id} value={client.id}>{client.name} ({client.clientCode})</option>)}
                     </select>
                   </label>
                   <label className="sam-inspection-form-field">Site
                     <select value={registerSiteId} onChange={(e) => { setRegisterSiteId(e.target.value); setRegisterVisitId(""); setRegisterConfirmInspection(null); }} required>
                       <option value="">Select a site</option>
                       {startSites.map((site) => <option key={site.id} value={site.id}>{site.name} ({site.siteCode})</option>)}
                     </select>
                   </label>
                   <label className="sam-inspection-form-field">Inspection Date &amp; Time
                     <input type="datetime-local" value={registerDate} onChange={(e) => setRegisterDate(e.target.value)} required />
                   </label>
                   <label className="sam-inspection-form-field">Auditor
                     {canSelectAuditor ? (
                       <select value={registerAuditorEmployeeId} onChange={(e) => { setRegisterAuditorEmployeeId(e.target.value); setRegisterVisitId(""); }}>
                         <option value="">Signed-in user</option>
                         {eligibleAuditors.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName} ({employee.employeeCode})</option>)}
                       </select>
                     ) : (
                       <input value={user?.email ?? "Signed-in auditor"} readOnly />
                     )}
                   </label>
                   <label className="sam-inspection-form-field">Related Scheduled Visit
                     <select value={registerVisitId} onChange={(e) => setRegisterVisitId(e.target.value)}>
                       <option value="">No specific visit</option>
                       {startVisits.map((visit) => <option key={visit.id} value={visit.id}>{inspectionDateLabel(visit.plannedStart, true)} Ã¢·¬· {visit.employeeName ?? visit.employeeCode ?? "Auditor"}</option>)}
                     </select>
                   </label>
                   <aside className="sam-inspection-form-helper">
                     <strong>Scheduling guidance</strong>
                     <span>Link a visit only when this inspection must attach to a specific scheduled slot. Eligible visits are filtered by site, auditor and selected date.</span>
                     <span>The auditor defaults to the signed-in user unless an authorized manager selects another eligible auditor.</span>
                   </aside>
                   {registerConfirmInspection ? (
                     <div className="sam-inspection-form-confirm">
                       <div className="sam-actions">
                         <button type="button" className="sam-btn-secondary" onClick={async () => { await openInspectionDetailPage(registerConfirmInspection.id); setRegisterConfirmInspection(null); }}>Continue editing existing</button>
                         <button type="button" className="sam-btn-primary" onClick={async () => {
                           setRegisterForceNew(true);
                           setRegisterBusy(true);
                           try {
                             const result = await startInspection({
                               clientId: registerClientId ? Number(registerClientId) : undefined,
                               siteId: Number(registerSiteId),
                               inspectionDate: registerDate,
                               visitId: registerVisitId ? Number(registerVisitId) : undefined,
                               auditorEmployeeId: canSelectAuditor && registerAuditorEmployeeId ? Number(registerAuditorEmployeeId) : undefined,
                               forceNew: true
                             });
                             await openInspectionDetailPage(result.inspection.id);
                             setRegisterConfirmInspection(null);
                             setRegisterForceNew(false);
                             setRegisterMessage("New inspection detail opened.");
                             refreshInspectionWorkspace();
                           } catch (err) { setRegisterMessage(err instanceof Error ? err.message : "Failed."); }
                           finally { setRegisterBusy(false); }
                         }}>Start a new inspection anyway</button>
                       </div>
                     </div>
                   ) : null}
                   <div className="sam-inspection-form-actions">
                     <button type="submit" className="sam-btn-primary" disabled={registerBusy || !registerSiteId || !registerDate}>{registerBusy ? "OpeningÃ¢·¬·" : "Start New Inspection"}</button>
                   </div>
                 </form>
                 {registerMessage ? <p className="sam-muted sam-inspection-form-message">{registerMessage}</p> : null}
               </section>

              <section className="sam-card">
                <div className="sam-inspections-section-head">
                  <div><h2>Inspection Register</h2><p className="sam-muted">{inspectionWorkspace?.total ?? 0} inspection record(s) across all pages.</p></div>
                  <button type="button" className="sam-btn-secondary" onClick={downloadInspectionCsv}>Export CSV</button>
                </div>
                 <div className="sam-inspection-filter-bar">
                   <label className="sam-inspection-filter-field sam-inspection-filter-search"><span>Search</span><input placeholder="ID, client, site or auditor" value={inspectionFilters.search ?? ""} onChange={(e) => setInspectionFilters((current) => ({ ...current, search: e.target.value, page: 1 }))} /></label>
                   <label className="sam-inspection-filter-field"><span>Client</span><select value={inspectionFilters.clientId ?? ""} onChange={(e) => setInspectionFilters((current) => ({ ...current, clientId: e.target.value ? Number(e.target.value) : undefined, siteId: undefined, page: 1 }))}>
                     <option value="">All clients</option>
                     {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
                   </select></label>
                   <label className="sam-inspection-filter-field"><span>Site</span><select value={inspectionFilters.siteId ?? ""} onChange={(e) => setInspectionFilters((current) => ({ ...current, siteId: e.target.value ? Number(e.target.value) : undefined, page: 1 }))}>
                     <option value="">All sites</option>
                     {sites.map((site) => <option key={site.id} value={site.id}>{site.name} ({site.siteCode})</option>)}
                   </select></label>
                   <label className="sam-inspection-filter-field"><span>Auditor</span><select value={inspectionFilters.employeeId ?? ""} onChange={(e) => setInspectionFilters((current) => ({ ...current, employeeId: e.target.value ? Number(e.target.value) : undefined, page: 1 }))}>
                     <option value="">All auditors</option>
                     {eligibleAuditors.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName}</option>)}
                   </select></label>
                   <label className="sam-inspection-filter-field"><span>Inspection status</span><select value={inspectionFilters.status ?? ""} onChange={(e) => setInspectionFilters((current) => ({ ...current, status: e.target.value, page: 1 }))}>
                     <option value="">All statuses</option>
                     <option value="draft">Draft</option>
                     <option value="in_progress">In Progress</option>
                     <option value="submitted">Submitted</option>
                     <option value="amended">Amended</option>
                   </select></label>
                   <label className="sam-inspection-filter-field"><span>Report status</span><select value={inspectionFilters.reportStatus ?? ""} onChange={(e) => setInspectionFilters((current) => ({ ...current, reportStatus: e.target.value, page: 1 }))}>
                     <option value="">All report statuses</option>
                     <option value="none">No Report</option>
                     <option value="draft">Draft</option>
                     <option value="submitted">Submitted</option>
                     <option value="changes_requested">Changes Requested</option>
                     <option value="approved">Approved</option>
                     <option value="issued">Issued</option>
                   </select></label>
                   <label className="sam-inspection-filter-field"><span>Date from</span><input type="date" value={inspectionFilters.from ?? ""} onChange={(e) => setInspectionFilters((current) => ({ ...current, from: e.target.value, page: 1 }))} /></label>
                   <label className="sam-inspection-filter-field"><span>Date to</span><input type="date" value={inspectionFilters.to ?? ""} onChange={(e) => setInspectionFilters((current) => ({ ...current, to: e.target.value, page: 1 }))} /></label>
                   <label className="sam-inspection-filter-field"><span>Sort by</span><select value={inspectionFilters.sort ?? "inspectionDate"} onChange={(e) => setInspectionFilters((current) => ({ ...current, sort: e.target.value }))}>
                     <option value="inspectionDate">Inspection date</option>
                     <option value="id">Inspection ID</option>
                     <option value="status">Status</option>
                     <option value="client">Client</option>
                     <option value="site">Site</option>
                     <option value="auditor">Auditor</option>
                     <option value="findings">Findings</option>
                   </select></label>
                   <label className="sam-inspection-filter-field"><span>Direction</span><select value={inspectionFilters.direction ?? "desc"} onChange={(e) => setInspectionFilters((current) => ({ ...current, direction: e.target.value as "asc" | "desc" }))}>
                     <option value="desc">Descending</option>
                     <option value="asc">Ascending</option>
                   </select></label>
                   <div className="sam-inspection-filter-actions"><button type="button" className="sam-btn-secondary" onClick={() => setInspectionFilters({ search: "", clientId: undefined, siteId: undefined, employeeId: undefined, status: "", reportStatus: "", from: "", to: "", page: 1, pageSize: inspectionFilters.pageSize ?? 20, sort: "inspectionDate", direction: "desc" })}>Clear Filters</button></div>
                 </div>
                 {inspectionWorkspaceError ? <p className="sam-error">{inspectionWorkspaceError}</p> : null}
                 {inspectionWorkspaceLoading ? <p className="sam-muted">Loading inspectionsÃ¢·¬·</p> : null}
                 {registerMessage ? <p className="sam-muted sam-inspection-register-message">{registerMessage}</p> : null}
                 <div className="sam-register-table-wrap sam-inspection-register-wrap">
                   <table className="sam-table sam-inspection-register-table">
                     <thead>
                       <tr><th>Inspection ID</th><th>Inspection Date</th><th>Client</th><th>Site</th><th>Auditor</th><th>Findings</th><th>Inspection Status</th><th>Report Status</th><th>Actions</th></tr>
                     </thead>
                     <tbody>
                       {(inspectionWorkspace?.items ?? []).map((row) => (
                         <tr key={row.id}>
                           <td>#{row.id}</td>
                           <td>{inspectionDateLabel(row.inspectionDateIst, true)}</td>
                           <td>{row.clientName}</td>
                           <td>{row.siteName} ({row.siteCode})</td>
                           <td>{row.auditorName}</td>
                           <td>{row.findingsCount}<div className="sam-progress-track"><span className="sam-progress-fill" style={{ width: `${row.progressPercent}%` }} /></div><small className="sam-muted">{row.progressPercent}% checklist</small></td>
                           <td><span className={`sam-status-badge ${row.displayStatus.toLowerCase().replace(/\s+/g, "_")}`}>{row.displayStatus}</span></td>
                           <td><span className={`sam-report-badge ${row.reportStatus ?? "not_created"}`}>{row.reportStatusLabel}</span></td>
                            <td className="sam-inspection-register-actions-cell">
                              <div className="sam-inspection-register-actions">
                              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => void openInspectionDetailPage(row.id)}>Open</button>
                              {canViewInspectionDetail ? <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => openAuditorInspection(row.id)}>View Details</button> : null}
                              {(row.displayStatus === "Draft" || row.displayStatus === "Amended") && (hasPermission("inspections.read") || hasPermission("inspections.read_self")) ? <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => void openInspectionDetailPage(row.id, "checklist")}>Edit</button> : null}
                              {(row.status === "submitted" || row.status === "amended") && hasPermission("reports.create") ? <button type="button" className="sam-btn-secondary sam-btn-xs" disabled={registerBusy} onClick={() => void generateRegisterReport(row)}>Generate Report</button> : null}
                              {row.reportId && hasPermission("reports.read") ? <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => { setReportInitialSearch(String(row.id)); setPage("reports"); }}>Reports</button> : null}
                              </div>
                            </td>
                         </tr>
                       ))}
                     </tbody>
                   </table>
                 </div>
                 {!inspectionWorkspaceLoading && (inspectionWorkspace?.items.length ?? 0) === 0 ? <p className="sam-muted">No inspections match the current filters.</p> : null}
                 <div className="sam-inspection-pagination">
                   <span>Showing {(inspectionWorkspace?.items.length ?? 0) === 0 ? 0 : ((inspectionWorkspace?.page ?? 1) - 1) * (inspectionWorkspace?.pageSize ?? 20) + 1}–{Math.min((inspectionWorkspace?.page ?? 1) * (inspectionWorkspace?.pageSize ?? 20), inspectionWorkspace?.total ?? 0)} of {inspectionWorkspace?.total ?? 0}</span>
                   <button type="button" className="sam-btn-secondary" disabled={(inspectionWorkspace?.page ?? 1) <= 1} onClick={() => setInspectionFilters((current) => ({ ...current, page: Math.max(1, (current.page ?? 1) - 1) }))}>Previous</button>
                   <span>Page {inspectionWorkspace?.page ?? 1} of {Math.max(1, Math.ceil((inspectionWorkspace?.total ?? 0) / (inspectionWorkspace?.pageSize ?? 20)))}</span>
                   <button type="button" className="sam-btn-secondary" disabled={(inspectionWorkspace?.page ?? 1) >= Math.ceil((inspectionWorkspace?.total ?? 0) / (inspectionWorkspace?.pageSize ?? 20))} onClick={() => setInspectionFilters((current) => ({ ...current, page: (current.page ?? 1) + 1 }))}>Next</button>
                   <label className="sam-inspection-page-size">Rows per page
                     <select value={inspectionFilters.pageSize ?? 20} onChange={(e) => setInspectionFilters((current) => ({ ...current, pageSize: Number(e.target.value), page: 1 }))}>
                       <option value={10}>10</option>
                       <option value={20}>20</option>
                       <option value={50}>50</option>
                       <option value={100}>100</option>
                     </select>
                   </label>
                 </div>
               </section>
               </>
              ) : null}
               {activeInspection ? (
                 inspectionDetailWorkspace ? (
                  <section className="sam-card sam-inspection-detail-card">
                    <div className="sam-inspections-section-head">
                      <div>
                        <h2>Inspection #{inspectionDetailWorkspace.inspection.id} Detail</h2>
                        <p className="sam-muted">{inspectionDetailWorkspace.inspection.clientName} Ã¢·¬· {inspectionDetailWorkspace.inspection.siteName} ({inspectionDetailWorkspace.inspection.siteCode}) Ã¢·¬· {inspectionDateLabel(inspectionDetailWorkspace.inspection.inspectionDateIst, true)}</p>
                      </div>
                       <button type="button" className="sam-btn-secondary" onClick={backToInspectionRegister}>Back to Inspection Register</button>
                    </div>
                    <div className="sam-inspection-detail-meta">
                      <div><small>Inspection Status</small><strong>{inspectionDetailWorkspace.inspection.displayStatus}</strong></div>
                      <div><small>Auditor</small><strong>{inspectionDetailWorkspace.inspection.auditorName}</strong></div>
                      <div><small>Checklist</small><strong>{inspectionDetailWorkspace.inspection.completedItemCount}/{inspectionDetailWorkspace.inspection.itemCount}</strong></div>
                      <div><small>Report</small><strong>{inspectionDetailWorkspace.inspection.reportStatusLabel}</strong></div>
                      <div><small>Last Updated</small><strong>{inspectionDateLabel(inspectionDetailWorkspace.inspection.updatedAtIst, true)}</strong></div>
                    </div>
                    <nav className="sam-inspection-tabs" aria-label="Inspection workspace tabs">
                      {inspectionDetailTabs.map((tab) => (
                        <button key={tab.key} type="button" className={`sam-inspection-tab ${activeInspectionTab === tab.key ? "active" : ""}`} onClick={() => setActiveInspectionTab(tab.key)}>{tab.label}</button>
                      ))}
                    </nav>
                    {activeInspectionTab === "overview" ? (
                      <div className="sam-inspection-detail-panel">
                        <div className="sam-inspection-summary-grid">
                          <div><strong>{inspectionDetailWorkspace.inspection.progressPercent}%</strong><span>Checklist Complete</span></div>
                          <div><strong>{inspectionDetailWorkspace.inspection.findingsCount}</strong><span>Findings</span></div>
                          <div><strong>{inspectionDetailWorkspace.inspection.openFindingsCount}</strong><span>Open Findings</span></div>
                          <div><strong>{inspectionDetailWorkspace.inspection.evidenceCount}</strong><span>Evidence Items</span></div>
                          <div><strong>{inspectionDetailWorkspace.actions.length}</strong><span>Corrective Actions</span></div>
                          <div><strong>{inspectionDetailWorkspace.inspection.submittedAtIst ? inspectionDateLabel(inspectionDetailWorkspace.inspection.submittedAtIst, true) : "Ã¢·¬·"}</strong><span>Submitted</span></div>
                        </div>
                        {inspectionDetailWorkspace.inspection.summary ? <p><strong>Summary:</strong> {inspectionDetailWorkspace.inspection.summary}</p> : null}
                        {inspectionDetailWorkspace.inspection.notes ? <p className="sam-muted"><strong>Notes:</strong> {inspectionDetailWorkspace.inspection.notes}</p> : null}
                        <div className="sam-actions">
                          {canEditInspection ? (
                            <>
                              <button type="button" className="sam-btn-secondary" disabled={registerBusy} onClick={() => void saveDetailInspection()}>Save Draft</button>
                              <button type="button" className="sam-btn-primary" disabled={registerBusy} onClick={() => void submitDetailInspection()}>Submit Inspection</button>
                            </>
                          ) : (
                            <button type="button" className="sam-btn-secondary" disabled={registerBusy} onClick={() => void amendDetailInspection()}>Amend Inspection</button>
                          )}
                          {(activeInspection.status === "submitted" || activeInspection.status === "amended") && hasPermission("reports.create") ? <button type="button" className="sam-btn-secondary" disabled={registerBusy} onClick={() => void generateDetailReport()}>Generate Report</button> : null}
                          {hasPermission("reports.read") ? <button type="button" className="sam-btn-secondary" onClick={() => openDetailReport(inspectionDetailWorkspace.inspection.reportNumber || String(activeInspection.id))}>Open Reports</button> : null}
                          <button type="button" className="sam-btn-secondary" onClick={() => void downloadDetailDocx()}>Download DOCX</button>
                          {canViewInspectionDetail ? <button type="button" className="sam-btn-secondary" onClick={() => openAuditorInspection(activeInspection.id)}>Auditor Detail</button> : null}
                        </div>
                        {registerMessage ? <p className="sam-muted">{registerMessage}</p> : null}
                        <details className="sam-evidence-details">
                          <summary>Client acknowledgements ({acknowledgements.length})</summary>
                          <div className="sam-actions">
                            <button type="button" className="sam-btn-secondary" onClick={async () => {
                              try { setAcknowledgements(await listAcknowledgements(activeInspection.id)); } catch (err) { setRegisterMessage(err instanceof Error ? err.message : "Failed."); }
                            }}>Reload</button>
                          </div>
                          <ul>
                            {acknowledgements.map((a) => (
                              <li key={a.id}><strong>{a.acknowledgementType}</strong> by user {a.userId} at {inspectionDateLabel(a.createdAt, true)}{a.comment ? <p className="sam-muted">{a.comment}</p> : null}</li>
                            ))}
                          </ul>
                          {acknowledgements.length === 0 ? <p className="sam-muted">No acknowledgements yet.</p> : null}
                          <form onSubmit={async (e) => {
                            e.preventDefault();
                            try {
                              await createAcknowledgement(activeInspection.id, { acknowledgementType: ackType, comment: ackComment });
                              setAcknowledgements(await listAcknowledgements(activeInspection.id));
                              setAckComment("");
                              setRegisterMessage("Acknowledgement recorded.");
                            } catch (err) { setRegisterMessage(err instanceof Error ? err.message : "Failed."); }
                          }}>
                            <label>Type
                              <select value={ackType} onChange={(e) => setAckType(e.target.value as "acknowledged" | "objection")}>
                                <option value="acknowledged">Acknowledged</option>
                                <option value="objection">Objection</option>
                              </select>
                            </label>
                            <label>Comment (optional)<textarea value={ackComment} onChange={(e) => setAckComment(e.target.value)} /></label>
                            <div className="sam-actions"><button type="submit" className="sam-btn-primary">Record acknowledgement</button></div>
                          </form>
                        </details>
                      </div>
                    ) : null}
                    {activeInspectionTab === "checklist" ? (
                      <div className="sam-inspection-detail-panel">
                        <div className="sam-inspections-section-head">
                          <div><h3>Inspection Checklist</h3><p className="sam-muted">Checklist items, observations, corrective notes and evidence are loaded from the inspection record.</p></div>
                        </div>
                        <div className="sam-register-table-wrap">
                          <table className="sam-register-table">
                            <thead><tr><th>No.</th><th>Category</th><th>Description / Observation</th><th>Result</th><th>Remarks / Corrective Action</th><th>Photographs</th><th></th></tr></thead>
                            <tbody>
                              {registerRows.map((row, idx) => {
                                const detailItem = inspectionDetailWorkspace.items.find((item) => item.id === row.itemId);
                                return (
                                  <tr key={row.itemId ?? idx}>
                                    <td>{idx + 1}</td>
                                    <td>{detailItem?.category ?? detailItem?.itemReference ?? "Ã¢·¬·"}</td>
                                    <td>{canEditInspection ? <textarea value={row.description} onChange={(e) => { const updated = [...registerRows]; updated[idx] = { ...row, description: e.target.value }; setRegisterRows(updated); }} /> : (detailItem?.observedCondition || row.description)}</td>
                                    <td>{canEditInspection ? (
                                      <select value={row.status} onChange={(e) => { const updated = [...registerRows]; updated[idx] = { ...row, status: e.target.value }; setRegisterRows(updated); }}>
                                        <option value="compliant">Compliant</option>
                                        <option value="non_compliant">Non-compliant</option>
                                        <option value="requires_review">Observation</option>
                                        <option value="not_applicable">Not applicable</option>
                                      </select>
                                    ) : row.status}</td>
                                    <td>{canEditInspection ? <textarea value={row.remarks} onChange={(e) => { const updated = [...registerRows]; updated[idx] = { ...row, remarks: e.target.value }; setRegisterRows(updated); }} /> : (row.remarks || "Ã¢·¬·")}</td>
                                    <td>
                                      <div className="sam-photo-cell">
                                        {row.existingPhotos.map((url, pidx) => <img key={pidx} src={url} alt="evidence" className="sam-photo-thumb-img" />)}
                                        {row.pendingFiles.map((entry, pidx) => <span key={`p-${pidx}`} className="sam-muted">{entry.file.name}</span>)}
                                        {canEditInspection ? (
                                          <>
                                            <label className="sam-btn-secondary sam-btn-xs sam-file-label">Camera<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" style={{ display: "none" }} onChange={(e) => { void addRegisterCameraFiles(idx, Array.from(e.target.files ?? [])); e.target.value = ""; }} /></label>
                                            <label className="sam-btn-secondary sam-btn-xs sam-file-label">Gallery<input type="file" accept="image/jpeg,image/png,image/webp" multiple style={{ display: "none" }} onChange={(e) => { addRegisterFiles(idx, Array.from(e.target.files ?? []), "gallery"); e.target.value = ""; }} /></label>
                                          </>
                                        ) : null}
                                      </div>
                                    </td>
                                    <td>{canEditInspection ? <button type="button" className="sam-btn-danger sam-btn-xs" onClick={() => setRegisterRows(registerRows.filter((_, i) => i !== idx))}>Remove</button> : null}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        {canEditInspection ? (
                          <div className="sam-actions">
                            <button type="button" className="sam-btn-secondary" onClick={() => setRegisterRows([...registerRows, { description: "", status: "requires_review", remarks: "", existingPhotos: [], pendingFiles: [], captureMethod: "gallery", itemId: undefined }])}>+ Add Row</button>
                            <button type="button" className="sam-btn-primary" disabled={registerBusy} onClick={() => void saveDetailInspection()}>{registerBusy ? "SavingÃ¢·¬·" : "Save Draft"}</button>
                            <button type="button" className="sam-btn-danger" disabled={registerBusy} onClick={() => void submitDetailInspection()}>Submit Inspection</button>
                          </div>
                        ) : null}
                        {registerMessage ? <p className="sam-muted">{registerMessage}</p> : null}
                      </div>
                    ) : null}
                    {activeInspectionTab === "findings" ? (
                      <div className="sam-inspection-detail-panel">
                        <div className="sam-inspections-section-head"><div><h3>Findings</h3><p className="sam-muted">{inspectionDetailWorkspace.findings.length} finding(s) recorded for this inspection.</p></div></div>
                        {inspectionDetailWorkspace.findings.length === 0 ? <p className="sam-muted">No findings recorded.</p> : (
                          <div className="sam-inspection-record-grid">
                            {inspectionDetailWorkspace.findings.map((finding) => (
                              <article key={finding.id} className="sam-inspection-record-card">
                                <div className="sam-actions sam-actions-inline"><h4>{finding.title}</h4><span className="sam-report-badge">{finding.severity}</span><span className="sam-report-badge">{finding.status}</span></div>
                                <p>{finding.description}</p>
                                {finding.comments ? <p className="sam-muted">{finding.comments}</p> : null}
                                <small className="sam-muted">Finding #{finding.id}{finding.inspectionItemId ? ` Ã‚· checklist item #${finding.inspectionItemId}` : ""} Ã‚· updated {inspectionDateLabel(finding.updatedAt, true)}</small>
                              </article>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : null}
                    {activeInspectionTab === "evidence" ? (
                      <div className="sam-inspection-detail-panel">
                        <div className="sam-inspections-section-head"><div><h3>Photographs and Evidence</h3><p className="sam-muted">{inspectionDetailWorkspace.evidence.length} evidence item(s) with capture and verification metadata.</p></div></div>
                        {inspectionDetailWorkspace.evidence.length === 0 ? <p className="sam-muted">No evidence has been uploaded for this inspection.</p> : (
                          <div className="sam-evidence-register">
                            {inspectionDetailWorkspace.evidence.map((entry) => (
                              <article key={entry.id} className="sam-evidence-card">
                                <img src={`${API_BASE}/api/evidence/${entry.evidenceFileId}`} alt={entry.originalFilename} className="sam-photo-thumb-img" />
                                <h4>{entry.originalFilename}</h4>
                                <p className="sam-muted">{entry.description || "No description"} Ã‚· {entry.status}</p>
                                <p className="sam-muted">Verification: {entry.verificationStatus === "verified" ? "Metadata consistent" : entry.verificationStatus}{entry.verificationReason ? ` Ã¢·¬· ${entry.verificationReason}` : ""}</p>
                                <p className="sam-muted">Capture: {entry.captureTimestamp ?? "Unavailable"} ({entry.captureMethod})</p>
                                <p className="sam-muted">EXIF GPS: {entry.gpsLatitude != null ? `${entry.gpsLatitude}, ${entry.gpsLongitude}` : "Unavailable"} Ã‚· Browser GPS: {entry.browserLatitude != null ? `${entry.browserLatitude}, ${entry.browserLongitude}` : "Unavailable"}</p>
                                <p className="sam-muted">Uploaded: {inspectionDateLabel(entry.createdAt, true)} by {entry.uploadedByEmail ?? "unknown"}</p>
                                <p className="sam-muted" style={{ wordBreak: "break-all" }}>SHA-256: {entry.sha256Hash}</p>
                              </article>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : null}
                    {activeInspectionTab === "actions" ? (
                      <div className="sam-inspection-detail-panel">
                        <div className="sam-inspections-section-head"><div><h3>Corrective Actions</h3><p className="sam-muted">{inspectionDetailWorkspace.actions.length} corrective action(s) linked to findings.</p></div></div>
                        {inspectionDetailWorkspace.actions.length === 0 ? <p className="sam-muted">No corrective actions recorded.</p> : (
                          <div className="sam-register-table-wrap">
                            <table className="sam-table">
                              <thead><tr><th>Action</th><th>Finding</th><th>Owner</th><th>Target Date</th><th>Status</th><th>Completion Notes</th></tr></thead>
                              <tbody>
                                {inspectionDetailWorkspace.actions.map((action) => (
                                  <tr key={action.id}>
                                    <td>{action.actionText}</td>
                                    <td>{action.findingTitle}</td>
                                    <td>{action.ownerEmail ?? "Ã¢·¬·"}</td>
                                    <td>{action.targetDate ?? "Ã¢·¬·"}</td>
                                    <td><span className="sam-report-badge">{action.status}</span></td>
                                    <td>{action.completionNotes ?? "Ã¢·¬·"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    ) : null}
                    {activeInspectionTab === "report" ? (
                      <div className="sam-inspection-detail-panel">
                        <div className="sam-inspections-section-head">
                          <div><h3>Inspection Report</h3><p className="sam-muted">Report records are read from the reports module; draft reports are never counted as issued.</p></div>
                        </div>
                        {inspectionDetailWorkspace.reports.length === 0 ? <p className="sam-muted">No report has been generated for this inspection.</p> : (
                          <div className="sam-register-table-wrap">
                            <table className="sam-table">
                              <thead><tr><th>Report</th><th>Status</th><th>Created</th><th>Updated</th><th>Actions</th></tr></thead>
                              <tbody>
                                {inspectionDetailWorkspace.reports.map((report) => (
                                  <tr key={report.id}>
                                    <td>{report.reportNumber}</td>
                                    <td><span className="sam-report-badge">{report.status}</span></td>
                                    <td>{inspectionDateLabel(report.createdAt, true)}</td>
                                    <td>{inspectionDateLabel(report.updatedAt, true)}</td>
                                    <td>{hasPermission("reports.read") ? <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => openDetailReport(report.reportNumber || String(report.id))}>Open in Reports</button> : null}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                        <div className="sam-actions">
                          {inspectionDetailWorkspace.reports.length === 0 && (activeInspection.status === "submitted" || activeInspection.status === "amended") && hasPermission("reports.create") ? <button type="button" className="sam-btn-primary" disabled={registerBusy} onClick={() => void generateDetailReport()}>Generate Report</button> : null}
                          <button type="button" className="sam-btn-secondary" onClick={() => void downloadDetailDocx()}>Download DOCX</button>
                        </div>
                        {registerMessage ? <p className="sam-muted">{registerMessage}</p> : null}
                      </div>
                    ) : null}
                    {activeInspectionTab === "activity" ? (
                      <div className="sam-inspection-detail-panel">
                        <div className="sam-inspections-section-head"><div><h3>Activity History</h3><p className="sam-muted">Audit events linked to this inspection and its related records.</p></div></div>
                        {inspectionDetailWorkspace.activity.length === 0 ? <p className="sam-muted">No activity recorded.</p> : (
                          <div className="sam-register-table-wrap">
                            <table className="sam-table">
                              <thead><tr><th>When</th><th>Event</th><th>Actor</th><th>Target</th><th>Details</th></tr></thead>
                              <tbody>
                                {inspectionDetailWorkspace.activity.map((activity) => (
                                  <tr key={activity.id}>
                                    <td>{inspectionDateLabel(activity.createdAt, true)}</td>
                                    <td>{activity.eventType}</td>
                                    <td>{activity.actorEmail ?? "Ã¢·¬·"}</td>
                                    <td>{activity.targetType}{activity.targetId ? ` #${activity.targetId}` : ""}</td>
                                    <td>{activity.metadata ? JSON.stringify(activity.metadata) : "Ã¢·¬·"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    ) : null}
                  </section>
                ) : (
                  <section className="sam-card"><p className="sam-muted">Loading inspection detailÃ¢·¬·</p></section>
                )) : null}
            </div>
          ) : null}
          {page === "reports" ? (
            <ReportsModule key={`${reportInitialStatus}:${reportInitialSearch}`} initialSearch={reportInitialSearch} initialStatus={reportInitialStatus} hasPermission={hasPermission} onNotification={(msg) => alert(msg)} />
          ) : null}

          {page === "messages" ? (
            <MessagesCentre
              hasPermission={hasPermission}
              onUnreadChange={setMessageUnreadCount}
              onNotification={(msg) => alert(msg)}
              initialConversationId={messageConversationId}
              onSelectConversation={(id) => {
                setMessageConversationId(id);
                if (window.location.pathname !== (id ? `/messages/${id}` : "/messages")) {
                  window.history.pushState({}, "", id ? `/messages/${id}` : "/messages");
                }
              }}
              onOpenClient={(id) => openClientProfile(id)}
              onOpenSite={(id) => openSiteProfile(id)}
            />
          ) : null}

          {page === "portal" ? (
            <div className="sam-portal-page adash">
              <header className="adash-hero sp-portal-header">
                <div className="adash-hero-copy">
                  <p className="adash-eyebrow">Client portal</p>
                  <h1>Client Portal</h1>
                  <p className="adash-sub">Access your sites, view issued audit reports and stay informed about your audit activities.</p>
                  {portalProfile ? (
                    <div className="sam-portal-profile">
                      <strong>{portalProfile.name}</strong>
                      <span>{portalProfile.client_code}</span>
                      {portalProfile.email ? <span>{portalProfile.email}</span> : null}
                    </div>
                  ) : null}
                </div>
              </header>

              <section className="sam-portal-kpi-grid">
                <article className="sam-portal-kpi">
                  <span>{portalSites.length}</span>
                  <small>Total Sites</small>
                </article>
                <article className="sam-portal-kpi">
                  <span>{portalSites.filter((s) => Boolean(s.is_active)).length}</span>
                  <small>Active Sites</small>
                </article>
                <article className="sam-portal-kpi">
                  <span>{portalReports.length}</span>
                  <small>Issued Reports</small>
                </article>
                <article className="sam-portal-kpi">
                  <span>{portalReports.filter((r) => r.status === "issued").length}</span>
                  <small>Available Reports</small>
                </article>
              </section>

              {portalLoading ? (
                <section className="sam-card">
                  <p className="sam-muted">Loading portal dataÃ¢·¬·</p>
                </section>
              ) : null}

              <section className="sam-portal-section">
                <div className="sam-portal-section-head">
                  <h2>My Sites</h2>
                  <input
                    placeholder="Search sites"
                    value={portalSiteSearch}
                    onChange={(e) => setPortalSiteSearch(e.target.value)}
                  />
                </div>
                {portalSites.filter((site) => {
                  const query = portalSiteSearch.trim().toLowerCase();
                  if (!query) return true;
                  return site.name.toLowerCase().includes(query) || site.site_code.toLowerCase().includes(query) || (site.city ?? "").toLowerCase().includes(query);
                }).length === 0 ? (
                  <div className="sam-portal-empty">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 21h18" />
                      <path d="M5 21V7l7-4 7 4v14" />
                      <path d="M9 21v-6h6v6" />
                    </svg>
                    <h3>No sites associated</h3>
                    <p>You do not have any sites associated with your account.</p>
                  </div>
                ) : (
                  <div className="sam-portal-sites-grid">
                    {portalSites.filter((site) => {
                      const query = portalSiteSearch.trim().toLowerCase();
                      if (!query) return true;
                      return site.name.toLowerCase().includes(query) || site.site_code.toLowerCase().includes(query) || (site.city ?? "").toLowerCase().includes(query);
                    }).map((site) => (
                      <article key={site.id} className="sam-portal-site-card">
                        <div className="sam-portal-site-head">
                          <strong>{site.name}</strong>
                          <span className={`sam-portal-status ${site.is_active ? "active" : "inactive"}`}>
                            {site.is_active ? "active" : "inactive"}
                          </span>
                        </div>
                        <small>{site.site_code}</small>
                        <p>{site.city || "Location not available"}</p>
                      </article>
                    ))}
                  </div>
                )}
               </section>

               <section className="sam-portal-section">
                 <div className="sam-portal-section-head">
                   <h2>Upcoming Site Visits</h2>
                 </div>
                 {portalVisits.filter((visit) => {
                   const status = String(visit.status).toLowerCase();
                   return !["completed", "cancelled", "no_show"].includes(status) && new Date(visit.planned_start).getTime() >= Date.now() - 24 * 60 * 60 * 1000;
                 }).length === 0 ? (
                   <div className="sam-portal-empty">
                     <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                       <rect x="3" y="4" width="18" height="18" rx="2" />
                       <path d="M16 2v4M8 2v4M3 10h18" />
                     </svg>
                     <h3>No upcoming site visits</h3>
                     <p>Your scheduled site visits will appear here once management schedules them.</p>
                   </div>
                 ) : (
                   <div className="sam-portal-reports-list">
                     {portalVisits.filter((visit) => {
                       const status = String(visit.status).toLowerCase();
                       return !["completed", "cancelled", "no_show"].includes(status) && new Date(visit.planned_start).getTime() >= Date.now() - 24 * 60 * 60 * 1000;
                     }).map((visit) => {
                       const start = new Date(visit.planned_start);
                       const end = new Date(visit.planned_end);
                       return (
                         <article key={visit.id} className="sam-portal-report-card">
                           <div className="sam-portal-report-head">
                             <strong>{visit.site_name}</strong>
                             <span className="sam-portal-report-status">{visit.status}</span>
                           </div>
                           {visit.site_address || visit.site_city ? <p>{visit.site_address || visit.site_city}</p> : null}
                           <p>Visit date: {start.toLocaleDateString()}</p>
                           <p>Visit time: {start.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} - {end.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
                           <p>Assigned auditor: {visit.auditor_name || "Not assigned"}</p>
                           <p>Visit purpose: {visit.purpose || "Not specified"}</p>
                         </article>
                       );
                     })}
                   </div>
                 )}
               </section>

               <section className="sam-portal-section">
                 <div className="sam-portal-section-head">
                   <h2>Issued Reports</h2>
                  <input
                    placeholder="Search reports"
                    value={portalReportSearch}
                    onChange={(e) => setPortalReportSearch(e.target.value)}
                  />
                </div>
                {portalReports.filter((report) => {
                  const query = portalReportSearch.trim().toLowerCase();
                  if (!query) return true;
                  return report.report_number.toLowerCase().includes(query) || String(report.id).includes(query);
                }).length === 0 ? (
                  <div className="sam-portal-empty">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <path d="M14 2v6h6" />
                      <path d="M16 13H8M16 17H8M10 9H8" />
                    </svg>
                    <h3>No reports issued yet</h3>
                    <p>Your audit reports will appear here once they have been issued.</p>
                  </div>
                ) : (
                  <div className="sam-portal-reports-list">
                    {portalReports.filter((report) => {
                      const query = portalReportSearch.trim().toLowerCase();
                      if (!query) return true;
                      return report.report_number.toLowerCase().includes(query) || String(report.id).includes(query);
                    }).map((report) => (
                      <article key={report.id} className="sam-portal-report-card">
                        <div className="sam-portal-report-head">
                          <strong>{report.report_number}</strong>
                          <span className="sam-portal-report-status">{report.status}</span>
                        </div>
                        <small>Report #{report.id}</small>
                        <p>Issued: {report.created_at}</p>
                        {report.current_revision_id ? (
                          <div className="sam-actions sam-actions-inline">
                            <button
                              type="button"
                              className="sam-btn-secondary sam-btn-xs"
                              onClick={() => {
                                const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";
                                window.open(`${API_BASE}/api/portal/reports/${report.id}/revisions/${report.current_revision_id}/download/pdf`, "_blank", "noopener,noreferrer");
                              }}
                            >
                              Preview
                            </button>
                            <a
                              className="sam-btn-secondary sam-btn-xs"
                              href={`${import.meta.env.VITE_API_URL ?? "http://localhost:4000"}/api/portal/reports/${report.id}/revisions/${report.current_revision_id}/download/pdf`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Download PDF
                            </a>
                          </div>
                        ) : null}
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          ) : null}

          {page === "leave" ? (
            <LeaveModule
              hasPermission={hasPermission}
              search={leaveSearch}
              onSearchChange={setLeaveSearch}
              onNotification={handleModuleNotification}
              onNavigateToSchedule={() => navigateToPage("schedule")}
            />
          ) : null}

        </main>
      </div>
    </div>
  );
}
