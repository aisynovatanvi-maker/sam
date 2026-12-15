import { useEffect, useMemo, useRef, useState } from "react";
import { listClients, listSites, type Client, type Site } from "../services/registry.js";
import { createReport } from "../services/reports.js";
import {
  approveSubmittedInspection,
  getSubmittedInspectionDetail,
  listSubmittedInspections,
  rejectSubmittedInspection,
  requestSubmittedInspectionAmendment,
  startSubmittedInspectionReview,
  submittedInspectionCsvUrl,
  submittedInspectionReportUrl,
  type ReviewDecisionPayload,
  type SubmittedInspectionDetailResponse,
  type SubmittedInspectionList,
  type SubmittedInspectionFilters
} from "../services/submittedInspections.js";

interface SubmittedInspectionsProps {
  viewer: "admin" | "client" | "auditor";
  selectedId: number | null;
  onOpen: (id: number) => void;
  onClose: () => void;
  onReviewChanged?: () => void;
}

type DetailTab = "overview" | "checklist" | "findings" | "evidence" | "actions" | "report" | "history";
type DecisionType = "approve" | "request_amendment" | "reject";

const TABS: Array<{ key: DetailTab; label: string }> = [
  { key: "overview", label: "Overview" },
  { key: "checklist", label: "Inspection Checklist" },
  { key: "findings", label: "Findings Review" },
  { key: "evidence", label: "Evidence & Photographs" },
  { key: "actions", label: "Corrective Actions" },
  { key: "report", label: "Report Review" },
  { key: "history", label: "Review History" }
];

const DECISION_LABELS: Record<DecisionType, string> = {
  approve: "Approve Inspection",
  request_amendment: "Request Amendment",
  reject: "Reject Inspection"
};

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function statusClass(status: string): string {
  return status.replace(/[^a-z_]/g, "");
}

export default function SubmittedInspections({ viewer, selectedId, onOpen, onClose, onReviewChanged }: SubmittedInspectionsProps) {
  const [result, setResult] = useState<SubmittedInspectionList | null>(null);
  const [detail, setDetail] = useState<SubmittedInspectionDetailResponse | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [filters, setFilters] = useState<SubmittedInspectionFilters>({ page: 1, pageSize: 20, sort: "submitted_at", direction: "desc" });
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>("overview");
  const [decision, setDecision] = useState<DecisionType | null>(null);
  const [decisionRemarks, setDecisionRemarks] = useState("");
  const [decisionFindingIds, setDecisionFindingIds] = useState<number[]>([]);
  const [decisionChecklistIds, setDecisionChecklistIds] = useState<number[]>([]);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ url: string; title: string } | null>(null);
  const [generateBusy, setGenerateBusy] = useState(false);
  const reviewStartedFor = useRef<number | null>(null);

  async function refreshList(): Promise<void> {
    const items = await listSubmittedInspections(filters);
    setResult(items);
    setError(null);
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    listSubmittedInspections(filters)
      .then((items) => { if (active) { setResult(items); setError(null); } })
      .catch((loadError) => { if (active) setError(loadError instanceof Error ? loadError.message : "Failed to load submitted inspections."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [filters]);

  useEffect(() => {
    if (viewer !== "admin") return;
    listClients().then(setClients).catch(() => setClients([]));
    listSites().then(setSites).catch(() => setSites([]));
  }, [viewer]);

  useEffect(() => {
    let active = true;
    if (selectedId === null) {
      setDetail(null);
      setDetailError(null);
      setActiveTab("overview");
      return () => { active = false; };
    }
    setDetailLoading(true);
    setDetailError(null);
    setActiveTab("overview");
    getSubmittedInspectionDetail(selectedId)
      .then((item) => {
        if (!active) return;
        setDetail(item);
        if (item.inspection.canReview && item.review.status === "under_review" && !item.review.startedAt && reviewStartedFor.current !== item.inspection.id) {
          reviewStartedFor.current = item.inspection.id;
          void startSubmittedInspectionReview(item.inspection.id).catch(() => undefined);
        }
      })
      .catch((loadError) => { if (active) setDetailError(loadError instanceof Error ? loadError.message : "Failed to load inspection details."); })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [selectedId]);

  const summary = result?.summary;
  const totalPages = useMemo(() => {
    if (!result || result.pageSize <= 0) return 1;
    return Math.max(1, Math.ceil(result.total / result.pageSize));
  }, [result]);

  const visibleSites = useMemo(() => {
    if (!filters.clientId) return sites;
    return sites.filter((site) => site.clientId === filters.clientId);
  }, [sites, filters.clientId]);

  const activeFilters = useMemo(() => {
    const labels: Array<{ key: keyof SubmittedInspectionFilters; label: string }> = [];
    const keys: Array<[keyof SubmittedInspectionFilters, string]> = [
      ["search", "Search"], ["clientId", "Client"], ["siteId", "Site"], ["status", "Submission"],
      ["reviewStatus", "Review"], ["reportStatus", "Report"], ["auditor", "Auditor"],
      ["dateFrom", "From"], ["dateTo", "To"]
    ];
    for (const [key, label] of keys) {
      const value = filters[key];
      if (value !== undefined && value !== null && value !== "") labels.push({ key, label });
    }
    return labels;
  }, [filters]);

  function updateFilter(key: keyof SubmittedInspectionFilters, value: string | number): void {
    setFilters((current) => ({ ...current, [key]: value || undefined, page: key === "page" ? Number(value) : 1 }));
  }

  function clearFilters(): void {
    setFilters({ page: 1, pageSize: filters.pageSize ?? 20, sort: "submitted_at", direction: "desc" });
  }

  function openDecision(type: DecisionType): void {
    setDecision(type);
    setDecisionRemarks("");
    setDecisionFindingIds([]);
    setDecisionChecklistIds([]);
    setDecisionError(null);
  }

  async function submitDecision(): Promise<void> {
    if (!decision || !detail) return;
    if (decision !== "approve" && !decisionRemarks.trim()) {
      setDecisionError("A reason is required before you continue.");
      return;
    }
    setDecisionBusy(true);
    setDecisionError(null);
    const payload: ReviewDecisionPayload = {
      remarks: decisionRemarks.trim(),
      findingIds: decisionFindingIds,
      checklistItemIds: decisionChecklistIds
    };
    try {
      const updated = decision === "approve"
        ? await approveSubmittedInspection(detail.inspection.id, payload)
        : decision === "reject"
          ? await rejectSubmittedInspection(detail.inspection.id, payload)
          : await requestSubmittedInspectionAmendment(detail.inspection.id, payload);
      setDetail(updated);
      setDecision(null);
      await refreshList();
      onReviewChanged?.();
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : "Failed to save review decision.");
    } finally {
      setDecisionBusy(false);
    }
  }

  async function generateReport(): Promise<void> {
    if (!detail) return;
    setGenerateBusy(true);
    try {
      await createReport(detail.inspection.id);
      setDetail(await getSubmittedInspectionDetail(detail.inspection.id));
      await refreshList();
      onReviewChanged?.();
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : "Failed to generate report.");
    } finally {
      setGenerateBusy(false);
    }
  }

  if (selectedId !== null) {
    const canDecide = Boolean(detail?.inspection.canReview && detail.review.status === "under_review");
    return (
      <div className="sam-submitted-page sam-review-page">
        <section className="sam-card sam-submitted-detail">
          <div className="sam-submitted-section-head">
            <div>
              <button type="button" className="sam-btn-secondary sam-btn-xs sam-submitted-back" onClick={onClose}>← Back to submitted inspections</button>
              <h2>Inspection #{selectedId}</h2>
              <p>{detail?.inspection.clientName ?? "Loading…"} · {detail?.inspection.siteName ?? ""} {detail?.inspection.siteCode ? `(${detail.inspection.siteCode})` : ""}</p>
            </div>
            <div className="sam-review-head-actions">
              {detail?.inspection.reportNumber ? <span className="sam-review-report-number">{detail.inspection.reportNumber}</span> : null}
              {canDecide ? (
                <>
                  <button type="button" className="sam-btn-primary sam-btn-xs" onClick={() => openDecision("approve")}>Approve</button>
                  <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => openDecision("request_amendment")}>Request amendment</button>
                  <button type="button" className="sam-btn-danger sam-btn-xs" onClick={() => openDecision("reject")}>Reject</button>
                </>
              ) : null}
            </div>
          </div>
          {detailLoading ? <p className="sam-muted">Loading inspection details…</p> : null}
          {detailError ? <p className="sam-field-error" role="alert">{detailError}</p> : null}
          {detail ? (
            <>
              <nav className="sam-review-tabs" aria-label="Inspection review sections">
                {TABS.map((tab) => (
                  <button
                    type="button"
                    key={tab.key}
                    className={activeTab === tab.key ? "sam-review-tab sam-review-tab-active" : "sam-review-tab"}
                    onClick={() => setActiveTab(tab.key)}
                  >
                    {tab.label}
                  </button>
                ))}
              </nav>

              {activeTab === "overview" ? (
                <div className="sam-review-section">
                  <div className="sam-review-status-strip">
                    <span className={`sam-submitted-status sam-submitted-status-${statusClass(detail.review.status)}`}>{detail.review.statusLabel}</span>
                    <span className={`sam-report-badge ${statusClass(detail.inspection.reportStatus)}`}>Report: {detail.inspection.reportStatusLabel}</span>
                    {detail.inspection.amendmentSubmissionNo > 0 ? <span className="sam-review-meta">Amendment resubmission #{detail.inspection.amendmentSubmissionNo}</span> : null}
                  </div>
                  <div className="sam-submitted-detail-grid">
                    <div><strong>Inspection ID</strong><span>#{detail.inspection.id}</span></div>
                    <div><strong>Report number</strong><span>{detail.inspection.reportNumber ?? "Not generated"}</span></div>
                    <div><strong>Client</strong><span>{detail.inspection.clientName}</span></div>
                    <div><strong>Site</strong><span>{detail.inspection.siteName} ({detail.inspection.siteCode})</span></div>
                    <div><strong>Auditor</strong><span>{detail.inspection.auditorName}</span></div>
                    <div><strong>Inspection date</strong><span>{formatDate(detail.inspection.inspectionDate)}</span></div>
                    <div><strong>Related visit</strong><span>{detail.inspection.visitId ? `#${detail.inspection.visitId}${detail.inspection.visitStatus ? ` · ${detail.inspection.visitStatus}` : ""}` : "—"}</span></div>
                    <div><strong>Submitted</strong><span>{formatDate(detail.inspection.submittedAt)}</span></div>
                    <div><strong>Inspection status</strong><span>{detail.inspection.displayStatus}</span></div>
                    <div><strong>Review status</strong><span>{detail.review.statusLabel}</span></div>
                    <div><strong>Report status</strong><span>{detail.inspection.reportStatusLabel}</span></div>
                    <div><strong>Reviewed at</strong><span>{formatDate(detail.review.reviewedAt)}</span></div>
                  </div>
                  {detail.inspection.summary ? <section className="sam-submitted-detail-section"><h3>Executive summary</h3><p>{detail.inspection.summary}</p></section> : null}
                  {detail.review.remarks ? <section className="sam-submitted-detail-section"><h3>Latest review remarks</h3><p>{detail.review.remarks}</p></section> : null}
                  {detail.inspection.notes ? <section className="sam-submitted-detail-section"><h3>Inspection notes</h3><p>{detail.inspection.notes}</p></section> : null}
                  <section className="sam-submitted-detail-section">
                    <h3>Attendance</h3>
                    <div className="sam-submitted-detail-grid">
                      <div><strong>Checked in</strong><span>{formatDate(detail.attendance.checkInAt)}</span></div>
                      <div><strong>Checked out</strong><span>{formatDate(detail.attendance.checkOutAt)}</span></div>
                      <div><strong>Duration</strong><span>{detail.attendance.durationMinutes === null ? "—" : `${Math.round(detail.attendance.durationMinutes)} minutes`}</span></div>
                    </div>
                  </section>
                </div>
              ) : null}

              {activeTab === "checklist" ? (
                <div className="sam-review-section">
                  <h3>Submitted checklist ({detail.checklist.length})</h3>
                  <p className="sam-muted">Responses are preserved exactly as submitted by the auditor.</p>
                  {detail.checklist.length === 0 ? <p className="sam-muted">No checklist items recorded.</p> : (
                    <table className="sam-submitted-table">
                      <thead><tr><th>Section</th><th>Question</th><th>Response</th><th>Observed condition</th><th>Remarks</th><th>Completion</th></tr></thead>
                      <tbody>
                        {detail.checklist.map((item) => (
                          <tr key={item.id}>
                            <td>{item.section}</td>
                            <td>{item.question}</td>
                            <td>{item.response.replace(/_/g, " ")}</td>
                            <td>{item.observedCondition ?? "—"}</td>
                            <td>{item.remarks ?? "—"}</td>
                            <td>{item.completionStatus}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ) : null}

              {activeTab === "findings" ? (
                <div className="sam-review-section">
                  <h3>Findings review ({detail.findings.length})</h3>
                  {detail.findings.length === 0 ? <p className="sam-muted">No findings recorded.</p> : (
                    <div className="sam-review-finding-list">
                      {detail.findings.map((finding) => (
                        <article key={finding.id} className="sam-review-finding">
                          <div className="sam-review-finding-head">
                            <strong>#{finding.id} · {finding.title}</strong>
                            {finding.requiresAttention ? <span className="sam-review-attention">Requires attention</span> : null}
                          </div>
                          <p>{finding.description}</p>
                          <div className="sam-review-meta-grid">
                            <span>Severity: {finding.severity}</span>
                            <span>Status: {finding.status}</span>
                            <span>Comments: {finding.comments ?? "—"}</span>
                            <span>Evidence: {finding.evidenceIds.length}</span>
                            <span>Corrective actions: {finding.correctiveActions.length}</span>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}

              {activeTab === "evidence" ? (
                <div className="sam-review-section">
                  <h3>Attendance evidence</h3>
                  {detail.attendanceEvidence.length === 0 ? <p className="sam-muted">No attendance photographs recorded.</p> : (
                    <div className="sam-submitted-evidence-grid">
                      {detail.attendanceEvidence.map((item) => (
                        <article key={item.evidenceFileId} className="sam-submitted-evidence-card">
                          {item.contentType.startsWith("image/") ? (
                            <button type="button" className="sam-evidence-preview-button" onClick={() => setPreview({ url: item.fullSizeUrl, title: `${item.type} · ${item.originalFilename}` })}>
                              <img src={item.fullSizeUrl} alt={`${item.type} evidence`} />
                            </button>
                          ) : null}
                          <strong>{item.type.replace("_", " ")}</strong>
                          <small>{item.uploadedBy ?? "Unknown uploader"}</small>
                          <small>{formatDate(item.capturedAt)}</small>
                        </article>
                      ))}
                    </div>
                  )}
                  <h3>Inspection evidence ({detail.evidence.length})</h3>
                  {detail.evidence.length === 0 ? <p className="sam-muted">No photographic evidence recorded.</p> : (
                    <div className="sam-review-evidence-groups">
                      {Array.from(new Set(detail.evidence.map((item) => item.group))).map((group) => (
                        <section key={group} className="sam-review-evidence-group">
                          <h4>{group.startsWith("finding-") ? `Finding #${group.replace("finding-", "")}` : "General inspection evidence"}</h4>
                          <div className="sam-submitted-evidence-grid">
                            {detail.evidence.filter((item) => item.group === group).map((item) => (
                              <article key={item.id} className="sam-submitted-evidence-card">
                                {item.contentType.startsWith("image/") ? (
                                  <button type="button" className="sam-evidence-preview-button" onClick={() => setPreview({ url: item.fullSizeUrl, title: item.description ?? item.originalFilename })}>
                                    <img src={item.fullSizeUrl} alt={item.description ?? item.originalFilename} />
                                  </button>
                                ) : null}
                                <strong>{item.description ?? item.originalFilename}</strong>
                                <small>{item.verificationStatus}</small>
                                <small>{formatDate(item.captureTimestamp ?? item.createdAt)}</small>
                                <small>{item.uploadedByName ?? item.uploadedByEmail ?? "Unknown uploader"}</small>
                              </article>
                            ))}
                          </div>
                        </section>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}

              {activeTab === "actions" ? (
                <div className="sam-review-section">
                  <h3>Corrective actions</h3>
                  {detail.findings.every((finding) => finding.correctiveActions.length === 0) ? <p className="sam-muted">No corrective actions recorded.</p> : (
                    <table className="sam-submitted-table">
                      <thead><tr><th>Action</th><th>Finding</th><th>Responsible</th><th>Target date</th><th>Status</th><th>Verification</th><th>Completed</th></tr></thead>
                      <tbody>
                        {detail.findings.flatMap((finding) => finding.correctiveActions.map((action) => (
                          <tr key={`${finding.id}-${action.id}`}>
                            <td>#{action.id} · {action.actionText}</td>
                            <td>#{finding.id}</td>
                            <td>{action.ownerUserId ?? "—"}</td>
                            <td>{action.targetDate ?? "—"}</td>
                            <td>{action.status}</td>
                            <td>{action.verificationStatus ?? "—"}</td>
                            <td>{formatDate(action.completedAt)}</td>
                          </tr>
                        )))}
                      </tbody>
                    </table>
                  )}
                </div>
              ) : null}

              {activeTab === "report" ? (
                <div className="sam-review-section sam-review-report">
                  <h3>Report review</h3>
                  {detail.report ? (
                    <div className="sam-submitted-detail-grid">
                      <div><strong>Report number</strong><span>{detail.report.reportNumber ?? "Pending"}</span></div>
                      <div><strong>Status</strong><span>{detail.report.statusLabel}</span></div>
                      <div><strong>Generated</strong><span>{formatDate(detail.report.generatedAt)}</span></div>
                      <div><strong>Revision</strong><span>{detail.report.currentRevisionId ?? "—"}</span></div>
                    </div>
                  ) : (
                    <div className="sam-review-empty">
                      <h4>Report not generated</h4>
                      <p>A submitted inspection is not automatically a report. Generate a report through the existing report module when required.</p>
                      {detail.inspection.canGenerateReport ? (
                        <button type="button" className="sam-btn-primary sam-btn-xs" disabled={generateBusy} onClick={() => void generateReport()}>
                          {generateBusy ? "Generating…" : "Generate report"}
                        </button>
                      ) : null}
                    </div>
                  )}
                  <div className="sam-review-downloads">
                    <a className="sam-btn-secondary sam-btn-xs" href={submittedInspectionReportUrl(detail.inspection.id)} target="_blank" rel="noreferrer">Download DOCX</a>
                    {detail.report?.pdfUrl ? <a className="sam-btn-secondary sam-btn-xs" href={detail.report.pdfUrl} target="_blank" rel="noreferrer">Download PDF</a> : null}
                    {detail.report?.previewUrl ? <a className="sam-btn-secondary sam-btn-xs" href={detail.report.previewUrl} target="_blank" rel="noreferrer">Preview report</a> : null}
                  </div>
                </div>
              ) : null}

              {activeTab === "history" ? (
                <div className="sam-review-section">
                  <h3>Review history</h3>
                  {detail.reviewHistory.length === 0 ? <p className="sam-muted">No review activity recorded.</p> : (
                    <ol className="sam-review-history">
                      {detail.reviewHistory.map((entry) => (
                        <li key={entry.id}>
                          <strong>{entry.label}</strong>
                          <span>{formatDate(entry.timestamp)}</span>
                          {entry.actor ? <span>by {entry.actor}</span> : null}
                          {entry.previousStatus || entry.newStatus ? <span>{entry.previousStatus ?? "—"} → {entry.newStatus ?? "—"}</span> : null}
                          {entry.remarks ? <p>{entry.remarks}</p> : null}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              ) : null}
            </>
          ) : null}
        </section>

        {decision ? (
          <div className="sam-modal-backdrop" role="presentation">
            <section className="sam-modal" role="dialog" aria-modal="true" aria-label={DECISION_LABELS[decision]}>
              <div className="sam-modal-header"><h2>{DECISION_LABELS[decision]}</h2><button type="button" className="sam-modal-close" onClick={() => setDecision(null)} aria-label="Close">×</button></div>
              <p className="sam-muted">
                {decision === "approve"
                  ? "Confirm that this inspection and its evidence have been reviewed and approved. A report is not generated automatically."
                  : decision === "request_amendment"
                    ? "The inspection will return to the auditor for correction. Provide clear instructions below."
                    : "This decision is permanent and cannot be undone. Provide a rejection reason below."}
              </p>
              <label className="sam-review-field">
                <span>{decision === "approve" ? "Reviewer remarks (optional)" : "Reason / correction instructions (required)"}</span>
                <textarea value={decisionRemarks} onChange={(event) => setDecisionRemarks(event.target.value)} rows={4} />
              </label>
              {decision === "request_amendment" && detail ? (
                <div className="sam-review-decision-refs">
                  <fieldset>
                    <legend>Relevant findings</legend>
                    {detail.findings.map((finding) => (
                      <label key={finding.id}>
                        <input
                          type="checkbox"
                          checked={decisionFindingIds.includes(finding.id)}
                          onChange={(event) => setDecisionFindingIds((current) => event.target.checked ? [...current, finding.id] : current.filter((id) => id !== finding.id))}
                        />
                        #{finding.id} · {finding.title}
                      </label>
                    ))}
                    {detail.findings.length === 0 ? <span className="sam-muted">No findings available.</span> : null}
                  </fieldset>
                  <fieldset>
                    <legend>Relevant checklist items</legend>
                    {detail.checklist.map((item) => (
                      <label key={item.id}>
                        <input
                          type="checkbox"
                          checked={decisionChecklistIds.includes(item.id)}
                          onChange={(event) => setDecisionChecklistIds((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))}
                        />
                        #{item.id} · {item.question}
                      </label>
                    ))}
                    {detail.checklist.length === 0 ? <span className="sam-muted">No checklist items available.</span> : null}
                  </fieldset>
                </div>
              ) : null}
              {decisionError ? <p className="sam-field-error" role="alert">{decisionError}</p> : null}
              <div className="sam-modal-footer">
                <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setDecision(null)}>Cancel</button>
                <button
                  type="button"
                  className={decision === "reject" ? "sam-btn-danger sam-btn-xs" : "sam-btn-primary sam-btn-xs"}
                  disabled={decisionBusy}
                  onClick={() => void submitDecision()}
                >
                  {decisionBusy ? "Saving…" : `Confirm ${DECISION_LABELS[decision]}`}
                </button>
              </div>
            </section>
          </div>
        ) : null}

        {preview ? (
          <div className="sam-modal-backdrop" role="presentation" onClick={() => setPreview(null)}>
            <section className="sam-modal sam-evidence-modal" role="dialog" aria-modal="true" aria-label={preview.title} onClick={(event) => event.stopPropagation()}>
              <div className="sam-modal-header"><h3>{preview.title}</h3><button type="button" className="sam-modal-close" onClick={() => setPreview(null)} aria-label="Close">×</button></div>
              <img className="sam-evidence-full" src={preview.url} alt={preview.title} />
            </section>
          </div>
        ) : null}
      </div>
    );
  }

  const showFilters = viewer === "admin";
  const rangeStart = result && result.total > 0 ? (result.page - 1) * result.pageSize + 1 : 0;
  const rangeEnd = result ? Math.min(result.page * result.pageSize, result.total) : 0;

  return ( 
    <div className="sam-submitted-page adash"> 
      <header className="adash-hero si-header"> 
        <div className="adash-hero-copy"> 
          <p className="adash-eyebrow">Submitted inspections</p> 
          <h1>{viewer === "admin" ? "Submitted Inspections" : viewer === "auditor" ? "My Inspection Reviews" : "My Submitted Inspections"}</h1> 
          <p className="adash-sub"> 
            {viewer === "admin" 
              ? "Review inspections submitted by auditors, their evidence and the associated reports." 
              : viewer === "auditor" 
                ? "Track management review decisions and amendment requests for your inspections." 
                : "Review inspection submissions for your organisation and download the associated reports."} 
          </p> 
        </div> 
      </header>

      <section className="sam-submitted-kpi-grid" aria-label="Review summary">
        <article className="sam-employees-kpi"><span>{summary?.totalSubmitted ?? 0}</span><small>Total Submitted</small></article>
        <article className="sam-employees-kpi"><span>{summary?.submittedThisMonth ?? 0}</span><small>Submitted This Month</small></article>
        <article className="sam-employees-kpi"><span>{summary?.underReview ?? 0}</span><small>Under Review</small></article>
        <article className="sam-employees-kpi"><span>{summary?.approved ?? 0}</span><small>Approved</small></article>
        <article className="sam-employees-kpi"><span>{summary?.rejected ?? 0}</span><small>Rejected</small></article>
      </section>
      <section className="sam-review-secondary-kpis" aria-label="Additional review metrics">
        <span>Awaiting amendment: <strong>{summary?.amendmentRequested ?? 0}</strong></span>
        <span>Amendments resubmitted: <strong>{summary?.amendmentsResubmitted ?? 0}</strong></span>
        <span>Reports pending: <strong>{summary?.reportsPending ?? 0}</strong></span>
        <span>Reports generated: <strong>{summary?.reportsGenerated ?? 0}</strong></span>
        <span>Average review time: <strong>{summary?.averageReviewMinutes ?? 0} min</strong></span>
      </section>

      <section className="sam-card sam-submitted-toolbar">
        <input
          aria-label="Search submitted inspections"
          placeholder="Search by inspection ID, report number, client, site or auditor"
          value={filters.search ?? ""}
          onChange={(event) => updateFilter("search", event.target.value)}
        />
        {showFilters ? (
          <select aria-label="Client" value={filters.clientId ?? ""} onChange={(event) => { setFilters((current) => ({ ...current, clientId: Number(event.target.value) || undefined, siteId: undefined, page: 1 })); }}>
            <option value="">All clients</option>
            {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
          </select>
        ) : null}
        <select aria-label="Site" value={filters.siteId ?? ""} onChange={(event) => updateFilter("siteId", event.target.value)}>
          <option value="">All sites</option>
          {visibleSites.map((site) => <option key={site.id} value={site.id}>{site.name}{site.siteCode ? ` · ${site.siteCode}` : ""}</option>)}
        </select>
        {showFilters ? (
          <input aria-label="Auditor" placeholder="Auditor" value={filters.auditor ?? ""} onChange={(event) => updateFilter("auditor", event.target.value)} />
        ) : null}
        <select aria-label="Submission status" value={filters.status ?? ""} onChange={(event) => updateFilter("status", event.target.value)}>
          <option value="">All submission statuses</option>
          <option value="submitted">Submitted</option>
          <option value="amended">Amended</option>
        </select>
        <select aria-label="Review status" value={filters.reviewStatus ?? ""} onChange={(event) => updateFilter("reviewStatus", event.target.value)}>
          <option value="">All review statuses</option>
          <option value="under_review">Under Review</option>
          <option value="approved">Approved</option>
          <option value="amendment_requested">Amendment Requested</option>
          <option value="rejected">Rejected</option>
        </select>
        <select aria-label="Report status" value={filters.reportStatus ?? ""} onChange={(event) => updateFilter("reportStatus", event.target.value)}>
          <option value="">All report statuses</option>
          <option value="not_created">Not generated</option>
          <option value="draft">Draft</option>
          <option value="submitted">Submitted</option>
          <option value="changes_requested">Changes requested</option>
          <option value="approved">Approved</option>
          <option value="issued">Issued</option>
        </select>
        <input aria-label="Submitted from" type="date" value={filters.dateFrom ?? ""} onChange={(event) => updateFilter("dateFrom", event.target.value)} />
        <input aria-label="Submitted to" type="date" value={filters.dateTo ?? ""} onChange={(event) => updateFilter("dateTo", event.target.value)} />
        <select aria-label="Sort by" value={filters.sort ?? "submitted_at"} onChange={(event) => updateFilter("sort", event.target.value)}>
          <option value="submitted_at">Submitted date</option>
          <option value="id">Inspection ID</option>
          <option value="client_name">Client</option>
          <option value="site_name">Site</option>
          <option value="auditor_name">Auditor</option>
          <option value="review_status">Review status</option>
          <option value="report_number">Report number</option>
        </select>
        <select aria-label="Sort direction" value={filters.direction ?? "desc"} onChange={(event) => updateFilter("direction", event.target.value)}>
          <option value="desc">Descending</option>
          <option value="asc">Ascending</option>
        </select>
        <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={clearFilters}>Clear filters</button>
      </section>

      {activeFilters.length > 0 ? (
        <section className="sam-review-active-filters" aria-label="Active filters">
          {activeFilters.map((filter) => (
            <button type="button" key={filter.key} className="sam-review-filter-chip" onClick={() => setFilters((current) => ({ ...current, [filter.key]: undefined, page: 1 }))}>
              {filter.label}: {String(filters[filter.key])} ×
            </button>
          ))}
        </section>
      ) : null}

      {error ? <p className="sam-field-error" role="alert">{error}</p> : null}

      <section className="sam-card sam-submitted-table-wrap">
        <div className="sam-review-table-head">
          <span>{loading ? "Loading…" : `${rangeStart}–${rangeEnd} of ${result?.total ?? 0} submitted inspections`}</span>
          <a className="sam-btn-secondary sam-btn-xs" href={submittedInspectionCsvUrl(filters)} download>Export CSV</a>
        </div>
        {loading ? (
          <p className="sam-muted">Loading submitted inspections…</p>
        ) : result && result.items.length === 0 ? (
          <div className="sam-submitted-empty">
            <h2>No submitted inspections found</h2>
            <p>{activeFilters.length > 0 ? "No records match the current filters. Clear filters to see all authorized submissions." : "Submitted inspections will appear here once auditors complete and submit their work."}</p>
            {activeFilters.length > 0 ? <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={clearFilters}>Clear filters</button> : null}
          </div>
        ) : (
          <div className="sam-submitted-table-scroll">
            <table className="sam-submitted-table">
              <thead>
                <tr>
                  <th>Inspection</th>
                  <th>Client / Project</th>
                  <th>Site</th>
                  <th>Auditor</th>
                  <th>Submitted</th>
                  <th>Findings</th>
                  <th>Evidence</th>
                  <th>Review</th>
                  <th>Report</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {result?.items.map((item) => (
                  <tr key={item.id}>
                    <td><strong>#{item.id}</strong><small>{item.reportNumber ?? item.reportStatusLabel}</small></td>
                    <td>{item.clientName}</td>
                    <td>{item.siteName}<small>{item.siteCode}</small></td>
                    <td>{item.auditorName}</td>
                    <td>{formatDate(item.submittedAt)}</td>
                    <td>{item.findingsCount}</td>
                    <td>{item.evidenceCount}</td>
                    <td><span className={`sam-submitted-status sam-submitted-status-${statusClass(item.reviewStatus)}`}>{item.reviewStatusLabel}</span></td>
                    <td><span className={`sam-report-badge ${statusClass(item.reportStatus)}`}>{item.reportNumber ?? item.reportStatusLabel}</span></td>
                    <td>
                      <button type="button" className="sam-btn-primary sam-btn-xs" onClick={() => onOpen(item.id)}>View details</button>
                      {item.canReview && item.reviewStatus === "under_review" ? (
                        <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => onOpen(item.id)}>Review</button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="sam-submitted-pagination">
          <button type="button" className="sam-btn-secondary sam-btn-xs" disabled={!result || result.page <= 1} onClick={() => updateFilter("page", (result?.page ?? 1) - 1)}>Previous</button>
          <span>Page {result?.page ?? 1} of {totalPages}</span>
          <button type="button" className="sam-btn-secondary sam-btn-xs" disabled={!result || result.page >= totalPages} onClick={() => updateFilter("page", (result?.page ?? 1) + 1)}>Next</button>
          <select aria-label="Page size" value={filters.pageSize ?? 20} onChange={(event) => updateFilter("pageSize", Number(event.target.value))}>
            <option value={10}>10 / page</option>
            <option value={20}>20 / page</option>
            <option value={50}>50 / page</option>
            <option value={100}>100 / page</option>
          </select>
        </div>
      </section>
    </div>
  );
}
