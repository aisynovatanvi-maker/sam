import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Pool, PoolConnection } from "mysql2/promise";
import { getPool } from "../../db/pool.js";
import { recordAuditEvent } from "../../audit/audit.js";
import {
  createNotificationForConnection,
  createNotificationForExecutor,
  type CreateNotificationInput
} from "../notifications/notifications.service.js";
import { validateImage, extractImageMetadata } from "../../checkin/checkin.service.js";
import { storeEvidenceFile, removeStoredFile } from "../../checkin/storage.js";

export const inspectionCreateSchema = z.object({
  visitId: z.number({ error: "Select a visit for the inspection." }).int().positive("Select a valid visit for the inspection."),
  inspectionDate: z
    .string({ error: "Inspection date is required." })
    .trim()
    .min(1, { error: "Inspection date is required." })
    .refine((value) => !Number.isNaN(Date.parse(value)), { error: "Inspection date must be a valid date and time." }),
  summary: z.string().trim().max(4000).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  notes: z.string().trim().max(4000).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  reinspectionOfInspectionId: z
    .number({ error: "Select a valid original inspection." })
    .int()
    .positive("Select a valid original inspection.")
    .nullable()
    .optional()
    .transform((v) => v ?? undefined)
});

export const inspectionUpdateSchema = z.object({
  summary: z.string().trim().max(4000).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  notes: z.string().trim().max(4000).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  inspectionDate: z.string().min(1).optional()
});

export const itemSchema = z.object({
  category: z.string().trim().max(100).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  itemReference: z.string().trim().max(100).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  description: z.string().trim().min(1).max(2000),
  observedCondition: z.string().trim().max(2000).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  result: z.enum(["compliant", "non_compliant", "not_applicable", "requires_review"]).default("requires_review"),
  notes: z.string().trim().max(2000).optional().or(z.literal("")).transform((v) => (v ? v : null))
});

const manualStatusSchema = z.preprocess((value) => {
  if (typeof value !== "string") return value;
  const withSpacesForControlCharacters = Array.from(value)
    .map((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code >= 32 && code !== 127 ? character : " ";
    })
    .join("");
  const sanitized = withSpacesForControlCharacters.replace(/\s+/g, " ").trim();
  return sanitized === "" ? null : sanitized;
}, z.string().max(100).nullable().optional());

export const findingSchema = z.object({
  inspectionItemId: z.number().int().positive().optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(4000),
  comments: z.string().trim().max(4000).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  category: z.string().trim().max(100).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  manualStatus: manualStatusSchema,
  assignedToUserId: z.number().int().positive().optional()
});

export const findingUpdateSchema = findingSchema.partial().extend({
  status: z.enum(["open", "in_progress", "resolved_pending_verification", "verified", "closed"]).optional()
});

export const correctiveActionSchema = z.object({
  findingId: z.number().int().positive(),
  actionText: z.string().trim().min(1).max(4000),
  ownerUserId: z.number().int().positive().optional(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
});

export const correctiveActionUpdateSchema = z.object({
  actionText: z.string().trim().min(1).max(4000).optional(),
  ownerUserId: z.number().int().positive().optional().nullable(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  status: z.enum(["open", "in_progress", "completed_pending_verification", "verified", "closed"]).optional(),
  completionNotes: z.string().trim().max(4000).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  reinspectionNotes: z.string().trim().max(4000).optional().or(z.literal("")).transform((v) => (v ? v : null))
});

export interface InspectionRecord {
  id: number;
  visitId: number;
  siteId: number;
  employeeId: number;
  status: "draft" | "submitted" | "amended";
  reviewStatus: "under_review" | "approved" | "amendment_requested" | "rejected";
  reviewStartedAt: string | null;
  reviewedByUserId: number | null;
  reviewedAt: string | null;
  reviewRemarks: string | null;
  amendmentSubmissionNo: number;
  inspectionDate: string;
  summary: string | null;
  notes: string | null;
  submittedAt: string | null;
  reinspectionOfInspectionId: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface InspectionItemRecord {
  id: number;
  inspectionId: number;
  category: string | null;
  itemReference: string | null;
  description: string;
  observedCondition: string | null;
  result: "compliant" | "non_compliant" | "not_applicable" | "requires_review";
  notes: string | null;
  createdAt: string;
}

export interface FindingRecord {
  id: number;
  inspectionId: number;
  inspectionItemId: number | null;
  title: string;
  description: string;
  comments: string | null;
  severity: "low" | "medium" | "high" | "critical";
  category: string | null;
  status: "open" | "in_progress" | "resolved_pending_verification" | "verified" | "closed";
  manualStatus: string | null;
  assignedToUserId: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface CorrectiveActionRecord {
  id: number;
  findingId: number;
  actionText: string;
  ownerUserId: number | null;
  targetDate: string | null;
  status: "open" | "in_progress" | "completed_pending_verification" | "verified" | "closed";
  completionNotes: string | null;
  completedAt: string | null;
  verifiedByUserId: number | null;
  verifiedAt: string | null;
  reinspectionNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

function mapInspection(row: Record<string, unknown>): InspectionRecord {
  return {
    id: row.id as number,
    visitId: row.visit_id as number,
    siteId: row.site_id as number,
    employeeId: row.employee_id as number,
    status: row.status as InspectionRecord["status"],
    reviewStatus: (row.review_status as InspectionRecord["reviewStatus"]) ?? "under_review",
    reviewStartedAt: row.review_started_at ? String(row.review_started_at) : null,
    reviewedByUserId: row.reviewed_by_user_id === null || row.reviewed_by_user_id === undefined ? null : Number(row.reviewed_by_user_id),
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    reviewRemarks: row.review_remarks === null || row.review_remarks === undefined ? null : String(row.review_remarks),
    amendmentSubmissionNo: Number(row.amendment_submission_no ?? 0),
    inspectionDate: String(row.inspection_date),
    summary: row.summary as string | null,
    notes: row.notes as string | null,
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    reinspectionOfInspectionId: row.reinspection_of_inspection_id as number | null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

function mapItem(row: Record<string, unknown>): InspectionItemRecord {
  return {
    id: row.id as number,
    inspectionId: row.inspection_id as number,
    category: row.category as string | null,
    itemReference: row.item_reference as string | null,
    description: row.description as string,
    observedCondition: row.observed_condition as string | null,
    result: row.result as InspectionItemRecord["result"],
    notes: row.notes as string | null,
    createdAt: String(row.created_at)
  };
}

function mapFinding(row: Record<string, unknown>): FindingRecord {
  return {
    id: row.id as number,
    inspectionId: row.inspection_id as number,
    inspectionItemId: row.inspection_item_id as number | null,
    title: row.title as string,
    description: row.description as string,
    comments: (row.comments as string | null) ?? null,
    severity: row.severity as FindingRecord["severity"],
    category: row.category as string | null,
    status: row.status as FindingRecord["status"],
    manualStatus: (row.manual_status as string | null) ?? null,
    assignedToUserId: row.assigned_to_user_id as number | null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

function mapAction(row: Record<string, unknown>): CorrectiveActionRecord {
  return {
    id: row.id as number,
    findingId: row.finding_id as number,
    actionText: row.action_text as string,
    ownerUserId: row.owner_user_id as number | null,
    targetDate: row.target_date ? String(row.target_date) : null,
    status: row.status as CorrectiveActionRecord["status"],
    completionNotes: row.completion_notes as string | null,
    completedAt: row.completed_at ? String(row.completed_at) : null,
    verifiedByUserId: row.verified_by_user_id as number | null,
    verifiedAt: row.verified_at ? String(row.verified_at) : null,
    reinspectionNotes: row.reinspection_notes as string | null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

type DbValue = string | number | boolean | Date | Buffer | null;

export async function createInspection(input: z.infer<typeof inspectionCreateSchema>, actorUserId: number, employeeId: number, siteId: number): Promise<InspectionRecord> {
  const pool = getPool();
  const [result] = await pool.execute(
    `INSERT INTO inspections (visit_id, site_id, employee_id, reinspection_of_inspection_id, status, inspection_date, summary, notes, created_by_user_id, updated_by_user_id)
     VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?)`,
    [input.visitId, siteId, employeeId, input.reinspectionOfInspectionId ?? null, input.inspectionDate, input.summary, input.notes, actorUserId, actorUserId]
  );
  const id = (result as { insertId: number }).insertId;
  await recordAuditEvent({ actorUserId, eventType: "inspection.created", targetType: "inspection", targetId: id, metadata: { visitId: input.visitId } });
  const inspection = await getInspectionById(id);
  if (!inspection) throw new Error("Failed to load inspection.");
  return inspection;
}

export interface EvidenceRegisterEntry {
  id: number;
  evidenceFileId: number;
  inspectionId: number;
  findingId: number | null;
  findingIds: number[];
  inspectionItemId: number | null;
  correctiveActionId: number | null;
  evidenceType: "check_in" | "check_out" | "inspection";
  description: string | null;
  remark: string | null;
  status: "uploaded" | "ready_for_review" | "finding_raised" | "corrective_action_open" | "closed";
  originalFilename: string;
  contentType: string;
  sizeBytes: number;
  sha256Hash: string;
  metadata: Record<string, unknown> | null;
  uploadedByUserId: number;
  uploadedByEmail: string | null;
  uploadedByName: string | null;
  captureMethod: "camera" | "gallery";
  captureTimestamp: string | null;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  gpsAltitude: number | null;
  browserLatitude: number | null;
  browserLongitude: number | null;
  browserAccuracy: number | null;
  browserCaptureTimestamp: string | null;
  cameraMake: string | null;
  cameraModel: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  imageOrientation: string | null;
  verificationStatus: "verified" | "warning" | "unverified" | "review_required";
  verificationReason: string | null;
  createdAt: string;
}

function mapEvidenceRegisterRow(row: Record<string, unknown>, findingIds: number[] = []): EvidenceRegisterEntry {
  let metadata: Record<string, unknown> | null = null;
  if (row.metadata_json) { try { metadata = JSON.parse(String(row.metadata_json)); } catch { metadata = null; } }
  return {
    id: row.id as number,
    evidenceFileId: row.evidence_file_id as number,
    inspectionId: row.inspection_id as number,
    findingId: row.finding_id === null ? null : Number(row.finding_id),
    findingIds,
    inspectionItemId: row.inspection_item_id === null ? null : Number(row.inspection_item_id),
    correctiveActionId: row.corrective_action_id === null ? null : Number(row.corrective_action_id),
    evidenceType: (row.evidence_type as EvidenceRegisterEntry["evidenceType"]) ?? "inspection",
    description: row.description as string | null,
    remark: row.remark as string | null,
    status: row.register_status as EvidenceRegisterEntry["status"],
    originalFilename: row.original_filename as string,
    contentType: row.content_type as string,
    sizeBytes: Number(row.size_bytes),
    sha256Hash: row.sha256_hash as string,
    metadata,
    uploadedByUserId: row.uploaded_by_user_id as number,
    uploadedByEmail: (row.uploaded_by_email as string | null) ?? null,
    uploadedByName: (row.uploaded_by_name as string | null) ?? null,
    captureMethod: (row.capture_method as "camera" | "gallery") ?? "gallery",
    captureTimestamp: row.capture_timestamp ? String(row.capture_timestamp) : null,
    gpsLatitude: row.gps_latitude === null ? null : Number(row.gps_latitude),
    gpsLongitude: row.gps_longitude === null ? null : Number(row.gps_longitude),
    gpsAltitude: row.gps_altitude === null ? null : Number(row.gps_altitude),
    browserLatitude: row.browser_latitude === null ? null : Number(row.browser_latitude),
    browserLongitude: row.browser_longitude === null ? null : Number(row.browser_longitude),
    browserAccuracy: row.browser_accuracy_meters === null ? null : Number(row.browser_accuracy_meters),
    browserCaptureTimestamp: row.browser_capture_timestamp ? String(row.browser_capture_timestamp) : null,
    cameraMake: row.camera_make as string | null,
    cameraModel: row.camera_model as string | null,
    imageWidth: row.image_width === null ? null : Number(row.image_width),
    imageHeight: row.image_height === null ? null : Number(row.image_height),
    imageOrientation: row.image_orientation as string | null,
    verificationStatus: row.verification_status as EvidenceRegisterEntry["verificationStatus"],
    verificationReason: row.verification_reason as string | null,
    createdAt: String(row.created_at)
  };
}

const EVIDENCE_REGISTER_SELECT = `
  SELECT ie.id, ie.inspection_id, ie.finding_id, ie.inspection_item_id, ie.corrective_action_id, ie.description, ie.remark,
         ie.register_status, ie.created_at, ie.capture_method, ie.capture_timestamp, ie.gps_latitude, ie.gps_longitude,
         ie.gps_altitude, ie.browser_latitude, ie.browser_longitude, ie.browser_accuracy_meters, ie.browser_capture_timestamp,
         ie.camera_make, ie.camera_model, ie.image_width, ie.image_height, ie.image_orientation,
         ie.verification_status, ie.verification_reason,
          ef.id AS evidence_file_id, ef.evidence_type, ef.original_filename, ef.content_type, ef.size_bytes, ef.sha256_hash,
          ef.metadata_json, ef.uploaded_by_user_id, u.email AS uploaded_by_email, e.full_name AS uploaded_by_name
   FROM inspection_evidence ie
   JOIN evidence_files ef ON ef.id = ie.evidence_file_id
   LEFT JOIN users u ON u.id = ef.uploaded_by_user_id
   LEFT JOIN employees e ON e.user_id = u.id`;

async function withFindingIds(entries: EvidenceRegisterEntry[]): Promise<EvidenceRegisterEntry[]> {
  if (entries.length === 0) return entries;
  const pool = getPool();
  const placeholders = entries.map(() => "?").join(", ");
  const [rows] = await pool.execute(
    `SELECT inspection_evidence_id, finding_id
       FROM inspection_evidence_findings
      WHERE inspection_evidence_id IN (${placeholders})
      ORDER BY finding_id ASC`,
    entries.map((entry) => entry.id)
  );
  const linkedIds = new Map<number, number[]>();
  for (const row of rows as Array<{ inspection_evidence_id: number; finding_id: number }>) {
    const evidenceId = Number(row.inspection_evidence_id);
    const findingId = Number(row.finding_id);
    const ids = linkedIds.get(evidenceId) ?? [];
    ids.push(findingId);
    linkedIds.set(evidenceId, ids);
  }
  return entries.map((entry) => {
    const ids = new Set(linkedIds.get(entry.id) ?? []);
    if (entry.findingId !== null) ids.add(entry.findingId);
    return { ...entry, findingIds: [...ids].sort((a, b) => a - b) };
  });
}

export async function listEvidenceRegister(inspectionId: number): Promise<EvidenceRegisterEntry[]> {
  const pool = getPool();
  const [rows] = await pool.execute(
    `${EVIDENCE_REGISTER_SELECT}
     WHERE ie.inspection_id = ?
     ORDER BY ie.id ASC`,
     [inspectionId]
   );
   return withFindingIds((rows as Record<string, unknown>[]).map((row) => mapEvidenceRegisterRow(row)));
}

export async function updateEvidenceRegisterEntry(id: number, input: { description?: string | null; remark?: string | null; status?: EvidenceRegisterEntry["status"] }, _actorUserId: number): Promise<EvidenceRegisterEntry | null> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT id FROM inspection_evidence WHERE id = ? LIMIT 1", [id]);
  if ((rows as Array<{ id: number }>).length === 0) return null;
  const fields: string[] = [];
  const values: (string | number | null)[] = [];
  if (input.description !== undefined) { fields.push("description = ?"); values.push(input.description); }
  if (input.remark !== undefined) { fields.push("remark = ?"); values.push(input.remark); }
  if (input.status !== undefined) { fields.push("register_status = ?"); values.push(input.status); }
  if (fields.length > 0) {
    await pool.execute(`UPDATE inspection_evidence SET ${fields.join(", ")} WHERE id = ?`, [...values, id]);
  }
  return listEvidenceRegisterForEntry(id);
}

export async function updateEvidenceVerificationNote(id: number, note: string | null, actorUserId: number): Promise<EvidenceRegisterEntry | null> {
  const existing = await listEvidenceRegisterForEntry(id);
  if (!existing) return null;
  const pool = getPool();
  await pool.execute("UPDATE inspection_evidence SET verification_reason = ? WHERE id = ?", [note, id]);
  await recordAuditEvent({
    actorUserId,
    eventType: "inspection.evidence_verification_note_updated",
    targetType: "inspection_evidence",
    targetId: id,
    metadata: {
      inspectionId: existing.inspectionId,
      previousNote: existing.verificationReason,
      newNote: note
    }
  });
  return listEvidenceRegisterForEntry(id);
}

export async function getInspectionEvidenceRecordById(id: number): Promise<{ inspectionId: number } | null> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT inspection_id FROM inspection_evidence WHERE id = ? LIMIT 1", [id]);
  const row = (rows as Array<{ inspection_id: number }>)[0];
  return row ? { inspectionId: Number(row.inspection_id) } : null;
}

export async function listEvidenceRegisterForEntry(id: number): Promise<EvidenceRegisterEntry | null> {
  const pool = getPool();
  const [rows] = await pool.execute(
    `${EVIDENCE_REGISTER_SELECT}
     WHERE ie.id = ?
     LIMIT 1`,
     [id]
   );
   const row = (rows as Record<string, unknown>[])[0];
   if (!row) return null;
   const [entry] = await withFindingIds([mapEvidenceRegisterRow(row)]);
   return entry ?? null;
}

export interface InspectionEvidenceUploadInput {
  inspectionId: number;
  findingId?: number | null;
  inspectionItemId?: number | null;
  correctiveActionId?: number | null;
  description?: string | null;
  remark?: string | null;
  originalFilename: string;
  mimetype: string;
  buffer: Buffer;
  actorUserId: number;
  captureMethod?: "camera" | "gallery";
  inspectionDate?: string;
  browserLatitude?: number | null;
  browserLongitude?: number | null;
  browserAccuracy?: number | null;
  browserCaptureTimestamp?: string | null;
  siteLatitude?: number | null;
  siteLongitude?: number | null;
  siteGeofenceRadius?: number | null;
}

const INSPECTION_EVIDENCE_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Uploads a photograph and links it to an inspection (and optionally a finding or
 * corrective action). The file is written inside the DB transaction so a failed
 * insert can be rolled back and the file removed, avoiding orphaned uploads.
 */
export async function uploadInspectionEvidence(input: InspectionEvidenceUploadInput): Promise<EvidenceRegisterEntry> {
  // Throws INVALID_FILE_SIZE / INVALID_FILE_TYPE before any DB or disk work.
  const { ext, contentType } = validateImage(input.buffer, input.mimetype, INSPECTION_EVIDENCE_MAX_BYTES);
  const sha256Hash = createHash("sha256").update(input.buffer).digest("hex");
  const metadata = await extractImageMetadata(input.buffer);
  const exif = (metadata.exif && typeof metadata.exif === "object" && !("error" in (metadata.exif as Record<string, unknown>))) ? (metadata.exif as Record<string, unknown>) : null;

  const captureTimestamp = exif?.dateTimeOriginal ? new Date(String(exif.dateTimeOriginal)) : null;
  const gpsLat = typeof exif?.latitude === "number" ? exif.latitude : null;
  const gpsLon = typeof exif?.longitude === "number" ? exif.longitude : null;
  const gpsAlt = typeof exif?.altitude === "number" ? exif.altitude : null;
  const cameraMake = typeof exif?.make === "string" ? exif.make : null;
  const cameraModel = typeof exif?.model === "string" ? exif.model : null;
  const imageWidth = typeof exif?.imageWidth === "number" ? exif.imageWidth : null;
  const imageHeight = typeof exif?.imageHeight === "number" ? exif.imageHeight : null;
  const orientation = exif?.orientation !== undefined && exif?.orientation !== null ? String(exif.orientation) : null;

  // Verification logic
  const reasons: string[] = [];
  let status: "verified" | "warning" | "unverified" | "review_required" = "unverified";
  let dateOk = false;

  const hasCaptureDate = Boolean(captureTimestamp && !Number.isNaN(captureTimestamp.getTime()));
  const hasGps = gpsLat !== null && gpsLon !== null;

  if (!exif || (!hasCaptureDate && !hasGps && !cameraMake && !cameraModel)) {
    status = "unverified";
    reasons.push("Original capture metadata is unavailable (possibly compressed or sent via a messaging app).");
  } else {
    // Date comparison
    if (hasCaptureDate && input.inspectionDate) {
      const inspDate = new Date(input.inspectionDate);
      const diffDays = Math.abs((captureTimestamp!.getTime() - inspDate.getTime()) / (1000 * 60 * 60 * 24));
      if (captureTimestamp!.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
        status = "review_required";
        reasons.push("Capture timestamp is in the future.");
      } else if (diffDays > 7) {
        status = "review_required";
        reasons.push(`Photograph was captured ${Math.round(diffDays)} days from the inspection date.`);
      } else if (diffDays > 1) {
        if ((status as string) !== "review_required") status = "warning";
        reasons.push(`Capture date differs from inspection date by ${Math.round(diffDays)} days.`);
      } else {
        dateOk = true;
      }
    } else if (!hasCaptureDate) {
      if ((status as string) !== "review_required") status = "unverified";
      reasons.push("Capture date is missing.");
    }

    // GPS consistency across photos in same inspection
    const browserLat = input.browserLatitude ?? null;
    const browserLon = input.browserLongitude ?? null;
    const browserAcc = input.browserAccuracy ?? null;

    if (hasGps || browserLat !== null) {
      const pool = getPool();
      const [existingRows] = await pool.execute(
        "SELECT gps_latitude, gps_longitude FROM inspection_evidence WHERE inspection_id = ? AND gps_latitude IS NOT NULL AND gps_longitude IS NOT NULL",
        [input.inspectionId]
      );
      let maxDistance = 0;
      for (const r of existingRows as Array<{ gps_latitude: string; gps_longitude: string }>) {
        const d = haversineKm(gpsLat!, gpsLon!, Number(r.gps_latitude), Number(r.gps_longitude));
        if (d > maxDistance) maxDistance = d;
      }
      if (maxDistance > 5) {
        status = "review_required";
        reasons.push(`GPS differs from another inspection photo by ${maxDistance.toFixed(1)} km.`);
      } else if (maxDistance > 0.5) {
        if (status !== "review_required") status = "warning";
        reasons.push(`GPS differs from another inspection photo by ${(maxDistance * 1000).toFixed(0)} m.`);
      }

      // Browser GPS vs EXIF GPS
      if (hasGps && browserLat !== null && browserLon !== null) {
        const d = haversineKm(gpsLat!, gpsLon!, browserLat, browserLon);
        if (d > 1) {
          if (status !== "review_required") status = "warning";
          reasons.push(`EXIF and browser GPS differ by ${(d * 1000).toFixed(0)} m.`);
        }
      }

      // Browser GPS vs site
      if (browserLat !== null && browserLon !== null && input.siteLatitude != null && input.siteLongitude != null) {
        const d = haversineKm(browserLat, browserLon, input.siteLatitude, input.siteLongitude);
        const radius = (input.siteGeofenceRadius ?? 100) / 1000;
        const acc = (browserAcc ?? 0) / 1000;
        if (d > radius + acc + 0.1) {
          if (status !== "review_required") status = "warning";
          reasons.push(`Browser GPS is ${(d * 1000).toFixed(0)} m from site (geofence ${input.siteGeofenceRadius ?? 100} m).`);
        }
      }
    } else {
      reasons.push("GPS coordinates are unavailable.");
    }

    if (dateOk && status !== "review_required" && status !== "warning") {
      status = "verified";
      reasons.length = 0;
      reasons.push("Available metadata is consistent with the inspection details." + (hasGps ? "" : " GPS coordinates are unavailable."));
    }
    if (reasons.length === 0) {
      reasons.push("Available metadata is consistent with the inspection details.");
      status = "verified";
    }
    if (status === "unverified" && reasons.length === 0) {
      reasons.push("Insufficient metadata to verify authenticity.");
    }
  }

  const verificationReason = reasons.join(" ");

  const storageKey = `inspection-evidence/${input.inspectionId}/${randomUUID()}.${ext}`;
  // Prevent duplicate evidence records for the same file (by SHA-256) within an inspection.
  const pool = getPool();
  const [existingRows] = await pool.execute(
    `SELECT ie.id FROM inspection_evidence ie JOIN evidence_files ef ON ef.id = ie.evidence_file_id
     WHERE ie.inspection_id = ? AND ef.sha256_hash = ? LIMIT 1`,
    [input.inspectionId, sha256Hash]
  );
  const existingId = (existingRows as Array<{ id: number }>)[0]?.id;
  if (existingId) {
    const existing = await listEvidenceRegisterForEntry(existingId);
    if (existing) return existing;
  }
  const connection = await pool.getConnection();
  let committed = false;
  try {
    await connection.beginTransaction();

    const [evidenceResult] = await connection.execute(
      `INSERT INTO evidence_files (checkin_event_id, evidence_type, original_filename, storage_key, content_type, size_bytes, sha256_hash, uploaded_by_user_id, metadata_json)
       VALUES (NULL, 'inspection', ?, ?, ?, ?, ?, ?, ?)`,
      [input.originalFilename, storageKey, contentType, input.buffer.length, sha256Hash, input.actorUserId, JSON.stringify(metadata)]
    );
    const evidenceFileId = (evidenceResult as { insertId: number }).insertId;

    const [linkResult] = await connection.execute(
      `INSERT INTO inspection_evidence (inspection_id, finding_id, inspection_item_id, corrective_action_id, evidence_file_id, description, remark, register_status, created_by_user_id,
        capture_method, capture_timestamp, gps_latitude, gps_longitude, gps_altitude, camera_make, camera_model, image_width, image_height, image_orientation, verification_status, verification_reason,
        browser_latitude, browser_longitude, browser_accuracy_meters, browser_capture_timestamp)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'uploaded', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [input.inspectionId, input.findingId ?? null, input.inspectionItemId ?? null, input.correctiveActionId ?? null, evidenceFileId, input.description ?? null, input.remark ?? null, input.actorUserId,
        input.captureMethod ?? "gallery",
        captureTimestamp ? captureTimestamp.toISOString().slice(0, 19).replace("T", " ") : null,
        gpsLat, gpsLon, gpsAlt, cameraMake, cameraModel, imageWidth, imageHeight, orientation, status, verificationReason,
        input.browserLatitude ?? null, input.browserLongitude ?? null, input.browserAccuracy ?? null,
        input.browserCaptureTimestamp ? input.browserCaptureTimestamp.slice(0, 19).replace("T", " ") : null]
    );
    const linkId = (linkResult as { insertId: number }).insertId;

    await storeEvidenceFile(storageKey, input.buffer);

    await connection.execute(
      `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata)
       VALUES (?, 'inspection.evidence_uploaded', 'inspection', ?, ?)`,
      [input.actorUserId, input.inspectionId, JSON.stringify({ evidenceFileId, linkId, findingId: input.findingId ?? null })]
    );

    await connection.commit();
    committed = true;

    const entry = await listEvidenceRegisterForEntry(linkId);
    if (!entry) throw new Error("Failed to load uploaded evidence.");
    return entry;
  } catch (error) {
    if (!committed) {
      await connection.rollback();
      await removeStoredFile(storageKey);
    }
    throw error;
  } finally {
    connection.release();
  }
}

export async function getInspectionById(id: number): Promise<InspectionRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT * FROM inspections WHERE id = ? LIMIT 1", [id]);
  const row = (rows as Record<string, unknown>[])[0];
  return row ? mapInspection(row) : null;
}

export async function listInspections(params: { visitId?: number; siteId?: number; status?: string; page: number; pageSize: number }): Promise<{ items: InspectionRecord[]; total: number }> {
  const pool = getPool();
  const where: string[] = [];
  const values: DbValue[] = [];
  if (params.visitId) { where.push("visit_id = ?"); values.push(params.visitId); }
  if (params.siteId) { where.push("site_id = ?"); values.push(params.siteId); }
  if (params.status) { where.push("status = ?"); values.push(params.status); }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [countRows] = await pool.execute(`SELECT COUNT(*) AS total FROM inspections ${whereSql}`, values);
  const countRow = (countRows as Array<{ total: number }>)[0];
  const total = countRow?.total ?? 0;
  const offset = (params.page - 1) * params.pageSize;
  const [rows] = await pool.execute(`SELECT * FROM inspections ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...values, params.pageSize, offset]);
  return { items: (rows as Record<string, unknown>[]).map(mapInspection), total };
}

export interface InspectionWorkspaceScope {
  canViewAll: boolean;
  employeeId: number | null;
}

export interface InspectionWorkspaceFilters {
  id?: number;
  search?: string;
  clientId?: number;
  siteId?: number;
  employeeId?: number;
  status?: string;
  reportStatus?: string;
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
  sort: string;
  direction: "asc" | "desc";
}

export interface InspectionWorkspaceRow extends InspectionRecord {
  clientId: number;
  clientName: string;
  clientCode: string;
  siteName: string;
  siteCode: string;
  auditorName: string;
  visitStatus: string | null;
  inspectionDateIst: string;
  updatedAtIst: string;
  submittedAtIst: string | null;
  itemCount: number;
  completedItemCount: number;
  pendingItemCount: number;
  progressPercent: number;
  findingsCount: number;
  openFindingsCount: number;
  evidenceCount: number;
  reportId: number | null;
  reportNumber: string | null;
  reportStatus: string | null;
  reportStatusLabel: string;
  displayStatus: string;
}

export interface InspectionWorkspaceKpis {
  totalInspections: number;
  scheduledInspections: number;
  draftInspections: number;
  inProgressInspections: number;
  submittedInspections: number;
  amendedInspections: number;
  completedInspections: number;
  totalReports: number;
  draftReports: number;
  generatedReports: number;
  reportsGenerated: number;
  approvedReports: number;
  issuedReports: number;
  reportsIssued: number;
  totalFindings: number;
  openFindings: number;
  inProgressFindings: number;
  resolvedFindings: number;
  verifiedFindings: number;
  closedFindings: number;
  totalCorrectiveActions: number;
  openCorrectiveActions: number;
  completedCorrectiveActions: number;
  verifiedCorrectiveActions: number;
}

export interface InspectionWorkspaceResult {
  items: InspectionWorkspaceRow[];
  total: number;
  page: number;
  pageSize: number;
  kpis: InspectionWorkspaceKpis;
}

export interface InspectionWorkspaceActivity {
  id: number;
  eventType: string;
  targetType: string;
  targetId: number | null;
  actorEmail: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface InspectionWorkspaceReport {
  id: number;
  reportNumber: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface InspectionWorkspaceAction extends CorrectiveActionRecord {
  findingTitle: string;
  ownerEmail: string | null;
}

export interface InspectionWorkspaceDetail {
  inspection: InspectionWorkspaceRow;
  items: InspectionItemRecord[];
  findings: FindingRecord[];
  evidence: EvidenceRegisterEntry[];
  actions: InspectionWorkspaceAction[];
  reports: InspectionWorkspaceReport[];
  activity: InspectionWorkspaceActivity[];
}

const INSPECTION_WORKSPACE_FROM = `
  FROM inspections i
  JOIN sites s ON s.id = i.site_id
  JOIN clients c ON c.id = s.client_id
  LEFT JOIN employees e ON e.id = i.employee_id
  LEFT JOIN site_visits v ON v.id = i.visit_id
  LEFT JOIN reports r ON r.id = (SELECT MAX(rx.id) FROM reports rx WHERE rx.inspection_id = i.id)
`;

const INSPECTION_WORKSPACE_SORT: Record<string, string> = {
  id: "i.id",
  inspectionDate: "i.inspection_date",
  status: "i.status",
  client: "c.name",
  site: "s.name",
  auditor: "e.full_name",
  findings: "(SELECT COUNT(*) FROM findings fs WHERE fs.inspection_id = i.id)",
  reportStatus: "r.status",
  updatedAt: "i.updated_at"
};

function reportStatusLabel(status: string | null): string {
  if (!status) return "No Report";
  if (status === "changes_requested") return "Changes Requested";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function inspectionDisplayStatus(status: InspectionRecord["status"], visitStatus: unknown): string {
  if (status === "draft") return visitStatus === "in_progress" ? "In Progress" : "Draft";
  if (status === "amended") return visitStatus === "in_progress" ? "In Progress" : "Amended";
  return "Submitted";
}

function mapInspectionWorkspaceRow(row: Record<string, unknown>): InspectionWorkspaceRow {
  const inspection = mapInspection(row);
  const itemCount = Number(row.itemCount ?? 0);
  const completedItemCount = Number(row.completedItemCount ?? 0);
  return {
    ...inspection,
    clientId: Number(row.clientId ?? 0),
    clientName: String(row.clientName ?? "Unknown client"),
    clientCode: String(row.clientCode ?? ""),
    siteName: String(row.siteName ?? "Unknown site"),
    siteCode: String(row.siteCode ?? ""),
    auditorName: String(row.auditorName ?? "Unknown auditor"),
    visitStatus: row.visitStatus === null || row.visitStatus === undefined ? null : String(row.visitStatus),
    inspectionDateIst: String(row.inspectionDateIst ?? inspection.inspectionDate),
    updatedAtIst: String(row.updatedAtIst ?? inspection.updatedAt),
    submittedAtIst: row.submittedAtIst === null || row.submittedAtIst === undefined ? null : String(row.submittedAtIst),
    itemCount,
    completedItemCount,
    pendingItemCount: Number(row.pendingItemCount ?? 0),
    progressPercent: itemCount === 0 ? 0 : Math.round((completedItemCount / itemCount) * 100),
    findingsCount: Number(row.findingsCount ?? 0),
    openFindingsCount: Number(row.openFindingsCount ?? 0),
    evidenceCount: Number(row.evidenceCount ?? 0),
    reportId: row.reportId === null || row.reportId === undefined ? null : Number(row.reportId),
    reportNumber: row.reportNumber === null || row.reportNumber === undefined ? null : String(row.reportNumber),
    reportStatus: row.reportStatus === null || row.reportStatus === undefined ? null : String(row.reportStatus),
    reportStatusLabel: reportStatusLabel(row.reportStatus === null || row.reportStatus === undefined ? null : String(row.reportStatus)),
    displayStatus: inspectionDisplayStatus(inspection.status, row.visitStatus)
  };
}

function inspectionWorkspaceWhere(filters: InspectionWorkspaceFilters, scope: InspectionWorkspaceScope): { sql: string; values: DbValue[] } {
  const clauses: string[] = ["1 = 1"];
  const values: DbValue[] = [];
  if (!scope.canViewAll && scope.employeeId !== null) {
    clauses.push("i.employee_id = ?");
    values.push(scope.employeeId);
  }
  if (filters.id) {
    clauses.push("i.id = ?");
    values.push(filters.id);
  }
  if (filters.clientId) {
    clauses.push("s.client_id = ?");
    values.push(filters.clientId);
  }
  if (filters.siteId) {
    clauses.push("i.site_id = ?");
    values.push(filters.siteId);
  }
  if (filters.employeeId) {
    clauses.push("i.employee_id = ?");
    values.push(filters.employeeId);
  }
  if (filters.status === "in_progress") {
    clauses.push("i.status IN ('draft', 'amended') AND v.status = 'in_progress'");
  } else if (filters.status === "draft" || filters.status === "amended") {
    clauses.push("i.status = ? AND (v.status IS NULL OR v.status <> 'in_progress')");
    values.push(filters.status);
  } else if (filters.status) {
    clauses.push("i.status = ?");
    values.push(filters.status);
  }
  if (filters.reportStatus === "none") {
    clauses.push("r.id IS NULL");
  } else if (filters.reportStatus) {
    clauses.push("r.status = ?");
    values.push(filters.reportStatus);
  }
  if (filters.from) {
    clauses.push("DATE(i.inspection_date) >= ?");
    values.push(filters.from);
  }
  if (filters.to) {
    clauses.push("DATE(i.inspection_date) <= ?");
    values.push(filters.to);
  }
  if (filters.search) {
    const search = `%${filters.search}%`;
    clauses.push("(CAST(i.id AS CHAR) LIKE ? OR c.name LIKE ? OR s.name LIKE ? OR s.site_code LIKE ? OR e.full_name LIKE ? OR COALESCE(i.summary, '') LIKE ?)");
    values.push(search, search, search, search, search, search);
  }
  return { sql: clauses.join(" AND "), values };
}

export async function getInspectionWorkspace(filters: InspectionWorkspaceFilters, scope: InspectionWorkspaceScope): Promise<InspectionWorkspaceResult> {
  const pool = getPool();
  const page = Math.max(1, Number(filters.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(filters.pageSize) || 20));
  const orderBy = INSPECTION_WORKSPACE_SORT[filters.sort] ?? "i.inspection_date";
  const direction = filters.direction === "asc" ? "ASC" : "DESC";
  const where = inspectionWorkspaceWhere(filters, scope);
  const baseSelect = `
    SELECT i.id, i.visit_id, i.site_id, i.employee_id, i.status, i.inspection_date, i.summary, i.notes,
           i.submitted_at, i.reinspection_of_inspection_id, i.created_at, i.updated_at,
           c.id AS clientId, c.name AS clientName, c.client_code AS clientCode,
           s.name AS siteName, s.site_code AS siteCode, e.full_name AS auditorName, v.status AS visitStatus,
           DATE_FORMAT(i.inspection_date, '%Y-%m-%dT%H:%i:%s') AS inspectionDateIst,
           DATE_FORMAT(CONVERT_TZ(i.updated_at, '+00:00', '+05:30'), '%Y-%m-%dT%H:%i:%s') AS updatedAtIst,
           DATE_FORMAT(CONVERT_TZ(i.submitted_at, '+00:00', '+05:30'), '%Y-%m-%dT%H:%i:%s') AS submittedAtIst,
           (SELECT COUNT(*) FROM inspection_items ii WHERE ii.inspection_id = i.id) AS itemCount,
           (SELECT COUNT(*) FROM inspection_items ii WHERE ii.inspection_id = i.id AND ii.result <> 'requires_review') AS completedItemCount,
           (SELECT COUNT(*) FROM inspection_items ii WHERE ii.inspection_id = i.id AND ii.result = 'requires_review') AS pendingItemCount,
           (SELECT COUNT(*) FROM findings f WHERE f.inspection_id = i.id) AS findingsCount,
           (SELECT COUNT(*) FROM findings f WHERE f.inspection_id = i.id AND f.status = 'open') AS openFindingsCount,
           (SELECT COUNT(*) FROM inspection_evidence ie WHERE ie.inspection_id = i.id) AS evidenceCount,
           r.id AS reportId, r.report_number AS reportNumber, r.status AS reportStatus
  `;
  const [countRows] = await pool.execute(`SELECT COUNT(*) AS total ${INSPECTION_WORKSPACE_FROM} WHERE ${where.sql}`, where.values);
  const total = Number((countRows as Array<{ total: number }>)[0]?.total ?? 0);
  const [rows] = await pool.execute(
    `${baseSelect} ${INSPECTION_WORKSPACE_FROM} WHERE ${where.sql} ORDER BY ${orderBy} ${direction}, i.id DESC LIMIT ? OFFSET ?`,
    [...where.values, pageSize, (page - 1) * pageSize]
  );
  const [kpiRows] = await pool.execute(
    `SELECT COUNT(*) AS totalInspections,
            COALESCE(SUM(CASE WHEN v.status = 'scheduled' THEN 1 ELSE 0 END), 0) AS scheduledInspections,
            COALESCE(SUM(CASE WHEN i.status = 'draft' AND (v.status IS NULL OR v.status <> 'in_progress') THEN 1 ELSE 0 END), 0) AS draftInspections,
            COALESCE(SUM(CASE WHEN i.status IN ('draft', 'amended') AND v.status = 'in_progress' THEN 1 ELSE 0 END), 0) AS inProgressInspections,
            COALESCE(SUM(CASE WHEN i.status = 'submitted' THEN 1 ELSE 0 END), 0) AS submittedInspections,
            COALESCE(SUM(CASE WHEN i.status = 'amended' AND (v.status IS NULL OR v.status <> 'in_progress') THEN 1 ELSE 0 END), 0) AS amendedInspections,
            COALESCE(SUM(CASE WHEN i.status = 'submitted' THEN 1 ELSE 0 END), 0) AS completedInspections,
            COALESCE(SUM((SELECT COUNT(*) FROM reports rr WHERE rr.inspection_id = i.id)), 0) AS totalReports,
            COALESCE(SUM((SELECT COUNT(*) FROM reports rr WHERE rr.inspection_id = i.id AND rr.status = 'draft')), 0) AS draftReports,
            COALESCE(SUM(CASE WHEN r.id IS NOT NULL THEN 1 ELSE 0 END), 0) AS generatedReports,
            COALESCE(SUM(CASE WHEN r.id IS NOT NULL THEN 1 ELSE 0 END), 0) AS reportsGenerated,
            COALESCE(SUM((SELECT COUNT(*) FROM reports rr WHERE rr.inspection_id = i.id AND rr.status = 'approved')), 0) AS approvedReports,
            COALESCE(SUM((SELECT COUNT(*) FROM reports rr WHERE rr.inspection_id = i.id AND rr.status = 'issued')), 0) AS issuedReports,
            COALESCE(SUM(CASE WHEN r.status = 'issued' THEN 1 ELSE 0 END), 0) AS reportsIssued,
            COALESCE(SUM((SELECT COUNT(*) FROM findings f WHERE f.inspection_id = i.id)), 0) AS totalFindings,
            COALESCE(SUM((SELECT COUNT(*) FROM findings f WHERE f.inspection_id = i.id AND f.status = 'open')), 0) AS openFindings,
            COALESCE(SUM((SELECT COUNT(*) FROM findings f WHERE f.inspection_id = i.id AND f.status = 'in_progress')), 0) AS inProgressFindings,
            COALESCE(SUM((SELECT COUNT(*) FROM findings f WHERE f.inspection_id = i.id AND f.status IN ('resolved_pending_verification', 'verified', 'closed'))), 0) AS resolvedFindings,
            COALESCE(SUM((SELECT COUNT(*) FROM findings f WHERE f.inspection_id = i.id AND f.status = 'verified')), 0) AS verifiedFindings,
            COALESCE(SUM((SELECT COUNT(*) FROM findings f WHERE f.inspection_id = i.id AND f.status = 'closed')), 0) AS closedFindings,
            COALESCE(SUM((SELECT COUNT(*) FROM corrective_actions ca JOIN findings f ON f.id = ca.finding_id WHERE f.inspection_id = i.id)), 0) AS totalCorrectiveActions,
            COALESCE(SUM((SELECT COUNT(*) FROM corrective_actions ca JOIN findings f ON f.id = ca.finding_id WHERE f.inspection_id = i.id AND ca.status = 'open')), 0) AS openCorrectiveActions,
            COALESCE(SUM((SELECT COUNT(*) FROM corrective_actions ca JOIN findings f ON f.id = ca.finding_id WHERE f.inspection_id = i.id AND ca.status IN ('completed_pending_verification', 'verified', 'closed'))), 0) AS completedCorrectiveActions,
            COALESCE(SUM((SELECT COUNT(*) FROM corrective_actions ca JOIN findings f ON f.id = ca.finding_id WHERE f.inspection_id = i.id AND ca.status = 'verified')), 0) AS verifiedCorrectiveActions
       ${INSPECTION_WORKSPACE_FROM} WHERE ${where.sql}`,
    where.values
  );
  const rawKpis = (kpiRows as Array<Record<string, unknown>>)[0] ?? {};
  const kpis: InspectionWorkspaceKpis = {
    totalInspections: Number(rawKpis.totalInspections ?? 0),
    scheduledInspections: Number(rawKpis.scheduledInspections ?? 0),
    draftInspections: Number(rawKpis.draftInspections ?? 0),
    inProgressInspections: Number(rawKpis.inProgressInspections ?? 0),
    submittedInspections: Number(rawKpis.submittedInspections ?? 0),
    amendedInspections: Number(rawKpis.amendedInspections ?? 0),
    completedInspections: Number(rawKpis.completedInspections ?? 0),
    totalReports: Number(rawKpis.totalReports ?? 0),
    draftReports: Number(rawKpis.draftReports ?? 0),
    generatedReports: Number(rawKpis.generatedReports ?? 0),
    reportsGenerated: Number(rawKpis.reportsGenerated ?? 0),
    approvedReports: Number(rawKpis.approvedReports ?? 0),
    issuedReports: Number(rawKpis.issuedReports ?? 0),
    reportsIssued: Number(rawKpis.reportsIssued ?? 0),
    totalFindings: Number(rawKpis.totalFindings ?? 0),
    openFindings: Number(rawKpis.openFindings ?? 0),
    inProgressFindings: Number(rawKpis.inProgressFindings ?? 0),
    resolvedFindings: Number(rawKpis.resolvedFindings ?? 0),
    verifiedFindings: Number(rawKpis.verifiedFindings ?? 0),
    closedFindings: Number(rawKpis.closedFindings ?? 0),
    totalCorrectiveActions: Number(rawKpis.totalCorrectiveActions ?? 0),
    openCorrectiveActions: Number(rawKpis.openCorrectiveActions ?? 0),
    completedCorrectiveActions: Number(rawKpis.completedCorrectiveActions ?? 0),
    verifiedCorrectiveActions: Number(rawKpis.verifiedCorrectiveActions ?? 0)
  };
  return {
    items: (rows as Record<string, unknown>[]).map(mapInspectionWorkspaceRow),
    total,
    page,
    pageSize,
    kpis
  };
}

export async function getInspectionWorkspaceDetail(id: number, scope: InspectionWorkspaceScope): Promise<InspectionWorkspaceDetail | null> {
  const result = await getInspectionWorkspace({ id, page: 1, pageSize: 1, sort: "id", direction: "asc" }, scope);
  const inspection = result.items[0];
  if (!inspection) return null;
  const pool = getPool();
  const [actionRows] = await pool.execute(
    `SELECT ca.*, f.title AS findingTitle, u.email AS ownerEmail
       FROM corrective_actions ca
       JOIN findings f ON f.id = ca.finding_id
       LEFT JOIN users u ON u.id = ca.owner_user_id
      WHERE f.inspection_id = ?
      ORDER BY ca.id ASC`,
    [id]
  );
  const [reportRows] = await pool.execute(
    `SELECT id, report_number AS reportNumber, status, created_at AS createdAt, updated_at AS updatedAt
       FROM reports WHERE inspection_id = ? ORDER BY id DESC`,
    [id]
  );
  const [activityRows] = await pool.execute(
    `SELECT ae.id, ae.event_type AS eventType, ae.target_type AS targetType, ae.target_id AS targetId,
            ae.metadata, ae.occurred_at AS createdAt, u.email AS actorEmail
       FROM audit_events ae
       LEFT JOIN users u ON u.id = ae.actor_user_id
      WHERE (ae.target_type = 'inspection' AND ae.target_id = ?)
         OR JSON_UNQUOTE(JSON_EXTRACT(ae.metadata, '$.inspectionId')) = CAST(? AS CHAR)
      ORDER BY ae.occurred_at DESC
      LIMIT 200`,
    [id, id]
  );
  const actions: InspectionWorkspaceAction[] = (actionRows as Record<string, unknown>[]).map((row) => ({
    ...mapAction(row),
    findingTitle: String(row.findingTitle ?? "Finding"),
    ownerEmail: row.ownerEmail === null || row.ownerEmail === undefined ? null : String(row.ownerEmail)
  }));
  const reports: InspectionWorkspaceReport[] = (reportRows as Record<string, unknown>[]).map((row) => ({
    id: Number(row.id),
    reportNumber: String(row.reportNumber ?? ""),
    status: String(row.status ?? "draft"),
    createdAt: String(row.createdAt),
    updatedAt: String(row.updatedAt)
  }));
  const activity: InspectionWorkspaceActivity[] = (activityRows as Record<string, unknown>[]).map((row) => {
    let metadata: Record<string, unknown> | null = null;
    if (row.metadata) {
      try {
        metadata = typeof row.metadata === "string" ? JSON.parse(row.metadata) as Record<string, unknown> : row.metadata as Record<string, unknown>;
      } catch {
        metadata = null;
      }
    }
    return {
      id: Number(row.id),
      eventType: String(row.eventType),
      targetType: String(row.targetType),
      targetId: row.targetId === null || row.targetId === undefined ? null : Number(row.targetId),
      actorEmail: row.actorEmail === null || row.actorEmail === undefined ? null : String(row.actorEmail),
      metadata,
      createdAt: String(row.createdAt)
    };
  });
  return {
    inspection,
    items: await listInspectionItems(id),
    findings: await listFindings(id),
    evidence: await listEvidenceRegister(id),
    actions,
    reports,
    activity
  };
}

export async function updateInspection(id: number, input: z.infer<typeof inspectionUpdateSchema>, actorUserId: number): Promise<InspectionRecord | null> {
  const existing = await getInspectionById(id);
  if (!existing) return null;
  if (existing.status !== "draft" && existing.status !== "amended") throw new Error("INVALID_STATUS");
  const fields: string[] = [];
  const values: DbValue[] = [];
  if (input.summary !== undefined) { fields.push("summary = ?"); values.push(input.summary); }
  if (input.notes !== undefined) { fields.push("notes = ?"); values.push(input.notes); }
  if (input.inspectionDate !== undefined) { fields.push("inspection_date = ?"); values.push(input.inspectionDate); }
  fields.push("updated_by_user_id = ?");
  values.push(actorUserId);
  if (fields.length === 1) return existing;
  const pool = getPool();
  await pool.execute(`UPDATE inspections SET ${fields.join(", ")} WHERE id = ?`, [...values, id]);
  await recordAuditEvent({ actorUserId, eventType: "inspection.updated", targetType: "inspection", targetId: id, metadata: { status: existing.status } });
  return getInspectionById(id);
}

export const submissionErrorMessages: Record<string, string> = {
  SUBMISSION_CHECK_IN_REQUIRED: "Check in to the visit before submitting this inspection.",
  SUBMISSION_CHECKLIST_INCOMPLETE: "Complete every checklist item before submitting this inspection.",
  SUBMISSION_FINDINGS_INCOMPLETE: "Complete every finding title, description and severity before submitting this inspection.",
  SUBMISSION_FINDING_EVIDENCE_REQUIRED: "Attach photographic evidence to every resolved finding before submitting this inspection."
};

async function validateInspectionReadyForSubmission(connection: PoolConnection, inspectionId: number): Promise<void> {
  const [checkInRows] = await connection.execute(
    `SELECT 1
       FROM checkin_events ce
       JOIN inspections i ON i.visit_id = ce.visit_id
      WHERE i.id = ? AND ce.event_type = 'check_in'
      LIMIT 1`,
    [inspectionId]
  );
  if ((checkInRows as unknown[]).length === 0) throw new Error("SUBMISSION_CHECK_IN_REQUIRED");

  const [itemRows] = await connection.execute(
    "SELECT COUNT(*) AS total FROM inspection_items WHERE inspection_id = ? AND result = 'requires_review'",
    [inspectionId]
  );
  if (Number((itemRows as Array<{ total: number }>)[0]?.total ?? 0) > 0) throw new Error("SUBMISSION_CHECKLIST_INCOMPLETE");

  const [findingRows] = await connection.execute(
    `SELECT COUNT(*) AS total
       FROM findings
      WHERE inspection_id = ?
        AND (TRIM(title) = '' OR TRIM(description) = '' OR severity IS NULL OR TRIM(severity) = '')`,
    [inspectionId]
  );
  if (Number((findingRows as Array<{ total: number }>)[0]?.total ?? 0) > 0) throw new Error("SUBMISSION_FINDINGS_INCOMPLETE");

  const [evidenceRows] = await connection.execute(
    `SELECT COUNT(*) AS total
       FROM findings f
      WHERE f.inspection_id = ?
        AND f.status IN ('resolved_pending_verification', 'verified', 'closed')
        AND NOT EXISTS (
          SELECT 1
            FROM inspection_evidence ie
            LEFT JOIN inspection_evidence_findings ief ON ief.inspection_evidence_id = ie.id
           WHERE ie.inspection_id = f.inspection_id
             AND (ief.finding_id = f.id OR ie.finding_id = f.id OR (f.inspection_item_id IS NOT NULL AND ie.inspection_item_id = f.inspection_item_id))
        )`,
    [inspectionId]
  );
  if (Number((evidenceRows as Array<{ total: number }>)[0]?.total ?? 0) > 0) throw new Error("SUBMISSION_FINDING_EVIDENCE_REQUIRED");
}

async function createSubmissionNotifications(connection: PoolConnection, inspectionId: number): Promise<{ adminCount: number; clientCount: number }> {
  const [inspectionRows] = await connection.execute(
    `SELECT c.name AS project_name, s.name AS site_name,
            COALESCE(e.full_name, submitter.email, 'Unknown auditor') AS auditor_name
       FROM inspections i
       JOIN sites s ON s.id = i.site_id
       JOIN clients c ON c.id = s.client_id
       LEFT JOIN employees e ON e.id = i.employee_id
       LEFT JOIN users submitter ON submitter.id = i.submitted_by_user_id
      WHERE i.id = ?
      LIMIT 1`,
    [inspectionId]
  );
  const details = (inspectionRows as Array<{ project_name: string; site_name: string; auditor_name: string }>)[0];
  if (!details) return { adminCount: 0, clientCount: 0 };

  const [submissionCountRows] = await connection.execute(
    `SELECT COUNT(*) AS total
       FROM audit_events
      WHERE target_type = 'inspection' AND target_id = ? AND event_type = 'inspection.submitted'`,
    [inspectionId]
  );
  const submissionNumber = Number((submissionCountRows as Array<{ total: number }>)[0]?.total ?? 0) + 1;

  const [adminRows] = await connection.execute(
    `SELECT DISTINCT u.id
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN roles r ON r.id = ur.role_id
      WHERE r.role_key = 'sam_administrator' AND u.account_status = 'active'`
  );
  const [clientRows] = await connection.execute(
    `SELECT DISTINCT u.id
       FROM users u
       JOIN sites s ON s.client_id = u.client_id
       JOIN inspections i ON i.site_id = s.id
      WHERE i.id = ? AND u.account_status = 'active'`,
    [inspectionId]
  );

  const adminRecipients = Array.from(new Set((adminRows as Array<{ id: number }>).map((row) => Number(row.id))));
  const clientRecipients = Array.from(new Set((clientRows as Array<{ id: number }>).map((row) => Number(row.id))));
  const projectName = details.project_name;
  const siteName = details.site_name;
  const auditorName = details.auditor_name;

  for (const userId of adminRecipients) {
    await createNotificationForConnection(connection, {
      userId,
      title: "Inspection Submitted",
      message: `Inspection #${inspectionId} for ${projectName} at ${siteName} has been submitted by ${auditorName}.`,
      notificationType: "inspection_submitted_admin",
      relatedType: "inspection",
      relatedId: inspectionId,
      dedupeKey: `inspection-submitted:${inspectionId}:${submissionNumber}:admin:${userId}`
    });
  }

  for (const userId of clientRecipients) {
    await createNotificationForConnection(connection, {
      userId,
      title: "New Inspection Report Submitted",
      message: `Inspection #${inspectionId} for ${siteName} has been submitted by ${auditorName}. You can now review the inspection details and report.`,
      notificationType: "inspection_submitted_client",
      relatedType: "inspection",
      relatedId: inspectionId,
      dedupeKey: `inspection-submitted:${inspectionId}:${submissionNumber}:client:${userId}`
    });
  }

  return { adminCount: adminRecipients.length, clientCount: clientRecipients.length };
}

type NotificationExecutor = Pool | PoolConnection;
type NotificationTemplate = Omit<CreateNotificationInput, "userId" | "dedupeKey">;

async function notificationUserIds(executor: NotificationExecutor, permissionKey: string, actorUserId: number, directUserId?: number | null): Promise<number[]> {
  const recipients = new Set<number>();
  const direct = Number(directUserId);
  if (Number.isInteger(direct) && direct > 0 && direct !== actorUserId) recipients.add(direct);
  const [rows] = await executor.execute(
    `SELECT DISTINCT u.id
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN role_permissions rp ON rp.role_id = ur.role_id
       JOIN permissions p ON p.id = rp.permission_id
      WHERE u.account_status = 'active' AND p.permission_key = ?`,
    [permissionKey]
  );
  for (const row of rows as Array<{ id: number }>) {
    const userId = Number(row.id);
    if (Number.isInteger(userId) && userId > 0 && userId !== actorUserId) recipients.add(userId);
  }
  return [...recipients];
}

async function auditEventSequence(executor: NotificationExecutor, targetType: string, targetId: number, eventType: string): Promise<number> {
  const [rows] = await executor.execute(
    "SELECT COUNT(*) AS total FROM audit_events WHERE target_type = ? AND target_id = ? AND event_type = ?",
    [targetType, targetId, eventType]
  );
  return Number((rows as Array<{ total: number }>)[0]?.total ?? 0) + 1;
}

function shortText(value: string, max = 240): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length > max ? `${normalized.slice(0, max - 1)}…` : normalized;
}

function statusText(value: string): string {
  return value.replace(/_/g, " ");
}

async function emitNotifications(executor: NotificationExecutor, recipients: number[], template: NotificationTemplate, dedupePrefix: string): Promise<void> {
  for (const userId of recipients) {
    await createNotificationForExecutor(executor, {
      ...template,
      userId,
      dedupeKey: `${dedupePrefix}:user:${userId}`
    });
  }
}

async function findingNotificationContext(executor: NotificationExecutor, findingId: number) {
  const [rows] = await executor.execute(
    `SELECT f.id, f.inspection_id, f.title, f.status, f.severity, f.assigned_to_user_id, s.name AS site_name
       FROM findings f
       JOIN inspections i ON i.id = f.inspection_id
       JOIN sites s ON s.id = i.site_id
      WHERE f.id = ? LIMIT 1`,
    [findingId]
  );
  return (rows as Array<{ id: number; inspection_id: number; title: string; status: string; severity: string; assigned_to_user_id: number | null; site_name: string }>)[0] ?? null;
}

async function correctiveActionNotificationContext(executor: NotificationExecutor, actionId: number) {
  const [rows] = await executor.execute(
    `SELECT ca.id, ca.action_text, ca.status, ca.owner_user_id, f.id AS finding_id, f.title AS finding_title,
            f.inspection_id, s.name AS site_name
       FROM corrective_actions ca
       JOIN findings f ON f.id = ca.finding_id
       JOIN inspections i ON i.id = f.inspection_id
       JOIN sites s ON s.id = i.site_id
      WHERE ca.id = ? LIMIT 1`,
    [actionId]
  );
  return (rows as Array<{ id: number; action_text: string; status: string; owner_user_id: number | null; finding_id: number; finding_title: string; inspection_id: number; site_name: string }>)[0] ?? null;
}

async function notifyFindingCreated(executor: NotificationExecutor, findingId: number, actorUserId: number): Promise<void> {
  const context = await findingNotificationContext(executor, findingId);
  if (!context) return;
  const recipients = await notificationUserIds(executor, "findings.manage", actorUserId, context.assigned_to_user_id);
  await emitNotifications(executor, recipients, {
    title: "New finding recorded",
    message: `Finding "${shortText(context.title, 120)}" (${context.severity}) was recorded for inspection #${context.inspection_id} at ${context.site_name}.`,
    notificationType: "finding_created",
    relatedType: "inspection",
    relatedId: context.inspection_id
  }, `finding-created:${findingId}`);
}

async function notifyFindingUpdated(executor: NotificationExecutor, findingId: number, actorUserId: number, status: string): Promise<void> {
  const context = await findingNotificationContext(executor, findingId);
  if (!context) return;
  const sequence = await auditEventSequence(executor, "finding", findingId, "finding.updated");
  const recipients = await notificationUserIds(executor, "findings.manage", actorUserId, context.assigned_to_user_id);
  await emitNotifications(executor, recipients, {
    title: "Finding updated",
    message: `Finding "${shortText(context.title, 120)}" on inspection #${context.inspection_id} at ${context.site_name} is now ${statusText(status)}.`,
    notificationType: "finding_updated",
    relatedType: "inspection",
    relatedId: context.inspection_id
  }, `finding-updated:${findingId}:${sequence}`);
}

async function notifyCorrectiveActionCreated(executor: NotificationExecutor, actionId: number, actorUserId: number): Promise<void> {
  const context = await correctiveActionNotificationContext(executor, actionId);
  if (!context) return;
  const recipients = await notificationUserIds(executor, "corrective_actions.manage", actorUserId, context.owner_user_id);
  await emitNotifications(executor, recipients, {
    title: "Corrective action created",
    message: `Corrective action "${shortText(context.action_text, 120)}" for finding "${shortText(context.finding_title, 100)}" was created for inspection #${context.inspection_id} at ${context.site_name}.`,
    notificationType: "corrective_action_created",
    relatedType: "inspection",
    relatedId: context.inspection_id
  }, `corrective-action-created:${actionId}`);
}

async function notifyCorrectiveActionUpdated(executor: NotificationExecutor, actionId: number, actorUserId: number, status: string): Promise<void> {
  const context = await correctiveActionNotificationContext(executor, actionId);
  if (!context) return;
  const sequence = await auditEventSequence(executor, "corrective_action", actionId, "corrective_action.updated");
  const recipients = await notificationUserIds(executor, "corrective_actions.manage", actorUserId, context.owner_user_id);
  await emitNotifications(executor, recipients, {
    title: "Corrective action updated",
    message: `Corrective action "${shortText(context.action_text, 120)}" for inspection #${context.inspection_id} at ${context.site_name} is now ${statusText(status)}.`,
    notificationType: "corrective_action_updated",
    relatedType: "inspection",
    relatedId: context.inspection_id
  }, `corrective-action-updated:${actionId}:${sequence}`);
}

async function notifyCorrectiveActionVerified(executor: NotificationExecutor, actionId: number, actorUserId: number): Promise<void> {
  const context = await correctiveActionNotificationContext(executor, actionId);
  if (!context) return;
  const recipients = await notificationUserIds(executor, "corrective_actions.verify", actorUserId, context.owner_user_id);
  await emitNotifications(executor, recipients, {
    title: "Corrective action verified",
    message: `Corrective action "${shortText(context.action_text, 120)}" for finding "${shortText(context.finding_title, 100)}" on inspection #${context.inspection_id} at ${context.site_name} has been verified.`,
    notificationType: "corrective_action_verified",
    relatedType: "inspection",
    relatedId: context.inspection_id
  }, `corrective-action-verified:${actionId}`);
}

export async function submitInspection(id: number, actorUserId: number): Promise<InspectionRecord | null> {
  const existing = await getInspectionById(id);
  if (!existing) return null;
  if (existing.status !== "draft" && existing.status !== "amended") throw new Error("INVALID_STATUS");

  const pool = getPool();
  const connection = await pool.getConnection();
  let committed = false;
  try {
    await connection.beginTransaction();
    const [statusRows] = await connection.execute(
      "SELECT status, review_status FROM inspections WHERE id = ? FOR UPDATE",
      [id]
    );
    const current = (statusRows as Array<{ status: InspectionRecord["status"]; review_status: InspectionRecord["reviewStatus"] }>)[0];
    if (!current) throw new Error("NOT_FOUND");
    if (current.status !== "draft" && current.status !== "amended") throw new Error("INVALID_STATUS");
    await validateInspectionReadyForSubmission(connection, id);
    const isResubmission = current.status === "amended";
    let resubmissionNo = 0;
    if (isResubmission) {
      const [noRows] = await connection.execute("SELECT amendment_submission_no FROM inspections WHERE id = ?", [id]);
      resubmissionNo = Number((noRows as Array<{ amendment_submission_no: number }>)[0]?.amendment_submission_no ?? 0) + 1;
    }
    if (isResubmission) {
      await connection.execute(
        `UPDATE inspections
            SET status = 'submitted', review_status = 'under_review', review_started_at = NULL,
                reviewed_by_user_id = NULL, reviewed_at = NULL, review_remarks = NULL,
                amendment_submission_no = ?, submitted_at = CURRENT_TIMESTAMP,
                submitted_by_user_id = ?, updated_by_user_id = ?
          WHERE id = ?`,
        [resubmissionNo, actorUserId, actorUserId, id]
      );
      await connection.execute(
        `INSERT INTO inspection_reviews
          (inspection_id, decision, actor_user_id, previous_review_status, new_review_status, remarks, resubmission_no)
         VALUES (?, 'amendment_resubmitted', ?, ?, 'under_review', ?, ?)`,
        [id, actorUserId, current.review_status, "Amendment resubmitted.", resubmissionNo]
      );
    } else {
      await connection.execute(
        `UPDATE inspections
            SET status = 'submitted', review_status = 'under_review', review_started_at = NULL,
                reviewed_by_user_id = NULL, reviewed_at = NULL, review_remarks = NULL,
                submitted_at = CURRENT_TIMESTAMP, submitted_by_user_id = ?, updated_by_user_id = ?
          WHERE id = ?`,
        [actorUserId, actorUserId, id]
      );
    }
    const notificationCounts = await createSubmissionNotifications(connection, id);
    if (isResubmission) {
      const [reviewerRows] = await connection.execute(
        `SELECT DISTINCT u.id
           FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
           JOIN role_permissions rp ON rp.role_id = ur.role_id
           JOIN permissions p ON p.id = rp.permission_id
          WHERE u.account_status = 'active' AND p.permission_key = 'inspections.review'`
      );
      const [siteNameRows] = await connection.execute(
        "SELECT s.name FROM sites s JOIN inspections i ON i.site_id = s.id WHERE i.id = ?",
        [id]
      );
      const siteName = (siteNameRows as Array<{ name: string }>)[0]?.name ?? "site";
      for (const row of reviewerRows as Array<{ id: number }>) {
        await createNotificationForConnection(connection, {
          userId: row.id,
          title: "Inspection amendment resubmitted",
          message: `Inspection #${id} for ${siteName} has been resubmitted after amendment and is ready for review.`,
          notificationType: "inspection_amendment_resubmitted",
          relatedType: "inspection",
          relatedId: id,
          dedupeKey: `inspection-amendment-resubmitted:${id}:${resubmissionNo}:user:${row.id}`
        });
      }
    }
    await connection.execute(
      `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata, ip_address, user_agent)
       VALUES (?, 'inspection.submitted', 'inspection', ?, ?, NULL, NULL)`,
      [actorUserId, id, JSON.stringify({ previousStatus: current.status, resubmissionNo, ...notificationCounts })]
    );
    await connection.commit();
    committed = true;
  } catch (error) {
    if (!committed) await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return getInspectionById(id);
}

export async function amendInspection(id: number, actorUserId: number): Promise<InspectionRecord | null> {
  const existing = await getInspectionById(id);
  if (!existing) return null;
  if (existing.status !== "submitted") throw new Error("INVALID_STATUS");
  const pool = getPool();
  await pool.execute("UPDATE inspections SET status = 'amended', updated_by_user_id = ? WHERE id = ?", [actorUserId, id]);
  await recordAuditEvent({ actorUserId, eventType: "inspection.amended", targetType: "inspection", targetId: id, metadata: {} });
  return getInspectionById(id);
}

// Items
export async function updateInspectionItem(id: number, input: { description?: string; observedCondition?: string | null; result?: InspectionItemRecord["result"]; notes?: string | null }, actorUserId: number): Promise<InspectionItemRecord | null> {
  const [rows] = await getPool().execute("SELECT * FROM inspection_items WHERE id = ? LIMIT 1", [id]);
  const existing = (rows as Record<string, unknown>[])[0];
  if (!existing) return null;
  const fields: string[] = [];
  const values: DbValue[] = [];
  if (input.description !== undefined) { fields.push("description = ?"); values.push(input.description); }
  if (input.observedCondition !== undefined) { fields.push("observed_condition = ?"); values.push(input.observedCondition); }
  if (input.result !== undefined) { fields.push("result = ?"); values.push(input.result); }
  if (input.notes !== undefined) { fields.push("notes = ?"); values.push(input.notes); }
  if (fields.length === 0) return mapItem(existing);
  fields.push("updated_by_user_id = ?");
  values.push(actorUserId);
  // inspection_items has no updated_by column? Check schema.
  // Remove if column missing; instead update only provided fields.
  // We'll attempt; if column missing, fallback below.
  try {
    await getPool().execute(`UPDATE inspection_items SET ${fields.join(", ")} WHERE id = ?`, [...values, id]);
  } catch {
    const f2: string[] = [];
    const v2: DbValue[] = [];
    if (input.description !== undefined) { f2.push("description = ?"); v2.push(input.description); }
    if (input.observedCondition !== undefined) { f2.push("observed_condition = ?"); v2.push(input.observedCondition); }
    if (input.result !== undefined) { f2.push("result = ?"); v2.push(input.result); }
    if (input.notes !== undefined) { f2.push("notes = ?"); v2.push(input.notes); }
    if (f2.length === 0) return mapItem(existing);
    await getPool().execute(`UPDATE inspection_items SET ${f2.join(", ")} WHERE id = ?`, [...v2, id]);
  }
  const [after] = await getPool().execute("SELECT * FROM inspection_items WHERE id = ? LIMIT 1", [id]);
  const row = (after as Record<string, unknown>[])[0];
  return row ? mapItem(row) : null;
}
export async function createInspectionItem(inspectionId: number, input: z.infer<typeof itemSchema>, actorUserId: number): Promise<InspectionItemRecord> {
  const pool = getPool();
  const [result] = await pool.execute(
    `INSERT INTO inspection_items (inspection_id, category, item_reference, description, observed_condition, result, notes, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [inspectionId, input.category, input.itemReference, input.description, input.observedCondition, input.result, input.notes, actorUserId]
  );
  const id = (result as { insertId: number }).insertId;
  const [rows] = await pool.execute("SELECT * FROM inspection_items WHERE id = ? LIMIT 1", [id]);
  const row = (rows as Record<string, unknown>[])[0];
  if (!row) throw new Error("Failed to load item.");
  return mapItem(row);
}

export async function listInspectionItems(inspectionId: number): Promise<InspectionItemRecord[]> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT * FROM inspection_items WHERE inspection_id = ? ORDER BY id ASC", [inspectionId]);
  return (rows as Record<string, unknown>[]).map(mapItem);
}

// Findings
export async function createFinding(input: z.infer<typeof findingSchema> & { inspectionId: number }, actorUserId: number): Promise<FindingRecord> {
  const pool = getPool();
  const [result] = await pool.execute(
    `INSERT INTO findings (inspection_id, inspection_item_id, title, description, comments, severity, category, status, manual_status, assigned_to_user_id, created_by_user_id, updated_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`,
    [input.inspectionId, input.inspectionItemId ?? null, input.title, input.description, input.comments ?? null, input.severity, input.category, input.manualStatus ?? null, input.assignedToUserId ?? null, actorUserId, actorUserId]
  );
  const id = (result as { insertId: number }).insertId;
  await recordAuditEvent({ actorUserId, eventType: "finding.created", targetType: "finding", targetId: id, metadata: { inspectionId: input.inspectionId, severity: input.severity } });
  const finding = await getFindingById(id);
  if (!finding) throw new Error("Failed to load finding.");
  await notifyFindingCreated(pool, id, actorUserId);
  return finding;
}

export async function createFindingForEvidence(
  input: z.infer<typeof findingSchema> & { inspectionId: number; evidenceRegisterId: number },
  actorUserId: number
): Promise<FindingRecord> {
  const pool = getPool();
  const connection = await pool.getConnection();
  let committed = false;
  try {
    await connection.beginTransaction();
    const [evidenceRows] = await connection.execute(
      "SELECT id FROM inspection_evidence WHERE id = ? AND inspection_id = ? LIMIT 1",
      [input.evidenceRegisterId, input.inspectionId]
    );
    if ((evidenceRows as Array<{ id: number }>).length === 0) throw new Error("EVIDENCE_NOT_FOUND");

    const [result] = await connection.execute(
      `INSERT INTO findings (inspection_id, inspection_item_id, title, description, comments, severity, category, status, manual_status, assigned_to_user_id, created_by_user_id, updated_by_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`,
      [input.inspectionId, input.inspectionItemId ?? null, input.title, input.description, input.comments ?? null, input.severity, input.category, input.manualStatus ?? null, input.assignedToUserId ?? null, actorUserId, actorUserId]
    );
    const findingId = (result as { insertId: number }).insertId;

    await connection.execute(
      `INSERT INTO inspection_evidence_findings (inspection_evidence_id, finding_id, created_by_user_id)
       VALUES (?, ?, ?)`,
      [input.evidenceRegisterId, findingId, actorUserId]
    );
    await connection.execute(
      "UPDATE inspection_evidence SET finding_id = COALESCE(finding_id, ?) WHERE id = ?",
      [findingId, input.evidenceRegisterId]
    );
    await notifyFindingCreated(connection, findingId, actorUserId);

    await connection.commit();
    committed = true;

    await recordAuditEvent({
      actorUserId,
      eventType: "finding.created_for_evidence",
      targetType: "finding",
      targetId: findingId,
      metadata: { inspectionId: input.inspectionId, evidenceRegisterId: input.evidenceRegisterId, severity: input.severity }
    });
    const finding = await getFindingById(findingId);
    if (!finding) throw new Error("Failed to load finding.");
    return finding;
  } catch (error) {
    if (!committed) await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function getFindingById(id: number): Promise<FindingRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT * FROM findings WHERE id = ? LIMIT 1", [id]);
  const row = (rows as Record<string, unknown>[])[0];
  return row ? mapFinding(row) : null;
}

export async function listFindings(inspectionId: number): Promise<FindingRecord[]> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT * FROM findings WHERE inspection_id = ? ORDER BY id ASC", [inspectionId]);
  return (rows as Record<string, unknown>[]).map(mapFinding);
}

export async function updateFinding(id: number, input: z.infer<typeof findingUpdateSchema>, actorUserId: number): Promise<FindingRecord | null> {
  const existing = await getFindingById(id);
  if (!existing) return null;
  const fields: string[] = [];
  const values: DbValue[] = [];
  const changes: Array<{ field: string; previousValue: unknown; newValue: unknown }> = [];
  const setField = (field: string, column: string, value: DbValue, previousValue: unknown): void => {
    fields.push(`${column} = ?`);
    values.push(value);
    if (value !== previousValue) changes.push({ field, previousValue, newValue: value });
  };
  if (input.title !== undefined) setField("title", "title", input.title, existing.title);
  if (input.description !== undefined) setField("description", "description", input.description, existing.description);
  if (input.comments !== undefined) setField("comments", "comments", input.comments, existing.comments);
  if (input.severity !== undefined) setField("severity", "severity", input.severity, existing.severity);
  if (input.category !== undefined) setField("category", "category", input.category, existing.category);
  if (input.manualStatus !== undefined) setField("manualStatus", "manual_status", input.manualStatus, existing.manualStatus);
  if (input.assignedToUserId !== undefined) setField("assignedToUserId", "assigned_to_user_id", input.assignedToUserId, existing.assignedToUserId);
  if (input.status !== undefined) setField("status", "status", input.status, existing.status);
  fields.push("updated_by_user_id = ?");
  values.push(actorUserId);
  if (changes.length === 0) return existing;
  const pool = getPool();
  await pool.execute(`UPDATE findings SET ${fields.join(", ")} WHERE id = ?`, [...values, id]);
  const inspection = await getInspectionById(existing.inspectionId);
  await recordAuditEvent({
    actorUserId,
    eventType: "finding.updated",
    targetType: "finding",
    targetId: id,
    metadata: {
      inspectionId: existing.inspectionId,
      status: input.status ?? existing.status,
      manualStatus: input.manualStatus === undefined ? existing.manualStatus : input.manualStatus,
      postSubmission: inspection?.status === "submitted",
      updatedFields: JSON.stringify(changes.map((change) => change.field)),
      changes: JSON.stringify(changes)
    }
  });
  const updated = await getFindingById(id);
  if (updated) await notifyFindingUpdated(pool, id, actorUserId, updated.status);
  return updated;
}

// Corrective actions
export async function createCorrectiveAction(input: z.infer<typeof correctiveActionSchema>, actorUserId: number): Promise<CorrectiveActionRecord> {
  const pool = getPool();
  const [result] = await pool.execute(
    `INSERT INTO corrective_actions (finding_id, action_text, owner_user_id, target_date, status, created_by_user_id, updated_by_user_id)
     VALUES (?, ?, ?, ?, 'open', ?, ?)`,
    [input.findingId, input.actionText, input.ownerUserId ?? null, input.targetDate ?? null, actorUserId, actorUserId]
  );
  const id = (result as { insertId: number }).insertId;
  await recordAuditEvent({ actorUserId, eventType: "corrective_action.created", targetType: "corrective_action", targetId: id, metadata: { findingId: input.findingId } });
  const action = await getCorrectiveActionById(id);
  if (!action) throw new Error("Failed to load corrective action.");
  await notifyCorrectiveActionCreated(pool, id, actorUserId);
  return action;
}

export async function getCorrectiveActionById(id: number): Promise<CorrectiveActionRecord | null> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT * FROM corrective_actions WHERE id = ? LIMIT 1", [id]);
  const row = (rows as Record<string, unknown>[])[0];
  return row ? mapAction(row) : null;
}

export async function listCorrectiveActions(findingId: number): Promise<CorrectiveActionRecord[]> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT * FROM corrective_actions WHERE finding_id = ? ORDER BY id ASC", [findingId]);
  return (rows as Record<string, unknown>[]).map(mapAction);
}

export async function updateCorrectiveAction(id: number, input: z.infer<typeof correctiveActionUpdateSchema>, actorUserId: number): Promise<CorrectiveActionRecord | null> {

  const existing = await getCorrectiveActionById(id);
  if (!existing) return null;
  const fields: string[] = [];
  const values: DbValue[] = [];
  if (input.actionText !== undefined) { fields.push("action_text = ?"); values.push(input.actionText); }
  if (input.ownerUserId !== undefined) { fields.push("owner_user_id = ?"); values.push(input.ownerUserId); }
  if (input.targetDate !== undefined) { fields.push("target_date = ?"); values.push(input.targetDate); }
  if (input.status !== undefined) { fields.push("status = ?"); values.push(input.status); }
  if (input.completionNotes !== undefined) { fields.push("completion_notes = ?"); values.push(input.completionNotes); }
  if (input.reinspectionNotes !== undefined) { fields.push("reinspection_notes = ?"); values.push(input.reinspectionNotes); }
  if (input.status === "completed_pending_verification") {
    fields.push("completed_at = CURRENT_TIMESTAMP");
  }
  fields.push("updated_by_user_id = ?");
  values.push(actorUserId);
  if (fields.length === 1) return existing;
  const pool = getPool();
  await pool.execute(`UPDATE corrective_actions SET ${fields.join(", ")} WHERE id = ?`, [...values, id]);
  await recordAuditEvent({ actorUserId, eventType: "corrective_action.updated", targetType: "corrective_action", targetId: id, metadata: { status: input.status ?? existing.status } });
  const updated = await getCorrectiveActionById(id);
  if (updated) await notifyCorrectiveActionUpdated(pool, id, actorUserId, updated.status);
  return updated;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
export interface AcknowledgementRecord {
  id: number;
  inspectionId: number;
  userId: number;
  reportRevisionId: number | null;
  acknowledgementType: "acknowledged" | "objection";
  comment: string | null;
  createdAt: string;
}

export async function createAcknowledgement(input: { inspectionId: number; userId: number; reportRevisionId?: number | null; acknowledgementType: "acknowledged" | "objection"; comment?: string | null }): Promise<AcknowledgementRecord> {
  const pool = getPool();
  const [result] = await pool.execute(
    "INSERT INTO inspection_acknowledgements (inspection_id, user_id, report_revision_id, acknowledgement_type, comment) VALUES (?, ?, ?, ?, ?)",
    [input.inspectionId, input.userId, input.reportRevisionId ?? null, input.acknowledgementType, input.comment ?? null]
  );
  const id = (result as { insertId: number }).insertId;
  const [rows] = await pool.execute("SELECT * FROM inspection_acknowledgements WHERE id = ? LIMIT 1", [id]);
  const row = (rows as Record<string, unknown>[])[0];
  if (!row) throw new Error("Failed to load acknowledgement.");
  return {
    id: row.id as number,
    inspectionId: row.inspection_id as number,
    userId: row.user_id as number,
    reportRevisionId: row.report_revision_id === null ? null : Number(row.report_revision_id),
    acknowledgementType: row.acknowledgement_type as "acknowledged" | "objection",
    comment: row.comment as string | null,
    createdAt: String(row.created_at)
  };
}

export async function listAcknowledgements(inspectionId: number): Promise<AcknowledgementRecord[]> {
  const pool = getPool();
  const [rows] = await pool.execute("SELECT * FROM inspection_acknowledgements WHERE inspection_id = ? ORDER BY created_at ASC", [inspectionId]);
  return (rows as Record<string, unknown>[]).map((row) => ({
    id: row.id as number,
    inspectionId: row.inspection_id as number,
    userId: row.user_id as number,
    reportRevisionId: row.report_revision_id === null ? null : Number(row.report_revision_id),
    acknowledgementType: row.acknowledgement_type as "acknowledged" | "objection",
    comment: row.comment as string | null,
    createdAt: String(row.created_at)
  }));
}
export async function verifyCorrectiveAction(id: number, actorUserId: number, reinspectionNotes?: string): Promise<CorrectiveActionRecord | null> {
  const existing = await getCorrectiveActionById(id);
  if (!existing) return null;
  if (existing.status !== "completed_pending_verification") throw new Error("INVALID_STATUS");
  const pool = getPool();
  await pool.execute(
    `UPDATE corrective_actions
     SET status = 'verified', verified_by_user_id = ?, verified_at = CURRENT_TIMESTAMP, reinspection_notes = ?, updated_by_user_id = ?
     WHERE id = ?`,
    [actorUserId, reinspectionNotes ?? null, actorUserId, id]
  );
  // Mark finding as verified if all actions verified? Leave finding status update to caller.
  await recordAuditEvent({ actorUserId, eventType: "corrective_action.verified", targetType: "corrective_action", targetId: id, metadata: {} });
  const verified = await getCorrectiveActionById(id);
  if (verified) await notifyCorrectiveActionVerified(pool, id, actorUserId);
  return verified;
}
