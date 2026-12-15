import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle, ArrowLeft, Building2, CalendarDays, CheckCircle2, ClipboardCheck,
  Clock3, FileText, History, MapPin, RefreshCw, ShieldCheck, UserCheck, Users
} from "lucide-react";
import { getSiteProfile, type ProfileRow, type SiteAnalytics, type SiteProfile, type SiteProfileTab } from "../services/registry.js";

type Props = {
  siteId: number;
  hasPermission: (permission: string) => boolean;
  onBack: () => void;
  onOpenSchedule: (siteId: number) => void;
  onEditSite: (siteId: number) => void;
  onViewClient: (clientId: number) => void;
};

const tabs: Array<{ key: SiteProfileTab; label: string; icon: ReactNode }> = [
  { key: "overview", label: "Overview", icon: <Building2 size={16} /> },
  { key: "information", label: "Site Information", icon: <MapPin size={16} /> },
  { key: "geofencing", label: "Geofencing", icon: <MapPin size={16} /> },
  { key: "assignments", label: "Auditor Assignments", icon: <Users size={16} /> },
  { key: "schedule", label: "Visit Schedule", icon: <CalendarDays size={16} /> },
  { key: "attendance", label: "Attendance", icon: <UserCheck size={16} /> },
  { key: "inspections", label: "Inspections", icon: <ClipboardCheck size={16} /> },
  { key: "findings", label: "Findings & Actions", icon: <AlertTriangle size={16} /> },
  { key: "reports", label: "Reports", icon: <FileText size={16} /> },
  { key: "activity", label: "Activity History", icon: <History size={16} /> }
];

function display(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.length ? value.map((item) => String(item)).join(", ") : "—";
  return String(value);
}
function date(value: unknown): string {
  const text = display(value);
  if (text === "—") return text;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? text : parsed.toLocaleString();
}
function statusClass(value: unknown): string {
  const status = display(value).toLowerCase().replaceAll("_", " ");
  if (["active", "completed", "issued", "verified", "closed", "resolved", "approved"].includes(status)) return "good";
  if (["inactive", "cancelled", "critical", "overdue", "no show"].includes(status)) return "bad";
  if (["draft", "open", "pending", "changes requested", "scheduled", "in progress", "amended"].includes(status)) return "warn";
  return "neutral";
}
function Badge({ value }: { value: unknown }) { return <span className={`sp-badge ${statusClass(value)}`}>{display(value)}</span>; }
function Empty({ icon, title, message }: { icon: ReactNode; title: string; message: string }) { return <div className="sp-empty">{icon}<h4>{title}</h4><p>{message}</p></div>; }
function Field({ label, value }: { label: string; value: unknown }) { return <div className="sp-field"><span>{label}</span><strong>{display(value)}</strong></div>; }
function Section({ title, icon, children, aside }: { title: string; icon: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return <section className="sp-section adash-panel"><div className="sp-section-head"><h2>{icon}{title}</h2>{aside}</div>{children}</section>;
}
function Table({ rows, columns, empty }: { rows: ProfileRow[]; columns: Array<[string, (row: ProfileRow) => ReactNode]>; empty: string }) {
  if (!rows.length) return <p className="sp-muted">{empty}</p>;
  return (
    <div className="sp-table-wrap adash-table-wrap">
      <table className="sp-table adash-table">
        <thead><tr>{columns.map(([label]) => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={display(row.id ?? row.visitId ?? row.inspectionId ?? row.findingId ?? row.reportId ?? row.eventId ?? row.assignmentId ?? index)}>
              {columns.map(([label, render]) => <td key={label} data-label={label}>{render(row)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const analyticsLabels: Array<[keyof SiteAnalytics, string]> = [
  ["totalVisits", "Total visits"], ["upcomingVisits", "Upcoming visits"], ["completedVisits", "Completed visits"],
  ["ongoingInspections", "Ongoing inspections"], ["completedInspections", "Completed inspections"], ["pendingReports", "Pending reports"],
  ["openFindings", "Open findings"], ["overdueCorrectiveActions", "Overdue actions"]
];

export default function SiteProfile({ siteId, hasPermission, onBack, onOpenSchedule, onEditSite, onViewClient }: Props) {
  const [profile, setProfile] = useState<SiteProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<SiteProfileTab>("overview");
  const [visitGroup, setVisitGroup] = useState("all");
  const [inspectionGroup, setInspectionGroup] = useState("all");
  const [reportGroup, setReportGroup] = useState("all");
  const [findingGroup, setFindingGroup] = useState("all");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(null);
    getSiteProfile(siteId)
      .then((data) => { if (!cancelled) setProfile(data); })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load site profile."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [siteId, reloadKey]);

  const visits = profile?.visits ?? [];
  const inspections = profile?.inspections ?? [];
  const reports = profile?.reports ?? [];
  const findings = profile?.findings ?? [];
  const filteredVisits = useMemo(() => visits.filter((visit) => visitGroup === "all" ? true : visitGroup === "upcoming" ? display(visit.status) === "scheduled" : visitGroup === "ongoing" ? display(visit.status) === "in_progress" : display(visit.status) === visitGroup), [visits, visitGroup]);
  const filteredInspections = useMemo(() => inspections.filter((inspection) => inspectionGroup === "all" ? true : inspectionGroup === "submitted" ? display(inspection.status) === "submitted" : inspectionGroup === "ongoing" ? ["draft", "amended"].includes(display(inspection.status)) : display(inspection.status) === inspectionGroup), [inspections, inspectionGroup]);
  const filteredReports = useMemo(() => reports.filter((report) => reportGroup === "all" ? true : reportGroup === "pending" ? display(report.status) !== "issued" : display(report.status) === reportGroup), [reports, reportGroup]);
  const filteredFindings = useMemo(() => findings.filter((finding) => findingGroup === "all" ? true : findingGroup === "open" ? ["open", "in_progress", "resolved_pending_verification"].includes(display(finding.manualStatus ?? finding.status)) : display(finding.manualStatus ?? finding.status) === findingGroup), [findings, findingGroup]);

  if (loading) return <section className="sp-page adash"><div className="sp-loading"><RefreshCw size={24} className="sp-spin" /> Loading site profile…</div></section>;
  if (error || !profile) return <section className="sp-page adash"><section className="sp-section adash-panel"><h2>Unable to load site</h2><p className="sp-error" role="alert">{error ?? "Site not found."}</p><button type="button" className="adash-btn" onClick={onBack}>Back to sites</button></section></section>;

  const { site, analytics, capabilities } = profile;
  const location = [site.address, site.city, site.state, site.postalCode, site.country].filter(Boolean).join(", ") || "—";

  return (
    <div className="sp-page adash">
      <section className="adash-hero sp-hero">
        <div className="adash-hero-copy">
          <button type="button" className="sp-back" onClick={onBack}><ArrowLeft size={15} /> Back to sites</button>
          <div className="sp-title-row">
            <span className="sp-avatar">{site.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("")}</span>
            <div>
              <p className="adash-eyebrow">Site profile</p>
              <h1>{site.name}</h1>
              <p className="adash-sub">{site.siteCode} · <button type="button" className="sp-link" onClick={() => onViewClient(site.clientId)}>{site.clientName}</button> · {[site.city, site.country].filter(Boolean).join(", ") || "Location not recorded"}</p>
            </div>
          </div>
        </div>
        <div className="adash-hero-actions">
          <div className="adash-action-row">
            <Badge value={site.isActive ? "active" : "inactive"} />
            {hasPermission("sites.manage") ? <button type="button" className="adash-btn" onClick={() => onEditSite(site.id)}>Edit site</button> : null}
            <button type="button" className="adash-btn adash-btn-primary" onClick={() => onOpenSchedule(site.id)}>View schedule</button>
          </div>
        </div>
      </section>

      <section className="sp-kpi-grid" aria-label="Site analytics">
        {analyticsLabels.map(([key, label]) => (<article className="sp-kpi" key={key}><span>{analytics[key]}</span><small>{label}</small></article>))}
      </section>

      <nav className="sp-tabs" aria-label="Site profile sections">
        {tabs.map(({ key, label, icon }) => (
          <button type="button" key={key} className={tab === key ? "active" : ""} aria-current={tab === key ? "page" : undefined} onClick={() => setTab(key)}>
            <span className="sp-tab-icon" aria-hidden="true">{icon}</span>
            <span>{label}</span>
          </button>
        ))}
      </nav>
      {tab === "overview" ? (
        <>
          <Section title="Overview" icon={<Building2 size={18} />}>
            <div className="sp-field-grid">
              <Field label="Site name" value={site.name} /><Field label="Site ID" value={site.siteCode} />
              <Field label="Associated client" value={site.clientName} /><Field label="Location" value={location} />
              <Field label="Status" value={site.isActive ? "active" : "inactive"} /><Field label="Created" value={date(site.createdAt)} />
              <Field label="Last updated" value={date(site.updatedAt)} /><Field label="Site contact" value={site.contactName ?? "—"} />
            </div>
          </Section>
          <Section title="Operations snapshot" icon={<Clock3 size={18} />}>
            <div className="sp-field-grid">
              <Field label="Assigned auditors" value={profile.assignments.filter((row) => display(row.status) === "active").length} />
              <Field label="Scheduled visits" value={analytics.upcomingVisits} />
              <Field label="Open findings" value={analytics.openFindings} />
              <Field label="Pending reports" value={analytics.pendingReports} />
            </div>
          </Section>
        </>
      ) : null}

      {tab === "information" ? (
        <Section title="Site Information" icon={<Building2 size={18} />}>
          <div className="sp-field-grid">
            <Field label="Address" value={site.address} /><Field label="City" value={site.city} />
            <Field label="State" value={site.state} /><Field label="Postal code" value={site.postalCode} />
            <Field label="Country" value={site.country} /><Field label="Time zone" value={site.timeZone} />
            <Field label="Contact name" value={site.contactName} /><Field label="Contact email" value={site.contactEmail} />
            <Field label="Contact phone" value={site.contactPhone} /><Field label="Client code" value={site.clientCode} />
          </div>
          <div className="sp-note"><strong>Site-specific information</strong><p>{display(site.notes)}</p></div>
        </Section>
      ) : null}

      {tab === "geofencing" ? (
        <Section title="Geofencing" icon={<MapPin size={18} />}>
          <div className="sp-field-grid">
            <Field label="Latitude" value={site.latitude} /><Field label="Longitude" value={site.longitude} />
            <Field label="Configured radius" value={site.latitude !== null && site.longitude !== null ? `${site.geofenceRadiusMeters} m` : "—"} />
            <Field label="Configuration status" value={site.latitude !== null && site.longitude !== null ? "configured" : "not configured"} />
          </div>
          {site.latitude !== null && site.longitude !== null ? (
            <div className="sp-note"><ShieldCheck size={18} /><div><strong>Coordinates available</strong><p>A boundary map is not displayed because this deployment has no supported map integration. Attendance verification still uses the stored site coordinates and radius.</p></div></div>
          ) : <Empty icon={<MapPin size={26} />} title="No geofence configured" message="Add valid latitude and longitude to enable attendance geofence verification for this site." />}
        </Section>
      ) : null}

      {tab === "assignments" ? (
        <Section title="Auditor Assignments" icon={<Users size={18} />} aside={<button type="button" className="adash-btn adash-btn-xs" onClick={() => setReloadKey((value) => value + 1)}><RefreshCw size={14} /> Refresh</button>}>
          {capabilities.assignments ? (
            <>
              <Table rows={profile.assignments} columns={[
                ["Auditor", (row) => <strong>{display(row.auditorName)}</strong>], ["Employee ID", (row) => display(row.employeeCode)],
                ["Status", (row) => <Badge value={row.status} />], ["Client", (row) => display(row.clientName)],
                ["Site", (row) => display(row.siteName)], ["Assigned visits", (row) => display(row.assignedVisits)],
                ["Effective", (row) => `${display(row.effectiveFrom)} → ${display(row.effectiveTo)}`]
              ]} empty="No auditor assignments have been recorded for this site." />
              <div className="sp-note"><History size={18} /><div><strong>Assignment history</strong><p>Inactive assignments remain in this register to preserve audit history.</p></div></div>
            </>
          ) : <Empty icon={<Users size={26} />} title="Restricted" message="Your role does not include permission to view site assignments." />}
        </Section>
      ) : null}

      {tab === "schedule" ? (
        <Section title="Visit Schedule" icon={<CalendarDays size={18} />} aside={<button type="button" className="adash-btn adash-btn-xs adash-btn-primary" onClick={() => onOpenSchedule(site.id)}>Open full schedule</button>}>
          {capabilities.visits ? (
            <>
              <div className="sp-group-buttons">{[["all","All"],["scheduled","Upcoming"],["in_progress","Ongoing"],["completed","Completed"],["cancelled","Cancelled"]].map(([key, label]) => <button type="button" key={key} className={visitGroup === key ? "active" : ""} onClick={() => setVisitGroup(String(key))}>{label}</button>)}</div>
              <Table rows={filteredVisits} columns={[
                ["Visit", (row) => `#${display(row.visitId)}`], ["Date & time", (row) => `${date(row.plannedStart)} → ${date(row.plannedEnd)}`],
                ["Auditor", (row) => display(row.auditorName)], ["Status", (row) => <Badge value={row.status} />],
                ["Client", (row) => display(row.clientName)], ["Site", (row) => `${display(row.siteName)} (${display(row.siteCode)})`],
                ["Instructions", (row) => display(row.purpose || row.notes)]
              ]} empty="No visits in this group." />
            </>
          ) : <Empty icon={<CalendarDays size={26} />} title="Restricted" message="Your role does not include permission to view scheduled visits." />}
        </Section>
      ) : null}
      {tab === "attendance" ? (
        <Section title="Attendance" icon={<UserCheck size={18} />}>
          {capabilities.attendance ? (
            <>
              <h3 className="sp-subhead">Check-in history</h3>
              <Table rows={profile.attendance.checkIns} columns={[
                ["Auditor", (row) => display(row.auditorName)], ["Visit", (row) => `#${display(row.visitId)}`],
                ["Recorded", (row) => date(row.recordedAt)], ["Location source", (row) => display(row.locationSource)],
                ["Geofence", (row) => <Badge value={row.geofenceStatus ?? (row.locationVerified ? "verified" : "unverified")} />],
                ["Evidence", (row) => display(row.evidenceCount)]
              ]} empty="No check-in records for this site." />
              <h3 className="sp-subhead">Check-out history</h3>
              <Table rows={profile.attendance.checkOuts} columns={[
                ["Auditor", (row) => display(row.auditorName)], ["Visit", (row) => `#${display(row.visitId)}`],
                ["Recorded", (row) => date(row.recordedAt)],
                ["Geofence", (row) => <Badge value={row.geofenceStatus ?? (row.locationVerified ? "verified" : "unverified")} />],
                ["Evidence", (row) => display(row.evidenceCount)]
              ]} empty="No check-out records for this site." />
              <h3 className="sp-subhead">Attendance evidence references</h3>
              {profile.attendance.evidenceReferences.length ? (
                <Table rows={profile.attendance.evidenceReferences} columns={[
                  ["Evidence ID", (row) => `#${display(row.evidenceFileId)}`], ["File", (row) => display(row.originalFilename)],
                  ["Type", (row) => display(row.contentType)], ["Event", (row) => display(row.eventType)],
                  ["Uploaded", (row) => date(row.createdAt)], ["References", (row) => display(row.referenceCount)]
                ]} empty="No evidence references." />
              ) : <p className="sp-muted">No evidence references available for this site or your role does not include evidence access.</p>}
            </>
          ) : <Empty icon={<UserCheck size={26} />} title="Restricted" message="Your role does not include permission to view attendance and evidence metadata." />}
        </Section>
      ) : null}

      {tab === "inspections" ? (
        <Section title="Inspections" icon={<ClipboardCheck size={18} />}>
          {capabilities.inspections ? (
            <>
              <div className="sp-group-buttons">{[["all","All"],["ongoing","In progress"],["submitted","Submitted"],["amended","Amended"]].map(([key, label]) => <button type="button" key={key} className={inspectionGroup === key ? "active" : ""} onClick={() => setInspectionGroup(String(key))}>{label}</button>)}</div>
              <Table rows={filteredInspections} columns={[
                ["Inspection", (row) => `#${display(row.inspectionId)}`], ["Date", (row) => date(row.inspectionDate)],
                ["Auditor", (row) => display(row.auditorName)], ["Status", (row) => <Badge value={row.status} />],
                ["Submitted", (row) => date(row.submittedAt)], ["Visit", (row) => `#${display(row.visitId)}`]
              ]} empty="No inspections in this group." />
            </>
          ) : <Empty icon={<ClipboardCheck size={26} />} title="Restricted" message="Your role does not include permission to view inspections." />}
        </Section>
      ) : null}

      {tab === "findings" ? (
        <Section title="Findings and Corrective Actions" icon={<AlertTriangle size={18} />}>
          {capabilities.findings ? (
            <>
              <div className="sp-group-buttons">{[["all","All"],["open","Open"],["resolved","Resolved"],["verified","Verified"],["closed","Closed"]].map(([key, label]) => <button type="button" key={key} className={findingGroup === key ? "active" : ""} onClick={() => setFindingGroup(String(key))}>{label}</button>)}</div>
              <Table rows={filteredFindings} columns={[
                ["Finding", (row) => <strong>{display(row.title)}</strong>], ["Severity", (row) => <Badge value={row.severity} />],
                ["Status", (row) => <Badge value={row.manualStatus ?? row.status} />], ["Actions", (row) => display(row.correctiveActionCount)],
                ["Created", (row) => date(row.createdAt)]
              ]} empty="No findings in this group." />
              <h3 className="sp-subhead">Corrective actions</h3>
              {capabilities.correctiveActions ? (
                <Table rows={profile.correctiveActions} columns={[
                  ["Finding", (row) => display(row.findingTitle)], ["Action", (row) => display(row.actionText)],
                  ["Status", (row) => <Badge value={row.status} />], ["Target", (row) => date(row.targetDate)],
                  ["Completed", (row) => date(row.completedAt)], ["Verified", (row) => date(row.verifiedAt)]
                ]} empty="No corrective actions recorded for this site." />
              ) : <p className="sp-muted">Your role does not include permission to view corrective actions.</p>}
            </>
          ) : <Empty icon={<AlertTriangle size={26} />} title="Restricted" message="Your role does not include permission to view findings." />}
        </Section>
      ) : null}

      {tab === "reports" ? (
        <Section title="Reports" icon={<FileText size={18} />}>
          {capabilities.reports ? (
            <>
              <div className="sp-group-buttons">{[["all","All"],["draft","Draft"],["pending","Pending approval"],["issued","Issued"]].map(([key, label]) => <button type="button" key={key} className={reportGroup === key ? "active" : ""} onClick={() => setReportGroup(String(key))}>{label}</button>)}</div>
              <Table rows={filteredReports} columns={[
                ["Report", (row) => display(row.reportNumber)], ["Revision", (row) => display(row.revisionNumber)],
                ["Status", (row) => <Badge value={row.status} />], ["Created", (row) => date(row.createdAt)], ["Updated", (row) => date(row.updatedAt)]
              ]} empty="No reports in this group." />
            </>
          ) : <Empty icon={<FileText size={26} />} title="Restricted" message="Your role does not include permission to view reports." />}
        </Section>
      ) : null}

      {tab === "activity" ? (
        <Section title="Activity History" icon={<History size={18} />}>
          <Table rows={profile.activityHistory} columns={[
            ["When", (row) => date(row.occurredAt)], ["Event", (row) => display(row.eventType)],
            ["Target", (row) => `${display(row.targetType)} #${display(row.targetId)}`],
            ["Actor", (row) => display(row.actorEmail)], ["Details", (row) => display(row.metadata)]
          ]} empty="No activity has been recorded for this site." />
        </Section>
      ) : null}

      <div className="sp-footer-note"><CheckCircle2 size={15} /> Profile generated from live SAM records at {date(profile.generatedAt)}. All sections are scoped to this site.</div>
    </div>
  );
}
