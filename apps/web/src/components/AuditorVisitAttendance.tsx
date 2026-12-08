import { useCallback, useEffect, useRef, useState } from "react";
import { fetchCsrfToken } from "../services/api.js";
import { checkIn, checkOut, getCheckinStatus } from "../services/checkin.js";
import { type AuditorVisit } from "../services/auditor.js";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const NAIVE_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/;

interface SelectedPhoto { file: File; url: string }

function parseTimestamp(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(NAIVE_TIMESTAMP.test(value) ? `${value}Z` : value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatIst(value: string | null | undefined, opts: Intl.DateTimeFormatOptions): string {
  const d = parseTimestamp(value);
  if (!d) return "-";
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...opts }).format(d);
}

function errorMessage(error: unknown): string { return error instanceof Error ? error.message : "Request failed."; }

export default function AuditorVisitAttendance({ visit, onUpdated }: { visit: AuditorVisit; onUpdated?: () => void }) {
  const [status, setStatus] = useState<Awaited<ReturnType<typeof getCheckinStatus>> | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkInPhoto, setCheckInPhoto] = useState<SelectedPhoto | null>(null);
  const [checkOutPhoto, setCheckOutPhoto] = useState<SelectedPhoto | null>(null);
  const checkInRef = useRef<HTMLInputElement>(null);
  const checkOutRef = useRef<HTMLInputElement>(null);

  const loadStatus = useCallback(async () => {
    try { setStatus(await getCheckinStatus(visit.id)); } catch { setStatus(null); }
  }, [visit.id]);

  useEffect(() => { void loadStatus(); }, [loadStatus]);

  useEffect(() => () => {
    if (checkInPhoto) URL.revokeObjectURL(checkInPhoto.url);
    if (checkOutPhoto) URL.revokeObjectURL(checkOutPhoto.url);
  }, [checkInPhoto, checkOutPhoto]);

  const checkInAt = status?.checkIn ? (status.checkIn as { serverRecordedAt?: string }).serverRecordedAt ?? visit.checkInAt ?? null : visit.checkInAt ?? null;
  const checkOutAt = status?.checkOut ? (status.checkOut as { serverRecordedAt?: string }).serverRecordedAt ?? visit.checkOutAt ?? null : visit.checkOutAt ?? null;
  const checkInEvidenceId = status?.checkIn ? (status.checkIn as { evidenceFileId?: number }).evidenceFileId ?? visit.checkInEvidenceId ?? null : visit.checkInEvidenceId ?? null;
  const checkOutEvidenceId = status?.checkOut ? (status.checkOut as { evidenceFileId?: number }).evidenceFileId ?? visit.checkOutEvidenceId ?? null : visit.checkOutEvidenceId ?? null;

  function selectPhoto(kind: "check_in" | "check_out", file: File | null): void {
    if (!file) return;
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

  function removePhoto(kind: "check_in" | "check_out"): void {
    if (kind === "check_in") { if (checkInPhoto) URL.revokeObjectURL(checkInPhoto.url); setCheckInPhoto(null); }
    else { if (checkOutPhoto) URL.revokeObjectURL(checkOutPhoto.url); setCheckOutPhoto(null); }
    setMessage(null);
  }

  async function handleCheckIn(): Promise<void> {
    if (!checkInPhoto || busy) return;
    setBusy(true); setMessage(null);
    try {
      const csrfToken = await fetchCsrfToken();
      await checkIn(visit.id, csrfToken, checkInPhoto.file);
      removePhoto("check_in");
      await loadStatus();
      onUpdated?.();
    } catch (e) { setMessage(errorMessage(e)); }
    finally { setBusy(false); }
  }

  async function handleCheckOut(): Promise<void> {
    if (!checkOutPhoto || busy) return;
    setBusy(true); setMessage(null);
    try {
      const csrfToken = await fetchCsrfToken();
      await checkOut(visit.id, csrfToken, checkOutPhoto.file);
      removePhoto("check_out");
      await loadStatus();
      onUpdated?.();
    } catch (e) { setMessage(errorMessage(e)); }
    finally { setBusy(false); }
  }

  const canCheckIn = !checkInAt && visit.visitStatus !== "cancelled" && visit.visitStatus !== "no_show";
  const canCheckOut = Boolean(checkInAt) && !checkOutAt && !["cancelled", "completed"].includes(visit.visitStatus);

  return (
    <div className="sam-auditor-inline-attendance" style={{ marginTop: "0.75rem" }}>
      <p><strong>Status:</strong> {checkOutAt ? "Completed" : checkInAt ? "Checked In" : "Not Checked In"}</p>
      <p><strong>Check-in:</strong> {checkInAt ? `${formatIst(checkInAt, { day: "2-digit", month: "short", year: "numeric" })} ${formatIst(checkInAt, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}` : "Not checked in"}</p>
      <p><strong>Check-out:</strong> {checkOutAt ? `${formatIst(checkOutAt, { day: "2-digit", month: "short", year: "numeric" })} ${formatIst(checkOutAt, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}` : "Not checked out"}</p>
      {checkInAt && checkOutAt ? <p><strong>Duration:</strong> {(() => { const a=parseTimestamp(checkInAt); const b=parseTimestamp(checkOutAt); if(!a||!b) return "-"; const m=Math.round((b.getTime()-a.getTime())/60000); const h=Math.floor(m/60); const r=m%60; return h?`${h}h ${r}m`:`${r}m`; })()}</p> : null}
      {checkInEvidenceId ? <p><img src={`${API_BASE}/api/evidence/${checkInEvidenceId}`} alt="Arrival" style={{ maxWidth: 120 }} /></p> : null}
      {checkOutEvidenceId ? <p><img src={`${API_BASE}/api/evidence/${checkOutEvidenceId}`} alt="Departure" style={{ maxWidth: 120 }} /></p> : null}
      {message ? <p role="alert" style={{ color: "#b91c1c" }}>{message}</p> : null}
      {canCheckIn ? (
        <div>
          <p><strong>Arrival Photograph</strong></p>
          <input ref={checkInRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: "none" }} onChange={(e) => selectPhoto("check_in", e.target.files?.[0] ?? null)} />
          <button type="button" onClick={() => checkInRef.current?.click()}>Upload Photo</button>
          {checkInPhoto ? <><img src={checkInPhoto.url} alt="Arrival preview" style={{ maxWidth: 120 }} /><button type="button" onClick={() => removePhoto("check_in")}>Remove</button></> : null}
          <button type="button" disabled={!checkInPhoto || busy} onClick={() => void handleCheckIn()}>{busy ? "Checking in..." : "Check In"}</button>
        </div>
      ) : null}
      {canCheckOut ? (
        <div>
          <p><strong>Departure Photograph</strong></p>
          <input ref={checkOutRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: "none" }} onChange={(e) => selectPhoto("check_out", e.target.files?.[0] ?? null)} />
          <button type="button" onClick={() => checkOutRef.current?.click()}>Upload Photo</button>
          {checkOutPhoto ? <><img src={checkOutPhoto.url} alt="Departure preview" style={{ maxWidth: 120 }} /><button type="button" onClick={() => removePhoto("check_out")}>Remove</button></> : null}
          <button type="button" disabled={!checkOutPhoto || busy} onClick={() => void handleCheckOut()}>{busy ? "Checking out..." : "Check Out"}</button>
        </div>
      ) : null}
    </div>
  );
}
