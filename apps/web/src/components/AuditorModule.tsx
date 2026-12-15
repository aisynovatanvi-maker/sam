import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Camera, ClipboardCheck, Building2, Bell } from "lucide-react";
import { fetchCsrfToken } from "../services/api.js";
import { confirmCheckIn, confirmCheckOut, getCheckinStatus, uploadCheckinPhoto } from "../services/checkin.js";
import SiteAttendance from "./SiteAttendance.js";
import {
  addFinding,
  addFindingForEvidence,
  downloadInspectionDocx,
  getInspectionItems,
  listEvidenceRegister,
  listFindings,
  startInspection,
  submitInspection,
  updateFinding,
  uploadInspectionEvidence,
  type EvidenceRegisterEntry,
  type Finding
} from "../services/inspections.js";
import { listClients, listSites } from "../services/registry.js";
import { listNotifications, markNotificationRead } from "../services/notifications.js";
import { createVisit } from "../services/scheduling.js";
import {
  getAdminOverview,
  getAuditorAttendance,
  getAuditorCalendar,
  getAuditorClientsSites,
  getAuditorDashboard,
  getAuditorInspections,
  type AdminOverview,
  type AuditorAttendance,
  type AuditorClientSite,
  type AuditorDashboard,
  type AuditorInspection,
  type AuditorVisit
} from "../services/auditor.js";

export type AuditorSection = "dashboard" | "calendar" | "clients" | "inspections" | "admin";

interface AuditorModuleProps {
  section: AuditorSection;
  onNavigate: (section: AuditorSection) => void;
  detailInspectionId?: number | null;
  canManageFindings?: boolean;
  onOpenInspection?: (inspectionId: number) => void;
  onCloseInspection?: () => void;
  onInspectionSubmitted?: () => void;
}

interface ChecklistItem { id: number; description: string; result: string; notes: string | null }

interface InspectionDetail {
  items: ChecklistItem[];
  findings: Finding[];
  evidence: EvidenceRegisterEntry[];
}

interface FindingEditorState {
  evidenceId: number;
  findingId: number | null;
  photoNumber: number;
  title: string;
  description: string;
  comments: string;
  severity: string;
  status: string;
}

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";
const IST_TIME_ZONE = "Asia/Kolkata";

function parseTimestamp(value: string | null | undefined): Date | null {
  if (!value) return null;
  const normalized = value.includes("T") ? value : value.replace(" ", "T");
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(normalized);
  const date = new Date(hasTimezone ? normalized : `${normalized}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatIst(date: Date | null, options: Intl.DateTimeFormatOptions): string {
  if (!date || Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("en-IN", { timeZone: IST_TIME_ZONE, ...options }).format(date);
}

function formatDate(value: string | null): string {
  return formatIst(parseTimestamp(value), { day: "2-digit", month: "short", year: "numeric" });
}

function formatTime(value: string | null): string {
  return formatIst(parseTimestamp(value), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

function formatEvidenceDate(value: string | null): string {
  if (!value) return "Not available";
  const date = parseTimestamp(value);
  return !date ? "Not available" : date.toLocaleDateString("en-GB", { timeZone: IST_TIME_ZONE, day: "2-digit", month: "long", year: "numeric" });
}

function formatEvidenceTime(value: string | null): string {
  if (!value) return "Not available";
  const date = parseTimestamp(value);
  return !date ? "Not available" : date.toLocaleTimeString("en-US", { timeZone: IST_TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: true });
}

function istDayKeyFromDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: IST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function dayKeyFromTimestamp(value: string | null | undefined): string {
  const date = parseTimestamp(value);
  return date ? istDayKeyFromDate(date) : "";
}

function todayIstKey(): string {
  return istDayKeyFromDate(new Date());
}

function isoDay(date: Date): string {
  return istDayKeyFromDate(date);
}

function utcDayFromKey(dayKey: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(date.getTime()) ? null : date;
}

function shiftIstDay(dayKey: string, delta: number): string {
  const date = utcDayFromKey(dayKey);
  if (!date) return dayKey;
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

function shiftIstMonth(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function daysInIstMonth(monthKey: string): number {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(year ?? 0, month ?? 1, 0)).getUTCDate();
}

function istWeekdayIndex(dayKey: string): number {
  const date = utcDayFromKey(dayKey);
  return date ? (date.getUTCDay() + 6) % 7 : 0;
}

function formatIstDay(dayKey: string, options: Intl.DateTimeFormatOptions): string {
  return formatIst(utcDayFromKey(dayKey), options);
}

function formatFullIstDay(dayKey: string): string {
  return formatIstDay(dayKey, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function formatShortIstDay(dayKey: string): string {
  return formatIstDay(dayKey, { day: "numeric", month: "short" });
}

function formatIstMonthYear(monthKey: string): string {
  return formatIstDay(`${monthKey}-01`, { month: "long", year: "numeric" });
}

function calendarMonthRange(monthKey: string): { days: string[]; from: string; to: string } {
  const first = `${monthKey}-01`;
  const start = shiftIstDay(first, -istWeekdayIndex(first));
  const days = Array.from({ length: 42 }, (_, index) => shiftIstDay(start, index));
  return { days, from: days[0] ?? first, to: shiftIstDay(days[41] ?? first, 1) };
}

function displayValue(value: string | null | undefined): string {
  return value && value.trim() ? value : "Not available";
}

function formatWorkingHours(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return "0h 0m";
  const wholeHours = Math.floor(hours);
  const minutes = Math.round((hours - wholeHours) * 60);
  return `${wholeHours}h ${minutes}m`;
}

function formatDuration(minutes: number): string {
  const wholeMinutes = minutes > 0 ? Math.ceil(minutes) : 0;
  if (!wholeMinutes || wholeMinutes < 0) return "-";
  const hours = Math.floor(wholeMinutes / 60);
  const rest = wholeMinutes % 60;
  return hours ? `${hours}h ${rest}m` : `${rest}m`;
}

const FINDING_STATUSES = ["open", "in_progress", "resolved_pending_verification", "verified", "closed"] as const;
const CALENDAR_FILTERS = [
  { key: "all", label: "All Visits" },
  { key: "upcoming", label: "Upcoming" },
  { key: "completed", label: "Completed" },
  { key: "in_progress", label: "In Progress" },
  { key: "missed", label: "Missed" },
  { key: "cancelled", label: "Cancelled" }
] as const;

function visitMatchesCalendarFilter(visit: AuditorVisit, filter: string): boolean {
  if (filter === "all") return true;
  if (filter === "upcoming") return visit.calendarStatus === "scheduled";
  return visit.calendarStatus === filter;
}

function statusKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

function findingStatusValue(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return FINDING_STATUSES.find((status) => status === normalized) ?? "open";
}

function statusLabel(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (character) => character.toUpperCase());
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Request failed.";
}

function submissionIssues(inspection: AuditorInspection, detail: InspectionDetail): string[] {
  const issues: string[] = [];
  if (!inspection.checkInAt) issues.push("Check in to the visit before submitting this inspection.");
  if (detail.items.some((item) => item.result === "requires_review")) issues.push("Complete every checklist item before submitting this inspection.");
  if (detail.findings.some((finding) => !finding.title.trim() || !finding.description.trim() || !finding.severity.trim())) {
    issues.push("Complete every finding title, description and severity before submitting this inspection.");
  }
  const findingsWithEvidence = new Set(detail.evidence.flatMap((entry) => entry.findingIds));
  if (detail.findings.some((finding) => ["resolved_pending_verification", "verified", "closed"].includes(findingStatusValue(finding.status)) && !findingsWithEvidence.has(finding.id))) {
    issues.push("Attach photographic evidence to every resolved finding before submitting this inspection.");
  }
  return issues;
}

async function currentPosition(): Promise<{ latitude: number; longitude: number; accuracy: number } | null> {
  if (!navigator.geolocation) return null;
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy
      }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });
}

function visitStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    scheduled: "Upcoming",
    in_progress: "In Progress",
    completed: "Completed",
    missed: "Missed",
    cancelled: "Cancelled",
    pending: "Pending"
  };
  return labels[status] ?? statusLabel(status);
}

interface CalendarVisitChipProps {
  visit: AuditorVisit;
  onOpen: (visit: AuditorVisit) => void;
}

function CalendarVisitChip({ visit, onOpen }: CalendarVisitChipProps) {
  return (
    <button
      type="button"
      className={`sam-auditor-calendar-event sam-auditor-event-${visit.calendarStatus}`}
      onClick={(event) => { event.stopPropagation(); onOpen(visit); }}
      title={`${visit.clientName} · ${visit.siteName}`}
    >
      <strong>{visit.clientName}</strong>
      <span>{visit.siteName}</span>
      <small>{formatTime(visit.plannedStart)} · {visitStatusLabel(visit.inspectionStatus ?? visit.visitStatus)}</small>
      <small className="sam-auditor-event-status">{visitStatusLabel(visit.calendarStatus)}</small>
    </button>
  );
}

interface CalendarVisitCardProps {
  visit: AuditorVisit;
  onOpen: (visit: AuditorVisit) => void;
  compact?: boolean;
}

function CalendarVisitCard({ visit, onOpen, compact = false }: CalendarVisitCardProps) {
  return (
    <article className={`sam-auditor-visit-card ${compact ? "sam-auditor-visit-card-compact" : ""}`}>
      <div className="sam-auditor-visit-card-main">
        <div className="sam-auditor-visit-card-heading">
          <strong>{visit.clientName}</strong>
          <span className={`sam-auditor-status sam-auditor-status-${statusKey(visit.calendarStatus)}`}>{visitStatusLabel(visit.calendarStatus)}</span>
        </div>
        <p>{visit.siteName}{visit.siteLocation ? ` · ${visit.siteLocation}` : ""}</p>
        <p>{formatTime(visit.plannedStart)} - {formatTime(visit.plannedEnd)} · {formatDate(visit.plannedStart)}</p>
        <p>{visit.purpose || "Inspection"}{visit.auditorName ? ` · Assigned auditor: ${visit.auditorName}` : ""}</p>
      </div>
      <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => onOpen(visit)}>Open</button>
    </article>
  );
}

interface PhotographEvidenceCardProps {
  entry: EvidenceRegisterEntry;
  index: number;
  findings: Finding[];
  location: string;
  canManageFindings: boolean;
  onPreview: (url: string) => void;
  onAddFinding: () => void;
  onEditFinding: (finding: Finding) => void;
}

function PhotographEvidenceCard({ entry, index, findings, location, canManageFindings, onPreview, onAddFinding, onEditFinding }: PhotographEvidenceCardProps) {
  const [imageStatus, setImageStatus] = useState<"loading" | "loaded" | "error">("loading");
  const imageUrl = `${API_BASE}/api/evidence/${entry.evidenceFileId}`;
  const timestamp = entry.captureTimestamp ?? entry.createdAt ?? null;
  const timestampSource = entry.captureTimestamp ? "Captured" : entry.createdAt ? "Uploaded" : null;
  const author = displayValue(entry.uploadedByName ?? entry.uploadedByEmail);
  const primaryFinding = findings[0] ?? null;
  const status = primaryFinding ? (findings.length > 1 ? `${findings.length} findings` : statusLabel(primaryFinding.manualStatus || primaryFinding.status)) : entry.status;

  return (
    <article className="sam-evidence-card">
      <figure className="sam-evidence-card__media">
        <button
          type="button"
          className="sam-evidence-card__image-button"
          onClick={() => onPreview(imageUrl)}
          disabled={imageStatus === "error"}
          aria-label={`Expand photograph ${index + 1}`}
        >
          {imageStatus === "loading" ? <span className="sam-evidence-card__image-loading">Loading photograph...</span> : null}
          {imageStatus === "error" ? <span className="sam-evidence-card__image-error">Photograph unavailable</span> : null}
          <img
            src={imageUrl}
            alt={displayValue(entry.description)}
            className={imageStatus === "loaded" ? "sam-evidence-card__image is-loaded" : "sam-evidence-card__image"}
            onLoad={() => setImageStatus("loaded")}
            onError={() => setImageStatus("error")}
          />
        </button>
        <figcaption>
          <strong>Photograph {String(index + 1).padStart(2, "0")}</strong>
          <span>{displayValue(entry.originalFilename)}</span>
        </figcaption>
      </figure>
      <div className="sam-evidence-card__content">
        <div className="sam-evidence-card__heading">
          <div>
            <span className="sam-evidence-card__eyebrow">Evidence record</span>
            <h4>{displayValue(primaryFinding?.title) === "Not available" ? "No finding recorded" : primaryFinding?.title}</h4>
          </div>
          <span className={`sam-auditor-status sam-auditor-status-${statusKey(status)}`}>{status}</span>
        </div>
        <dl className="sam-evidence-meta">
          <div><dt>Location</dt><dd>{displayValue(location)}</dd></div>
          <div><dt>Author</dt><dd>{author}</dd></div>
          <div><dt>Date</dt><dd>{formatEvidenceDate(timestamp)}{timestampSource ? <small>{timestampSource}</small> : null}</dd></div>
          <div><dt>Time</dt><dd>{formatEvidenceTime(timestamp)}</dd></div>
        </dl>
        <div className="sam-evidence-finding">
          <div className="sam-evidence-finding__head">
            <h5>Findings</h5>
            {canManageFindings ? (
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={onAddFinding} aria-label={`Add finding for photograph ${index + 1}`}>
                {findings.length > 0 ? "Add another finding" : "Add finding"}
              </button>
            ) : null}
          </div>
          {findings.length === 0 ? <p className="sam-muted">No finding recorded for this photograph.</p> : findings.map((finding, findingIndex) => (
            <div className="sam-evidence-finding__item" key={finding.id}>
              <div className="sam-evidence-finding__item-head">
                <strong>Finding {String(findingIndex + 1).padStart(2, "0")}: {finding.title}</strong>
                {canManageFindings ? (
                  <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => onEditFinding(finding)} aria-label={`Edit finding ${findingIndex + 1} for photograph ${index + 1}`}>Edit finding</button>
                ) : null}
              </div>
              <dl>
                <div><dt>Description</dt><dd>{displayValue(finding.description)}</dd></div>
                <div><dt>Comments</dt><dd>{displayValue(finding.comments ?? entry.remark)}</dd></div>
                <div><dt>Status</dt><dd>{statusLabel(finding.manualStatus || finding.status)}</dd></div>
                <div><dt>Severity</dt><dd>{displayValue(finding.severity)}</dd></div>
              </dl>
            </div>
          ))}
          <dl className="sam-evidence-photo-meta">
            <div><dt>Photograph description</dt><dd>{displayValue(entry.description)}</dd></div>
            <div><dt>Verification</dt><dd>{displayValue(entry.verificationStatus)}</dd></div>
            <div><dt>Capture method</dt><dd>{displayValue(entry.captureMethod)}</dd></div>
          </dl>
          <div className="sam-evidence-finding__verification">
            <p><strong>Verification note:</strong> {displayValue(entry.verificationReason)}</p>
          </div>
        </div>
      </div>
    </article>
  );
}

export default function AuditorModule({ section, onNavigate, detailInspectionId = null, canManageFindings = false, onOpenInspection, onCloseInspection, onInspectionSubmitted }: AuditorModuleProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inspectionsError, setInspectionsError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState<AuditorDashboard | null>(null);
  const [visits, setVisits] = useState<AuditorVisit[]>([]);
  const [attendance, setAttendance] = useState<AuditorAttendance[]>([]);
  const [clients, setClients] = useState<AuditorClientSite[]>([]);
  const [inspections, setInspections] = useState<AuditorInspection[]>([]);
  const [admin, setAdmin] = useState<AdminOverview | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => todayIstKey().slice(0, 7));
  const [calendarFilter, setCalendarFilter] = useState("all");
  const [calendarView, setCalendarView] = useState<"day" | "week" | "month">("month");
  const [selectedCalendarDay, setSelectedCalendarDay] = useState(() => todayIstKey());
  const [expandedCalendarDay, setExpandedCalendarDay] = useState<string | null>(null);
  const [clientSearch, setClientSearch] = useState("");
  const [clientStatusFilter, setClientStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [inspectionSearch, setInspectionSearch] = useState("");
  const [inspectionStatusFilter, setInspectionStatusFilter] = useState("all");
  const [inspectionReportFilter, setInspectionReportFilter] = useState("all");
  const [expandedClients, setExpandedClients] = useState<Set<number>>(new Set());
  const [selectedSiteDetail, setSelectedSiteDetail] = useState<{ clientId: number; siteId: number } | null>(null);

  const filteredInspections = inspections.filter((inspection) => {
    const query = inspectionSearch.trim().toLowerCase();
    const statusOk = inspectionStatusFilter === "all" || inspection.displayStatus === inspectionStatusFilter;
    const reportOk = inspectionReportFilter === "all" || (inspectionReportFilter === "available" ? Boolean(inspection.reportStatus) : !inspection.reportStatus);
    if (!statusOk || !reportOk) return false;
    if (!query) return true;
    return String(inspection.id).includes(query)
      || inspection.clientName.toLowerCase().includes(query)
      || inspection.siteName.toLowerCase().includes(query)
      || (inspection.inspectionType || "").toLowerCase().includes(query);
  });

  const filteredClients = clients.filter((client) => {
    const query = clientSearch.trim().toLowerCase();
    const statusOk = clientStatusFilter === "all" || client.clientStatus.toLowerCase() === clientStatusFilter;
    if (!statusOk) return false;
    if (!query) return true;
    const clientMatches = client.clientName.toLowerCase().includes(query) || String(client.clientId).includes(query);
    const siteMatches = client.sites.some((site) => site.siteName.toLowerCase().includes(query) || String(site.siteId).includes(query));
    return clientMatches || siteMatches;
  });
  const [notificationOpen, setNotificationOpen] = useState(false);
  const todayKey = todayIstKey();
  const calendarRange = useMemo(() => calendarMonthRange(calendarMonth), [calendarMonth]);
  const visitsByDay = useMemo(() => {
    const grouped = new Map<string, AuditorVisit[]>();
    const addVisit = (visit: AuditorVisit, key: string | null) => {
      if (!key) return;
      const list = grouped.get(key) ?? [];
      if (!list.some((item) => item.id === visit.id)) list.push(visit);
      grouped.set(key, list);
    };
    visits.forEach((visit) => {
      addVisit(visit, dayKeyFromTimestamp(visit.plannedStart));
      const attendanceKey = dayKeyFromTimestamp(visit.checkOutAt ?? visit.checkInAt);
      if (attendanceKey && attendanceKey !== dayKeyFromTimestamp(visit.plannedStart)) addVisit(visit, attendanceKey);
    });
    grouped.forEach((list) => list.sort((a, b) => (parseTimestamp(a.plannedStart)?.getTime() ?? 0) - (parseTimestamp(b.plannedStart)?.getTime() ?? 0)));
    return grouped;
  }, [visits]);
  const selectedDayVisits = visitsByDay.get(selectedCalendarDay) ?? [];
  const selectedWeekStart = shiftIstDay(selectedCalendarDay, -istWeekdayIndex(selectedCalendarDay));
  const selectedWeekDays = Array.from({ length: 7 }, (_, index) => shiftIstDay(selectedWeekStart, index));
  const visibleVisits = useMemo(
    () => visits.filter((visit) => visitMatchesCalendarFilter(visit, calendarFilter)),
    [visits, calendarFilter]
  );
  const selectedWeekVisitsByDay = useMemo(() => {
    const keys = new Set(Array.from({ length: 7 }, (_, index) => shiftIstDay(selectedWeekStart, index)));
    const grouped = new Map<string, AuditorVisit[]>();
    visibleVisits.forEach((visit) => {
      const plannedKey = dayKeyFromTimestamp(visit.plannedStart);
      const attendanceKey = dayKeyFromTimestamp(visit.checkOutAt ?? visit.checkInAt);
      [plannedKey, attendanceKey].forEach((key) => {
        if (key && keys.has(key)) {
          const list = grouped.get(key) ?? [];
          if (!list.some((item) => item.id === visit.id)) list.push(visit);
          grouped.set(key, list);
        }
      });
    });
    grouped.forEach((list) => list.sort((a, b) => (parseTimestamp(a.plannedStart)?.getTime() ?? 0) - (parseTimestamp(b.plannedStart)?.getTime() ?? 0)));
    return grouped;
  }, [selectedWeekStart, visibleVisits]);
  const selectedDayVisibleVisits = visibleVisits.filter((visit) => dayKeyFromTimestamp(visit.plannedStart) === selectedCalendarDay || dayKeyFromTimestamp(visit.checkOutAt ?? visit.checkInAt) === selectedCalendarDay);
  const calendarDays = useMemo(() => calendarRange.days.map((key) => ({
    key,
    isToday: key === todayKey,
    inMonth: key.slice(0, 7) === calendarMonth,
    visits: (visitsByDay.get(key) ?? []).filter((visit) => visitMatchesCalendarFilter(visit, calendarFilter))
  })), [calendarRange, calendarMonth, todayKey, visitsByDay, calendarFilter]);
  const calendarFilterCounts = useMemo(() => Object.fromEntries(
    CALENDAR_FILTERS.map(({ key }) => [key, visits.filter((visit) => visitMatchesCalendarFilter(visit, key)).length])
  ) as Record<string, number>, [visits]);
  const [selectedVisit, setSelectedVisit] = useState<AuditorVisit | null>(null);
  const [checkInFile, setCheckInFile] = useState<File | null>(null);
  const [checkOutFile, setCheckOutFile] = useState<File | null>(null);
  const [uploadedCheckInEvidenceId, setUploadedCheckInEvidenceId] = useState<number | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [capturedPhotoUrl, setCapturedPhotoUrl] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState(false);
  const [checkoutConfirm, setCheckoutConfirm] = useState(false);
  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [generatingWord, setGeneratingWord] = useState(false);
  const [detailFeedback, setDetailFeedback] = useState<{ tone: "error" | "success" | "info"; text: string } | null>(null);
  const submitInFlightRef = useRef(false);
  const wordInFlightRef = useRef(false);
  const [selectedInspection, setSelectedInspection] = useState<AuditorInspection | null>(null);
  const [inspectionDetail, setInspectionDetail] = useState<InspectionDetail | null>(null);
  const [detailNotFound, setDetailNotFound] = useState(false);
  const loadedDetailIdRef = useRef<number | null>(null);
  const detailRequestSeq = useRef(0);
  const [findingForm, setFindingForm] = useState({ title: "", description: "", comments: "", severity: "medium", status: "" });
  const [findingEditor, setFindingEditor] = useState<FindingEditorState | null>(null);
  const [findingEditorSaving, setFindingEditorSaving] = useState(false);
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [selectedAttendance, setSelectedAttendance] = useState<AuditorAttendance | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [preCheckInVisit, setPreCheckInVisit] = useState<AuditorVisit | null>(null);
  const [postCheckInVisit, setPostCheckInVisit] = useState<AuditorVisit | null>(null);
  const [notifications, setNotifications] = useState<Array<{ id: number; title: string; message: string; isRead: boolean; createdAt: string; relatedType: string | null; relatedId: number | null }>>([]);
  const [siteOptions, setSiteOptions] = useState<Array<{ id: number; name: string; clientId: number }>>([]);
  const [clientNames, setClientNames] = useState<Record<number, string>>({});
  const [adminAttendanceFilters, setAdminAttendanceFilters] = useState({
    month: todayKey.slice(5, 7),
    year: todayKey.slice(0, 4),
    auditor: "",
    client: "",
    site: "",
    status: ""
  });
  const [adminDirectorySearch, setAdminDirectorySearch] = useState("");
  const [adminDirectoryStatus, setAdminDirectoryStatus] = useState("all");
  const [selectedAdminAuditorId, setSelectedAdminAuditorId] = useState<number | null>(null);
  const [visitForm, setVisitForm] = useState({ employeeId: "", siteId: "", plannedStart: "", plannedEnd: "", purpose: "" });


  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setInspectionsError(null);
    let inspectionsFailed = false;
    const loadInspections = async () => {
      try {
        const items = (await getAuditorInspections()).items;
        setInspections(items);
      } catch (loadError) {
        inspectionsFailed = true;
        throw loadError;
      }
    };
    try {
      if (section === "dashboard") {
        const [dashboardResult] = await Promise.all([getAuditorDashboard(), loadInspections()]);
        setDashboard(dashboardResult);
        setNotifications(await listNotifications());
      } else {
        setNotifications(await listNotifications().catch(() => []));
      }
      if (section === "calendar") {
        const [dashboardResult, calendarResult] = await Promise.all([
          getAuditorDashboard().catch(() => null),
          getAuditorCalendar({ from: calendarRange.from, to: calendarRange.to, filter: "all" })
        ]);
        if (dashboardResult) setDashboard(dashboardResult);
        setVisits(calendarResult.items);
      }
      if (section === "clients") {
        setClients((await getAuditorClientsSites()).items);
        setVisits((await getAuditorCalendar({ filter: "all" })).items);
        setAttendance((await getAuditorAttendance({})).items);
        await loadInspections();
      }
      if (section === "inspections") {
        await loadInspections();
        setVisits((await getAuditorCalendar({ filter: "all" })).items);
      }
      if (section === "admin") {
        const [overview, sites, clients] = await Promise.all([getAdminOverview(), listSites(), listClients()]);
        setAdmin(overview);
        setSiteOptions(sites.filter((site) => site.isActive).map((site) => ({ id: site.id, name: site.name, clientId: site.clientId })));
        setClientNames(Object.fromEntries(clients.map((client) => [client.id, client.name])));
      }
    } catch (loadError) {
      const message = errorMessage(loadError);
      console.error("Auditor module load failed", { section, error: loadError });
      setError(message);
      if (inspectionsFailed) setInspectionsError(message);
    } finally {
      setLoading(false);
    }
  }, [section, calendarRange.from, calendarRange.to]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (section !== "inspections" || detailInspectionId === null) {
      detailRequestSeq.current += 1;
      return;
    }
    if (loading) return;
    const inspection = inspections.find((item) => item.id === detailInspectionId);
    if (!inspection) {
      detailRequestSeq.current += 1;
      loadedDetailIdRef.current = null;
      setSelectedInspection(null);
      setInspectionDetail(null);
      setDetailNotFound(true);
      return;
    }
    setDetailNotFound(false);
    setSelectedInspection(inspection);
    if (loadedDetailIdRef.current === detailInspectionId) return;
    loadedDetailIdRef.current = detailInspectionId;
    void loadInspectionDetail(detailInspectionId);
  }, [section, detailInspectionId, inspections, loading]);

  const filteredAdminAttendance = useMemo(() => {
    if (!admin) return [];
    return admin.attendance.filter((item) => {
      const date = parseTimestamp(item.checkInAt);
      if (!date) return false;
      if (adminAttendanceFilters.month && date.getMonth() + 1 !== Number(adminAttendanceFilters.month)) return false;
      if (adminAttendanceFilters.year && date.getFullYear() !== Number(adminAttendanceFilters.year)) return false;
      if (adminAttendanceFilters.auditor && item.auditorName !== adminAttendanceFilters.auditor) return false;
      if (adminAttendanceFilters.client && item.clientName !== adminAttendanceFilters.client) return false;
      if (adminAttendanceFilters.site && item.siteName !== adminAttendanceFilters.site) return false;
      if (adminAttendanceFilters.status && item.attendanceStatus !== adminAttendanceFilters.status) return false;
      return true;
    });
  }, [admin, adminAttendanceFilters]);

  const adminAttendanceSummary = useMemo(() => {
    const completed = filteredAdminAttendance.filter((item) => item.attendanceStatus === "Checked Out").length;
    const checkedIn = filteredAdminAttendance.filter((item) => item.attendanceStatus === "Checked In").length;
    const incomplete = filteredAdminAttendance.filter((item) => item.attendanceStatus === "Incomplete").length;
    const auditors = new Set(filteredAdminAttendance.map((item) => item.auditorName)).size;
    const month = Number(adminAttendanceFilters.month);
    const year = Number(adminAttendanceFilters.year);
    const scheduled = (admin?.visits || []).filter((visit) => {
      const date = parseTimestamp(visit.plannedStart);
      if (!date) return false;
      return (!month || date.getMonth() + 1 === month) && (!year || date.getFullYear() === year);
    }).length;
    return { scheduled, completed, checkedIn, incomplete, auditors };
  }, [filteredAdminAttendance, admin, adminAttendanceFilters]);

  const filteredAdminAuditors = useMemo(() => {
    const q = adminDirectorySearch.trim().toLowerCase();
    return (admin?.auditors ?? []).filter((a) => {
      if (adminDirectoryStatus !== "all" && (a.accountStatus || a.employmentStatus).toLowerCase() !== adminDirectoryStatus) return false;
      if (q && !`${a.fullName} ${a.workEmail}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [admin, adminDirectorySearch, adminDirectoryStatus]);

  const selectedAdminAuditor = useMemo(() => {
    if (!admin || selectedAdminAuditorId === null) return null;
    const auditor = admin.auditors.find((a) => a.id === selectedAdminAuditorId);
    if (!auditor) return null;
    const visits = admin.visits.filter((v) => v.employeeId === auditor.id);
    const inspections = admin.inspectionProgress.filter((i) => i.auditorName === auditor.fullName);
    const recent = [...visits].sort((a, b) => new Date(b.plannedStart).getTime() - new Date(a.plannedStart).getTime()).slice(0, 8);
    return { auditor, visits, inspections, recent };
  }, [admin, selectedAdminAuditorId]);

  async function uploadArrivalPhoto(): Promise<void> {
    if (!selectedVisit) return;
    if (!checkInFile) { setMessage("Capture or select an arrival photograph before upload."); return; }
    setBusy(true);
    setMessage("Uploading arrival photograph...");
    try {
      const csrf = await fetchCsrfToken();
      const evidence = await uploadCheckinPhoto(selectedVisit.id, csrf, "check_in", checkInFile);
      setUploadedCheckInEvidenceId(evidence.id);
      setMessage("Arrival photograph uploaded. You can now confirm check-in.");
    } catch (e) {
      setMessage(`${errorMessage(e)} The captured photograph is still available; please retry upload.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckIn(): Promise<void> {
    if (!selectedVisit) return;
    if (!uploadedCheckInEvidenceId) { setMessage("Upload the arrival photograph before confirming check-in."); return; }
    setBusy(true);
    setMessage("Confirming check-in...");
    try {
      const [csrf, position] = await Promise.all([fetchCsrfToken(), currentPosition()]);
      const result = await confirmCheckIn(selectedVisit.id, csrf, uploadedCheckInEvidenceId, position?.latitude, position?.longitude, position?.accuracy) as { event?: { serverRecordedAt?: string }; evidence?: { id?: number } };
      const checkInTime = result?.event?.serverRecordedAt ?? new Date().toISOString();
      const evidenceId = result?.evidence?.id ?? uploadedCheckInEvidenceId;
      if (capturedPhotoUrl) URL.revokeObjectURL(capturedPhotoUrl);
      setCapturedPhotoUrl(null);
      setCameraOpen(false);
      setCheckInFile(null);
      setUploadedCheckInEvidenceId(null);
      setMessage(null);
      setPostCheckInVisit({ ...selectedVisit, checkInAt: checkInTime, checkInEvidenceId: evidenceId, visitStatus: "in_progress", calendarStatus: "in_progress" });
      setSelectedVisit(null);
      await load();
    } catch (checkInError) {
      setMessage(errorMessage(checkInError));
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckOut(): Promise<void> {
    if (!selectedVisit) return;
    if (!checkOutFile) { setMessage("Capture or select a departure photograph before check-out."); return; }
    setBusy(true);
    setMessage("Uploading departure photograph and confirming check-out...");
    try {
      const csrf = await fetchCsrfToken();
      const evidence = await uploadCheckinPhoto(selectedVisit.id, csrf, "check_out", checkOutFile);
      await confirmCheckOut(selectedVisit.id, csrf, evidence.id);
      setMessage("Check-out successful. Visit marked completed.");
      setCheckOutFile(null);
      setCheckoutConfirm(false);
      setSelectedVisit(null);
      await load();
    } catch (checkOutError) {
      setMessage(errorMessage(checkOutError));
    } finally {
      setBusy(false);
    }
  }

  function stopCamera(): void {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      setCameraStream(null);
    }
  }

  async function openCamera(): Promise<void> {
    setCameraError(null);
    if (capturedPhotoUrl) URL.revokeObjectURL(capturedPhotoUrl);
    setCapturedPhotoUrl(null);
    setCheckInFile(null);
    setUploadedCheckInEvidenceId(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError("Camera access is not supported in this browser. Live capture is required for check-in.");
      setCameraOpen(true);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false
      });
      setCameraStream(stream);
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      });
    } catch {
      setCameraError("Camera permission denied or unavailable. Live capture is required for check-in.");
      setCameraOpen(true);
    }
  }

  function capturePhoto(): void {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 480;
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(video, 0, 0, width, height);
    canvas.toBlob((blob) => {
      if (!blob) { setCameraError("Failed to capture photograph."); return; }
      const url = URL.createObjectURL(blob);
      const file = new File([blob], `site-checkin-${Date.now()}.jpg`, { type: "image/jpeg" });
      if (capturedPhotoUrl) URL.revokeObjectURL(capturedPhotoUrl);
      setCapturedPhotoUrl(url);
      setCheckInFile(file);
      setUploadedCheckInEvidenceId(null);
      stopCamera();
    }, "image/jpeg", 0.92);
  }

  function retakePhoto(): void {
    if (capturedPhotoUrl) URL.revokeObjectURL(capturedPhotoUrl);
    setCapturedPhotoUrl(null);
    setCheckInFile(null);
    setUploadedCheckInEvidenceId(null);
    void openCamera();
  }

  function closeCamera(): void {
    stopCamera();
    if (capturedPhotoUrl) URL.revokeObjectURL(capturedPhotoUrl);
    setCapturedPhotoUrl(null);
    setCheckInFile(null);
    setCameraOpen(false);
    setCameraError(null);
  }

  async function openVisitModal(visit: AuditorVisit): Promise<void> {
    setSelectedVisit(visit);
    setCheckInFile(null);
    if (capturedPhotoUrl) URL.revokeObjectURL(capturedPhotoUrl); setCapturedPhotoUrl(null);
    setUploadedCheckInEvidenceId(null);
    setMessage(null);
    try {
      const status = await getCheckinStatus(visit.id);
      const pendingIn = status.pendingEvidence?.find((e) => e.evidenceType === "check_in");
      if (!visit.checkInAt && pendingIn) setUploadedCheckInEvidenceId(pendingIn.id);
    } catch {
      // keep modal usable; upload/confirm will surface errors
    }
  }

  async function loadInspectionDetail(inspectionId: number): Promise<void> {
    const requestId = ++detailRequestSeq.current;
    setInspectionDetail(null);
    setDetailFeedback(null);
    setSubmitConfirmOpen(false);
    setMessage(null);
    try {
      const [items, findings, evidence] = await Promise.all([
        getInspectionItems(inspectionId),
        listFindings(inspectionId),
        listEvidenceRegister(inspectionId)
      ]);
      if (requestId !== detailRequestSeq.current) return;
      setInspectionDetail({ items, findings, evidence });
    } catch (detailError) {
      if (requestId !== detailRequestSeq.current) return;
      loadedDetailIdRef.current = null;
      setMessage(errorMessage(detailError));
    }
  }

  function openInspection(inspection: AuditorInspection): void {
    setSelectedInspection(inspection);
    setInspectionDetail(null);
    setDetailNotFound(false);
    setPhotoPreviewUrl(null);
    setFindingEditor(null);
    setDetailFeedback(null);
    setSubmitConfirmOpen(false);
    setMessage(null);
    onOpenInspection?.(inspection.id);
  }

  function focusAttendance(): void {
    document.getElementById("site-attendance")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function continueInspectionForVisit(visit: AuditorVisit): void {
    const existing = inspections.find((item) => item.visitId === visit.id);
    if (existing) { openInspection(existing); return; }
    void (async () => {
      try {
        if (!existing) await handleStartInspection(visit);
        const result = await getAuditorInspections();
        const inspectionForVisit = result.items.find((item) => item.visitId === visit.id);
        if (inspectionForVisit) openInspection(inspectionForVisit);
      } catch (startError) {
        setMessage(errorMessage(startError));
      }
    })();
  }

  function closeInspectionDetail(): void {
    detailRequestSeq.current += 1;
    loadedDetailIdRef.current = null;
    setSelectedInspection(null);
    setInspectionDetail(null);
    setDetailNotFound(false);
    setPhotoPreviewUrl(null);
    setFindingEditor(null);
    setDetailFeedback(null);
    setSubmitConfirmOpen(false);
    setMessage(null);
    onCloseInspection?.();
  }

  async function handleStartInspection(visit: AuditorVisit): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      const result = await startInspection({ siteId: visit.siteId, inspectionDate: visit.plannedStart.slice(0, 10) });
      setMessage(result.message ?? (result.reused ? "Existing inspection opened." : "Inspection started."));
      await load();
    } catch (startError) {
      setMessage(errorMessage(startError));
    } finally {
      setBusy(false);
    }
  }

  function requestInspectionSubmit(): void {
    if (!selectedInspection || !inspectionDetail || submitting) return;
    const issues = submissionIssues(selectedInspection, inspectionDetail);
    if (issues.length > 0) {
      setDetailFeedback({ tone: "error", text: issues.join(" ") });
      return;
    }
    setDetailFeedback(null);
    setSubmitConfirmOpen(true);
  }

  async function confirmInspectionSubmit(): Promise<void> {
    if (!selectedInspection || submitting || submitInFlightRef.current) return;
    const inspectionId = selectedInspection.id;
    submitInFlightRef.current = true;
    setSubmitting(true);
    setSubmitConfirmOpen(false);
    setDetailFeedback(null);
    try {
      const submitted = await submitInspection(inspectionId);
      const submittedAt = submitted.submittedAt ?? new Date().toISOString();
      const submittedStatus = submitted.status || "submitted";
      setInspections((current) => current.map((item) => item.id === inspectionId ? {
        ...item,
        status: submittedStatus,
        displayStatus: submittedStatus === "submitted" ? "Submitted" : item.displayStatus,
        submittedAt,
        submittedByName: item.submittedByName ?? item.auditorName
      } : item));
      setSelectedInspection((current) => current && current.id === inspectionId ? {
        ...current,
        status: submittedStatus,
        displayStatus: submittedStatus === "submitted" ? "Submitted" : current.displayStatus,
        submittedAt,
        submittedByName: current.submittedByName ?? current.auditorName
      } : current);
      setDetailFeedback({ tone: "success", text: "Inspection submitted successfully!\nAdmin and Client have been notified." });
      onInspectionSubmitted?.();
      void load();
    } catch (submitError) {
      setDetailFeedback({ tone: "error", text: errorMessage(submitError) });
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleDownloadWord(): Promise<void> {
    if (!selectedInspection || generatingWord || wordInFlightRef.current) return;
    const inspectionId = selectedInspection.id;
    wordInFlightRef.current = true;
    setGeneratingWord(true);
    setDetailFeedback(null);
    try {
      const file = await downloadInspectionDocx(inspectionId);
      const url = URL.createObjectURL(file.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      setDetailFeedback({ tone: "success", text: `Word report downloaded: ${file.filename}` });
    } catch (downloadError) {
      setDetailFeedback({ tone: "error", text: errorMessage(downloadError) });
    } finally {
      wordInFlightRef.current = false;
      setGeneratingWord(false);
    }
  }

  async function handleAddFinding(): Promise<void> {
    if (!selectedInspection || !findingForm.title.trim()) { setMessage("Finding title is required."); return; }
    setBusy(true);
    try {
      await addFinding(selectedInspection.id, {
        title: findingForm.title.trim(),
        description: findingForm.description.trim(),
        comments: findingForm.comments.trim(),
        severity: findingForm.severity,
        manualStatus: findingForm.status.replace(/\s+/g, " ").trim() || null
      });
      setFindingForm({ title: "", description: "", comments: "", severity: "medium", status: "" });
      setMessage("Finding saved.");
      await loadInspectionDetail(selectedInspection.id);
    } catch (findingError) {
      setMessage(errorMessage(findingError));
    } finally {
      setBusy(false);
    }
  }

  function openFindingEditor(entry: EvidenceRegisterEntry, finding: Finding | null, photoNumber: number): void {
    setMessage(null);
    setFindingEditor({
      evidenceId: entry.id,
      findingId: finding?.id ?? null,
      photoNumber,
      title: finding?.title ?? "",
      description: finding?.description ?? "",
      comments: finding?.comments ?? entry.remark ?? "",
      severity: finding?.severity ?? "medium",
      status: finding?.manualStatus ?? finding?.status ?? ""
    });
  }

  function closeFindingEditor(): void {
    if (findingEditorSaving) return;
    setFindingEditor(null);
  }

  async function handleSaveFindingEditor(): Promise<void> {
    if (!selectedInspection || !findingEditor) return;
    if (!findingEditor.title.trim()) { setMessage("Finding title is required."); return; }
    if (!findingEditor.description.trim()) { setMessage("Finding description is required."); return; }
    setFindingEditorSaving(true);
    setMessage(null);
    try {
      const findingInput = {
        title: findingEditor.title.trim(),
        description: findingEditor.description.trim(),
        comments: findingEditor.comments.trim(),
        severity: findingEditor.severity,
        manualStatus: findingEditor.status.replace(/\s+/g, " ").trim() || null
      };
      if (findingEditor.findingId !== null) {
        await updateFinding(findingEditor.findingId, findingInput);
      } else {
        await addFindingForEvidence(selectedInspection.id, findingEditor.evidenceId, findingInput);
      }
      setFindingEditor(null);
      await loadInspectionDetail(selectedInspection.id);
      setMessage(findingEditor.findingId !== null ? "Finding updated." : "Finding added to photograph.");
    } catch (editorError) {
      setMessage(errorMessage(editorError));
    } finally {
      setFindingEditorSaving(false);
    }
  }

  async function handleUploadEvidence(): Promise<void> {
    if (!selectedInspection || !evidenceFile) { setMessage("Choose a photograph to upload."); return; }
    setBusy(true);
    setMessage("Uploading inspection photograph...");
    try {
      const position = await currentPosition();
      await uploadInspectionEvidence(selectedInspection.id, {
        file: evidenceFile,
        captureMethod: "camera",
        description: "Auditor inspection photograph",
        browserLatitude: position?.latitude ?? null,
        browserLongitude: position?.longitude ?? null,
        browserAccuracy: position?.accuracy ?? null,
        browserCaptureTimestamp: new Date().toISOString()
      });
      setEvidenceFile(null);
      setMessage("Photograph uploaded and registered.");
      await loadInspectionDetail(selectedInspection.id);
    } catch (uploadError) {
      setMessage(errorMessage(uploadError));
    } finally {
      setBusy(false);
    }
  }

  async function handleScheduleVisit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await createVisit({
        siteId: Number(visitForm.siteId),
        employeeId: Number(visitForm.employeeId),
        plannedStart: new Date(visitForm.plannedStart).toISOString(),
        plannedEnd: new Date(visitForm.plannedEnd).toISOString(),
        purpose: visitForm.purpose || null
      });
      setVisitForm({ employeeId: "", siteId: "", plannedStart: "", plannedEnd: "", purpose: "" });
      setMessage("Site visit scheduled.");
      await load();
    } catch (scheduleError) {
      setMessage(errorMessage(scheduleError));
    } finally {
      setBusy(false);
    }
  }

  function downloadAdminAttendance(): void {
    const header = ["Date", "Auditor", "Client", "Site", "Check-in", "Check-out", "Duration (minutes)", "Status"];
    const rows = filteredAdminAttendance.map((item) => [
      item.checkInAt.slice(0, 10),
      item.auditorName,
      item.clientName,
      item.siteName,
      item.checkInAt,
      item.checkOutAt ?? "",
      String(item.durationMinutes),
      item.attendanceStatus
    ]);
    const csv = [header, ...rows].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `sam-admin-attendance-${isoDay(new Date())}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const kpis = section === "dashboard" && dashboard ? [
    { label: "Total Assigned Sites", value: dashboard.totalAssignedSites, hint: "Active sites assigned to you." },
    { label: "Today's Scheduled Visits", value: dashboard.todayScheduledVisits, hint: "Non-cancelled visits scheduled for today in IST." },
    { label: "Completed Inspections", value: dashboard.completedInspections, hint: `Submitted or amended inspections. ${dashboard.completedVisits} visit(s) have completed attendance.` },
    { label: "Pending Inspections", value: dashboard.pendingInspections, hint: `Draft inspections (${dashboard.inProgressInspections} in progress).` },
    { label: "Checked In", value: dashboard.checkedIn, hint: "Today's visits with a recorded check-in." },
    { label: "Not Checked In", value: dashboard.notCheckedIn, hint: "Today's non-cancelled visits without a check-in." },
    { label: "Total Working Hours (This Month)", value: dashboard.totalWorkingHours, hint: "Check-in to check-out duration for the current IST month." }
  ] : [];

  const inspectionDetailActive = section === "inspections" && detailInspectionId !== null;
  const inspectionAlreadySubmitted = selectedInspection?.status === "submitted" || selectedInspection?.displayStatus === "Submitted";
  const inspectionSiteLocation = selectedInspection ? visits.find((visit) => visit.id === selectedInspection.visitId)?.siteLocation ?? "" : "";
  const evidenceLocation = inspectionSiteLocation || selectedInspection?.siteName || "";

  const adminKpis = section === "admin" && admin ? [
    { label: "Total Auditors", value: admin.totalAuditors },
    { label: "Active Auditors", value: admin.activeAuditors },
    { label: "Assigned Inspections", value: admin.assignedInspections },
    { label: "Ongoing Inspections", value: admin.ongoingInspections },
    { label: "Completed Inspections", value: admin.completedInspections },
    { label: "Pending Submissions", value: admin.pendingSubmissions }
  ] : [];
  const calendarHeading = calendarView === "month"
    ? formatIstMonthYear(calendarMonth)
    : calendarView === "week"
      ? `${formatShortIstDay(selectedWeekDays[0] ?? selectedCalendarDay)} – ${formatIstDay(selectedWeekDays[6] ?? selectedCalendarDay, { day: "numeric", month: "short", year: "numeric" })}`
      : formatFullIstDay(selectedCalendarDay);

  function openCalendarVisit(visit: AuditorVisit): void {
    setSelectedVisit(visit);
    setCheckInFile(null);
    setUploadedCheckInEvidenceId(null);
    setMessage(null);
  }

  function selectCalendarDay(dayKey: string): void {
    setSelectedCalendarDay(dayKey);
    if (dayKey.slice(0, 7) !== calendarMonth) setCalendarMonth(dayKey.slice(0, 7));
  }

  function navigateCalendar(direction: -1 | 1): void {
    if (calendarView === "month") {
      const nextMonth = shiftIstMonth(calendarMonth, direction);
      const day = Math.min(Number(selectedCalendarDay.slice(8, 10)), daysInIstMonth(nextMonth));
      setCalendarMonth(nextMonth);
      setSelectedCalendarDay(`${nextMonth}-${String(day).padStart(2, "0")}`);
      return;
    }
    const nextDay = shiftIstDay(selectedCalendarDay, direction * (calendarView === "week" ? 7 : 1));
    setSelectedCalendarDay(nextDay);
    setCalendarMonth(nextDay.slice(0, 7));
  }

  function goToTodayIst(): void {
    const key = todayIstKey();
    setSelectedCalendarDay(key);
    setCalendarMonth(key.slice(0, 7));
  }

  return (
    <div className="sam-auditor-page adash">
      {!inspectionDetailActive ? (
        <header className="adash-hero auditor-dashboard-header">
          <div className="adash-hero-copy">
            <p className="adash-eyebrow">{section === "admin" ? "Auditor monitoring" : section === "calendar" ? "Auditor calendar" : section === "clients" ? "Assigned clients & sites" : section === "inspections" ? "My inspections" : "Auditor dashboard"}</p>
            <h1>{section === "admin" ? "Auditor Monitoring" : section === "calendar" ? "Auditor Calendar" : section === "clients" ? "Assigned Clients & Sites" : section === "inspections" ? "My Inspections" : "Auditor Dashboard"}</h1>
            <p className="adash-sub">
              {section === "admin"
                ? "Monitor auditor schedules, attendance, check-in evidence and inspection progress."
                : section === "calendar"
                  ? "Manage your assigned site visits, monitor attendance and track inspection progress."
                  : section === "clients"
                    ? "View your accessible clients, explore registered sites and manage your assigned audit locations."
                    : section === "inspections"
                      ? "Track your assigned inspections, update inspection progress, review attendance and access completed inspection reports."
                      : "Manage your assigned visits, site check-ins, inspections and attendance."}
            </p>
          </div>
        </header>
      ) : null}

      {error ? (
        <section className="sam-card sam-auditor-error" role="alert">
          <div className="sam-auditor-error-row">
            <div>
              <strong>Unable to load this section.</strong>
              <p>{error}</p>
            </div>
            <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => void load()}>Retry</button>
          </div>
        </section>
      ) : null}
      {message ? <section className="sam-card sam-auditor-message" role="status">{message}</section> : null}
      {loading && !inspectionDetailActive ? <section className="sam-card sam-auditor-loading"><span className="sam-auditor-spinner" /> Loading...</section> : null}

      {!loading && section === "dashboard" && dashboard ? (
        <>
          <section className="sam-auditor-kpi-grid">
            {kpis.map((kpi) => (
              <button key={kpi.label} type="button" className="sam-auditor-kpi" title={kpi.hint} onClick={() => {
                if (kpi.label === "Total Assigned Sites" || kpi.label === "My Assigned Sites") onNavigate("clients");
                else if (kpi.label.includes("Inspection")) onNavigate("inspections");
                else if (kpi.label.includes("Working Hours") || kpi.label.includes("Checked") || kpi.label.includes("Not Checked")) focusAttendance();
                else onNavigate("calendar");
              }}>
                <span>{kpi.label === "Total Working Hours (This Month)" ? formatWorkingHours(Number(kpi.value)) : kpi.value}</span>
                <small>{kpi.label}</small>
              </button>
            ))}
          </section>

          <SiteAttendance onContinueInspection={continueInspectionForVisit} />

          <section className="sam-card sam-auditor-section">
            <div className="sam-auditor-section-head">
              <h2>Visit History</h2>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={focusAttendance}>View attendance</button>
            </div>
            {dashboard.todaySchedule.filter((v) => v.checkOutAt).length === 0 ? (
              <p className="sam-muted">Completed visits will appear here after check-out.</p>
            ) : (
              <div className="sam-auditor-table-wrap">
                <table className="sam-auditor-table">
                  <thead><tr><th>Client</th><th>Site</th><th>Check-in</th><th>Check-out</th><th>Duration</th><th>Status</th></tr></thead>
                  <tbody>
                    {dashboard.todaySchedule.filter((v) => v.checkOutAt).map((visit) => (
                      <tr key={`history-${visit.id}`}>
                        <td>{visit.clientName}</td>
                        <td>{visit.siteName}</td>
                        <td>{visit.checkInAt ? `${formatDate(visit.checkInAt)} ${formatTime(visit.checkInAt)}` : "-"}</td>
                        <td>{visit.checkOutAt ? `${formatDate(visit.checkOutAt)} ${formatTime(visit.checkOutAt)}` : "-"}</td>
                        <td>{(() => {
                          const start = parseTimestamp(visit.checkInAt);
                          const end = parseTimestamp(visit.checkOutAt);
                          return start && end ? formatDuration(Math.round((end.getTime() - start.getTime()) / 60000)) : "-";
                        })()}</td>
                        <td><span className="sam-auditor-status sam-auditor-status-completed">Completed</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="sam-card sam-auditor-section">
            <div className="sam-auditor-section-head">
              <h2>My Inspections</h2>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => onNavigate("inspections")}>View all</button>
            </div>
            {inspections.length === 0 ? (
              <div className="sam-auditor-empty"><h3>No inspections assigned</h3><p>Inspections will appear here when visits are scheduled.</p></div>
            ) : (
              <div className="sam-auditor-three-col">
                {[
                  { label: "Pending", items: inspections.filter((item) => item.displayStatus === "Draft" || item.displayStatus === "Scheduled") },
                  { label: "In Progress", items: inspections.filter((item) => item.displayStatus === "In Progress") },
                  { label: "Completed", items: inspections.filter((item) => ["Submitted", "Under Review", "Approved", "Completed"].includes(item.displayStatus)) }
                ].map((group) => (
                  <article key={group.label} className="sam-card sam-auditor-section">
                    <h3>{group.label} ({group.items.length})</h3>
                    {group.items.length === 0 ? <p className="sam-muted">None</p> : (
                      <ul className="sam-auditor-activity">
                        {group.items.slice(0, 4).map((inspection) => (
                          <li key={inspection.id}>
                            <div><strong>{inspection.siteName}</strong><p>{inspection.clientName} · {inspection.inspectionType || "Inspection"}</p><small>{formatDate(inspection.inspectionDate)} · {inspection.displayStatus}</small></div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="sam-card sam-auditor-section">
            <div className="sam-auditor-section-head">
              <h2>My Assigned Sites</h2>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => onNavigate("clients")}>View Site Details</button>
            </div>
            <p className="sam-muted">{dashboard.totalAssignedSites} site(s) assigned to you.</p>
          </section>

          <section className="sam-auditor-two-col">
            <article className="sam-card sam-auditor-section">
              <h2>Recent Activity</h2>
              {dashboard.recentActivity.length === 0 ? (
                <div className="sam-auditor-empty"><h3>No recent activity</h3><p>Check-ins, check-outs and inspection updates will appear here.</p></div>
              ) : (
                <ul className="sam-auditor-activity">
                  {dashboard.recentActivity.map((activity, index) => (
                    <li key={`${activity.type}-${index}`}>
                      <span className={`sam-auditor-activity-dot sam-auditor-activity-${activity.type}`} />
                      <div>
                        <strong>{activity.title}</strong>
                        <p>{activity.detail}</p>
                        {activity.status ? <small>{activity.status}</small> : null}
                      </div>
                      <time>{formatDate(activity.at)} · {formatTime(activity.at)}</time>
                    </li>
                  ))}
                </ul>
              )}
            </article>
            <article className="sam-card sam-auditor-section">
              <div className="sam-quick-action-head">
                <div>
                  <h2>Quick Actions</h2>
                  <p className="sam-muted">Access your daily audit activities and important tools.</p>
                </div>
              </div>
              <div className="sam-quick-action-list">
                <button type="button" className="sam-quick-action-row" onClick={() => onNavigate("calendar")}>
                  <span className="sam-quick-action-icon"><CalendarDays size={18} /></span>
                  <span className="sam-quick-action-row-copy">
                    <strong>View Calendar</strong>
                    <small>View your upcoming and scheduled site visits.</small>
                  </span>
                </button>
                <button type="button" className="sam-quick-action-row" onClick={() => focusAttendance()}>
                  <span className="sam-quick-action-icon"><Camera size={18} /></span>
                  <span className="sam-quick-action-row-copy">
                    <strong>Site Attendance</strong>
                    <small>Manage site check-in, departure photographs and attendance.</small>
                    {dashboard ? <span className="sam-quick-action-row-meta">{dashboard.checkedIn > 0 ? "Checked In" : "Not Checked In"}</span> : null}
                  </span>
                </button>
                <button type="button" className="sam-quick-action-row" onClick={() => onNavigate("inspections")}>
                  <span className="sam-quick-action-icon"><ClipboardCheck size={18} /></span>
                  <span className="sam-quick-action-row-copy">
                    <strong>My Inspections</strong>
                    <small>Continue inspections and manage your assigned inspection tasks.</small>
                    {dashboard && dashboard.pendingInspections > 0 ? <span className="sam-quick-action-row-meta">{dashboard.pendingInspections} pending</span> : null}
                  </span>
                </button>
                <button type="button" className="sam-quick-action-row" onClick={() => onNavigate("clients")}>
                  <span className="sam-quick-action-icon"><Building2 size={18} /></span>
                  <span className="sam-quick-action-row-copy">
                    <strong>My Assigned Sites</strong>
                    <small>View your assigned clients, sites and site information.</small>
                    {dashboard && dashboard.totalAssignedSites > 0 ? <span className="sam-quick-action-row-meta">{dashboard.totalAssignedSites} sites</span> : null}
                  </span>
                </button>
                <button type="button" className="sam-quick-action-row" onClick={() => setNotificationOpen(true)}>
                  <span className="sam-quick-action-icon"><Bell size={18} /></span>
                  <span className="sam-quick-action-row-copy">
                    <strong>Notifications</strong>
                    <small>View important updates, findings and visit notifications.</small>
                    {notifications.filter((n) => !n.isRead).length > 0 ? <span className="sam-quick-action-row-meta">{notifications.filter((n) => !n.isRead).length} unread</span> : null}
                  </span>
                </button>
              </div>
            </article>
          </section>
        </>
      ) : null}

      {!loading && section === "calendar" ? (
        <section className="sam-card sam-auditor-section sam-auditor-calendar-section">
          <div className="sam-auditor-calendar-head">
            <div>
              <h2>{calendarHeading}</h2>
              <p>Your assigned site visits · times shown in Asia/Kolkata</p>
            </div>
            <div className="sam-auditor-calendar-controls">
              <div className="sam-auditor-view-switch" role="group" aria-label="Calendar view">
                <button type="button" aria-pressed={calendarView === "day"} className={calendarView === "day" ? "sam-btn-primary sam-btn-xs" : "sam-btn-secondary sam-btn-xs"} onClick={() => setCalendarView("day")}>Day</button>
                <button type="button" aria-pressed={calendarView === "week"} className={calendarView === "week" ? "sam-btn-primary sam-btn-xs" : "sam-btn-secondary sam-btn-xs"} onClick={() => setCalendarView("week")}>Week</button>
                <button type="button" aria-pressed={calendarView === "month"} className={calendarView === "month" ? "sam-btn-primary sam-btn-xs" : "sam-btn-secondary sam-btn-xs"} onClick={() => setCalendarView("month")}>Month</button>
              </div>
              <div className="sam-auditor-calendar-nav" role="group" aria-label="Calendar navigation">
                <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => navigateCalendar(-1)}>{"\u2190 Previous"}</button>
                <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={goToTodayIst}>Today</button>
                <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => navigateCalendar(1)}>Next →</button>
              </div>
            </div>
          </div>
          <div className="sam-auditor-filter-bar" role="group" aria-label="Calendar filters">
            {CALENDAR_FILTERS.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                aria-pressed={calendarFilter === key}
                className={calendarFilter === key ? "sam-auditor-filter-chip active" : "sam-auditor-filter-chip"}
                onClick={() => setCalendarFilter(key)}
              >
                {label} <span className="sam-auditor-filter-count">{calendarFilterCounts[key]}</span>
              </button>
            ))}
          </div>
          {calendarView === "month" ? (
            <div className="sam-auditor-calendar-scroll">
              <div className="sam-auditor-calendar-grid sam-auditor-calendar-weekdays">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => <div key={day}>{day}</div>)}
              </div>
              <div className="sam-auditor-calendar-grid">
                {calendarDays.map((day) => {
                  const visibleEvents = expandedCalendarDay === day.key ? day.visits : day.visits.slice(0, 2);
                  const hiddenCount = day.visits.length - visibleEvents.length;
                  return (
                    <div key={day.key} className={`sam-auditor-calendar-day ${day.inMonth ? "" : "outside"} ${day.isToday ? "today" : ""} ${selectedCalendarDay === day.key ? "selected" : ""}`}>
                      <button type="button" className="sam-auditor-calendar-date" aria-label={`Select ${formatFullIstDay(day.key)}`} onClick={() => selectCalendarDay(day.key)}>
                        <span>{Number(day.key.slice(8, 10))}</span>
                        {day.isToday ? <small>Today</small> : null}
                      </button>
                      <div className="sam-auditor-calendar-events">
                        {visibleEvents.map((visit) => <CalendarVisitChip key={visit.id} visit={visit} onOpen={openCalendarVisit} />)}
                        {hiddenCount > 0 ? (
                          <button type="button" className="sam-auditor-calendar-more" aria-label={`Show all visits on ${formatFullIstDay(day.key)}`} onClick={() => setExpandedCalendarDay(expandedCalendarDay === day.key ? null : day.key)}>
                            +{hiddenCount} more
                          </button>
                        ) : null}
                        {day.visits.length === 0 ? <span className="sam-auditor-calendar-empty">No visits</span> : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : calendarView === "week" ? (
            <div className="sam-auditor-calendar-week">
              {selectedWeekDays.map((dayKey) => {
                const dayVisits = selectedWeekVisitsByDay.get(dayKey) ?? [];
                return (
                  <article key={dayKey} className={`sam-auditor-calendar-week-day ${dayKey === todayKey ? "today" : ""} ${dayKey === selectedCalendarDay ? "selected" : ""}`}>
                    <button type="button" className="sam-auditor-week-day" aria-label={`Select ${formatFullIstDay(dayKey)}`} onClick={() => selectCalendarDay(dayKey)}>
                      <strong>{formatIstDay(dayKey, { weekday: "short" })}</strong>
                      <span>{formatIstDay(dayKey, { day: "numeric", month: "short" })}</span>
                    </button>
                    <div className="sam-auditor-week-events">
                      {dayVisits.length ? dayVisits.map((visit) => <CalendarVisitCard key={visit.id} visit={visit} onOpen={openCalendarVisit} compact />) : <p className="sam-muted">No visits</p>}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : selectedDayVisibleVisits.length ? (
            <div className="sam-auditor-day-timeline">
              {selectedDayVisibleVisits.map((visit) => <CalendarVisitCard key={visit.id} visit={visit} onOpen={openCalendarVisit} />)}
            </div>
          ) : (
            <div className="sam-auditor-empty">
              <div className="sam-auditor-empty-icon" aria-hidden="true">📅</div>
              <h3>No visits scheduled</h3>
              <p>No visits are scheduled for this day.</p>
            </div>
          )}
          <section className="sam-card sam-auditor-section sam-auditor-calendar-summary">
            <div className="sam-auditor-section-head">
              <h2>Selected Day Summary</h2>
              <span className="sam-muted">{formatFullIstDay(selectedCalendarDay)}</span>
            </div>
            <div className="sam-auditor-kpi-grid">
              <article className="sam-auditor-kpi"><span>{selectedDayVisits.length}</span><small>Total Scheduled</small></article>
              <article className="sam-auditor-kpi"><span>{selectedDayVisits.filter((v) => v.calendarStatus === "scheduled").length}</span><small>Upcoming</small></article>
              <article className="sam-auditor-kpi"><span>{selectedDayVisits.filter((v) => v.calendarStatus === "completed").length}</span><small>Completed</small></article>
              <article className="sam-auditor-kpi"><span>{selectedDayVisits.filter((v) => v.calendarStatus === "in_progress").length}</span><small>In Progress</small></article>
              <article className="sam-auditor-kpi"><span>{selectedDayVisits.filter((v) => v.calendarStatus === "missed").length}</span><small>Missed</small></article>
              <article className="sam-auditor-kpi"><span>{selectedDayVisits.filter((v) => v.calendarStatus === "cancelled").length}</span><small>Cancelled</small></article>
            </div>
            {selectedDayVisits.length === 0 ? (
              <div className="sam-auditor-empty">
                <div className="sam-auditor-empty-icon" aria-hidden="true">📅</div>
                <h3>No visits scheduled</h3>
                <p>No visits are scheduled for this day.</p>
              </div>
            ) : (
              <div className="sam-auditor-visit-card-list">
                {selectedDayVisits.map((visit) => <CalendarVisitCard key={visit.id} visit={visit} onOpen={openCalendarVisit} />)}
              </div>
            )}
          </section>
        </section>
      ) : null}

      {!loading && section === "clients" ? (
        <section className="sam-auditor-clients">
          <section className="sam-card sam-auditor-section">
            <div className="sam-auditor-section-head">
              <h2>Client & Site Directory</h2>
            </div>
            <div className="sam-auditor-kpi-grid">
              <article className="sam-auditor-kpi"><span>{clients.length}</span><small>Total Assigned Clients</small></article>
              <article className="sam-auditor-kpi"><span>{clients.reduce((sum, client) => sum + client.sites.length, 0)}</span><small>Total Accessible Sites</small></article>
              <article className="sam-auditor-kpi"><span>{clients.filter((client) => client.clientStatus === "Active").length}</span><small>Active Clients</small></article>
              <article className="sam-auditor-kpi"><span>{clients.filter((client) => client.clientStatus !== "Active").length}</span><small>Inactive Clients</small></article>
            </div>
            <div className="sam-auditor-filters">
              <input
                placeholder="Search clients, IDs, sites"
                value={clientSearch}
                onChange={(event) => setClientSearch(event.target.value)}
                aria-label="Search clients"
              />
              <select value={clientStatusFilter} onChange={(event) => setClientStatusFilter(event.target.value as "all" | "active" | "inactive")} aria-label="Client status filter">
                <option value="all">All clients</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => { setClientSearch(""); setClientStatusFilter("all"); }}>Clear search</button>
            </div>
            <p className="sam-muted">{filteredClients.length} client(s) found.</p>
          </section>

          {filteredClients.length === 0 ? (
            <div className="sam-card sam-auditor-empty"><h3>No clients found</h3><p>Try a different search or filter.</p></div>
          ) : filteredClients.map((client) => {
            const expanded = expandedClients.has(client.clientId);
            return (
            <article key={client.clientId} className="sam-card sam-auditor-client-card">
              <div className="sam-auditor-client-head">
                <div>
                  <h2>{client.clientName}</h2>
                  <p>Client ID: {client.clientId} · {client.siteCount} registered {client.siteCount === 1 ? "site" : "sites"} · {client.clientStatus}</p>
                </div>
                <span className={`sam-auditor-status sam-auditor-status-${statusKey(client.clientStatus)}`}>{client.clientStatus}</span>
              </div>
              <div className="sam-auditor-client-meta">
                <span><strong>Company:</strong> {client.clientName}</span>
                <span><strong>Contact:</strong> {client.clientPhone || "Not recorded"}</span>
                <span><strong>Email:</strong> {client.clientEmail || "Not recorded"}</span>
                <span><strong>Address:</strong> {client.clientAddress || "Not recorded"}</span>
              </div>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => {
                const next = new Set(expandedClients);
                if (next.has(client.clientId)) next.delete(client.clientId); else next.add(client.clientId);
                setExpandedClients(next);
              }}>{expanded ? "Collapse sites" : "Expand sites"}</button>
              {expanded ? (
                <div className="sam-auditor-site-list">
                  {client.sites.map((site) => (
                    <article key={site.siteId} className="sam-auditor-site">
                      <div>
                        <strong>{site.siteName}</strong>
                        <p>Site ID: {site.siteId} · {client.assignedInspectionType || "Inspection"}</p>
                        <p>{site.siteAddress || "Address not recorded"}</p>
                        <p>Assignment: {client.clientStatus === "Active" ? "Active" : "Inactive client"}</p>
                        <p>Next visit: {site.nextVisitAt ? `${formatDate(site.nextVisitAt)} ${formatTime(site.nextVisitAt)}` : "None"}</p>
                        <p>Attendance: {attendance.filter((item) => item.siteName === site.siteName).length} record(s)</p>
                        <p>Inspections: {inspections.filter((item) => item.siteId === site.siteId).length} total</p>
                      </div>
                      <div className="sam-auditor-actions">
                        <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setSelectedSiteDetail({ clientId: client.clientId, siteId: site.siteId })}>View Site Details</button>
                        <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => onNavigate("calendar")}>View Upcoming Visits</button>
                        <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => { onNavigate("dashboard"); window.setTimeout(focusAttendance, 0); }}>Open Site Attendance</button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : null}
            </article>
            );
          })}
        </section>
      ) : null}

      {selectedSiteDetail ? (() => {
        const client = clients.find((item) => item.clientId === selectedSiteDetail.clientId);
        const site = client?.sites.find((item) => item.siteId === selectedSiteDetail.siteId);
        if (!client || !site) return null;
        const siteVisits = visits.filter((item) => item.siteId === site.siteId);
        const siteAttendance = attendance.filter((item) => item.siteName === site.siteName);
        const siteInspections = inspections.filter((item) => item.siteId === site.siteId);
        return (
          <div className="sam-auditor-modal-backdrop" role="presentation" onClick={() => setSelectedSiteDetail(null)}>
            <section className="sam-auditor-modal" role="dialog" aria-modal="true" aria-label="Site details" onClick={(event) => event.stopPropagation()}>
              <div className="sam-auditor-section-head">
                <div><h2>Site Details</h2><p>{site.siteName}</p></div>
                <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setSelectedSiteDetail(null)}>Close</button>
              </div>
              <div className="sam-auditor-detail-grid">
                <p><strong>Site name:</strong> {site.siteName}</p>
                <p><strong>Site ID:</strong> {site.siteId}</p>
                <p><strong>Parent client:</strong> {client.clientName}</p>
                <p><strong>Site address:</strong> {site.siteAddress || "Not recorded"}</p>
                <p><strong>Inspection type:</strong> {client.assignedInspectionType || "Inspection"}</p>
                <p><strong>Coordinates:</strong> {site.latitude !== null && site.longitude !== null ? `${site.latitude}, ${site.longitude}` : "Not registered"}</p>
              </div>
              <h3>Scheduled Visits</h3>
              {siteVisits.length === 0 ? <p className="sam-muted">No visits recorded.</p> : (
                <div className="sam-auditor-visit-card-list">
                  {siteVisits.map((visit) => (
                    <article key={visit.id} className="sam-auditor-visit-card">
                      <div>
                        <strong>{formatDate(visit.plannedStart)} {formatTime(visit.plannedStart)} - {formatTime(visit.plannedEnd)}</strong>
                        <p>{visit.purpose || "Inspection"}</p>
                        <span className={`sam-auditor-status sam-auditor-status-${statusKey(visit.calendarStatus)}`}>{visit.calendarStatus}</span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
              <h3>Attendance</h3>
              {siteAttendance.length === 0 ? <p className="sam-muted">No attendance records.</p> : (
                <div className="sam-auditor-visit-card-list">
                  {siteAttendance.map((item) => (
                    <article key={item.checkinEventId} className="sam-auditor-visit-card">
                      <div>
                        <p><strong>Check-in:</strong> {formatDate(item.checkInAt)} {formatTime(item.checkInAt)}</p>
                        <p><strong>Check-out:</strong> {item.checkOutAt ? `${formatDate(item.checkOutAt)} ${formatTime(item.checkOutAt)}` : "Not recorded"}</p>
                        <p><strong>Working hours:</strong> {formatDuration(item.durationMinutes)}</p>
                      </div>
                    </article>
                  ))}
                </div>
              )}
              <h3>Inspections</h3>
              {siteInspections.length === 0 ? <p className="sam-muted">No inspections recorded.</p> : (
                <div className="sam-auditor-visit-card-list">
                  {siteInspections.map((inspection) => (
                    <article key={inspection.id} className="sam-auditor-visit-card">
                      <div>
                        <strong>Inspection #{inspection.id}</strong>
                        <p>{inspection.displayStatus} · {formatDate(inspection.inspectionDate)}</p>
                      </div>
                      <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => { setSelectedSiteDetail(null); openInspection(inspection); }}>View Inspection</button>
                    </article>
                  ))}
                </div>
              )}
              <div className="sam-auditor-actions">
                <button type="button" className="sam-btn-secondary" onClick={() => { setSelectedSiteDetail(null); onNavigate("calendar"); }}>View Upcoming Visits</button>
                <button type="button" className="sam-btn-primary" onClick={() => { setSelectedSiteDetail(null); onNavigate("dashboard"); window.setTimeout(focusAttendance, 0); }}>Open Site Attendance</button>
              </div>
            </section>
          </div>
        );
      })() : null}

      {inspectionDetailActive ? (
        <div className="sam-inspection-detail-page">
          {loading || (selectedInspection && !inspectionDetail && !detailNotFound) ? (
            <section className="sam-card sam-inspection-detail-loading" role="status"><span className="sam-auditor-spinner" /> Loading inspection details...</section>
          ) : null}
          {detailNotFound ? (
            <section className="sam-card sam-inspection-detail-empty" role="alert">
              <h2>Inspection not available</h2>
              <p>This inspection could not be found or you do not have access to it.</p>
              <button type="button" className="sam-btn-secondary" onClick={closeInspectionDetail}>Back to My Inspections</button>
            </section>
          ) : null}
          {selectedInspection && inspectionDetail ? (
            <>
              <section className="sam-card sam-inspection-detail-header">
                <button type="button" className="sam-inspection-detail-back" onClick={closeInspectionDetail}>{"\u2190 Back to My Inspections"}</button>
                <div className="sam-inspection-detail-header__row">
                  <div>
                    <span className="sam-inspection-detail-kicker">Inspection workspace</span>
                    <h1>Inspection {selectedInspection.id} – {selectedInspection.siteName}</h1>
                    <p>{selectedInspection.clientName} · {selectedInspection.auditorName} · {formatDate(selectedInspection.inspectionDate)}</p>
                  </div>
                  <div className="sam-inspection-detail-header__actions">
                    <span className={`sam-auditor-status sam-auditor-status-${statusKey(selectedInspection.displayStatus)}`}>{selectedInspection.displayStatus}</span>
                    <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setNotificationOpen(true)}>Notifications ({notifications.filter((n) => !n.isRead).length})</button>
                    <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => onNavigate("dashboard")}>Profile</button>
                  </div>
                </div>
              </section>

              <div className="sam-inspection-detail-grid">
                <section className="sam-card sam-inspection-detail-section">
                  <h2>Inspection Overview</h2>
                  <dl className="sam-inspection-detail-list">
                    <div><dt>Inspection ID</dt><dd>{selectedInspection.id}</dd></div>
                    <div><dt>Client</dt><dd>{selectedInspection.clientName}</dd></div>
                    <div><dt>Site</dt><dd>{selectedInspection.siteName}</dd></div>
                    <div><dt>Inspection type</dt><dd>{selectedInspection.inspectionType || "Inspection"}</dd></div>
                    <div><dt>Scheduled date</dt><dd>{formatDate(selectedInspection.inspectionDate)}</dd></div>
                    <div><dt>Assigned auditor</dt><dd>{selectedInspection.auditorName}</dd></div>
                    <div><dt>Inspection status</dt><dd>{selectedInspection.displayStatus}</dd></div>
                  </dl>
                </section>
                <section className="sam-card sam-inspection-detail-section">
                  <h2>Client & Site Information</h2>
                  <dl className="sam-inspection-detail-list">
                    <div><dt>Client details</dt><dd>{selectedInspection.clientName}</dd></div>
                    <div><dt>Site details</dt><dd>{selectedInspection.siteName}</dd></div>
                    <div><dt>Complete site address</dt><dd>{displayValue(inspectionSiteLocation)}</dd></div>
                  </dl>
                </section>
              </div>

              <section className="sam-card sam-inspection-detail-section">
                <h2>Inspection Checklist & Observations</h2>
                {inspectionDetail.items.length === 0 ? <p className="sam-muted">No checklist items recorded.</p> : (
                  <ul className="sam-inspection-detail-notes">{inspectionDetail.items.map((item) => <li key={item.id}><strong>{item.description}</strong> - {item.result}{item.notes ? ` · ${item.notes}` : ""}</li>)}</ul>
                )}
              </section>

              <section className="sam-card sam-inspection-detail-section">
                <h2>Findings</h2>
                {inspectionDetail.findings.length === 0 ? <p className="sam-muted">No findings recorded.</p> : (
                  <ul className="sam-inspection-detail-notes">{inspectionDetail.findings.map((finding) => <li key={finding.id}><strong>{finding.title}</strong> - {finding.severity} · {finding.manualStatus || finding.status}{finding.description ? ` · ${finding.description}` : ""}</li>)}</ul>
                )}
                {canManageFindings ? (
                  <div className="sam-auditor-inline-form">
                    <input value={findingForm.title} onChange={(event) => setFindingForm({ ...findingForm, title: event.target.value })} placeholder="Finding title" aria-label="Finding title" />
                    <input value={findingForm.description} onChange={(event) => setFindingForm({ ...findingForm, description: event.target.value })} placeholder="Description and recommendation" aria-label="Finding description" />
                    <input value={findingForm.comments} onChange={(event) => setFindingForm({ ...findingForm, comments: event.target.value })} placeholder="Comments" aria-label="Finding comments" />
                    <select value={findingForm.severity} onChange={(event) => setFindingForm({ ...findingForm, severity: event.target.value })} aria-label="Finding severity">
                      <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option>
                    </select>
                    <input type="text" value={findingForm.status} onChange={(event) => setFindingForm({ ...findingForm, status: event.target.value })} placeholder="Enter finding status" aria-label="Finding status" />
                    <button type="button" className="sam-btn-secondary sam-btn-xs" disabled={busy} onClick={() => void handleAddFinding()}>Add finding</button>
                  </div>
                ) : null}
              </section>

              <section className="sam-card sam-inspection-detail-section sam-inspection-detail-photos">
                <div className="sam-inspection-detail-section__head">
                  <div>
                    <h2>Photographic Evidence</h2>
                    <p className="sam-muted">{inspectionDetail.evidence.length} photograph(s) recorded for this inspection.</p>
                  </div>
                </div>
                {inspectionDetail.evidence.length === 0 ? <p className="sam-muted">No photographs uploaded.</p> : (
                  <div className="sam-evidence-card-grid">
                    {inspectionDetail.evidence.map((entry, index) => (
                      <PhotographEvidenceCard
                        key={entry.id}
                        entry={entry}
                        index={index}
                        findings={inspectionDetail.findings.filter((finding) => (entry.findingIds.length > 0 ? entry.findingIds : entry.findingId === null ? [] : [entry.findingId]).includes(finding.id))}
                        location={evidenceLocation}
                        canManageFindings={canManageFindings}
                        onPreview={setPhotoPreviewUrl}
                        onAddFinding={() => openFindingEditor(entry, null, index + 1)}
                        onEditFinding={(finding) => openFindingEditor(entry, finding, index + 1)}
                      />
                    ))}
                  </div>
                )}
                <div className="sam-auditor-inline-form">
                  <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => setEvidenceFile(event.target.files?.[0] ?? null)} aria-label="Inspection photograph" />
                  <button type="button" className="sam-btn-secondary sam-btn-xs" disabled={busy} onClick={() => void handleUploadEvidence()}>Upload photograph</button>
                </div>
              </section>

              <section className="sam-card sam-inspection-detail-section">
                <h2>Attendance Details</h2>
                <dl className="sam-inspection-detail-list">
                  <div><dt>Check-in</dt><dd>{selectedInspection.checkInAt ? `${formatDate(selectedInspection.checkInAt)} ${formatTime(selectedInspection.checkInAt)}` : "Not recorded"}</dd></div>
                  <div><dt>Check-out</dt><dd>{selectedInspection.checkOutAt ? `${formatDate(selectedInspection.checkOutAt)} ${formatTime(selectedInspection.checkOutAt)}` : "Not recorded"}</dd></div>
                  <div><dt>Working duration</dt><dd>{selectedInspection.checkInAt && selectedInspection.checkOutAt ? formatDuration(Math.round(((parseTimestamp(selectedInspection.checkOutAt)?.getTime() ?? 0) - (parseTimestamp(selectedInspection.checkInAt)?.getTime() ?? 0)) / 60000)) : "Not available"}</dd></div>
                </dl>
              </section>

              <section className="sam-card sam-inspection-detail-section">
                <h2>Submission History</h2>
                <dl className="sam-inspection-detail-list">
                  <div><dt>Status</dt><dd>{selectedInspection.displayStatus}</dd></div>
                  <div><dt>Submitted at</dt><dd>{selectedInspection.submittedAt ? `${formatDate(selectedInspection.submittedAt)} ${formatTime(selectedInspection.submittedAt)}` : "Not submitted"}</dd></div>
                  <div><dt>Submitted by</dt><dd>{displayValue(selectedInspection.submittedByName)}</dd></div>
                  <div><dt>Report</dt><dd>{selectedInspection.reportStatus || "No report generated"}</dd></div>
                </dl>
              </section>

              <section className="sam-card sam-inspection-detail-section">
                <h2>Inspection Report</h2>
                {selectedInspection.reportStatus ? <p>Report status: {selectedInspection.reportStatus}</p> : <p className="sam-muted">No report available.</p>}
              </section>

              {detailFeedback ? (
                <div className={`sam-inspection-detail-feedback sam-inspection-detail-feedback--${detailFeedback.tone}`} role={detailFeedback.tone === "error" ? "alert" : "status"}>
                  {detailFeedback.text}
                </div>
              ) : null}
              {inspectionAlreadySubmitted && detailFeedback?.tone !== "success" ? (
                <div className="sam-inspection-detail-feedback sam-inspection-detail-feedback--info" role="status">
                  This inspection has already been submitted. It is available to the Admin and Client; no further submission is required.
                </div>
              ) : null}
              <div className="sam-inspection-detail-actions">
                <button type="button" className="sam-btn-secondary" onClick={closeInspectionDetail}>Back to My Inspections</button>
                <button type="button" className="sam-btn-secondary" onClick={() => void handleDownloadWord()} disabled={generatingWord}>
                  {generatingWord ? "Generating Word Report..." : "Download Word"}
                </button>
                {inspectionAlreadySubmitted ? (
                  <button type="button" className="sam-btn-primary" disabled>Inspection Submitted</button>
                ) : (
                  <button type="button" className="sam-btn-primary" disabled={submitting} onClick={requestInspectionSubmit}>
                    {submitting ? "Submitting..." : "Submit Inspection"}
                  </button>
                )}
              </div>
              {submitConfirmOpen ? (
                <div className="sam-auditor-modal-backdrop" role="presentation" onClick={() => setSubmitConfirmOpen(false)}>
                  <section className="sam-auditor-modal" role="dialog" aria-modal="true" aria-label="Submit Inspection?" onClick={(event) => event.stopPropagation()}>
                    <div className="sam-auditor-modal__head">
                      <h2>Submit Inspection?</h2>
                      <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setSubmitConfirmOpen(false)}>Close</button>
                    </div>
                    <p>Are you sure you want to submit this inspection? The submitted inspection will become available to the Admin and Client.</p>
                    <div className="sam-auditor-modal__actions">
                      <button type="button" className="sam-btn-secondary" onClick={() => setSubmitConfirmOpen(false)}>Cancel</button>
                      <button type="button" className="sam-btn-primary" onClick={() => void confirmInspectionSubmit()}>Confirm Submission</button>
                    </div>
                  </section>
                </div>
              ) : null}
            </>
          ) : null}
          {photoPreviewUrl ? (
            <div className="sam-auditor-photo-lightbox" onClick={() => setPhotoPreviewUrl(null)} role="presentation">
              <img src={photoPreviewUrl} alt="Inspection evidence preview" />
              <button type="button" className="sam-evidence-lightbox-close" onClick={() => setPhotoPreviewUrl(null)} aria-label="Close image preview">Close preview</button>
            </div>
          ) : null}
        </div>
      ) : !loading && section === "inspections" && !inspectionsError ? (
        <>
          <section className="sam-card sam-auditor-section">
            <div className="sam-auditor-section-head">
              <h2>My Inspections</h2>
            </div>
            <div className="sam-auditor-kpi-grid">
              <article className="sam-auditor-kpi"><span>{inspections.length}</span><small>Total Inspections</small></article>
              <article className="sam-auditor-kpi"><span>{inspections.filter((item) => item.displayStatus === "Draft" || item.displayStatus === "Scheduled").length}</span><small>Pending</small></article>
              <article className="sam-auditor-kpi"><span>{inspections.filter((item) => item.displayStatus === "In Progress").length}</span><small>In Progress</small></article>
              <article className="sam-auditor-kpi"><span>{inspections.filter((item) => item.displayStatus === "Submitted" || item.displayStatus === "Under Review").length}</span><small>Submitted</small></article>
              <article className="sam-auditor-kpi"><span>{inspections.filter((item) => Boolean(item.reportStatus)).length}</span><small>Reports Available</small></article>
            </div>
            <div className="sam-auditor-filters">
              <input placeholder="Search inspections, clients, sites, types" value={inspectionSearch} onChange={(event) => setInspectionSearch(event.target.value)} aria-label="Search inspections" />
              <select value={inspectionStatusFilter} onChange={(event) => setInspectionStatusFilter(event.target.value)} aria-label="Inspection status filter">
                <option value="all">All statuses</option>
                {Array.from(new Set(inspections.map((item) => item.displayStatus))).map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
              <select value={inspectionReportFilter} onChange={(event) => setInspectionReportFilter(event.target.value)} aria-label="Report filter">
                <option value="all">All reports</option>
                <option value="available">Report available</option>
                <option value="none">No report</option>
              </select>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => { setInspectionSearch(""); setInspectionStatusFilter("all"); setInspectionReportFilter("all"); }}>Clear filters</button>
            </div>
            <p className="sam-muted">{filteredInspections.length} inspection(s) found.</p>
          </section>

          {filteredInspections.length === 0 ? (
            <div className="sam-card sam-auditor-empty"><h3>No inspections found</h3><p>Try a different search or filter.</p></div>
          ) : (
            <>
              <section className="sam-card sam-auditor-section">
                <div className="sam-auditor-table-wrap">
                  <table className="sam-auditor-table">
                    <thead><tr><th>ID</th><th>Client</th><th>Site</th><th>Date</th><th>Type</th><th>Status</th><th>Attendance</th><th>Report</th><th /></tr></thead>
                    <tbody>
                      {filteredInspections.map((inspection) => (
                        <tr key={inspection.id}>
                          <td>{inspection.id}</td>
                          <td>{inspection.clientName}</td>
                          <td>{inspection.siteName}</td>
                          <td>{formatDate(inspection.inspectionDate)}</td>
                          <td>{inspection.inspectionType || "Inspection"}</td>
                          <td><span className={`sam-auditor-status sam-auditor-status-${statusKey(inspection.displayStatus)}`}>{inspection.displayStatus}</span></td>
                          <td>{inspection.checkInAt ? `Checked in ${formatTime(inspection.checkInAt)}` : "Not checked in"}</td>
                          <td>{inspection.reportStatus || "None"}</td>
                          <td><button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => openInspection(inspection)}>Open</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              <div className="sam-auditor-visit-card-list">
                {filteredInspections.map((inspection) => (
                  <article key={`card-${inspection.id}`} className="sam-auditor-visit-card">
                    <div>
                      <strong>Inspection #{inspection.id}</strong>
                      <p>{inspection.clientName} · {inspection.siteName}</p>
                      <p>{formatDate(inspection.inspectionDate)} · {inspection.inspectionType || "Inspection"}</p>
                      <p>Attendance: {inspection.checkInAt ? "Checked in" : "Not checked in"}</p>
                      <span className={`sam-auditor-status sam-auditor-status-${statusKey(inspection.displayStatus)}`}>{inspection.displayStatus}</span>
                    </div>
                    <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => openInspection(inspection)}>Open</button>
                  </article>
                ))}
              </div>
            </>
          )}
        </>
      ) : null}



       {!loading && section === "admin" && admin ? (
        <>
          <section className="sam-auditor-kpi-grid">
            {adminKpis.map((kpi) => (
              <article key={kpi.label} className="sam-auditor-kpi"><span>{kpi.value}</span><small>{kpi.label}</small></article>
            ))}
          </section>

          <section className="sam-card sam-auditor-section">
            <div className="sam-auditor-section-head"><h2>Schedule a Site Visit</h2></div>
            <form className="sam-auditor-form" onSubmit={(event) => void handleScheduleVisit(event)}>
              <label>Auditor
                <select required value={visitForm.employeeId} onChange={(event) => setVisitForm({ ...visitForm, employeeId: event.target.value })}>
                  <option value="">Select auditor</option>
                  {admin.auditors.map((auditor) => <option key={auditor.id} value={auditor.id}>{auditor.fullName}</option>)}
                </select>
              </label>
              <label>Site
                <select required value={visitForm.siteId} onChange={(event) => setVisitForm({ ...visitForm, siteId: event.target.value })}>
                  <option value="">Select site</option>
                  {siteOptions.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
                </select>
              </label>
              {visitForm.siteId ? (
                <p className="sam-muted">Client: {clientNames[siteOptions.find((site) => String(site.id) === visitForm.siteId)?.clientId ?? 0] ?? "-"}</p>
              ) : null}
              <label>Start<input required type="datetime-local" value={visitForm.plannedStart} onChange={(event) => setVisitForm({ ...visitForm, plannedStart: event.target.value })} /></label>
              <label>End<input required type="datetime-local" value={visitForm.plannedEnd} onChange={(event) => setVisitForm({ ...visitForm, plannedEnd: event.target.value })} /></label>
              <label>Purpose<input value={visitForm.purpose} onChange={(event) => setVisitForm({ ...visitForm, purpose: event.target.value })} placeholder="Inspection type" /></label>
              <button type="submit" className="sam-btn-primary" disabled={busy}>Schedule visit</button>
            </form>
          </section>

          <section className="sam-card sam-auditor-section">
            <div className="sam-auditor-section-head"><h2>Auditor Directory</h2></div>
            <div className="sam-auditor-filters">
              <label>Search<input value={adminDirectorySearch} onChange={(e) => setAdminDirectorySearch(e.target.value)} placeholder="Name or email" /></label>
              <label>Status
                <select value={adminDirectoryStatus} onChange={(e) => setAdminDirectoryStatus(e.target.value)}>
                  <option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="suspended">Suspended</option>
                </select>
              </label>
            </div>
            {filteredAdminAuditors.length === 0 ? <div className="sam-auditor-empty"><h3>No auditors found</h3><p>{admin.auditors.length === 0 ? "No auditor accounts are configured yet." : "No auditors match the current filters."}</p></div> : (
              <div className="sam-auditor-table-wrap"><table className="sam-auditor-table">
                <thead><tr><th>Auditor Name</th><th>Email</th><th>Contact</th><th>Account Status</th><th>Assigned</th><th>Completed</th><th>Pending</th><th>Last Activity</th><th>Actions</th></tr></thead>
                <tbody>{filteredAdminAuditors.map((auditor) => (
                  <tr key={auditor.id}>
                    <td>{auditor.fullName}</td><td>{auditor.workEmail}</td><td>{auditor.phone || "-"}</td>
                    <td><span className={`sam-auditor-status sam-auditor-status-${statusKey(auditor.accountStatus || auditor.employmentStatus)}`}>{auditor.accountStatus || auditor.employmentStatus}</span></td>
                    <td>{auditor.assignedInspections}</td><td>{auditor.completedInspections}</td><td>{auditor.pendingInspections}</td>
                    <td>{auditor.lastActivityAt ? formatDate(auditor.lastActivityAt) : "-"}</td>
                    <td><button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setSelectedAdminAuditorId(auditor.id)}>View</button></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </section>

           <section className="sam-card sam-auditor-section">
             <div className="sam-auditor-section-head">
                <h2>Site Visit Attendance</h2>
               <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={downloadAdminAttendance}>Export CSV</button>
             </div>
             <div className="sam-auditor-kpi-grid">
               <article className="sam-auditor-kpi"><span>{adminAttendanceSummary.scheduled}</span><small>Total Scheduled Visits</small></article>
               <article className="sam-auditor-kpi"><span>{adminAttendanceSummary.completed}</span><small>Completed Attendances</small></article>
               <article className="sam-auditor-kpi"><span>{adminAttendanceSummary.checkedIn}</span><small>Currently Checked-in Visits</small></article>
               <article className="sam-auditor-kpi"><span>{adminAttendanceSummary.incomplete}</span><small>Incomplete Attendances</small></article>
               <article className="sam-auditor-kpi"><span>{adminAttendanceSummary.auditors}</span><small>Auditors with Attendance Records</small></article>
             </div>
             <div className="sam-auditor-filters">
               <select value={adminAttendanceFilters.month} onChange={(e) => setAdminAttendanceFilters({ ...adminAttendanceFilters, month: e.target.value })} aria-label="Month">
                 {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{new Date(2026, i, 1).toLocaleString(undefined, { month: "long" })}</option>)}
               </select>
               <select value={adminAttendanceFilters.year} onChange={(e) => setAdminAttendanceFilters({ ...adminAttendanceFilters, year: e.target.value })} aria-label="Year">
                 {Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() - 2 + i)).map((year) => <option key={year} value={year}>{year}</option>)}
               </select>
               <select value={adminAttendanceFilters.auditor} onChange={(e) => setAdminAttendanceFilters({ ...adminAttendanceFilters, auditor: e.target.value })} aria-label="Auditor">
                 <option value="">All auditors</option>
                 {Array.from(new Set(admin.attendance.map((item) => item.auditorName))).map((name) => <option key={name} value={name}>{name}</option>)}
               </select>
               <select value={adminAttendanceFilters.client} onChange={(e) => setAdminAttendanceFilters({ ...adminAttendanceFilters, client: e.target.value })} aria-label="Client">
                 <option value="">All clients</option>
                 {Array.from(new Set(admin.attendance.map((item) => item.clientName))).map((name) => <option key={name} value={name}>{name}</option>)}
               </select>
               <select value={adminAttendanceFilters.site} onChange={(e) => setAdminAttendanceFilters({ ...adminAttendanceFilters, site: e.target.value })} aria-label="Site">
                 <option value="">All sites</option>
                 {Array.from(new Set(admin.attendance.map((item) => item.siteName))).map((name) => <option key={name} value={name}>{name}</option>)}
               </select>
               <select value={adminAttendanceFilters.status} onChange={(e) => setAdminAttendanceFilters({ ...adminAttendanceFilters, status: e.target.value })} aria-label="Status">
                 <option value="">All statuses</option>
                 <option value="Checked In">Checked In</option>
                 <option value="Checked Out">Checked Out</option>
                 <option value="Incomplete">Incomplete</option>
               </select>
             </div>
             {filteredAdminAttendance.length === 0 ? <div className="sam-auditor-empty"><h3>No attendance records</h3></div> : (
               <div className="sam-auditor-table-wrap"><table className="sam-auditor-table">
                 <thead><tr><th>Date</th><th>Auditor</th><th>Client</th><th>Site</th><th>Check-in</th><th>Check-out</th><th>Duration</th><th>Status</th><th>Evidence</th><th /></tr></thead>
                 <tbody>{filteredAdminAttendance.map((item) => (
                   <tr key={item.checkinEventId}>
                     <td>{formatDate(item.checkInAt)}</td>
                     <td>{item.auditorName}</td>
                     <td>{item.clientName}</td>
                     <td>{item.siteName}</td>
                     <td>{formatTime(item.checkInAt)}</td>
                     <td>{formatTime(item.checkOutAt)}</td>
                     <td>{formatDuration(item.durationMinutes)}</td>
                     <td><span className={`sam-auditor-status sam-auditor-status-${statusKey(item.attendanceStatus)}`}>{item.attendanceStatus}</span></td>
                     <td>
                       {item.checkInEvidenceId ? <button type="button" className="sam-auditor-photo-button" onClick={() => setPhotoPreviewUrl(`${API_BASE}/api/evidence/${item.checkInEvidenceId}`)}><img className="sam-auditor-thumb" src={`${API_BASE}/api/evidence/${item.checkInEvidenceId}`} alt="Arrival" /></button> : null}
                       {item.checkOutEvidenceId ? <button type="button" className="sam-auditor-photo-button" onClick={() => setPhotoPreviewUrl(`${API_BASE}/api/evidence/${item.checkOutEvidenceId}`)}><img className="sam-auditor-thumb" src={`${API_BASE}/api/evidence/${item.checkOutEvidenceId}`} alt="Departure" /></button> : null}
                     </td>
                     <td><button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setSelectedAttendance(item)}>Open</button></td>
                   </tr>
                 ))}</tbody>
               </table></div>
             )}
           </section>

          <section className="sam-card sam-auditor-section">
            <h2>Schedules & Inspection Progress</h2>
            <div className="sam-auditor-two-col">
              <div>
                <h3>Upcoming and recent visits</h3>
                <div className="sam-auditor-table-wrap"><table className="sam-auditor-table">
                  <thead><tr><th>Auditor</th><th>Client</th><th>Site</th><th>Scheduled</th><th>Status</th></tr></thead>
                  <tbody>{admin.visits.slice(0, 50).map((visit) => (
                    <tr key={visit.id}>
                      <td>{visit.auditorName || "-"}</td><td>{visit.clientName}</td><td>{visit.siteName}</td>
                      <td>{formatDate(visit.plannedStart)} {formatTime(visit.plannedStart)}</td>
                      <td><span className={`sam-auditor-status sam-auditor-status-${statusKey(visit.calendarStatus)}`}>{visit.calendarStatus}</span></td>
                    </tr>
                  ))}</tbody>
                </table></div>
              </div>
              <div>
                <h3>Inspections</h3>
                <div className="sam-auditor-table-wrap"><table className="sam-auditor-table">
                  <thead><tr><th>ID</th><th>Auditor</th><th>Site</th><th>Status</th><th>Report</th></tr></thead>
                  <tbody>{admin.inspectionProgress.map((inspection) => (
                    <tr key={inspection.id}>
                      <td>{inspection.id}</td><td>{inspection.auditorName}</td><td>{inspection.siteName}</td>
                      <td><span className={`sam-auditor-status sam-auditor-status-${statusKey(inspection.displayStatus)}`}>{inspection.displayStatus}</span></td>
                      <td>{inspection.reportStatus || "-"}</td>
                    </tr>
                  ))}</tbody>
                </table></div>
              </div>
            </div>
          </section>
        </>
      ) : null}

        {selectedAdminAuditor ? (
          <div className="sam-auditor-modal-backdrop" role="presentation" onClick={() => setSelectedAdminAuditorId(null)}>
            <section className="sam-auditor-modal sam-auditor-modal-wide" role="dialog" aria-modal="true" aria-label="Auditor details" onClick={(e) => e.stopPropagation()}>
              <div className="sam-auditor-section-head">
                <div><h2>{selectedAdminAuditor.auditor.fullName}</h2><p>{selectedAdminAuditor.auditor.workEmail} · {selectedAdminAuditor.auditor.phone || "No contact number"}</p></div>
                <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setSelectedAdminAuditorId(null)}>Close</button>
              </div>
              <div className="sam-auditor-kpi-grid">
                <article className="sam-auditor-kpi"><span>{selectedAdminAuditor.auditor.assignedInspections}</span><small>Assigned Inspections</small></article>
                <article className="sam-auditor-kpi"><span>{selectedAdminAuditor.auditor.completedInspections}</span><small>Completed</small></article>
                <article className="sam-auditor-kpi"><span>{selectedAdminAuditor.auditor.pendingInspections}</span><small>Pending</small></article>
                <article className="sam-auditor-kpi"><span>{selectedAdminAuditor.auditor.assignedSites}</span><small>Assigned Sites</small></article>
              </div>
              <section className="sam-auditor-section"><h3>Assigned / Recent Inspections</h3>
                {selectedAdminAuditor.inspections.length === 0 ? <p className="sam-muted">No inspection records.</p> : (
                  <div className="sam-auditor-table-wrap"><table className="sam-auditor-table"><thead><tr><th>ID</th><th>Site</th><th>Date</th><th>Status</th><th>Report</th></tr></thead><tbody>
                    {selectedAdminAuditor.inspections.slice(0, 20).map((i) => <tr key={i.id}><td>{i.id}</td><td>{i.siteName}</td><td>{formatDate(i.inspectionDate)}</td><td><span className={`sam-auditor-status sam-auditor-status-${statusKey(i.displayStatus)}`}>{i.displayStatus}</span></td><td>{i.reportStatus || "-"}</td></tr>)}
                  </tbody></table></div>
                )}
              </section>
              <section className="sam-auditor-section"><h3>Recent Visit Activity</h3>
                {selectedAdminAuditor.recent.length === 0 ? <p className="sam-muted">No visit activity.</p> : (
                  <div className="sam-auditor-table-wrap"><table className="sam-auditor-table"><thead><tr><th>Client</th><th>Site</th><th>Scheduled</th><th>Status</th></tr></thead><tbody>
                    {selectedAdminAuditor.recent.map((v) => <tr key={v.id}><td>{v.clientName}</td><td>{v.siteName}</td><td>{formatDate(v.plannedStart)} {formatTime(v.plannedStart)}</td><td><span className={`sam-auditor-status sam-auditor-status-${statusKey(v.calendarStatus)}`}>{v.calendarStatus}</span></td></tr>)}
                  </tbody></table></div>
                )}
              </section>
            </section>
          </div>
        ) : null}

        {preCheckInVisit ? (
          <div className="sam-auditor-modal-backdrop" role="presentation" onClick={() => setPreCheckInVisit(null)}>
           <section className="sam-auditor-modal" role="dialog" aria-modal="true" aria-label="Before you check in" onClick={(event) => event.stopPropagation()}>
             <div className="sam-auditor-section-head">
               <div><h2>Before You Check In</h2><p>Complete these simple steps before recording your site arrival.</p></div>
               <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setPreCheckInVisit(null)}>Close</button>
             </div>
             <article className="sam-auditor-instruction-card">
               <strong>Step 1 - Verify Your Assigned Site</strong>
               <p>Client name: {preCheckInVisit.clientName}</p>
               <p>Site name: {preCheckInVisit.siteName}</p>
               <p>Site address: {preCheckInVisit.siteLocation || "Address not recorded"}</p>
               <p>Scheduled visit date and time: {formatDate(preCheckInVisit.plannedStart)} {formatTime(preCheckInVisit.plannedStart)} - {formatTime(preCheckInVisit.plannedEnd)}</p>
               <p>Make sure you have selected the correct client and site.</p>
             </article>
             <article className="sam-auditor-instruction-card">
               <strong>Step 2 - Reach the Site</strong>
               <p>You must be physically present at the assigned site before recording your arrival.</p>
               <p>Follow the site's safety instructions and wear the required protective equipment.</p>
             </article>
             <article className="sam-auditor-instruction-card">
               <strong>Step 3 - Prepare Your Arrival Photograph</strong>
               <p>Take a clear photograph showing the site where you are conducting the inspection.</p>
               <p>The following options are available in the next step:</p>
               <p>Open Camera. Upload Photograph.</p>
               <p>The arrival photograph is mandatory.</p>
             </article>
             <article className="sam-auditor-instruction-card">
               <strong>Step 4 - Confirm Your Arrival</strong>
               <p>Review the selected site and arrival photograph before confirming.</p>
               <p>Your check-in time will be recorded automatically when you confirm your arrival.</p>
             </article>
             <div className="sam-auditor-actions">
               <button type="button" className="sam-btn-secondary" onClick={() => setPreCheckInVisit(null)}>Go Back</button>
               <button type="button" className="sam-btn-primary" onClick={() => { const v = preCheckInVisit; setPreCheckInVisit(null); if (v) void openVisitModal(v); }}>Continue to Check-in</button>
             </div>
           </section>
         </div>
       ) : null}

       {selectedVisit ? (
        <div className="sam-auditor-modal-backdrop" role="presentation" onClick={() => { closeCamera(); setSelectedVisit(null); setCheckoutConfirm(false); }}>
          <section className="sam-auditor-modal" role="dialog" aria-modal="true" aria-label="Visit details" onClick={(event) => event.stopPropagation()}>
            <div className="sam-auditor-section-head">
              <div><h2>Site Visit Attendance</h2><p>{selectedVisit.clientName} · {selectedVisit.siteName} · {selectedVisit.siteLocation}</p></div>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => { closeCamera(); setSelectedVisit(null); setCheckoutConfirm(false); }}>Close</button>
            </div>
            <div className="sam-auditor-detail-grid">
              <p><strong>Visit ID:</strong> #{selectedVisit.id}</p>
              <p><strong>Client name:</strong> {selectedVisit.clientName}</p>
              <p><strong>Site name:</strong> {selectedVisit.siteName}</p>
              <p><strong>Site address:</strong> {selectedVisit.siteLocation || "-"}</p>
              <p><strong>Scheduled date:</strong> {formatDate(selectedVisit.plannedStart)}</p>
              <p><strong>Scheduled time:</strong> {formatTime(selectedVisit.plannedStart)} - {formatTime(selectedVisit.plannedEnd)}</p>
              <p><strong>Inspection type:</strong> {selectedVisit.purpose || "Inspection"}</p>
              <p><strong>Assigned auditor:</strong> {selectedVisit.auditorName || "-"}</p>
              <p><strong>Attendance status:</strong> {selectedVisit.checkOutAt ? "Completed" : selectedVisit.checkInAt ? "Checked In" : "Not Checked In"}</p>
              {selectedVisit.checkInAt ? <p><strong>Check-in time:</strong> {formatDate(selectedVisit.checkInAt)} {formatTime(selectedVisit.checkInAt)}</p> : null}
              {selectedVisit.checkOutAt ? <p><strong>Check-out time:</strong> {formatDate(selectedVisit.checkOutAt)} {formatTime(selectedVisit.checkOutAt)}</p> : null}
              {selectedVisit.checkOutAt ? <p><strong>Total duration:</strong> {formatDuration(Math.round((new Date(selectedVisit.checkOutAt).getTime() - new Date(selectedVisit.checkInAt!).getTime()) / 60000))}</p> : null}
              {selectedVisit.checkInEvidenceId ? (
                <figure className="sam-auditor-confirmation-photo">
                  <img src={`${API_BASE}/api/evidence/${selectedVisit.checkInEvidenceId}`} alt="Arrival photograph" />
                  <figcaption>Arrival photograph</figcaption>
                </figure>
              ) : null}
              {selectedVisit.checkOutEvidenceId ? (
                <figure className="sam-auditor-confirmation-photo">
                  <img src={`${API_BASE}/api/evidence/${selectedVisit.checkOutEvidenceId}`} alt="Departure photograph" />
                  <figcaption>Departure photograph</figcaption>
                </figure>
              ) : null}
            </div>
            <div className="sam-auditor-actions">
              {!selectedVisit.checkInAt ? (
                <>
                  {!cameraOpen && !capturedPhotoUrl ? (
                    <>
                      <button type="button" className="sam-btn-secondary" onClick={() => void openCamera()}>Open Camera</button>
                      <label className="sam-btn-secondary" style={{ cursor: "pointer" }}>
                        Upload Photograph
                        <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => {
                          const file = event.target.files?.[0] ?? null;
                          if (!file) return;
                          if (file.size > 5 * 1024 * 1024) { setMessage("Photograph must be 5 MB or smaller."); return; }
                          if (!["image/jpeg","image/png","image/webp"].includes(file.type)) { setMessage("Photograph must be JPEG, PNG or WebP."); return; }
                          if (capturedPhotoUrl) URL.revokeObjectURL(capturedPhotoUrl);
                          setCapturedPhotoUrl(URL.createObjectURL(file));
                          setCheckInFile(file);
                          setUploadedCheckInEvidenceId(null);
                          setMessage(null);
                        }} />
                      </label>
                      {uploadedCheckInEvidenceId ? <span className="sam-muted">Uploaded photograph found. You may confirm check-in.</span> : null}
                      <button type="button" className="sam-btn-primary" disabled={busy || !uploadedCheckInEvidenceId} onClick={() => void handleCheckIn()}>{busy ? "Saving..." : "Confirm Check-in"}</button>
                      <button type="button" className="sam-btn-secondary" onClick={() => { setSelectedVisit(null); }}>Cancel</button>
                    </>
                  ) : null}
                  {cameraOpen ? (
                    <div className="sam-camera-box">
                      <h3>Confirm Site Check-in</h3>
                      <p className="sam-muted">{selectedVisit.clientName} · {selectedVisit.siteName} · Visit #{selectedVisit.id} · {formatDate(selectedVisit.plannedStart)} {formatTime(selectedVisit.plannedStart)}</p>
                      {cameraError ? <p className="sam-muted">{cameraError}</p> : null}
                      {!capturedPhotoUrl && !cameraError ? (
                        <>
                          <video ref={videoRef} className="sam-camera-preview" autoPlay playsInline muted />
                          <canvas ref={canvasRef} hidden />
                          <div className="sam-auditor-actions">
                            <button type="button" className="sam-btn-primary" onClick={capturePhoto}>Capture</button>
                            <button type="button" className="sam-btn-secondary" onClick={closeCamera}>Cancel</button>
                          </div>
                        </>
                      ) : null}
                      {capturedPhotoUrl ? (
                        <>
                          <img src={capturedPhotoUrl} alt="Captured site" className="sam-camera-preview" />
                          <div className="sam-auditor-actions">
                            <button type="button" className="sam-btn-secondary" onClick={retakePhoto}>Retake</button>
                            <button type="button" className="sam-btn-secondary" onClick={() => { closeCamera(); setSelectedVisit(null); }}>Cancel</button>
                            <button type="button" className="sam-btn-primary" disabled={busy || !checkInFile} onClick={() => void handleCheckIn()}>{busy ? "Uploading..." : "Confirm Check-in"}</button>
                          </div>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                  {!cameraOpen && capturedPhotoUrl ? (
                    <>
                      <img src={capturedPhotoUrl} alt="Selected site" className="sam-camera-preview" />
                      <div className="sam-auditor-actions">
                        <button type="button" className="sam-btn-secondary" disabled={busy} onClick={() => { if (capturedPhotoUrl) URL.revokeObjectURL(capturedPhotoUrl); setCapturedPhotoUrl(null); setCheckInFile(null); setUploadedCheckInEvidenceId(null); }}>Replace</button>
                        <button type="button" className="sam-btn-secondary" disabled={busy} onClick={() => void uploadArrivalPhoto()}>Upload Photograph</button>
                        <button type="button" className="sam-btn-primary" disabled={busy || !uploadedCheckInEvidenceId} onClick={() => void handleCheckIn()}>{busy ? "Saving..." : "Confirm Check-in"}</button>
                      </div>
                      <span className="sam-muted">{uploadedCheckInEvidenceId ? "Photograph uploaded. Confirm check-in to record arrival time." : "Upload required before check-in confirmation."}</span>
                    </>
                  ) : null}
                </>
              ) : null}
              {selectedVisit.checkInAt && !selectedVisit.checkOutAt ? (
                <div className="sam-auditor-checkout-photo">
                  <p className="sam-muted">Checked in {formatDate(selectedVisit.checkInAt)} {formatTime(selectedVisit.checkInAt)}. A departure photograph is required for check-out.</p>
                  <label className="sam-btn-secondary">
                    {checkOutFile ? `Departure photograph: ${checkOutFile.name}` : "Upload Departure Photograph"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      hidden
                      disabled={busy}
                      onChange={(event) => {
                        const file = event.target.files?.[0] ?? null;
                        event.target.value = "";
                        if (!file) { setCheckOutFile(null); return; }
                        if (file.size > 5 * 1024 * 1024) { setMessage("Photograph must be 5 MB or smaller."); setCheckOutFile(null); return; }
                        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { setMessage("Photograph must be JPEG, PNG or WebP."); setCheckOutFile(null); return; }
                        setMessage(null);
                        setCheckOutFile(file);
                      }}
                    />
                  </label>
                  <div className="sam-auditor-actions">
                    <button type="button" className="sam-btn-primary" disabled={busy || !checkOutFile} onClick={() => setCheckoutConfirm(true)}>Check Out</button>
                  </div>
                </div>
              ) : null}
              <button type="button" className="sam-btn-secondary" disabled={busy} onClick={() => void handleStartInspection(selectedVisit)}>Start Inspection</button>
            </div>
            {checkoutConfirm ? (
              <div className="sam-auditor-confirm" role="alertdialog" aria-label="Confirm check-out">
                <h3>Confirm Site Check-out</h3>
                <p>Are you sure you want to check out?</p>
                <p>{selectedVisit.clientName} · {selectedVisit.siteName} · Visit #{selectedVisit.id}</p>
                <p>Actual check-in: {formatDate(selectedVisit.checkInAt)} {formatTime(selectedVisit.checkInAt)}</p>
                <p>Current status: Checked In</p>
                <p>Client: {selectedVisit.clientName} · Site: {selectedVisit.siteName}</p>
                <p>Attendance status will change to Checked Out and the visit duration will be saved.</p>
                <div className="sam-auditor-actions">
                  <button type="button" className="sam-btn-secondary" onClick={() => setCheckoutConfirm(false)}>Cancel</button>
                  <button type="button" className="sam-btn-primary" disabled={busy} onClick={() => void handleCheckOut()}>{busy ? "Saving..." : "Confirm Check Out"}</button>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {postCheckInVisit ? (
        <div className="sam-auditor-modal-backdrop" role="presentation" onClick={() => setPostCheckInVisit(null)}>
          <section className="sam-auditor-modal" role="dialog" aria-modal="true" aria-label="You are checked in" onClick={(event) => event.stopPropagation()}>
            <div className="sam-auditor-section-head">
              <div><h2>You Are Checked In!</h2><p>Your site arrival has been recorded successfully.</p></div>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setPostCheckInVisit(null)}>Close</button>
            </div>
            <div className="sam-auditor-detail-grid">
              <p><strong>Client name:</strong> {postCheckInVisit.clientName}</p>
              <p><strong>Site name:</strong> {postCheckInVisit.siteName}</p>
              <p><strong>Actual check-in time:</strong> {formatDate(postCheckInVisit.checkInAt)} {formatTime(postCheckInVisit.checkInAt)}</p>
              <p><strong>Attendance status:</strong> Checked In</p>
              {postCheckInVisit.checkInEvidenceId ? (
                <figure className="sam-auditor-confirmation-photo">
                  <img src={`${API_BASE}/api/evidence/${postCheckInVisit.checkInEvidenceId}`} alt="Arrival photograph" />
                  <figcaption>Arrival photograph</figcaption>
                </figure>
              ) : null}
            </div>
            <div className="sam-auditor-section-head">
              <div><h2>What Happens Next?</h2></div>
            </div>
            <p>Your site attendance has started. You can now proceed with your assigned site inspection.</p>
            <p>To complete your site visit:</p>
            <ol>
              <li>Open My Inspections.</li>
              <li>Complete the assigned inspection.</li>
              <li>Record observations and findings.</li>
              <li>Upload inspection photographs and evidence where required.</li>
              <li>Return to Site Visit Attendance when you finish.</li>
            </ol>
            <div className="sam-auditor-actions">
              <button type="button" className="sam-btn-primary" onClick={() => { setPostCheckInVisit(null); onNavigate("inspections"); }}>Go to My Inspections</button>
              <button type="button" className="sam-btn-secondary" onClick={() => setPostCheckInVisit(null)}>Close</button>
            </div>
          </section>
        </div>
      ) : null}

      {notificationOpen ? (
        <div className="sam-auditor-modal-backdrop" role="presentation" onClick={() => setNotificationOpen(false)}>
          <section className="sam-auditor-modal" role="dialog" aria-modal="true" aria-label="Notifications" onClick={(event) => event.stopPropagation()}>
            <div className="sam-auditor-section-head">
              <div><h2>Notifications</h2><p>{notifications.filter((n) => !n.isRead).length} unread</p></div>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setNotificationOpen(false)}>Close</button>
            </div>
            {notifications.length === 0 ? (
              <div className="sam-auditor-empty"><h3>No notifications</h3><p>Management updates will appear here.</p></div>
            ) : (
              <div className="sam-auditor-visit-card-list">
                {notifications.map((notification) => (
                  <article key={notification.id} className="sam-auditor-visit-card">
                    <div>
                      <strong>{notification.title}</strong>
                      <p>{notification.message}</p>
                      <small>{new Date(notification.createdAt).toLocaleString()}</small>
                      <p>{notification.isRead ? "Read" : "Unread"}</p>
                    </div>
                    <div className="sam-auditor-actions">
                      {!notification.isRead ? (
                        <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={async () => {
                          await markNotificationRead(notification.id);
                          setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, isRead: true } : item));
                        }}>Mark read</button>
                      ) : null}
                      {notification.relatedType === "site_visit" && notification.relatedId ? (
                        <button type="button" className="sam-btn-primary sam-btn-xs" onClick={() => {
                          const visit = visits.find((item) => item.id === notification.relatedId);
                          if (visit) {
                            setSelectedVisit(visit);
                            setCheckInFile(null);
                            setMessage(null);
                            setNotificationOpen(false);
                          }
                        }}>Open visit</button>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {findingEditor ? (
        <div className="sam-auditor-modal-backdrop" role="presentation" onClick={closeFindingEditor}>
          <section className="sam-auditor-modal sam-finding-editor" role="dialog" aria-modal="true" aria-label={`Finding editor for photograph ${findingEditor.photoNumber}`} onClick={(event) => event.stopPropagation()}>
            <div className="sam-auditor-section-head">
              <div>
                <h2>{findingEditor.findingId !== null ? "Edit Finding" : "Add Finding"}</h2>
                <p>Photograph {String(findingEditor.photoNumber).padStart(2, "0")} · original photograph details remain unchanged</p>
              </div>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={closeFindingEditor} disabled={findingEditorSaving}>Close</button>
            </div>
            <div className="sam-finding-editor__fields">
              <label>
                <span>Finding title</span>
                <input value={findingEditor.title} onChange={(event) => setFindingEditor({ ...findingEditor, title: event.target.value })} aria-label={`Finding title for photograph ${findingEditor.photoNumber}`} disabled={findingEditorSaving} />
              </label>
              <label>
                <span>Description</span>
                <textarea value={findingEditor.description} onChange={(event) => setFindingEditor({ ...findingEditor, description: event.target.value })} aria-label={`Finding description for photograph ${findingEditor.photoNumber}`} rows={4} disabled={findingEditorSaving} />
              </label>
              <label>
                <span>Comments</span>
                <textarea value={findingEditor.comments} onChange={(event) => setFindingEditor({ ...findingEditor, comments: event.target.value })} aria-label={`Finding comments for photograph ${findingEditor.photoNumber}`} rows={3} disabled={findingEditorSaving} />
              </label>
              <div className="sam-finding-editor__row">
                <label>
                  <span>Severity</span>
                  <select value={findingEditor.severity} onChange={(event) => setFindingEditor({ ...findingEditor, severity: event.target.value })} aria-label={`Finding severity for photograph ${findingEditor.photoNumber}`} disabled={findingEditorSaving}>
                    <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option>
                  </select>
                </label>
              </div>
              <label>
                <span>Status</span>
                <input type="text" value={findingEditor.status} onChange={(event) => setFindingEditor({ ...findingEditor, status: event.target.value })} placeholder="Enter finding status" aria-label={`Finding status for photograph ${findingEditor.photoNumber}`} disabled={findingEditorSaving} />
              </label>
            </div>
            <div className="sam-inspection-detail-actions">
              <button type="button" className="sam-btn-secondary" onClick={closeFindingEditor} disabled={findingEditorSaving}>Cancel</button>
              <button type="button" className="sam-btn-primary" onClick={() => void handleSaveFindingEditor()} disabled={findingEditorSaving || busy}>{findingEditorSaving ? "Saving..." : "Save finding"}</button>
            </div>
          </section>
        </div>
      ) : null}

      {selectedAttendance ? (
        <div className="sam-auditor-modal-backdrop" role="presentation" onClick={() => setSelectedAttendance(null)}>
          <section className="sam-auditor-modal" role="dialog" aria-modal="true" aria-label="Attendance record" onClick={(event) => event.stopPropagation()}>
            <div className="sam-auditor-section-head">
              <div><h2>Attendance Record</h2><p>{selectedAttendance.clientName} · {selectedAttendance.siteName}</p></div>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setSelectedAttendance(null)}>Close</button>
            </div>
            <div className="sam-auditor-detail-grid">
              <p><strong>Auditor:</strong> {selectedAttendance.auditorName}</p>
              <p><strong>Scheduled:</strong> {formatDate(selectedAttendance.plannedStart)}</p>
              <p><strong>Check-in time:</strong> {formatDate(selectedAttendance.checkInAt)} {formatTime(selectedAttendance.checkInAt)}</p>
              <p><strong>Check-out time:</strong> {formatDate(selectedAttendance.checkOutAt)} {formatTime(selectedAttendance.checkOutAt)}</p>
              <p><strong>Total time at site:</strong> {formatDuration(selectedAttendance.durationMinutes)}</p>
              <p><strong>GPS:</strong> {selectedAttendance.latitude !== null && selectedAttendance.longitude !== null ? `${selectedAttendance.latitude}, ${selectedAttendance.longitude}` : "Not available"} · {selectedAttendance.geofenceStatus || "not_available"}{selectedAttendance.distanceFromSiteMeters !== null ? ` · ${Math.round(selectedAttendance.distanceFromSiteMeters)}m` : ""}</p>
              <p><strong>Attendance status:</strong> {selectedAttendance.attendanceStatus}</p>
               {selectedAttendance.checkInEvidenceId ? (
                 <figure className="sam-auditor-confirmation-photo">
                   <button type="button" className="sam-auditor-photo-button" onClick={() => setPhotoPreviewUrl(`${API_BASE}/api/evidence/${selectedAttendance.checkInEvidenceId}`)}>
                     <img src={`${API_BASE}/api/evidence/${selectedAttendance.checkInEvidenceId}`} alt="Check-in photograph" />
                   </button>
                   <figcaption>Site arrival photograph</figcaption>
                 </figure>
               ) : <p className="sam-muted">No check-in photograph recorded.</p>}
               {selectedAttendance.checkOutEvidenceId ? (
                 <figure className="sam-auditor-confirmation-photo">
                   <button type="button" className="sam-auditor-photo-button" onClick={() => setPhotoPreviewUrl(`${API_BASE}/api/evidence/${selectedAttendance.checkOutEvidenceId}`)}>
                     <img src={`${API_BASE}/api/evidence/${selectedAttendance.checkOutEvidenceId}`} alt="Check-out photograph" />
                   </button>
                   <figcaption>Site departure photograph</figcaption>
                 </figure>
               ) : <p className="sam-muted">No check-out photograph recorded.</p>}
            </div>
          </section>
        </div>
      ) : null}

      {photoPreviewUrl ? (
        <div className="sam-auditor-modal-backdrop" role="presentation" onClick={() => setPhotoPreviewUrl(null)}>
          <section className="sam-auditor-modal" role="dialog" aria-modal="true" aria-label="Check-in photograph" onClick={(event) => event.stopPropagation()}>
            <div className="sam-auditor-section-head">
              <h2>Check-in Photograph</h2>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setPhotoPreviewUrl(null)}>Close</button>
            </div>
            <img src={photoPreviewUrl} alt="Check-in photograph" className="sam-auditor-photo-preview" />
          </section>
        </div>
      ) : null}
    </div>
  );
}
