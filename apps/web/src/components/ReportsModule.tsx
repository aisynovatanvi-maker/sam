import { useCallback, useEffect, useMemo, useState } from "react";
import {
  approveReport,
  createCorrection,
  createReport,
  getReportSummary,
  getReportWorkspace,
  issueReport,
  listEligibleInspections,
  listReports,
  reportDownloadUrl,
  reportExportUrl,
  requestReportChanges,
  shareReport,
  startReportReview,
  submitReport,
  updateReportContent,
  type EligibleInspection,
  type Report,
  type ReportMetadata,
  type ReportWorkspace,
  type Revision
} from "../services/reports.js";

type Props = { hasPermission: (permission: string) => boolean; onNotification: (message: string) => void; initialSearch?: string; initialStatus?: string };
type WorkspaceTab = "overview" | "findings" | "photos" | "actions" | "checklist" | "edit" | "preview" | "versions" | "history";
type ReasonKind = "changes" | "correction";
type ReportAction = "view" | "edit" | "preview_pdf" | "preview_report" | "download_pdf" | "download_word" | "review" | "start_review" | "request_changes" | "approve" | "issue" | "feedback" | "submit" | "correct" | "share" | "history" | "revisions";
type ReportActionItem = { id: ReportAction; label: string };

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  submitted: "Submitted for Review",
  changes_requested: "Changes Requested",
  approved: "Approved",
  issued: "Issued"
};
const STATUS_CLASS: Record<string, string> = {
  draft: "sam-report-badge draft",
  submitted: "sam-report-badge submitted",
  changes_requested: "sam-report-badge changes",
  approved: "sam-report-badge approved",
  issued: "sam-report-badge issued"
};
const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "draft", label: "Draft" },
  { value: "submitted", label: "Submitted" },
  { value: "changes_requested", label: "Changes Requested" },
  { value: "approved", label: "Approved" },
  { value: "issued", label: "Issued" }
];
const WORKSPACE_TABS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "findings", label: "Findings" },
  { id: "photos", label: "Photos" },
  { id: "actions", label: "Corrective Actions" },
  { id: "checklist", label: "Checklist" },
  { id: "edit", label: "Edit Content" },
  { id: "preview", label: "Preview" },
  { id: "versions", label: "Versions" },
  { id: "history", label: "Review & History" }
];

const fmt = (value?: string | null) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
};
const fmtDate = (value?: string | null) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
};
const text = (value: unknown, fallback = "Not recorded") => {
  if (value === null || value === undefined || value === "") return fallback;
  return String(value);
};

function canAction(report: Report, action: string, has: (permission: string) => boolean): boolean {
  const canView = has("reports.read") || has("reports.read_own");
  const status = report.status;
  if (action === "view" || action === "preview_report" || action === "revisions" || action === "history") return canView;
  if (action === "preview_pdf" || action === "download_pdf" || action === "download_word") return (has("reports.download") || canView) && !!report.currentRevisionId;
  if (action === "edit") return (has("reports.submit") || has("reports.review") || has("reports.correct")) && (status === "draft" || status === "changes_requested");
  if (action === "submit") return has("reports.submit") && (status === "draft" || status === "changes_requested");
  if (action === "review") return (has("reports.review") || has("reports.approve")) && status === "submitted";
  if (action === "start_review") return has("reports.review") && status === "submitted";
  if (action === "request_changes") return has("reports.review") && status === "submitted";
  if (action === "approve") return has("reports.approve") && status === "submitted";
  if (action === "issue") return has("reports.issue") && status === "approved";
  if (action === "feedback") return canView && status === "changes_requested";
  if (action === "share") return has("reports.issue") && (status === "approved" || status === "issued");
  if (action === "correct") return has("reports.correct") && status === "issued";
  return false;
}

function reportActions(report: Report, has: (permission: string) => boolean): ReportActionItem[] {
  const actions: ReportActionItem[] = [];
  const add = (id: ReportAction, label: string) => {
    if (canAction(report, id, has)) actions.push({ id, label });
  };
  add("view", "Open Workspace");
  if (report.status === "draft" || report.status === "changes_requested") add("edit", "Edit Report");
  add("preview_pdf", "Preview PDF");
  if (report.status !== "issued") add("preview_report", "Preview Report");
  add("download_pdf", "Download PDF");
  add("download_word", "Download Word");
  if (report.status === "submitted") {
    add("review", "Review Report");
    add("start_review", "Start Review");
    add("request_changes", "Request Changes");
    add("approve", "Approve Report");
  }
  if (report.status === "changes_requested") add("feedback", "View Management Feedback");
  if (report.status === "draft" || report.status === "changes_requested") add("submit", report.status === "changes_requested" ? "Resubmit for Review" : "Submit for Review");
  if (report.status === "approved") add("issue", "Issue Report");
  if (report.status === "issued") add("correct", "Create Correction");
  add("share", "Share with Client");
  add("revisions", "View Revisions");
  add("history", "View History");
  return actions;
}

function canWorkspace(workspace: ReportWorkspace, action: keyof ReportWorkspace["capabilities"]): boolean {
  return Boolean(workspace.capabilities[action]);
}

export default function ReportsModule({ hasPermission, onNotification, initialSearch = "", initialStatus = "" }: Props) {
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof getReportSummary>> | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [clientId, setClientId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [auditorId, setAuditorId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [inspectionDateFrom, setInspectionDateFrom] = useState("");
  const [inspectionDateTo, setInspectionDateTo] = useState("");
  const [sortBy, setSortBy] = useState<"id" | "inspectionDate" | "createdAt" | "updatedAt" | "status">("createdAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [actionMenuId, setActionMenuId] = useState<number | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [eligible, setEligible] = useState<EligibleInspection[]>([]);
  const [eligibleLoading, setEligibleLoading] = useState(false);
  const [selectedInspectionId, setSelectedInspectionId] = useState<number | "">("");
  const [generateBusy, setGenerateBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [workspace, setWorkspace] = useState<ReportWorkspace | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>("overview");
  const [reasonModal, setReasonModal] = useState<{ kind: ReasonKind; reportId: number; revisionId: number | null } | null>(null);
  const [reasonText, setReasonText] = useState("");
  const [issueConfirm, setIssueConfirm] = useState<{ reportId: number; revisionId: number } | null>(null);
  const [editForm, setEditForm] = useState<Partial<ReportMetadata>>({});
  const [savingContent, setSavingContent] = useState(false);

  const filters = useMemo(() => ({
    search: search || undefined,
    status: statusFilter || undefined,
    clientId: clientId ? Number(clientId) : undefined,
    siteId: siteId ? Number(siteId) : undefined,
    auditorId: auditorId ? Number(auditorId) : undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    inspectionDateFrom: inspectionDateFrom || undefined,
    inspectionDateTo: inspectionDateTo || undefined,
    sortBy,
    sortDir,
    page,
    pageSize
  }), [search, statusFilter, clientId, siteId, auditorId, dateFrom, dateTo, inspectionDateFrom, inspectionDateTo, sortBy, sortDir, page, pageSize]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reportSummary, reportList] = await Promise.all([getReportSummary(), listReports(filters)]);
      setSummary(reportSummary);
      setReports(reportList.items);
      setTotal(reportList.total);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to load reports.");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  const loadWorkspace = useCallback(async (id: number, tab?: WorkspaceTab) => {
    setWorkspaceLoading(true);
    try {
      const data = await getReportWorkspace(id);
      setWorkspace(data);
      setSelectedId(id);
      if (tab) setWorkspaceTab(tab);
      setEditForm(data.snapshot?.reportMetadata ? { ...data.snapshot.reportMetadata } : {});
    } catch (cause) {
      onNotification(cause instanceof Error ? cause.message : "Failed to load report workspace.");
    } finally {
      setWorkspaceLoading(false);
    }
  }, [onNotification]);

  useEffect(() => {
    void load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const sortToggle = (column: typeof sortBy) => {
    if (sortBy === column) setSortDir((current) => current === "asc" ? "desc" : "asc");
    else { setSortBy(column); setSortDir("asc"); }
    setPage(1);
  };
  const clearFilters = () => {
    setSearchInput("");
    setSearch("");
    setStatusFilter("");
    setClientId("");
    setSiteId("");
    setAuditorId("");
    setDateFrom("");
    setDateTo("");
    setInspectionDateFrom("");
    setInspectionDateTo("");
    setPage(1);
  };
  const kpis = [
    { label: "Total Reports", value: summary?.totalReports ?? 0, status: "", tone: "total" },
    { label: "Draft", value: summary?.draftReports ?? 0, status: "draft", tone: "draft" },
    { label: "Submitted for Review", value: summary?.submittedForReview ?? 0, status: "submitted", tone: "submitted" },
    { label: "Changes Requested", value: summary?.changesRequested ?? 0, status: "changes_requested", tone: "changes" },
    { label: "Approved", value: summary?.approvedReports ?? 0, status: "approved", tone: "approved" },
    { label: "Issued", value: summary?.issuedReports ?? 0, status: "issued", tone: "issued" },
    { label: "Pending Reports", value: summary?.pendingReports ?? 0, status: "pending", tone: "pending" }
  ];

  async function refreshAfterAction(id?: number) {
    await load();
    if (id) await loadWorkspace(id);
  }

  async function openGenerate() {
    setGenerateOpen(true);
    setEligibleLoading(true);
    setSelectedInspectionId("");
    try {
      setEligible(await listEligibleInspections());
    } catch (cause) {
      onNotification(cause instanceof Error ? cause.message : "Failed to load eligible inspections.");
    } finally {
      setEligibleLoading(false);
    }
  }

  async function doGenerate() {
    if (!selectedInspectionId) return;
    setGenerateBusy(true);
    try {
      const result = await createReport(Number(selectedInspectionId));
      onNotification(result.reused ? `Opened existing report ${result.report.reportNumber}.` : `Report ${result.report.reportNumber} generated.`);
      setGenerateOpen(false);
      await refreshAfterAction(result.report.id);
      setWorkspaceTab("overview");
    } catch (cause) {
      onNotification(cause instanceof Error ? cause.message : "Failed to generate report.");
    } finally {
      setGenerateBusy(false);
    }
  }

  async function doTableAction(report: Report, action: ReportAction) {
    setActionMenuId(null);
    const revisionId = report.currentRevisionId;
    try {
      if (action === "view") return void loadWorkspace(report.id, "overview");
      if (action === "edit") return void loadWorkspace(report.id, "edit");
      if (action === "preview_pdf" && revisionId) { window.open(reportDownloadUrl(revisionId, "pdf"), "_blank"); return; }
      if (action === "download_pdf" && revisionId) { window.open(reportDownloadUrl(revisionId, "pdf"), "_blank"); return; }
      if (action === "download_word" && revisionId) { window.open(reportDownloadUrl(revisionId, "word"), "_blank"); return; }
      if (action === "preview_report") return void loadWorkspace(report.id, "preview");
      if (action === "review" || action === "feedback") return void loadWorkspace(report.id, "history");
      if (action === "revisions") return void loadWorkspace(report.id, "versions");
      if (action === "history") return void loadWorkspace(report.id, "history");
      if (action === "request_changes" && revisionId) { setReasonModal({ kind: "changes", reportId: report.id, revisionId }); setReasonText(""); return; }
      if (action === "correct") { setReasonModal({ kind: "correction", reportId: report.id, revisionId }); setReasonText(""); return; }
      if (action === "issue" && revisionId) { setIssueConfirm({ reportId: report.id, revisionId }); return; }
      setBusyId(report.id);
      if (action === "submit" && revisionId) { await submitReport(revisionId); onNotification("Report submitted for review."); }
      if (action === "start_review" && revisionId) { await startReportReview(revisionId); onNotification("Review started."); }
      if (action === "approve" && revisionId) { await approveReport(revisionId); onNotification("Report approved."); }
      if (action === "share") { const result = await shareReport(report.id); onNotification(result.alreadyShared ? "Report was already shared for this revision." : `Report shared. ${result.notifiedUsers} client user(s) notified.`); }
      await refreshAfterAction(report.id);
    } catch (cause) {
      onNotification(cause instanceof Error ? cause.message : "Action failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function runWorkspaceAction(action: string) {
    if (!workspace) return;
    const revisionId = workspace.revision?.id;
    const reportId = workspace.report.id;
    try {
      if (action === "request_changes" && revisionId) { setReasonModal({ kind: "changes", reportId, revisionId }); setReasonText(""); return; }
      if (action === "correct") { setReasonModal({ kind: "correction", reportId, revisionId: revisionId ?? null }); setReasonText(""); return; }
      if (action === "download_pdf" && revisionId) { window.open(reportDownloadUrl(revisionId, "pdf"), "_blank"); return; }
      if (action === "download_word" && revisionId) { window.open(reportDownloadUrl(revisionId, "word"), "_blank"); return; }
      setBusyId(reportId);
      if (action === "start_review" && revisionId) { await startReportReview(revisionId); onNotification("Review started."); }
      if (action === "submit" && revisionId) { await submitReport(revisionId); onNotification("Report submitted for review."); }
      if (action === "approve" && revisionId) { await approveReport(revisionId); onNotification("Report approved."); }
      if (action === "issue" && revisionId) { setIssueConfirm({ reportId, revisionId }); return; }
      if (action === "share") { const result = await shareReport(reportId); onNotification(result.alreadyShared ? "Report was already shared for this revision." : `Report shared. ${result.notifiedUsers} client user(s) notified.`); }
      await refreshAfterAction(reportId);
    } catch (cause) {
      onNotification(cause instanceof Error ? cause.message : "Action failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function submitReason() {
    if (!reasonModal || !reasonText.trim()) {
      onNotification("A reason is required.");
      return;
    }
    const modal = reasonModal;
    setBusyId(modal.reportId);
    try {
      if (modal.kind === "changes" && modal.revisionId) {
        await requestReportChanges(modal.revisionId, reasonText.trim());
        onNotification("Changes requested.");
      } else {
        await createCorrection(modal.reportId, reasonText.trim());
        onNotification("Correction revision created.");
      }
      setReasonModal(null);
      setReasonText("");
      await refreshAfterAction(modal.reportId);
    } catch (cause) {
      onNotification(cause instanceof Error ? cause.message : "Action failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function confirmIssue() {
    if (!issueConfirm) return;
    setBusyId(issueConfirm.reportId);
    try {
      await issueReport(issueConfirm.revisionId);
      onNotification("Report issued and shared with the client.");
      setIssueConfirm(null);
      await refreshAfterAction(issueConfirm.reportId);
    } catch (cause) {
      onNotification(cause instanceof Error ? cause.message : "Failed to issue report.");
    } finally {
      setBusyId(null);
    }
  }

  async function saveContent() {
    if (!selectedId) return;
    setSavingContent(true);
    try {
      await updateReportContent(selectedId, editForm);
      onNotification("Report content saved and documents regenerated.");
      await refreshAfterAction(selectedId);
    } catch (cause) {
      onNotification(cause instanceof Error ? cause.message : "Failed to save report content.");
    } finally {
      setSavingContent(false);
    }
  }

  const selectedInspection = eligible.find((item) => item.id === selectedInspectionId);
  const metadata = workspace?.snapshot?.reportMetadata;

  if (selectedId !== null) {
    return (
      <div className="sam-reports-page sam-report-workspace-page">
        <section className="sam-report-workspace-head">
          <div>
            <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => { setSelectedId(null); setWorkspace(null); void load(); }}>← Back to Reports</button>
            <h1>{workspace?.report.reportNumber ?? `Report #${selectedId}`}</h1>
            <p>Report management, review and issuing workspace</p>
          </div>
          {workspace ? <div className="sam-report-workspace-actions">
            {canWorkspace(workspace, "startReview") ? <button type="button" className="sam-btn-secondary" disabled={busyId === selectedId} onClick={() => void runWorkspaceAction("start_review")}>Start Review</button> : null}
            {canWorkspace(workspace, "submit") ? <button type="button" className="sam-btn-primary" disabled={busyId === selectedId} onClick={() => void runWorkspaceAction("submit")}>Submit for Review</button> : null}
            {canWorkspace(workspace, "requestChanges") ? <button type="button" className="sam-btn-secondary" disabled={busyId === selectedId} onClick={() => void runWorkspaceAction("request_changes")}>Request Changes</button> : null}
            {canWorkspace(workspace, "approve") ? <button type="button" className="sam-btn-primary" disabled={busyId === selectedId} onClick={() => void runWorkspaceAction("approve")}>Approve</button> : null}
            {canWorkspace(workspace, "issue") ? <button type="button" className="sam-btn-primary" disabled={busyId === selectedId} onClick={() => void runWorkspaceAction("issue")}>Issue & Share</button> : null}
            {canWorkspace(workspace, "share") ? <button type="button" className="sam-btn-secondary" disabled={busyId === selectedId} onClick={() => void runWorkspaceAction("share")}>Share with Client</button> : null}
            {canWorkspace(workspace, "correct") ? <button type="button" className="sam-btn-secondary" disabled={busyId === selectedId} onClick={() => void runWorkspaceAction("correct")}>Create Correction</button> : null}
            {canWorkspace(workspace, "download") && workspace.revision ? <a className="sam-btn-secondary" href={reportDownloadUrl(workspace.revision.id, "pdf")} target="_blank" rel="noreferrer">Download PDF</a> : null}
            {canWorkspace(workspace, "download") && workspace.revision ? <a className="sam-btn-secondary" href={reportDownloadUrl(workspace.revision.id, "word")} target="_blank" rel="noreferrer">Download DOCX</a> : null}
          </div> : null}
        </section>

        {workspaceLoading && !workspace ? <section className="sam-card"><p className="sam-muted">Loading report workspace…</p></section> : null}
        {workspace ? <>
          <section className="sam-card sam-report-workspace-summary">
            <div><strong>Status</strong><span className={STATUS_CLASS[workspace.report.status]}>{STATUS_LABELS[workspace.report.status] ?? workspace.report.status}</span></div>
            <div><strong>Revision</strong><span>{workspace.revision?.revisionNumber ?? "—"}</span></div>
            <div><strong>Client</strong><span>{text(workspace.report.clientName)}</span></div>
            <div><strong>Site</strong><span>{text(workspace.report.siteName)} {workspace.report.siteCode ? `(${workspace.report.siteCode})` : ""}</span></div>
            <div><strong>Inspection</strong><span>INS-{workspace.report.inspectionId} · {fmtDate(workspace.report.inspectionDate)}</span></div>
            <div><strong>Auditor</strong><span>{text(workspace.report.auditorName)}</span></div>
            <div><strong>Prepared by</strong><span>{text(workspace.revision?.preparedByEmail)}</span></div>
            <div><strong>Last updated</strong><span>{fmt(workspace.report.updatedAt)}</span></div>
          </section>

          <nav className="sam-report-tabs" aria-label="Report sections">
            {WORKSPACE_TABS.map((tab) => <button key={tab.id} type="button" className={workspaceTab === tab.id ? "active" : ""} onClick={() => setWorkspaceTab(tab.id)}>{tab.label}</button>)}
          </nav>

          <section className="sam-card sam-report-workspace-panel">
            {workspaceTab === "overview" ? <div className="sam-report-detail-grid">
              <div><h3>Executive Summary</h3><p>{text(metadata?.executiveSummary || workspace.snapshot?.inspection.summary, "No summary recorded.")}</p></div>
              <div><h3>Purpose and Scope</h3><p>{text(metadata?.scope)}</p></div>
              <div><h3>Methodology</h3><p>{text(metadata?.methodology)}</p></div>
              <div><h3>Observations</h3><p>{text(metadata?.observations || workspace.snapshot?.inspection.notes)}</p></div>
              <div><h3>Key Risks</h3><p>{text(metadata?.keyRisks, "No key risks recorded.")}</p></div>
              <div><h3>Conclusion</h3><p>{text(metadata?.conclusion, "No conclusion recorded.")}</p></div>
              <div><h3>Recommendations</h3><p className="sam-preserve-lines">{text(metadata?.recommendations, "No recommendations recorded.")}</p></div>
              <div><h3>Sign-off</h3><p>{text(metadata?.signOffName)} · {text(metadata?.signOffRole)}</p></div>
            </div> : null}

            {workspaceTab === "findings" ? workspace.findings.length === 0 ? <p className="sam-muted">No findings were recorded for this inspection.</p> : <table className="sam-reports-table"><thead><tr><th>Finding</th><th>Severity</th><th>Status</th><th>Description</th><th>Comments</th><th>Photos</th></tr></thead><tbody>{workspace.findings.map((finding) => <tr key={finding.id}><td><strong>{finding.title}</strong><small>{text(finding.category, "General")}</small></td><td>{finding.severity}</td><td>{finding.status.replaceAll("_", " ")}</td><td>{finding.description}</td><td>{text(finding.comments)}</td><td>{workspace.evidenceEntries.filter((entry) => entry.findingIds.includes(finding.id)).length}</td></tr>)}</tbody></table> : null}

            {workspaceTab === "photos" ? workspace.evidenceEntries.length === 0 ? <p className="sam-muted">No photographic evidence was recorded for this inspection.</p> : <div className="sam-report-photo-grid">{workspace.evidenceEntries.map((entry) => <article key={entry.id} className="sam-report-photo-card">
              <img src={entry.thumbnailUrl} alt={entry.originalFilename} />
              <div><strong>{entry.originalFilename}</strong><small>{fmt(entry.captureTimestamp ?? entry.createdAt)}</small><p>{text(entry.description, "No description recorded")}</p><p className="sam-report-photo-links">{entry.findingTitles.length ? `Findings: ${entry.findingTitles.join(", ")}` : "General evidence"}<br /><a href={entry.fullSizeUrl} target="_blank" rel="noreferrer">Open full size</a></p></div>
            </article>)}</div> : null}

            {workspaceTab === "actions" ? workspace.correctiveActions.length === 0 ? <p className="sam-muted">No corrective actions were recorded.</p> : <table className="sam-reports-table"><thead><tr><th>Action</th><th>Finding</th><th>Status</th><th>Target Date</th><th>Owner</th></tr></thead><tbody>{workspace.correctiveActions.map((action) => <tr key={action.id}><td>{action.actionText}</td><td>Finding {action.findingId}</td><td>{action.status.replaceAll("_", " ")}</td><td>{fmtDate(action.targetDate)}</td><td>{text(action.ownerUserId)}</td></tr>)}</tbody></table> : null}

            {workspaceTab === "checklist" ? workspace.inspectionItems.length === 0 ? <p className="sam-muted">No checklist items were recorded.</p> : <table className="sam-reports-table"><thead><tr><th>Item</th><th>Category</th><th>Observed Condition</th><th>Result</th><th>Notes</th></tr></thead><tbody>{workspace.inspectionItems.map((item) => <tr key={item.id}><td>{item.description}</td><td>{text(item.category)}</td><td>{text(item.observedCondition)}</td><td>{item.result.replaceAll("_", " ")}</td><td>{text(item.notes)}</td></tr>)}</tbody></table> : null}

            {workspaceTab === "edit" ? canWorkspace(workspace, "editContent") ? <div className="sam-report-editor">
              <h3>Prepare Report Content</h3>
              <p className="sam-muted">Edits update the current revision and regenerate its documents.</p>
              {([["title", "Report title"], ["executiveSummary", "Executive summary"], ["scope", "Purpose and scope"], ["methodology", "Methodology"], ["observations", "Observations"], ["keyRisks", "Key risks"], ["recommendations", "Recommendations"], ["conclusion", "Conclusion"], ["signOffName", "Sign-off name"], ["signOffRole", "Sign-off role"]] as Array<[keyof ReportMetadata, string]>).map(([field, label]) => <label key={field}>{label}{field === "executiveSummary" || field === "scope" || field === "methodology" || field === "observations" || field === "keyRisks" || field === "recommendations" || field === "conclusion" ? <textarea value={editForm[field] ?? ""} onChange={(event) => setEditForm((current) => ({ ...current, [field]: event.target.value }))} /> : <input value={editForm[field] ?? ""} onChange={(event) => setEditForm((current) => ({ ...current, [field]: event.target.value }))} />}</label>)}
              <button type="button" className="sam-btn-primary" disabled={savingContent} onClick={() => void saveContent()}>{savingContent ? "Saving…" : "Save Report Content"}</button>
            </div> : <p className="sam-muted">This report revision cannot be edited.</p> : null}

            {workspaceTab === "preview" ? <div className="sam-report-preview-body">
              <h2>{text(metadata?.title, "Site Audit Report")}</h2>
              <div className="sam-report-preview-grid">
                <div><strong>Report</strong><span>{workspace.report.reportNumber}</span></div>
                <div><strong>Revision</strong><span>{workspace.revision?.revisionNumber ?? "—"}</span></div>
                <div><strong>Client</strong><span>{text(workspace.snapshot?.client.name)}</span></div>
                <div><strong>Site</strong><span>{text(workspace.snapshot?.site.name)}</span></div>
                <div><strong>Inspection date</strong><span>{fmtDate(workspace.snapshot?.inspection.inspectionDate)}</span></div>
                <div><strong>Auditor</strong><span>{text(workspace.snapshot?.auditor.fullName)}</span></div>
              </div>
              <h3>Executive Summary</h3><p>{text(metadata?.executiveSummary || workspace.snapshot?.inspection.summary, "No summary recorded.")}</p>
              <h3>Findings</h3>{workspace.findings.length ? <table className="sam-reports-table"><thead><tr><th>Finding</th><th>Severity</th><th>Status</th><th>Description</th></tr></thead><tbody>{workspace.findings.map((finding) => <tr key={finding.id}><td>{finding.title}</td><td>{finding.severity}</td><td>{finding.status.replaceAll("_", " ")}</td><td>{finding.description}</td></tr>)}</tbody></table> : <p className="sam-muted">No findings recorded.</p>}
              <h3>Photographic Evidence</h3>{workspace.evidenceEntries.length ? <ul className="sam-report-evidence-list">{workspace.evidenceEntries.map((entry) => <li key={entry.id}><strong>{entry.originalFilename}</strong> — {text(entry.description, "No description")} ({fmt(entry.captureTimestamp ?? entry.createdAt)})</li>)}</ul> : <p className="sam-muted">No evidence recorded.</p>}
              <h3>Recommendations / Corrective Actions</h3>{workspace.correctiveActions.length ? <ul>{workspace.correctiveActions.map((action) => <li key={action.id}>{action.actionText} <small>({action.status.replaceAll("_", " ")})</small></li>)}</ul> : <p className="sam-muted">No corrective actions recorded.</p>}
              <h3>Conclusion</h3><p>{text(metadata?.conclusion, "No conclusion recorded.")}</p>
              <div className="sam-actions"><button type="button" className="sam-btn-secondary" onClick={() => window.print()}>Print Preview</button></div>
            </div> : null}

            {workspaceTab === "versions" ? <table className="sam-reports-table"><thead><tr><th>Revision</th><th>Status</th><th>Created</th><th>Prepared By</th><th>Change Summary</th><th>Files</th></tr></thead><tbody>{workspace.revisions.map((revision: Revision) => <tr key={revision.id}><td>{revision.revisionNumber}{workspace.report.currentRevisionId === revision.id ? " (latest)" : ""}</td><td><span className={STATUS_CLASS[revision.status]}>{STATUS_LABELS[revision.status] ?? revision.status}</span></td><td>{fmt(revision.createdAt)}</td><td>{text(revision.preparedByEmail)}</td><td>{text(revision.correctionReason ?? revision.reviewComments)}</td><td className="sam-actions"><a className="sam-btn-secondary sam-btn-xs" href={reportDownloadUrl(revision.id, "pdf")} target="_blank" rel="noreferrer">PDF</a><a className="sam-btn-secondary sam-btn-xs" href={reportDownloadUrl(revision.id, "word")} target="_blank" rel="noreferrer">DOCX</a></td></tr>)}</tbody></table> : null}

            {workspaceTab === "history" ? <div className="sam-report-history-layout">
              <div>
                <h3>Review History</h3>
                {workspace.history.length === 0 ? <p className="sam-muted">No history recorded.</p> : <ol className="sam-report-timeline">{workspace.history.map((event) => <li key={event.id}><strong>{event.eventType.replaceAll("_", " ")}</strong><span>{fmt(event.occurredAt)}</span><small>{text(event.actorEmail, "System")} {event.targetType ? `· ${event.targetType} #${event.targetId ?? "—"}` : ""}</small>{event.details ? <p>{event.details}</p> : null}</li>)}</ol>}
                <h3>Review Comments</h3>
                {workspace.revisions.filter((revision) => revision.reviewComments).length === 0 ? <p className="sam-muted">No review comments recorded.</p> : <ul>{workspace.revisions.filter((revision) => revision.reviewComments).map((revision) => <li key={revision.id}>Revision {revision.revisionNumber}: {revision.reviewComments}</li>)}</ul>}
                <h3>Sharing History</h3>
                {workspace.shares.length === 0 ? <p className="sam-muted">No sharing history.</p> : <table className="sam-reports-table"><thead><tr><th>Shared At</th><th>Revision</th><th>Client</th><th>Shared By</th></tr></thead><tbody>{workspace.shares.map((share) => <tr key={share.id}><td>{fmt(share.sharedAt)}</td><td>#{share.revisionId}</td><td>{text(share.clientName)}</td><td>{text(share.sharedByEmail)}</td></tr>)}</tbody></table>}
              </div>
            </div> : null}
          </section>
        </> : null}

        {reasonModal ? <div className="sam-modal-backdrop" role="dialog" aria-modal="true"><div className="sam-modal sam-report-modal">
          <div className="sam-modal-head"><h2>{reasonModal.kind === "changes" ? "Request Changes" : "Create Correction"}</h2><button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setReasonModal(null)}>Close</button></div>
          <label>{reasonModal.kind === "changes" ? "Review comments" : "Correction reason"}<textarea value={reasonText} onChange={(event) => setReasonText(event.target.value)} /></label>
          <div className="sam-actions"><button type="button" className="sam-btn-primary" disabled={!reasonText.trim() || busyId === reasonModal.reportId} onClick={() => void submitReason()}>Confirm</button><button type="button" className="sam-btn-secondary" onClick={() => setReasonModal(null)}>Cancel</button></div>
        </div></div> : null}
        {issueConfirm ? <div className="sam-modal-backdrop" role="dialog" aria-modal="true"><div className="sam-modal sam-report-modal">
          <div className="sam-modal-head"><h2>Confirm Issue</h2><button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setIssueConfirm(null)}>Close</button></div>
          <p className="sam-report-issue-warning">Issuing this report makes the current revision official and shares it with the client. This action cannot be undone.</p>
          <div className="sam-actions"><button type="button" className="sam-btn-primary" disabled={busyId === issueConfirm.reportId} onClick={() => void confirmIssue()}>Issue Report</button><button type="button" className="sam-btn-secondary" onClick={() => setIssueConfirm(null)}>Cancel</button></div>
        </div></div> : null}
      </div>
    );
  }

  return ( 
    <div className="sam-reports-page adash"> 
      <header className="adash-hero rm-header"> 
        <div className="adash-hero-copy"> 
          <p className="adash-eyebrow">Reports &amp; analytics</p> 
          <h1>Reports &amp; Analytics</h1> 
          <p className="adash-sub">Generate, manage, review, approve and issue site audit reports from a centralised reporting workspace.</p> 
        </div> 
        <div className="adash-hero-actions"> 
          <div className="adash-action-row"> 
            <button type="button" className="adash-btn" onClick={() => void load()}>Refresh</button> 
            <button type="button" className="adash-btn" onClick={() => window.open(reportExportUrl(filters), "_blank")}>Export CSV</button> 
            {hasPermission("reports.create") ? <button type="button" className="adash-btn adash-btn-primary" onClick={() => void openGenerate()}>Generate Report</button> : null} 
          </div> 
        </div> 
      </header>

      <section className="sam-reports-kpi-grid">
        {kpis.map((kpi) => <button key={kpi.label} type="button" className={`sam-reports-kpi sam-reports-kpi-btn sam-reports-kpi-${kpi.tone}`} onClick={() => { setStatusFilter(kpi.status); setPage(1); }}><span>{kpi.value}</span><small>{kpi.label}</small></button>)}
      </section>

      <section className="sam-card sam-reports-toolbar">
        <input placeholder="Search by report ID, inspection, site, client or auditor" value={searchInput} onChange={(event) => { setSearchInput(event.target.value); setSearch(event.target.value.trim()); setPage(1); }} />
        <input type="number" placeholder="Client ID" value={clientId} onChange={(event) => { setClientId(event.target.value); setPage(1); }} aria-label="Client ID" />
        <input type="number" placeholder="Site ID" value={siteId} onChange={(event) => { setSiteId(event.target.value); setPage(1); }} aria-label="Site ID" />
        <input type="number" placeholder="Auditor employee ID" value={auditorId} onChange={(event) => { setAuditorId(event.target.value); setPage(1); }} aria-label="Auditor employee ID" />
        <input type="date" value={inspectionDateFrom} onChange={(event) => { setInspectionDateFrom(event.target.value); setPage(1); }} aria-label="Inspection date from" />
        <input type="date" value={inspectionDateTo} onChange={(event) => { setInspectionDateTo(event.target.value); setPage(1); }} aria-label="Inspection date to" />
        <input type="date" value={dateFrom} onChange={(event) => { setDateFrom(event.target.value); setPage(1); }} aria-label="Created from" />
        <input type="date" value={dateTo} onChange={(event) => { setDateTo(event.target.value); setPage(1); }} aria-label="Created to" />
      </section>
      <section className="sam-report-status-filters" role="group" aria-label="Report status filters">
        {STATUS_FILTERS.map((filter) => <button key={filter.value || "all"} type="button" className={statusFilter === filter.value ? "active" : ""} aria-pressed={statusFilter === filter.value} onClick={() => { setStatusFilter(filter.value); setPage(1); }}>{filter.label}</button>)}
        <button type="button" className="sam-report-filter-clear" onClick={clearFilters}>Clear Filters</button>
      </section>

      {error ? <section className="sam-card"><p className="sam-field-error">{error}</p></section> : null}

      <section className="sam-card sam-reports-table-wrap">
        <div className="sam-reports-table-head"><h2>Reports Register</h2><label>Rows <select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}>{[10, 20, 50].map((size) => <option key={size} value={size}>{size}</option>)}</select></label></div>
        {loading ? <p className="sam-muted">Loading reports…</p> : reports.length === 0 ? (
          <div className="sam-reports-empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /><path d="M16 13H8M16 17H8M10 9H8" /></svg><h2>No reports found</h2><p>Adjust filters or generate a report from a completed inspection.</p></div>
        ) : (
          <div className="sam-reports-table-scroll"><table className="sam-reports-table"><thead><tr>
            <th><button type="button" className="sam-sort-btn" onClick={() => sortToggle("id")}>Report ID</button></th>
            <th><button type="button" className="sam-sort-btn" onClick={() => sortToggle("inspectionDate")}>Inspection</button></th>
            <th>Site</th><th>Client</th><th>Auditor</th>
            <th><button type="button" className="sam-sort-btn" onClick={() => sortToggle("createdAt")}>Created</button></th>
            <th><button type="button" className="sam-sort-btn" onClick={() => sortToggle("updatedAt")}>Last Updated</button></th>
            <th><button type="button" className="sam-sort-btn" onClick={() => sortToggle("status")}>Status</button></th><th>Actions</th>
          </tr></thead><tbody>{reports.map((report) => (
            <tr key={report.id}>
              <td><strong>{report.reportNumber}</strong><small>#{report.id} · Rev {report.latestRevisionNumber ?? "—"}</small></td>
              <td><strong>INS-{report.inspectionId}</strong><small>{fmtDate(report.inspectionDate)}</small></td>
              <td><strong>{text(report.siteName)}</strong><small>{text(report.siteCode, "No site code")}</small></td>
              <td>{text(report.clientName)}</td><td>{text(report.auditorName)}</td><td>{fmtDate(report.createdAt)}</td><td>{fmtDate(report.updatedAt)}</td>
              <td><span className={STATUS_CLASS[report.status] ?? "sam-report-badge"}>{STATUS_LABELS[report.status] ?? report.status}</span></td>
              <td><div className="sam-report-actions">
                <button type="button" className="sam-btn-secondary sam-btn-xs" disabled={busyId === report.id} onClick={() => setActionMenuId(actionMenuId === report.id ? null : report.id)}>{busyId === report.id ? "Working…" : "Actions ▾"}</button>
                {actionMenuId === report.id ? <div className="sam-report-action-menu">
                  {reportActions(report, hasPermission).map((action) => <button key={action.id} type="button" onClick={() => void doTableAction(report, action.id)}>{action.label}</button>)}
                </div> : null}
              </div></td>
            </tr>
          ))}</tbody></table></div>
        )}
        <div className="sam-reports-pagination"><button type="button" className="sam-btn-secondary sam-btn-xs" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button><span>Page {page} of {totalPages} · {total} report(s)</span><button type="button" className="sam-btn-secondary sam-btn-xs" disabled={page >= totalPages} onClick={() => setPage((current) => current + 1)}>Next</button></div>
      </section>

      {generateOpen ? <div className="sam-modal-backdrop" role="dialog" aria-modal="true"><div className="sam-modal sam-report-modal">
        <div className="sam-modal-head"><h2>Generate Report</h2><button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setGenerateOpen(false)}>Close</button></div>
        {eligibleLoading ? <p className="sam-muted">Loading eligible inspections…</p> : <>
          <label>Completed inspection<select value={selectedInspectionId} onChange={(event) => setSelectedInspectionId(event.target.value ? Number(event.target.value) : "")}><option value="">Select inspection</option>{eligible.map((item) => <option key={item.id} value={item.id}>INS-{item.id} · {item.siteName} · {item.clientName}{item.reportId ? ` (Report exists: ${item.reportNumber})` : ""}</option>)}</select></label>
          {selectedInspection ? <div className="sam-report-generate-detail"><div><strong>Site</strong><span>{selectedInspection.siteName}</span></div><div><strong>Client</strong><span>{selectedInspection.clientName}</span></div><div><strong>Auditor</strong><span>{text(selectedInspection.auditorName)}</span></div><div><strong>Inspection date</strong><span>{fmtDate(selectedInspection.inspectionDate)}</span></div><div><strong>Existing report</strong><span>{selectedInspection.reportNumber ?? "None"}</span></div></div> : null}
          <div className="sam-actions"><button type="button" className="sam-btn-primary" disabled={!selectedInspectionId || generateBusy} onClick={() => void doGenerate()}>{generateBusy ? "Opening…" : selectedInspection?.reportId ? "Open Existing Report" : "Generate Report"}</button><button type="button" className="sam-btn-secondary" onClick={() => setGenerateOpen(false)}>Cancel</button></div>
        </>}
      </div></div> : null}

      {reasonModal ? <div className="sam-modal-backdrop" role="dialog" aria-modal="true"><div className="sam-modal sam-report-modal">
        <div className="sam-modal-head"><h2>{reasonModal.kind === "changes" ? "Request Changes" : "Create Correction"}</h2><button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setReasonModal(null)}>Close</button></div>
        <label>{reasonModal.kind === "changes" ? "Review comments" : "Correction reason"}<textarea value={reasonText} onChange={(event) => setReasonText(event.target.value)} /></label>
        <div className="sam-actions"><button type="button" className="sam-btn-primary" disabled={!reasonText.trim() || busyId === reasonModal.reportId} onClick={() => void submitReason()}>Confirm</button><button type="button" className="sam-btn-secondary" onClick={() => setReasonModal(null)}>Cancel</button></div>
      </div></div> : null}

      {issueConfirm ? <div className="sam-modal-backdrop" role="dialog" aria-modal="true"><div className="sam-modal sam-report-modal">
        <div className="sam-modal-head"><h2>Confirm Issue</h2><button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setIssueConfirm(null)}>Close</button></div>
        <p className="sam-report-issue-warning">Issuing this report makes the current revision official and shares it with the client. This action cannot be undone.</p>
        <div className="sam-actions"><button type="button" className="sam-btn-primary" disabled={busyId === issueConfirm.reportId} onClick={() => void confirmIssue()}>Issue Report</button><button type="button" className="sam-btn-secondary" onClick={() => setIssueConfirm(null)}>Cancel</button></div>
      </div></div> : null}
    </div>
  );
}
