import { createHash, randomUUID } from "node:crypto";
import exifr from "exifr";
import { getPool } from "../db/pool.js";

import { getEmployeeByUserId } from "../modules/employees/employees.service.js";
import { getVisitById } from "../modules/scheduling/visits.service.js";
import { storeEvidenceFile, resolveEvidencePath, removeStoredFile } from "./storage.js";
import { readFile } from "node:fs/promises";

export interface CheckinEventRecord {
  id: number;
  visitId: number;
  employeeId: number;
  eventType: "check_in" | "check_out";
  serverRecordedAt: string;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  locationSource: "browser" | "none";
  locationVerified: boolean;
  geofenceStatus: "not_available" | "within_radius" | "outside_radius";
  distanceFromSiteMeters: number | null;
  evidenceFileId: number | null;
}

export interface EvidenceRecord {
  id: number;
  checkinEventId: number | null;
  evidenceType: string;
  originalFilename: string;
  contentType: string;
  sizeBytes: number;
  sha256Hash: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

const IST_OFFSET_MS = 330 * 60 * 1000;

function istDayKey(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function assertVisitScheduledToday(plannedStart: string): void {
  if (istDayKey(plannedStart) > istDayKey(new Date())) {
    throw new Error("VISIT_NOT_SCHEDULED_TODAY");
  }
}

function visitStatusError(status: string): string {
  if (status === "cancelled") return "VISIT_CANCELLED";
  if (status === "completed") return "VISIT_COMPLETED";
  if (status === "no_show") return "VISIT_NO_SHOW";
  return "INVALID_VISIT_STATUS";
}

function validateGps(lat?: number, lon?: number, accuracy?: number): { lat: number | null; lon: number | null; accuracy: number | null; source: "browser" | "none" } {
  if (lat === undefined && lon === undefined) {
    return { lat: null, lon: null, accuracy: null, source: "none" };
  }
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new Error("INVALID_GPS");
  }
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    throw new Error("INVALID_GPS");
  }
  const acc = accuracy !== undefined && Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null;
  return { lat, lon, accuracy: acc, source: "browser" };
}

function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}

async function siteGeofence(siteId: number): Promise<{ latitude: number; longitude: number; radius: number } | null> {
  const pool = getPool();
  const [rows] = await pool.execute(
    "SELECT latitude, longitude, geofence_radius_meters AS radius FROM sites WHERE id = ? LIMIT 1",
    [siteId]
  );
  const row = (rows as Array<{ latitude: number | null; longitude: number | null; radius: number }>)[0];
  if (!row || row.latitude === null || row.longitude === null) return null;
  return { latitude: Number(row.latitude), longitude: Number(row.longitude), radius: Number(row.radius) };
}

function verifyLocation(
  gps: { lat: number | null; lon: number | null },
  site: { latitude: number; longitude: number; radius: number } | null
): { verified: boolean; status: "not_available" | "within_radius" | "outside_radius"; distance: number | null } {
  if (gps.lat === null || gps.lon === null || !site) {
    return { verified: false, status: "not_available", distance: null };
  }
  const distance = distanceMeters(gps.lat, gps.lon, site.latitude, site.longitude);
  const within = distance <= site.radius;
  return { verified: within, status: within ? "within_radius" : "outside_radius", distance };
}

export function validateImage(buffer: Buffer, mimetype: string, maxBytes = 5 * 1024 * 1024): { ext: string; contentType: string } {
  if (buffer.length === 0 || buffer.length > maxBytes) {
    throw new Error("INVALID_FILE_SIZE");
  }
  let contentType = mimetype;
  let ext = "bin";
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    contentType = "image/jpeg";
    ext = "jpg";
  } else if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a) {
    contentType = "image/png";
    ext = "png";
  } else if (buffer.length >= 12
    && buffer.toString("ascii", 0, 4) === "RIFF"
    && buffer.toString("ascii", 8, 12) === "WEBP") {
    contentType = "image/webp";
    ext = "webp";
  } else {
    throw new Error("INVALID_FILE_TYPE");
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(contentType)) {
    throw new Error("INVALID_FILE_TYPE");
  }
  return { ext, contentType };
}

export async function extractImageMetadata(buffer: Buffer): Promise<Record<string, unknown>> {
  const metadata: Record<string, unknown> = {
    sizeBytes: buffer.length,
    sha256: createHash("sha256").update(buffer).digest("hex")
  };
  try {
    const exif = await exifr.parse(buffer);
    if (exif) {
      metadata.exif = {
        make: exif.Make ?? null,
        model: exif.Model ?? null,
        dateTimeOriginal: exif.DateTimeOriginal ?? null,
        offsetTimeOriginal: exif.OffsetTimeOriginal ?? null,
        latitude: exif.latitude ?? null,
       longitude: exif.longitude ?? null,
       altitude: exif.GPSAltitude ?? null,
        imageWidth: exif.ImageWidth ?? exif.ExifImageWidth ?? null,
        imageHeight: exif.ImageHeight ?? exif.ExifImageHeight ?? null,
        orientation: exif.Orientation ?? null
      };
    } else {
      metadata.exif = null;
    }
  } catch {
    metadata.exif = { error: "invalid_or_unreadable" };
  }
  return metadata;
}

export async function uploadCheckinPhoto(input: {
  visitId: number;
  userId: number;
  eventType: "check_in" | "check_out";
  fileBuffer: Buffer;
  originalFilename: string;
  mimetype: string;
}): Promise<EvidenceRecord> {
  const employee = await getEmployeeByUserId(input.userId);
  if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");
  const visit = await getVisitById(input.visitId);
  if (!visit) throw new Error("VISIT_NOT_FOUND");
  if (visit.employeeId !== employee.id) throw new Error("FORBIDDEN");
  if (!["scheduled", "in_progress"].includes(visit.status)) throw new Error(visitStatusError(visit.status));
  if (input.eventType === "check_out" && visit.status !== "in_progress") throw new Error(visitStatusError(visit.status));
  assertVisitScheduledToday(visit.plannedStart);

  const { ext, contentType } = validateImage(input.fileBuffer, input.mimetype);
  const hash = createHash("sha256").update(input.fileBuffer).digest("hex");
  const storageKey = `evidence/${input.visitId}/${randomUUID()}.${ext}`;
  const metadata = await extractImageMetadata(input.fileBuffer);
  metadata.pendingVisitId = input.visitId;
  metadata.pendingEventType = input.eventType;
  metadata.pendingUploadedAt = new Date().toISOString();

  const pool = getPool();
  await storeEvidenceFile(storageKey, input.fileBuffer);
  try {
    const [result] = await pool.execute(
      `INSERT INTO evidence_files (checkin_event_id, evidence_type, original_filename, storage_key, content_type, size_bytes, sha256_hash, uploaded_by_user_id, metadata_json)
       VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [input.eventType, input.originalFilename, storageKey, contentType, input.fileBuffer.length, hash, input.userId, JSON.stringify(metadata)]
    );
    const evidenceId = (result as { insertId: number }).insertId;
    const evidence = await getEvidenceById(evidenceId);
    if (!evidence) throw new Error("Failed to load evidence.");
    return evidence;
  } catch (error) {
    await removeStoredFile(storageKey);
    throw error;
  }
}

export async function confirmCheckIn(input: {
  visitId: number;
  userId: number;
  evidenceId: number;
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  clientTimestamp?: string;
  idempotencyKey?: string;
}): Promise<{ event: CheckinEventRecord; evidence: EvidenceRecord }> {
  const employee = await getEmployeeByUserId(input.userId);
  if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");
  const visit = await getVisitById(input.visitId);
  if (!visit) throw new Error("VISIT_NOT_FOUND");
  if (visit.employeeId !== employee.id) throw new Error("FORBIDDEN");
  if (!["scheduled", "in_progress"].includes(visit.status)) throw new Error("INVALID_VISIT_STATUS");
  assertVisitScheduledToday(visit.plannedStart);

  const pool = getPool();
  const [existingRows] = await pool.execute(
    "SELECT id FROM checkin_events WHERE visit_id = ? AND event_type = 'check_in' LIMIT 1",
    [input.visitId]
  );
  const existingRow = (existingRows as Array<{ id: number }>)[0];
  if (existingRow) {
    const event = await getCheckinEventById(existingRow.id);
    const evidence = await getEvidenceByEventId(existingRow.id);
    if (event && evidence) return { event, evidence };
  }

  const evidence = await getEvidenceById(input.evidenceId);
  if (!evidence || evidence.checkinEventId !== null || evidence.evidenceType !== "check_in") throw new Error("INVALID_EVIDENCE");
  const meta = evidence.metadata ?? {};
  if (Number(meta.pendingVisitId) !== input.visitId) throw new Error("INVALID_EVIDENCE");

  const gps = validateGps(input.latitude, input.longitude, input.accuracy);
  const location = verifyLocation(gps, await siteGeofence(visit.siteId));

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [eventResult] = await connection.execute(
      `INSERT INTO checkin_events (visit_id, employee_id, event_type, client_reported_at, latitude, longitude, accuracy_meters, location_source, location_verified, geofence_status, distance_from_site_meters, idempotency_key, created_by_user_id)
       VALUES (?, ?, 'check_in', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [input.visitId, employee.id, input.clientTimestamp ? new Date(input.clientTimestamp) : null, gps.lat, gps.lon, gps.accuracy, gps.source, location.verified ? 1 : 0, location.status, location.distance, input.idempotencyKey ?? null, input.userId]
    );
    const eventId = (eventResult as { insertId: number }).insertId;
    await connection.execute("UPDATE evidence_files SET checkin_event_id = ? WHERE id = ? AND checkin_event_id IS NULL", [eventId, input.evidenceId]);
    await connection.execute("UPDATE site_visits SET status = 'in_progress', actual_start = CURRENT_TIMESTAMP, updated_by_user_id = ? WHERE id = ?", [input.userId, input.visitId]);
    await connection.execute(
      `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata)
       VALUES (?, 'visit.checked_in', 'site_visit', ?, ?)`,
      [input.userId, input.visitId, JSON.stringify({ eventId, evidenceId: input.evidenceId, locationSource: gps.source, geofenceStatus: location.status, distanceFromSiteMeters: location.distance })]
    );
    await connection.commit();
    const event = await getCheckinEventById(eventId);
    const linked = await getEvidenceById(input.evidenceId);
    if (!event || !linked) throw new Error("Failed to load check-in.");
    return { event, evidence: linked };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function checkInVisit(input: {
  visitId: number;
  userId: number;
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  clientTimestamp?: string;
  idempotencyKey?: string;
  fileBuffer: Buffer;
  originalFilename: string;
  mimetype: string;
}): Promise<{ event: CheckinEventRecord; evidence: EvidenceRecord }> {
  const employee = await getEmployeeByUserId(input.userId);
  if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");

  const visit = await getVisitById(input.visitId);
  if (!visit) throw new Error("VISIT_NOT_FOUND");
  if (visit.employeeId !== employee.id) throw new Error("FORBIDDEN");
  if (!["scheduled", "in_progress"].includes(visit.status)) throw new Error("INVALID_VISIT_STATUS");
  assertVisitScheduledToday(visit.plannedStart);

  // Idempotency: if check-in already exists, return it
  const pool = getPool();
  const [existingRows] = await pool.execute(
    "SELECT id FROM checkin_events WHERE visit_id = ? AND event_type = 'check_in' LIMIT 1",
    [input.visitId]
  );
  const existingRow = (existingRows as Array<{ id: number }>)[0];
  if (existingRow) {
    const existingId = existingRow.id;
    const event = await getCheckinEventById(existingId);
    const evidence = await getEvidenceByEventId(existingId);
    if (event && evidence) return { event, evidence };
  }

  const gps = validateGps(input.latitude, input.longitude, input.accuracy);
  const location = verifyLocation(gps, await siteGeofence(visit.siteId));
  const { ext, contentType } = validateImage(input.fileBuffer, input.mimetype);
  const hash = createHash("sha256").update(input.fileBuffer).digest("hex");
  const storageKey = `evidence/${input.visitId}/${randomUUID()}.${ext}`;
  const metadata = await extractImageMetadata(input.fileBuffer);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [eventResult] = await connection.execute(
      `INSERT INTO checkin_events (visit_id, employee_id, event_type, client_reported_at, latitude, longitude, accuracy_meters, location_source, location_verified, geofence_status, distance_from_site_meters, idempotency_key, created_by_user_id)
       VALUES (?, ?, 'check_in', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [input.visitId, employee.id, input.clientTimestamp ? new Date(input.clientTimestamp) : null, gps.lat, gps.lon, gps.accuracy, gps.source, location.verified ? 1 : 0, location.status, location.distance, input.idempotencyKey ?? null, input.userId]
    );
    const eventId = (eventResult as { insertId: number }).insertId;

    await storeEvidenceFile(storageKey, input.fileBuffer);

    const [evidenceResult] = await connection.execute(
      `INSERT INTO evidence_files (checkin_event_id, evidence_type, original_filename, storage_key, content_type, size_bytes, sha256_hash, uploaded_by_user_id, metadata_json)
       VALUES (?, 'check_in', ?, ?, ?, ?, ?, ?, ?)`,
      [eventId, input.originalFilename, storageKey, contentType, input.fileBuffer.length, hash, input.userId, JSON.stringify(metadata)]
    );
    const evidenceId = (evidenceResult as { insertId: number }).insertId;

    await connection.execute("UPDATE site_visits SET status = 'in_progress', actual_start = CURRENT_TIMESTAMP, updated_by_user_id = ? WHERE id = ?", [input.userId, input.visitId]);

    await connection.execute(
      `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata)
       VALUES (?, 'visit.checked_in', 'site_visit', ?, ?)`,
      [input.userId, input.visitId, JSON.stringify({ eventId, evidenceId, locationSource: gps.source, geofenceStatus: location.status, distanceFromSiteMeters: location.distance })]
    );

    await connection.commit();

    const event = await getCheckinEventById(eventId);
    const evidence = await getEvidenceById(evidenceId);
    if (!event || !evidence) throw new Error("Failed to load check-in.");
    return { event, evidence };
     } catch (error) {
    await connection.rollback();
    await removeStoredFile(storageKey);
    throw error;
  } finally {
    connection.release();
  }
}

async function validateCheckoutEvidence(visitId: number, evidenceId: number): Promise<EvidenceRecord> {
  const evidence = await getEvidenceById(evidenceId);
  if (!evidence || evidence.checkinEventId !== null || evidence.evidenceType !== "check_out") {
    throw new Error("INVALID_EVIDENCE");
  }
  const meta = evidence.metadata ?? {};
  if (Number(meta.pendingVisitId) !== visitId) throw new Error("INVALID_EVIDENCE");
  return evidence;
}

export async function confirmCheckOut(input: {
  visitId: number;
  userId: number;
  evidenceId: number;
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  clientTimestamp?: string;
  idempotencyKey?: string;
}): Promise<{ event: CheckinEventRecord; evidence: EvidenceRecord }> {
  const employee = await getEmployeeByUserId(input.userId);
  if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");
  const visit = await getVisitById(input.visitId);
  if (!visit) throw new Error("VISIT_NOT_FOUND");
  if (visit.employeeId !== employee.id) throw new Error("FORBIDDEN");
  if (!["in_progress"].includes(visit.status)) throw new Error(visitStatusError(visit.status));

  const pool = getPool();
  const [checkinRows] = await pool.execute("SELECT id FROM checkin_events WHERE visit_id = ? AND event_type = 'check_in' LIMIT 1", [input.visitId]);
  if ((checkinRows as Array<{ id: number }>).length === 0) throw new Error("CHECKIN_REQUIRED");

  const [existingRows] = await pool.execute("SELECT id FROM checkin_events WHERE visit_id = ? AND event_type = 'check_out' LIMIT 1", [input.visitId]);
  if ((existingRows as Array<{ id: number }>).length > 0) throw new Error("CHECKOUT_ALREADY_RECORDED");

  await validateCheckoutEvidence(input.visitId, input.evidenceId);

  const gps = validateGps(input.latitude, input.longitude, input.accuracy);
  const location = verifyLocation(gps, await siteGeofence(visit.siteId));

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [eventResult] = await connection.execute(
      `INSERT INTO checkin_events (visit_id, employee_id, event_type, client_reported_at, latitude, longitude, accuracy_meters, location_source, location_verified, geofence_status, distance_from_site_meters, idempotency_key, created_by_user_id)
       VALUES (?, ?, 'check_out', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [input.visitId, employee.id, input.clientTimestamp ? new Date(input.clientTimestamp) : null, gps.lat, gps.lon, gps.accuracy, gps.source, location.verified ? 1 : 0, location.status, location.distance, input.idempotencyKey ?? null, input.userId]
    );
    const eventId = (eventResult as { insertId: number }).insertId;
    const [linkResult] = await connection.execute(
      "UPDATE evidence_files SET checkin_event_id = ? WHERE id = ? AND checkin_event_id IS NULL",
      [eventId, input.evidenceId]
    );
    if ((linkResult as { affectedRows?: number }).affectedRows === 0) throw new Error("INVALID_EVIDENCE");
    await connection.execute("UPDATE site_visits SET status = 'completed', updated_by_user_id = ?, actual_end = CURRENT_TIMESTAMP WHERE id = ?", [input.userId, input.visitId]);
    await connection.execute(
      `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata)
       VALUES (?, 'visit.checked_out', 'site_visit', ?, ?)`,
      [input.userId, input.visitId, JSON.stringify({ eventId, evidenceId: input.evidenceId })]
    );
    await connection.commit();
    const event = await getCheckinEventById(eventId);
    const linked = await getEvidenceById(input.evidenceId);
    if (!event || !linked) throw new Error("Failed to load check-out.");
    return { event, evidence: linked };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function checkOutVisit(input: {
  visitId: number;
  userId: number;
  evidenceId: number;
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  clientTimestamp?: string;
  idempotencyKey?: string;
}): Promise<{ event: CheckinEventRecord; evidence: EvidenceRecord }> {
  const employee = await getEmployeeByUserId(input.userId);
  if (!employee) throw new Error("EMPLOYEE_NOT_FOUND");

  const visit = await getVisitById(input.visitId);
  if (!visit) throw new Error("VISIT_NOT_FOUND");
  if (visit.employeeId !== employee.id) throw new Error("FORBIDDEN");
  if (!["in_progress"].includes(visit.status)) throw new Error(visitStatusError(visit.status));

  const pool = getPool();
  const [checkinRows] = await pool.execute("SELECT id FROM checkin_events WHERE visit_id = ? AND event_type = 'check_in' LIMIT 1", [input.visitId]);
  if ((checkinRows as Array<{ id: number }>).length === 0) throw new Error("CHECKIN_REQUIRED");

  const [existingRows] = await pool.execute("SELECT id FROM checkin_events WHERE visit_id = ? AND event_type = 'check_out' LIMIT 1", [input.visitId]);
  if ((existingRows as Array<{ id: number }>).length > 0) throw new Error("CHECKOUT_ALREADY_RECORDED");

  await validateCheckoutEvidence(input.visitId, input.evidenceId);

  const gps = validateGps(input.latitude, input.longitude, input.accuracy);
  const location = verifyLocation(gps, await siteGeofence(visit.siteId));

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [eventResult] = await connection.execute(
      `INSERT INTO checkin_events (visit_id, employee_id, event_type, client_reported_at, latitude, longitude, accuracy_meters, location_source, location_verified, geofence_status, distance_from_site_meters, idempotency_key, created_by_user_id)
       VALUES (?, ?, 'check_out', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [input.visitId, employee.id, input.clientTimestamp ? new Date(input.clientTimestamp) : null, gps.lat, gps.lon, gps.accuracy, gps.source, location.verified ? 1 : 0, location.status, location.distance, input.idempotencyKey ?? null, input.userId]
    );
    const eventId = (eventResult as { insertId: number }).insertId;

    const [linkResult] = await connection.execute(
      "UPDATE evidence_files SET checkin_event_id = ? WHERE id = ? AND checkin_event_id IS NULL",
      [eventId, input.evidenceId]
    );
    if ((linkResult as { affectedRows?: number }).affectedRows === 0) throw new Error("INVALID_EVIDENCE");

    await connection.execute("UPDATE site_visits SET status = 'completed', updated_by_user_id = ?, actual_end = CURRENT_TIMESTAMP WHERE id = ?", [input.userId, input.visitId]);

    await connection.execute(
      `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata)
       VALUES (?, 'visit.checked_out', 'site_visit', ?, ?)`,
      [input.userId, input.visitId, JSON.stringify({ eventId, evidenceId: input.evidenceId })]
    );

    await connection.commit();

    const event = await getCheckinEventById(eventId);
    const linked = await getEvidenceById(input.evidenceId);
    if (!event || !linked) throw new Error("Failed to load check-out.");
    return { event, evidence: linked };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}


export async function getCheckinStatus(visitId: number): Promise<{ checkIn: CheckinEventRecord | null; checkOut: CheckinEventRecord | null; evidence: EvidenceRecord[]; pendingEvidence: EvidenceRecord[] }> {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT ce.*, ef.id AS evidence_file_id
     FROM checkin_events ce
     LEFT JOIN evidence_files ef ON ef.checkin_event_id = ce.id
     WHERE ce.visit_id = ? ORDER BY ce.server_recorded_at ASC`,
    [visitId]
  );
  const events = (rows as Record<string, unknown>[]).map(mapEvent);
  const checkIn = events.find((e) => e.eventType === "check_in") ?? null;
  const checkOut = events.find((e) => e.eventType === "check_out") ?? null;

  const evidence: EvidenceRecord[] = [];
  for (const e of events) {
    const ev = await getEvidenceByEventId(e.id);
    if (ev) evidence.push(ev);
  }
  const [pendingRows] = await pool.execute(
    `SELECT * FROM evidence_files WHERE checkin_event_id IS NULL AND evidence_type = 'check_in' AND JSON_EXTRACT(metadata_json, '$.pendingVisitId') = ? ORDER BY created_at DESC`,
    [visitId]
  );
  const pendingEvidence = (pendingRows as Record<string, unknown>[]).map(mapEvidence);
  return { checkIn, checkOut, evidence, pendingEvidence };
}

export async function getEvidenceById(id: number): Promise<EvidenceRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT * FROM evidence_files WHERE id = ? LIMIT 1", [id]);
  const row = (rows as Record<string, unknown>[])[0];
  return row ? mapEvidence(row) : null;
}

export async function getEvidenceByEventId(eventId: number): Promise<EvidenceRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT * FROM evidence_files WHERE checkin_event_id = ? LIMIT 1", [eventId]);
  const row = (rows as Record<string, unknown>[])[0];
  return row ? mapEvidence(row) : null;
}

export async function getCheckinEventById(id: number): Promise<CheckinEventRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT * FROM checkin_events WHERE id = ? LIMIT 1", [id]);
  const row = (rows as Record<string, unknown>[])[0];
  return row ? mapEvent(row) : null;
}

function mapEvent(row: Record<string, unknown>): CheckinEventRecord {
  return {
    id: row.id as number,
    visitId: row.visit_id as number,
    employeeId: row.employee_id as number,
    eventType: row.event_type as "check_in" | "check_out",
    serverRecordedAt: row.server_recorded_at instanceof Date ? row.server_recorded_at.toISOString() : String(row.server_recorded_at),
    latitude: row.latitude === null ? null : Number(row.latitude),
    longitude: row.longitude === null ? null : Number(row.longitude),
    accuracyMeters: row.accuracy_meters === null ? null : Number(row.accuracy_meters),
    locationSource: row.location_source as "browser" | "none",
    locationVerified: Number(row.location_verified ?? 0) === 1,
    geofenceStatus: (row.geofence_status as CheckinEventRecord["geofenceStatus"]) ?? "not_available",
    distanceFromSiteMeters: row.distance_from_site_meters === null || row.distance_from_site_meters === undefined ? null : Number(row.distance_from_site_meters),
    evidenceFileId: row.evidence_file_id === null || row.evidence_file_id === undefined ? null : Number(row.evidence_file_id)
  };
}

function mapEvidence(row: Record<string, unknown>): EvidenceRecord {
  let metadata: Record<string, unknown> | null = null;
  if (row.metadata_json) {
    try { metadata = JSON.parse(String(row.metadata_json)); } catch { metadata = null; }
  }
  return {
    id: row.id as number,
    checkinEventId: row.checkin_event_id === null ? null : Number(row.checkin_event_id),
    evidenceType: String(row.evidence_type ?? "check_in"),
    originalFilename: row.original_filename as string,
    contentType: row.content_type as string,
    sizeBytes: Number(row.size_bytes),
    sha256Hash: row.sha256_hash as string,
    metadata,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at)
  };
}

export async function readEvidenceFile(storageKey: string): Promise<Buffer> {
  const fullPath = resolveEvidencePath(storageKey);
  return readFile(fullPath);
}

export async function getEvidenceStorageKey(evidenceId: number): Promise<string | null> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT storage_key FROM evidence_files WHERE id = ? LIMIT 1", [evidenceId]);
  const row = (rows as Array<{ storage_key: string }>)[0];
  return row?.storage_key ?? null;
}
