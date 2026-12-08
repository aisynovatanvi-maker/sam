import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchCsrfToken } from "../services/api.js";
import { confirmCheckIn, confirmCheckOut, getCheckinStatus, uploadCheckinPhoto } from "../services/checkin.js";
import {
  getAuditorAttendance,
  getAuditorCalendar,
  getAuditorInspections,
  type AuditorAttendance,
  type AuditorInspection,
  type AuditorVisit
} from "../services/auditor.js";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";
const IST_TIME_ZONE = "Asia/Kolkata";
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const NAIVE_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/;

type PhotoKind = "check_in" | "check_out";

interface SiteAttendanceProps {
  onContinueInspection?: (visit: AuditorVisit) => void;
}

interface SelectedPhoto {
  file: File;
  url: string;
}

function parseTimestamp(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(NAIVE_TIMESTAMP.test(value) ? `${value}Z` : value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function datePart(value: Date, type: "year" | "month" | "day"): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: IST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(value);
  return parts.find((part) => part.type === type)?.value ?? "";
}

function dayKeyInIst(value: string | Date | null | undefined): string | null {
  const date = typeof value === "string" ? parseTimestamp(value) : value;
  if (!date) return null;
  return `${datePart(date, "year")}-${datePart(date, "month")}-${datePart(date, "day")}`;
}

function formatDateInIst(value: string | null | undefined): string {
  const date = parseTimestamp(value);
  if (!date) return "--";
  return `${datePart(date, "day")}/${datePart(date, "month")}/${datePart(date, "year")}`;
}

function formatTimeInIst(value: string | null | undefined): string {
  const date = parseTimestamp(value);
  if (!date) return "--";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  }).format(date);
}

function formatDuration(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return "--";
  const whole = Math.ceil(minutes);
  const hours = Math.floor(whole / 60);
  const remainder = whole % 60;
  return hours ? `${hours}h ${remainder}m` : `${remainder}m`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Request failed.";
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

function evidenceUrl(evidenceId: number | null | undefined): string | null {
  return evidenceId ? `${API_BASE}/api/evidence/${evidenceId}` : null;
}

export default function SiteAttendance({ onContinueInspection }: SiteAttendanceProps) {
  const [loading, setLoading] = useState(true);
  const [visits, setVisits] = useState<AuditorVisit[]>([]);
  const [inspections, setInspections] = useState<AuditorInspection[]>([]);
  const [attendance, setAttendance] = useState<AuditorAttendance[]>([]);
  const [activeVisitId, setActiveVisitId] = useState<number | null>(null);
  const [status, setStatus] = useState<Awaited<ReturnType<typeof getCheckinStatus>> | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkInPhoto, setCheckInPhoto] = useState<SelectedPhoto | null>(null);
  const [checkOutPhoto, setCheckOutPhoto] = useState<SelectedPhoto | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<PhotoKind>("check_in");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [checkoutDialogOpen, setCheckoutDialogOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const checkInFlight = useRef(false);
  const checkOutFlight = useRef(false);
  const checkInPhotoRef = useRef<SelectedPhoto | null>(null);
  const checkOutPhotoRef = useRef<SelectedPhoto | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const [visitResult, inspectionResult, attendanceResult] = await Promise.all([
        getAuditorCalendar({ filter: "all" }),
        getAuditorInspections(),
        getAuditorAttendance({})
      ]);
      setVisits(visitResult.items);
      setInspections(inspectionResult.items);
      setAttendance(attendanceResult.items);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh().catch((error) => setMessage(errorMessage(error)));
  }, [refresh]);

  const today = dayKeyInIst(new Date()) ?? "";
  const yesterday = dayKeyInIst(new Date(Date.now() - 24 * 60 * 60 * 1000)) ?? "";
  const todaysAttendance = attendance.filter((item) => dayKeyInIst(item.checkInAt) === today);
  const selectableVisits = useMemo(
    () => visits.filter((visit) => {
      if (visit.visitStatus === "cancelled") return false;
      if (visit.checkInAt && !visit.checkOutAt) return true;
      if (dayKeyInIst(visit.checkInAt) === today) return true;
      if (dayKeyInIst(visit.checkOutAt) === today) return true;
      const plannedDay = dayKeyInIst(visit.plannedStart);
      if (plannedDay === today) return true;
      if (plannedDay === yesterday && !visit.checkInAt && !["completed", "no_show"].includes(visit.visitStatus)) return true;
      return false;
    }),
    [visits, today, yesterday]
  );

  const preferredVisit = useMemo(() => {
    if (activeVisitId !== null) {
      const chosen = selectableVisits.find((visit) => visit.id === activeVisitId);
      if (chosen) return chosen;
    }
    return selectableVisits.find((visit) => dayKeyInIst(visit.checkInAt) === today && !visit.checkOutAt)
      ?? selectableVisits.find((visit) => !visit.checkInAt && !["cancelled", "completed", "no_show"].includes(visit.visitStatus))
      ?? selectableVisits[0]
      ?? null;
  }, [activeVisitId, selectableVisits, today]);

  useEffect(() => {
    if (!loading && preferredVisit && preferredVisit.id !== activeVisitId) setActiveVisitId(preferredVisit.id);
  }, [loading, preferredVisit, activeVisitId]);

  useEffect(() => {
    if (activeVisitId === null) {
      setStatus(null);
      return;
    }
    let cancelled = false;
    setStatus(null);
    void getCheckinStatus(activeVisitId)
      .then((result) => { if (!cancelled) setStatus(result); })
      .catch(() => { if (!cancelled) setStatus(null); });
    return () => { cancelled = true; };
  }, [activeVisitId]);

  useEffect(() => {
    checkInPhotoRef.current = checkInPhoto;
    checkOutPhotoRef.current = checkOutPhoto;
    cameraStreamRef.current = cameraStream;
  }, [checkInPhoto, checkOutPhoto, cameraStream]);

  useEffect(() => () => {
    if (checkInPhotoRef.current) URL.revokeObjectURL(checkInPhotoRef.current.url);
    if (checkOutPhotoRef.current) URL.revokeObjectURL(checkOutPhotoRef.current.url);
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const activeVisit = activeVisitId === null ? null : (selectableVisits.find((visit) => visit.id === activeVisitId) ?? visits.find((visit) => visit.id === activeVisitId) ?? null);
  const attendanceRecord = todaysAttendance.find((item) => item.visitId === activeVisit?.id) ?? null;
  const inspection = inspections.find((item) => item.visitId === activeVisit?.id) ?? null;
  const visitCheckInAt = dayKeyInIst(activeVisit?.checkInAt) === today ? activeVisit?.checkInAt ?? null : null;
  const visitCheckOutAt = dayKeyInIst(activeVisit?.checkOutAt) === today ? activeVisit?.checkOutAt ?? null : null;
  const checkInAt = attendanceRecord?.checkInAt ?? visitCheckInAt;
  const checkOutAt = attendanceRecord?.checkOutAt ?? visitCheckOutAt;
  const checkInEvidenceId = attendanceRecord?.checkInEvidenceId ?? activeVisit?.checkInEvidenceId ?? null;
  const checkOutEvidenceId = attendanceRecord?.checkOutEvidenceId ?? activeVisit?.checkOutEvidenceId ?? null;
  const serverCheckInEvidence = status?.evidence.find((item) => item.evidenceType === "check_in" && item.checkinEventId !== null) ?? null;
  const inspectorStatus = (inspection?.status ?? activeVisit?.inspectionStatus ?? "").toLowerCase();
  const inspectionSubmitted = ["submitted", "amended"].includes(inspectorStatus);
  const durationMinutes = attendanceRecord?.durationMinutes ?? (() => {
    const start = parseTimestamp(checkInAt);
    const end = parseTimestamp(checkOutAt);
    return start && end ? Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000)) : null;
  })();

  let phase = "Not Checked In";
  if (checkOutAt) phase = "Completed";
  else if (checkInAt) phase = "Checked In";

  const canCheckIn = Boolean(activeVisit && !checkInAt && !["cancelled", "no_show"].includes(activeVisit.visitStatus));
  const canCheckOut = Boolean(activeVisit && checkInAt && !checkOutAt && !["cancelled", "completed"].includes(activeVisit.visitStatus));

  function selectPhoto(kind: PhotoKind, file: File): void {
    if (!ACCEPTED_TYPES.includes(file.type)) { setMessage("Photograph must be JPEG, PNG or WebP."); return; }
    if (file.size > MAX_PHOTO_BYTES) { setMessage("Photograph must be 5 MB or smaller."); return; }
    const url = URL.createObjectURL(file);
    if (kind === "check_in") {
      if (checkInPhoto) URL.revokeObjectURL(checkInPhoto.url);
      setCheckInPhoto({ file, url });
    } else {
      if (checkOutPhoto) URL.revokeObjectURL(checkOutPhoto.url);
      setCheckOutPhoto({ file, url });
    }
    setMessage(null);
  }

  function removePhoto(kind: PhotoKind): void {
    if (kind === "check_in") {
      if (checkInPhoto) URL.revokeObjectURL(checkInPhoto.url);
      setCheckInPhoto(null);
    } else {
      if (checkOutPhoto) URL.revokeObjectURL(checkOutPhoto.url);
      setCheckOutPhoto(null);
    }
    setMessage(null);
  }

  function stopCamera(): void {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      setCameraStream(null);
    }
  }

  async function openCamera(kind: PhotoKind): Promise<void> {
    setCameraError(null);
    setCameraMode(kind);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera access is not supported in this browser. Use Upload Photograph instead.");
      setCameraOpen(true);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      setCameraStream(stream);
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      });
    } catch {
      setCameraError("Camera permission denied or unavailable. Use Upload Photograph instead.");
      setCameraOpen(true);
    }
  }

  function closeCamera(): void {
    stopCamera();
    setCameraOpen(false);
    setCameraError(null);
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
      const suffix = cameraMode === "check_in" ? "check-in" : "check-out";
      const file = new File([blob], `site-${suffix}-${Date.now()}.jpg`, { type: "image/jpeg" });
      selectPhoto(cameraMode, file);
      closeCamera();
    }, "image/jpeg", 0.92);
  }

  async function handleCheckIn(): Promise<void> {
    if (!activeVisit || !checkInPhoto || checkInFlight.current || busy || checkInAt) return;
    checkInFlight.current = true;
    setBusy(true);
    setMessage("Uploading arrival photograph and recording check-in--");
    try {
      const [csrf, position] = await Promise.all([fetchCsrfToken(), currentPosition()]);
      const evidence = await uploadCheckinPhoto(activeVisit.id, csrf, "check_in", checkInPhoto.file);
      await confirmCheckIn(activeVisit.id, csrf, evidence.id, position?.latitude, position?.longitude, position?.accuracy);
      removePhoto("check_in");
      await refresh();
      const latestStatus = await getCheckinStatus(activeVisit.id);
      setStatus(latestStatus);
      setMessage("Check-in recorded with the server timestamp.");
    } catch (error) {
      setMessage(`${errorMessage(error)} Your photograph is still selected; you can retry.`);
    } finally {
      checkInFlight.current = false;
      setBusy(false);
    }
  }

  async function handleCheckOut(): Promise<void> {
    if (!activeVisit || !checkInAt || checkOutAt || !checkOutPhoto || checkOutFlight.current || busy) return;
    checkOutFlight.current = true;
    setBusy(true);
    setMessage("Uploading departure photograph and recording check-out--");
    try {
      const [csrf, position] = await Promise.all([fetchCsrfToken(), currentPosition()]);
      const evidence = await uploadCheckinPhoto(activeVisit.id, csrf, "check_out", checkOutPhoto.file);
      await confirmCheckOut(activeVisit.id, csrf, evidence.id, position?.latitude, position?.longitude, position?.accuracy);
      removePhoto("check_out");
      setCheckoutDialogOpen(false);
      await refresh();
      const latestStatus = await getCheckinStatus(activeVisit.id);
      setStatus(latestStatus);
      setMessage("Check-out recorded with the server timestamp.");
    } catch (error) {
      setMessage(`${errorMessage(error)} Your photograph is still selected; you can retry.`);
    } finally {
      checkOutFlight.current = false;
      setBusy(false);
    }
  }

  function changeVisit(visitId: number): void {
    if (busy) return;
    removePhoto("check_in");
    removePhoto("check_out");
    setActiveVisitId(visitId);
    setMessage(null);
    setCheckoutDialogOpen(false);
    closeCamera();
  }

  function photoPicker(kind: PhotoKind) {
    const isArrival = kind === "check_in";
    const selected = isArrival ? checkInPhoto : checkOutPhoto;
    const storedEvidenceId = isArrival ? checkInEvidenceId : checkOutEvidenceId;
    if (storedEvidenceId) {
      return (
        <figure className="sam-attendance-photo">
          <button type="button" onClick={() => setPreviewUrl(evidenceUrl(storedEvidenceId))} aria-label={isArrival ? "View check-in photograph" : "View check-out photograph"}>
            <img src={evidenceUrl(storedEvidenceId) ?? undefined} alt={isArrival ? "Check-in photograph" : "Check-out photograph"} />
          </button>
          <figcaption>{isArrival ? "Arrival photograph" : "Departure photograph"}</figcaption>
        </figure>
      );
    }
    const uploadLabel = isArrival ? "Upload Photograph" : "Upload Departure Photograph";
    const previewAlt = isArrival ? "Selected check-in preview" : "Selected check-out preview";
    if (!selected) {
      return (
        <div className="sam-attendance-upload">
          <button type="button" className="sam-btn-secondary" disabled={busy} onClick={() => void openCamera(kind)}>Open Camera</button>
          <label className="sam-btn-secondary">
            {uploadLabel}
            <input
              type="file"
              accept={ACCEPTED_TYPES.join(",")}
              hidden
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) selectPhoto(kind, file);
                event.target.value = "";
              }}
            />
          </label>
          <p className="sam-muted">JPEG, PNG or WebP -- 5 MB maximum</p>
        </div>
      );
    }
    return (
      <div className="sam-attendance-upload">
        <img src={selected.url} alt={previewAlt} className="sam-attendance-preview" />
        <div className="sam-attendance-upload-actions">
          <label className="sam-btn-secondary">
            Replace
            <input
              type="file"
              accept={ACCEPTED_TYPES.join(",")}
              hidden
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) selectPhoto(kind, file);
                event.target.value = "";
              }}
            />
          </label>
          <button type="button" className="sam-btn-secondary" disabled={busy} onClick={() => void openCamera(kind)}>Retake</button>
          <button type="button" className="sam-btn-secondary" disabled={busy} onClick={() => removePhoto(kind)}>Remove</button>
        </div>
      </div>
    );
  }

  const completedVisits = todaysAttendance
    .filter((item) => item.checkOutAt && item.attendanceStatus === "Checked Out")
    .sort((a, b) => (parseTimestamp(b.checkInAt)?.getTime() ?? 0) - (parseTimestamp(a.checkInAt)?.getTime() ?? 0));

  return (
    <section className="sam-site-attendance" id="site-attendance" aria-label="Site Attendance">
      <div className="sam-card sam-attendance-card">
        <div className="sam-auditor-section-head">
          <div>
            <h2>Site Attendance</h2>
            <p>Record arrival and departure photographs for your assigned site visit. All times are shown in IST.</p>
          </div>
          <span className={`sam-attendance-badge sam-attendance-badge-${phase.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>{phase}</span>
        </div>

        <div className="sam-attendance-details">
          <p><strong>Auditor:</strong> {activeVisit?.auditorName ?? attendanceRecord?.auditorName ?? "--"}</p>
          <p><strong>Client:</strong> {activeVisit?.clientName ?? attendanceRecord?.clientName ?? "--"}</p>
          <p><strong>Site:</strong> {activeVisit?.siteName ?? attendanceRecord?.siteName ?? "--"}</p>
          <p><strong>Today's date:</strong> {formatDateInIst(new Date().toISOString())}</p>
        </div>

        {selectableVisits.length > 0 ? (
          <label className="sam-attendance-visit-select">
            <span>Assigned visit</span>
            <select value={activeVisitId ?? ""} disabled={busy} onChange={(event) => changeVisit(Number(event.target.value))}>
              {selectableVisits.map((visit) => (
                <option key={visit.id} value={visit.id}>
                  #{visit.id} -- {visit.clientName} -- {visit.siteName} -- {formatDateInIst(visit.plannedStart)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="sam-muted">No assigned visits are available for attendance today.</p>
        )}

        {message ? <p className="sam-attendance-message" role="status">{message}</p> : null}
        {loading ? <p className="sam-muted">Loading attendance--</p> : null}

        <div className="sam-attendance-status-grid">
          <article className="sam-attendance-status sam-attendance-status-arrival">
            <div className="sam-attendance-status-head">
              <div>
                <h3>Check-in</h3>
                <span className="sam-attendance-status-label">{checkInAt ? "Checked In" : "Not Checked In"}</span>
              </div>
            </div>
            <p className="sam-attendance-time">{checkInAt ? formatTimeInIst(checkInAt) : "--:--"}</p>
            <p className="sam-muted">{checkInAt ? formatDateInIst(checkInAt) : "Arrival photograph required"}</p>
            {photoPicker("check_in")}
            {canCheckIn ? (
              <button type="button" className="sam-btn-primary sam-attendance-confirm" disabled={!checkInPhoto || busy} onClick={() => void handleCheckIn()}>
                {busy && !checkInAt ? "Saving--" : "Confirm Check In"}
              </button>
            ) : null}
            {serverCheckInEvidence?.sha256Hash ? <small className="sam-muted">Arrival photograph saved with the visit.</small> : null}
          </article>

          <article className="sam-attendance-status sam-attendance-status-departure">
            <div className="sam-attendance-status-head">
              <div>
                <h3>Check-out</h3>
                <span className="sam-attendance-status-label">{checkOutAt ? "Completed" : checkInAt ? "Checkout Pending" : "Pending"}</span>
              </div>
            </div>
            <p className="sam-attendance-time">{checkOutAt ? formatTimeInIst(checkOutAt) : "--:--"}</p>
            <p className="sam-muted">{checkOutAt ? formatDateInIst(checkOutAt) : checkInAt ? "Departure photograph required to check out" : "Available after check-in today"}</p>
            {canCheckOut ? photoPicker("check_out") : null}
            {canCheckOut ? (
              <button
                type="button"
                className="sam-btn-primary sam-attendance-confirm"
                disabled={!checkOutPhoto || busy}
                onClick={() => setCheckoutDialogOpen(true)}
              >
                Check Out
              </button>
            ) : null}
          </article>
        </div>

        <div className="sam-attendance-summary">
          <div><span>Inspection status</span><strong>{inspection?.displayStatus ?? activeVisit?.inspectionStatus ?? "Not started"}</strong></div>
          <div><span>Total visit duration</span><strong>{formatDuration(durationMinutes)}</strong></div>
          <div><span>Visit status</span><strong>{phase}</strong></div>
          {checkInAt && !checkOutAt ? <div><span>Check-out status</span><strong>Checkout Pending</strong></div> : null}
        </div>

        <div className="sam-attendance-actions">
          {checkInAt && !inspectionSubmitted && activeVisit ? (
            <button type="button" className="sam-btn-secondary" onClick={() => onContinueInspection?.(activeVisit)}>Continue Inspection</button>
          ) : null}
          {checkInAt && !checkOutAt ? (
            <p className="sam-muted">Attendance is tracked separately from the inspection workflow. You can check out without submitting the inspection.</p>
          ) : null}
        </div>
      </div>

      <div className="sam-card sam-attendance-card sam-attendance-history">
        <div className="sam-auditor-section-head">
          <div><h3>Today's Check-out History</h3><p>Completed check-outs with server timestamps for {formatDateInIst(new Date().toISOString())} (IST).</p></div>
        </div>
        {completedVisits.length === 0 ? (
          <p className="sam-muted">No check-outs recorded today.</p>
        ) : (
          <div className="sam-auditor-table-wrap">
            <table className="sam-auditor-table">
              <thead><tr><th>Date</th><th>Client / Site</th><th>Check-in</th><th>Check-out</th><th>Duration</th><th>Photographs</th><th>Status</th></tr></thead>
              <tbody>
                {completedVisits.map((item) => (
                  <tr key={item.checkinEventId}>
                    <td>{formatDateInIst(item.checkInAt)}</td>
                    <td><strong>{item.clientName}</strong><br /><small>{item.siteName}</small></td>
                    <td>{formatTimeInIst(item.checkInAt)}</td>
                    <td>{formatTimeInIst(item.checkOutAt)}</td>
                    <td>{formatDuration(item.durationMinutes)}</td>
                    <td className="sam-attendance-history-photos">
                      {item.checkInEvidenceId ? <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setPreviewUrl(evidenceUrl(item.checkInEvidenceId))}>Arrival</button> : null}
                      {item.checkOutEvidenceId ? <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setPreviewUrl(evidenceUrl(item.checkOutEvidenceId))}>Departure</button> : null}
                      {!item.checkInEvidenceId && !item.checkOutEvidenceId ? "--" : null}
                    </td>
                    <td><span className="sam-attendance-badge sam-attendance-badge-completed">{item.attendanceStatus}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {cameraOpen ? (
        <div className="sam-auditor-modal-backdrop" role="presentation" onClick={closeCamera}>
          <section className="sam-auditor-modal" role="dialog" aria-modal="true" aria-label="Capture attendance photograph" onClick={(event) => event.stopPropagation()}>
            <div className="sam-auditor-section-head">
              <div>
                <h3>{cameraMode === "check_in" ? "Capture Arrival Photograph" : "Capture Departure Photograph"}</h3>
                <p>{activeVisit?.clientName ?? "--"} -- {activeVisit?.siteName ?? "--"}</p>
              </div>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={closeCamera}>Close</button>
            </div>
            {cameraError ? <p className="sam-attendance-message">{cameraError}</p> : null}
            {!cameraError ? (
              <>
                <video ref={videoRef} className="sam-camera-preview" autoPlay playsInline muted />
                <canvas ref={canvasRef} hidden />
                <div className="sam-auditor-actions">
                  <button type="button" className="sam-btn-primary" onClick={capturePhoto}>Capture</button>
                  <button type="button" className="sam-btn-secondary" onClick={closeCamera}>Cancel</button>
                </div>
              </>
            ) : null}
          </section>
        </div>
      ) : null}

      {checkoutDialogOpen ? (
        <div className="sam-auditor-modal-backdrop" role="presentation" onClick={() => setCheckoutDialogOpen(false)}>
          <section className="sam-auditor-modal" role="dialog" aria-modal="true" aria-label="Confirm check-out" onClick={(event) => event.stopPropagation()}>
            <div className="sam-auditor-section-head">
              <h3>Confirm Check-out</h3>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setCheckoutDialogOpen(false)}>Close</button>
            </div>
            <p>Are you sure you want to check out?</p>
            <p>{activeVisit?.clientName} -- {activeVisit?.siteName} -- Visit #{activeVisit?.id}</p>
            <p>Actual check-in: {formatDateInIst(checkInAt)} {formatTimeInIst(checkInAt)}</p>
            <p>Attendance status will change to Checked Out and the visit duration will be saved.</p>
            <div className="sam-auditor-actions">
              <button
                type="button"
                className="sam-btn-primary"
                disabled={busy || !checkOutPhoto}
                onClick={() => void handleCheckOut()}
              >
                {busy ? "Saving--" : "Confirm Check Out"}
              </button>
              <button type="button" className="sam-btn-secondary" onClick={() => setCheckoutDialogOpen(false)}>Cancel</button>
            </div>
          </section>
        </div>
      ) : null}

      {previewUrl ? (
        <div className="sam-auditor-modal-backdrop" role="presentation" onClick={() => setPreviewUrl(null)}>
          <section className="sam-auditor-modal" role="dialog" aria-modal="true" aria-label="Attendance photograph" onClick={(event) => event.stopPropagation()}>
            <div className="sam-auditor-section-head">
              <h3>Attendance Photograph</h3>
              <button type="button" className="sam-btn-secondary sam-btn-xs" onClick={() => setPreviewUrl(null)}>Close</button>
            </div>
            <img src={previewUrl} alt="Attendance photograph" className="sam-auditor-photo-preview" />
          </section>
        </div>
      ) : null}
    </section>
  );
}
