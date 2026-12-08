import { Router } from "express";
import multer from "multer";
import { requireAuth, requirePermission } from "../middleware/auth.js";
import { getEmployeeByUserId } from "../modules/employees/employees.service.js";
import { getVisitById } from "../modules/scheduling/visits.service.js";
import { checkInVisit, checkOutVisit, confirmCheckIn, confirmCheckOut, getCheckinStatus, getEvidenceById, getEvidenceStorageKey, readEvidenceFile, uploadCheckinPhoto } from "../checkin/checkin.service.js";
import { doubleCsrfProtection } from "../middleware/csrf.js";
import { getPool } from "../db/pool.js";
import { createHash } from "node:crypto";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

function parseNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

router.get("/visits/:id/checkin", requireAuth, async (req, res) => {
  const visitId = Number(req.params.id);
  if (!Number.isInteger(visitId) || visitId <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid visit id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }

  const visit = await getVisitById(visitId);
  if (!visit) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Visit not found." } }); return; }

  const employee = await getEmployeeByUserId(req.auth.userId);
  const canReadAll = req.auth.permissions.includes("site_visits.read");
  const canReadSelf = req.auth.permissions.includes("site_visits.read_self");
  const isOwner = Boolean(employee && employee.id === visit.employeeId);

  if (!canReadAll && !(canReadSelf && isOwner)) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this visit." } });
    return;
  }

  const status = await getCheckinStatus(visitId);
  res.status(200).json(status);
});

router.post("/visits/:id/checkin/photo", requireAuth, requirePermission("visits.checkin"), doubleCsrfProtection, upload.single("photo"), async (req, res) => {
  const visitId = Number(req.params.id);
  const eventType = req.body.eventType === "check_in"
    ? "check_in"
    : req.body.eventType === "check_out"
      ? "check_out"
      : null;
  if (!Number.isInteger(visitId) || visitId <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid visit id." } }); return; }
  if (!eventType) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid event type." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  if (!req.file) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Photo evidence is required." } }); return; }
  try {
    const evidence = await uploadCheckinPhoto({ visitId, userId: req.auth.userId, eventType, fileBuffer: req.file.buffer, originalFilename: req.file.originalname, mimetype: req.file.mimetype });
    res.status(201).json({ evidence });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed.";
    const map: Record<string, { status: number; code: string; message: string }> = {
      EMPLOYEE_NOT_FOUND: { status: 400, code: "VALIDATION_ERROR", message: "Employee profile not found." },
      VISIT_NOT_FOUND: { status: 404, code: "NOT_FOUND", message: "Visit not found." },
      FORBIDDEN: { status: 403, code: "FORBIDDEN", message: "You are not assigned to this visit." },
      INVALID_VISIT_STATUS: { status: 409, code: "CONFLICT", message: "Visit is not eligible for this action." },
      VISIT_CANCELLED: { status: 409, code: "CONFLICT", message: "This visit has been cancelled." },
      VISIT_COMPLETED: { status: 409, code: "CONFLICT", message: "This visit is already completed." },
      VISIT_NO_SHOW: { status: 409, code: "CONFLICT", message: "This visit was marked as no-show." },
      VISIT_NOT_SCHEDULED_TODAY: { status: 409, code: "VISIT_NOT_TODAY", message: "Check-in is only available on the scheduled visit date." },
      INVALID_FILE_SIZE: { status: 400, code: "VALIDATION_ERROR", message: "Photo must be between 1 byte and 5 MB." },
      INVALID_FILE_TYPE: { status: 400, code: "VALIDATION_ERROR", message: "Photo must be JPEG, PNG or WebP." }
    };
    const mapped = map[message];
    if (mapped) { res.status(mapped.status).json({ error: { code: mapped.code, message: mapped.message } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.post("/visits/:id/check-in/confirm", requireAuth, requirePermission("visits.checkin"), doubleCsrfProtection, async (req, res) => {
  const visitId = Number(req.params.id);
  const evidenceId = Number(req.body.evidenceId);
  if (!Number.isInteger(visitId) || visitId <= 0 || !Number.isInteger(evidenceId) || evidenceId <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid request." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  try {
    const result = await confirmCheckIn({
      visitId, userId: req.auth.userId, evidenceId,
      latitude: parseNumber(req.body.latitude), longitude: parseNumber(req.body.longitude), accuracy: parseNumber(req.body.accuracy),
      clientTimestamp: typeof req.body.clientTimestamp === "string" ? req.body.clientTimestamp : undefined,
      idempotencyKey: (req.get("Idempotency-Key") ?? (typeof req.body.idempotencyKey === "string" ? req.body.idempotencyKey : undefined))
    });
    res.status(201).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Check-in failed.";
    const map: Record<string, { status: number; code: string; message: string }> = {
      EMPLOYEE_NOT_FOUND: { status: 400, code: "VALIDATION_ERROR", message: "Employee profile not found." },
      VISIT_NOT_FOUND: { status: 404, code: "NOT_FOUND", message: "Visit not found." },
      FORBIDDEN: { status: 403, code: "FORBIDDEN", message: "You are not assigned to this visit." },
      INVALID_VISIT_STATUS: { status: 409, code: "CONFLICT", message: "Visit is not eligible for check-in." },
      VISIT_CANCELLED: { status: 409, code: "CONFLICT", message: "This visit has been cancelled." },
      VISIT_COMPLETED: { status: 409, code: "CONFLICT", message: "This visit is already completed." },
      VISIT_NO_SHOW: { status: 409, code: "CONFLICT", message: "This visit was marked as no-show." },
      VISIT_NOT_SCHEDULED_TODAY: { status: 409, code: "VISIT_NOT_TODAY", message: "Check-in is only available on the scheduled visit date." },
      INVALID_EVIDENCE: { status: 400, code: "VALIDATION_ERROR", message: "A valid uploaded arrival photograph is required." },
      INVALID_GPS: { status: 400, code: "VALIDATION_ERROR", message: "Invalid GPS coordinates." }
    };
    const mapped = map[message];
    if (mapped) { res.status(mapped.status).json({ error: { code: mapped.code, message: mapped.message } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.post("/visits/:id/check-out/confirm", requireAuth, requirePermission("visits.checkin"), doubleCsrfProtection, async (req, res) => {
  const visitId = Number(req.params.id);
  const evidenceId = Number(req.body.evidenceId);
  if (!Number.isInteger(visitId) || visitId <= 0 || !Number.isInteger(evidenceId) || evidenceId <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "A departure photograph is required." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  try {
    const result = await confirmCheckOut({
      visitId, userId: req.auth.userId, evidenceId,
      latitude: parseNumber(req.body.latitude), longitude: parseNumber(req.body.longitude), accuracy: parseNumber(req.body.accuracy),
      clientTimestamp: typeof req.body.clientTimestamp === "string" ? req.body.clientTimestamp : undefined,
      idempotencyKey: (req.get("Idempotency-Key") ?? (typeof req.body.idempotencyKey === "string" ? req.body.idempotencyKey : undefined))
    });
    res.status(201).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Check-out failed.";
    const map: Record<string, { status: number; code: string; message: string }> = {
      EMPLOYEE_NOT_FOUND: { status: 400, code: "VALIDATION_ERROR", message: "Employee profile not found." },
      VISIT_NOT_FOUND: { status: 404, code: "NOT_FOUND", message: "Visit not found." },
      FORBIDDEN: { status: 403, code: "FORBIDDEN", message: "You are not assigned to this visit." },
      INVALID_VISIT_STATUS: { status: 409, code: "CONFLICT", message: "Visit must be in progress before check-out." },
      VISIT_CANCELLED: { status: 409, code: "CONFLICT", message: "This visit has been cancelled." },
      VISIT_COMPLETED: { status: 409, code: "CONFLICT", message: "This visit is already completed." },
      VISIT_NO_SHOW: { status: 409, code: "CONFLICT", message: "This visit was marked as no-show." },
      CHECKIN_REQUIRED: { status: 409, code: "CONFLICT", message: "Check-in is required before check-out." },
      INVALID_EVIDENCE: { status: 400, code: "VALIDATION_ERROR", message: "A valid uploaded departure photograph is required." },
      CHECKOUT_ALREADY_RECORDED: { status: 409, code: "CONFLICT", message: "Check-out already recorded for this visit." },
      INVALID_GPS: { status: 400, code: "VALIDATION_ERROR", message: "Invalid GPS coordinates." }
    };
    const mapped = map[message];
    if (mapped) { res.status(mapped.status).json({ error: { code: mapped.code, message: mapped.message } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.post("/visits/:id/check-in", requireAuth, requirePermission("visits.checkin"), doubleCsrfProtection, upload.single("photo"), async (req, res) => {
  const visitId = Number(req.params.id);
  if (!Number.isInteger(visitId) || visitId <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid visit id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }

  const visit = await getVisitById(visitId);
  if (!visit) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Visit not found." } }); return; }

  const employee = await getEmployeeByUserId(req.auth.userId);
  if (!employee || employee.id !== visit.employeeId) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You are not assigned to this visit." } });
    return;
  }

  if (!req.file) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Photo evidence is required." } });
    return;
  }

  try {
    const result = await checkInVisit({
      visitId,
      userId: req.auth.userId,
      latitude: parseNumber(req.body.latitude),
      longitude: parseNumber(req.body.longitude),
      accuracy: parseNumber(req.body.accuracy),
      clientTimestamp: typeof req.body.clientTimestamp === "string" ? req.body.clientTimestamp : undefined,
      idempotencyKey: (req.get("Idempotency-Key") ?? (typeof req.body.idempotencyKey === "string" ? req.body.idempotencyKey : undefined)),
      fileBuffer: req.file.buffer,
      originalFilename: req.file.originalname,
      mimetype: req.file.mimetype
    });
    res.status(201).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Check-in failed.";
    const map: Record<string, { status: number; code: string; message: string }> = {
      EMPLOYEE_NOT_FOUND: { status: 400, code: "VALIDATION_ERROR", message: "Employee profile not found." },
      VISIT_NOT_FOUND: { status: 404, code: "NOT_FOUND", message: "Visit not found." },
      FORBIDDEN: { status: 403, code: "FORBIDDEN", message: "You are not assigned to this visit." },
      INVALID_VISIT_STATUS: { status: 409, code: "CONFLICT", message: "Visit is not eligible for check-in." },
      VISIT_CANCELLED: { status: 409, code: "CONFLICT", message: "This visit has been cancelled." },
      VISIT_COMPLETED: { status: 409, code: "CONFLICT", message: "This visit is already completed." },
      VISIT_NO_SHOW: { status: 409, code: "CONFLICT", message: "This visit was marked as no-show." },
      VISIT_NOT_SCHEDULED_TODAY: { status: 409, code: "VISIT_NOT_TODAY", message: "Check-in is only available on the scheduled visit date." },
      INVALID_GPS: { status: 400, code: "VALIDATION_ERROR", message: "Invalid GPS coordinates." },
      INVALID_FILE_SIZE: { status: 400, code: "VALIDATION_ERROR", message: "Photo must be between 1 byte and 5 MB." },
      INVALID_FILE_TYPE: { status: 400, code: "VALIDATION_ERROR", message: "Photo must be JPEG, PNG or WebP." },
      DUPLICATE: { status: 200, code: "OK", message: "Check-in already recorded." }
    };
    const mapped = map[message];
    if (mapped) { res.status(mapped.status).json({ error: { code: mapped.code, message: mapped.message } }); return; }
    if (message.includes("Duplicate entry")) {
      res.status(200).json({ message: "Check-in already recorded." });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.post("/visits/:id/check-out", requireAuth, requirePermission("visits.checkin"), doubleCsrfProtection, async (req, res) => {
  const visitId = Number(req.params.id);
  if (!Number.isInteger(visitId) || visitId <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid visit id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }

  const visit = await getVisitById(visitId);
  if (!visit) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Visit not found." } }); return; }

  const employee = await getEmployeeByUserId(req.auth.userId);
  if (!employee || employee.id !== visit.employeeId) {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You are not assigned to this visit." } });
    return;
  }

  const evidenceId = Number(req.body.evidenceId);
  if (!Number.isInteger(evidenceId) || evidenceId <= 0) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "A departure photograph is required." } });
    return;
  }

  try {
    const result = await checkOutVisit({
      visitId,
      userId: req.auth.userId,
      evidenceId,
      latitude: parseNumber(req.body.latitude),
      longitude: parseNumber(req.body.longitude),
      accuracy: parseNumber(req.body.accuracy),
      clientTimestamp: typeof req.body.clientTimestamp === "string" ? req.body.clientTimestamp : undefined,
      idempotencyKey: (req.get("Idempotency-Key") ?? (typeof req.body.idempotencyKey === "string" ? req.body.idempotencyKey : undefined))
    });
    res.status(201).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Check-out failed.";
    const map: Record<string, { status: number; code: string; message: string }> = {
      EMPLOYEE_NOT_FOUND: { status: 400, code: "VALIDATION_ERROR", message: "Employee profile not found." },
      VISIT_NOT_FOUND: { status: 404, code: "NOT_FOUND", message: "Visit not found." },
      FORBIDDEN: { status: 403, code: "FORBIDDEN", message: "You are not assigned to this visit." },
      INVALID_VISIT_STATUS: { status: 409, code: "CONFLICT", message: "Visit must be in progress before check-out." },
      VISIT_CANCELLED: { status: 409, code: "CONFLICT", message: "This visit has been cancelled." },
      VISIT_COMPLETED: { status: 409, code: "CONFLICT", message: "This visit is already completed." },
      VISIT_NO_SHOW: { status: 409, code: "CONFLICT", message: "This visit was marked as no-show." },
      CHECKIN_REQUIRED: { status: 409, code: "CONFLICT", message: "Check-in is required before check-out." },
      INVALID_EVIDENCE: { status: 400, code: "VALIDATION_ERROR", message: "A valid uploaded departure photograph is required." },
      CHECKOUT_ALREADY_RECORDED: { status: 409, code: "CONFLICT", message: "Check-out already recorded for this visit." },
      INVALID_GPS: { status: 400, code: "VALIDATION_ERROR", message: "Invalid GPS coordinates." }
    };
    const mapped = map[message];
    if (mapped) { res.status(mapped.status).json({ error: { code: mapped.code, message: mapped.message } }); return; }
    if (message.includes("Duplicate entry")) {
      res.status(409).json({ error: { code: "CONFLICT", message: "Check-out already recorded for this visit." } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});


async function clientCanViewInspectionEvidence(userId: number, evidenceFileId: number): Promise<boolean> {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT 1
       FROM inspection_evidence ie
       JOIN inspections i ON i.id = ie.inspection_id
       JOIN sites s ON s.id = i.site_id
       JOIN users u ON u.client_id = s.client_id
      WHERE ie.evidence_file_id = ?
        AND u.id = ?
        AND u.account_status = 'active'
        AND i.status IN ('submitted', 'amended')
      LIMIT 1`,
    [evidenceFileId, userId]
  );
  return (rows as unknown[]).length > 0;
}

router.get("/evidence/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid evidence id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }

  const evidence = await getEvidenceById(id);
  if (!evidence) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Evidence not found." } }); return; }

  // Ownership differs for visit check-in evidence (linked to a checkin event)
  // and inspection evidence (linked to inspection_evidence with no checkin event).
  const canReadAllEvidence = req.auth.permissions.includes("evidence.read") || req.auth.permissions.includes("inspections.read");
  const canReadOwnEvidence = req.auth.permissions.includes("evidence.read_own") || req.auth.permissions.includes("inspections.read_self");
  const canViewAsClient = req.auth.roles.includes("client")
    && req.auth.permissions.includes("client_portal.read")
    && await clientCanViewInspectionEvidence(req.auth.userId, id);


  if (evidence.checkinEventId !== null) {
    const pool = getPool();
    const [rows] = await pool.execute("SELECT employee_id FROM checkin_events WHERE id = ? LIMIT 1", [evidence.checkinEventId]);
    const ownerId = (rows as Array<{ employee_id: number }>)[0]?.employee_id;
    const employee = await getEmployeeByUserId(req.auth.userId);
    const isOwner = Boolean(employee && employee.id === ownerId);
    if (!canReadAllEvidence && !(canReadOwnEvidence && isOwner) && !canViewAsClient) {
      res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this evidence." } });
      return;
    }
  } else {
    const pool = getPool();
    const [rows] = await pool.execute(
      `SELECT i.employee_id FROM inspection_evidence ie JOIN inspections i ON i.id = ie.inspection_id WHERE ie.evidence_file_id = ? LIMIT 1`,
      [id]
    );
    const ownerId = (rows as Array<{ employee_id: number }>)[0]?.employee_id;
    if (ownerId === undefined) {
      const meta = evidence.metadata ?? {};
      const pendingVisitId = Number(meta.pendingVisitId);
      if (Number.isInteger(pendingVisitId) && pendingVisitId > 0) {
        const visit = await getVisitById(pendingVisitId);
        const employee = await getEmployeeByUserId(req.auth.userId);
        const isOwner = Boolean(visit && employee && employee.id === visit.employeeId);
        if (!canReadAllEvidence && !(canReadOwnEvidence && isOwner)) {
          res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this evidence." } });
          return;
        }
      } else {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "Evidence not found." } });
        return;
      }
    } else {
      const employee = await getEmployeeByUserId(req.auth.userId);
      const isOwner = Boolean(employee && employee.id === ownerId);
      if (!canReadAllEvidence && !(canReadOwnEvidence && isOwner) && !canViewAsClient) {
        res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this evidence." } });
        return;
      }
    }
  }

  const storageKey = await getEvidenceStorageKey(id);
  if (!storageKey) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Evidence file not found." } }); return; }

  try {
    const buffer = await readEvidenceFile(storageKey);
    const actualHash = createHash("sha256").update(buffer).digest("hex");
    if (actualHash !== evidence.sha256Hash) {
      res.status(500).json({ error: { code: "SERVER_ERROR", message: "Evidence integrity check failed." } });
      return;
    }
    res.setHeader("Content-Type", evidence.contentType);
    res.setHeader("Content-Length", String(buffer.length));
    res.send(buffer);
  } catch {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Evidence file not found." } });
  }
});

export default router;
