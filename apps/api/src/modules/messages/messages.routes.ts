import { Router, type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { requireAnyPermission, requireAuth, requirePermission } from "../../middleware/auth.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";
import { env } from "../../config/env.js";
import {
  MessageError,
  listConversations,
  getConversation,
  createConversation,
  addMessage,
  updateStatus,
  markConversationRead,
  getUnreadCount,
  getConversationSummary,
  getAttachmentAccess,
  type ConversationFilters,
  type ConversationStatus
} from "./messages.service.js";

const router = Router();

type AsyncHandler = (req: Request, res: Response) => Promise<void>;

const uploadDir = path.resolve(process.cwd(), env.UPLOAD_DIR, "messages");
fs.mkdirSync(uploadDir, { recursive: true });

const allowedAttachmentTypes = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/gif",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/zip"
]);
const allowedAttachmentExtensions = new Set([".pdf", ".jpg", ".jpeg", ".png", ".gif", ".txt", ".csv", ".doc", ".docx", ".xls", ".xlsx", ".zip"]);
const attachmentContentTypes: Record<string, string> = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".zip": "application/zip"
};
const inlineAttachmentExtensions = new Set([".pdf", ".jpg", ".jpeg", ".png", ".gif", ".txt"]);
const managementMessagePermissions = ["clients.read", "reports.read"];
const clientMessagePermission = "client_portal.read";
const messageViewPermissions = [...managementMessagePermissions, clientMessagePermission];

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    cb(null, `${randomUUID()}${extension}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: env.MAX_UPLOAD_SIZE_MB * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (!allowedAttachmentTypes.has(file.mimetype) || !allowedAttachmentExtensions.has(extension)) {
      cb(new MessageError("Unsupported attachment type."));
      return;
    }
    cb(null, true);
  }
});

function wrap(handler: AsyncHandler) {
  return (req: Request, res: Response): void => {
    void handler(req, res).catch((error: unknown) => sendError(res, error));
  };
}

function sendError(res: Response, error: unknown): void {
  if (error instanceof MessageError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  if (error instanceof multer.MulterError) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: error.message } });
    return;
  }
  res.status(500).json({ error: { code: "SERVER_ERROR", message: "An unexpected error occurred." } });
}

function uploadAttachment(req: Request, res: Response, next: NextFunction): void {
  upload.single("attachment")(req, res, (error: unknown) => {
    if (error) sendError(res, error);
    else next();
  });
}

function isManagement(req: Request): boolean {
  return Boolean(req.auth?.permissions.includes("clients.read") || req.auth?.permissions.includes("reports.read"));
}

function parseId(value: string | undefined, label: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new MessageError(`Invalid ${label}.`);
  return id;
}

function optionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function statusFromQuery(value: unknown): ConversationStatus | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const status = String(value);
  if (status !== "open" && status !== "in_progress" && status !== "resolved") throw new MessageError("Invalid status.");
  return status;
}

function filtersFromQuery(req: Request): ConversationFilters {
  const sortByRaw = optionalString(req.query.sortBy);
  const sortDirRaw = optionalString(req.query.sortDir);
  return {
    search: optionalString(req.query.search),
    status: statusFromQuery(req.query.status),
    dateFrom: optionalString(req.query.dateFrom),
    dateTo: optionalString(req.query.dateTo),
    sortBy: sortByRaw === "createdAt" ? "createdAt" : "updatedAt",
    sortDir: sortDirRaw === "asc" ? "asc" : "desc",
    page: optionalNumber(req.query.page),
    pageSize: optionalNumber(req.query.pageSize)
  };
}

function attachmentInfo(file: Express.Multer.File | undefined): { attachmentName: string | null; attachmentPath: string | null } {
  return {
    attachmentName: file?.originalname ?? null,
    attachmentPath: file ? `/uploads/messages/${path.basename(file.path)}` : null
  };
}

async function deleteUploadedFile(file: Express.Multer.File | undefined): Promise<void> {
  if (!file) return;
  await fs.promises.unlink(file.path).catch(() => undefined);
}

function startsWith(buffer: Buffer, bytes: number[]): boolean {
  return bytes.every((byte, index) => buffer[index] === byte);
}

async function validateUploadedAttachment(file: Express.Multer.File | undefined): Promise<void> {
  if (!file) return;
  const extension = path.extname(file.originalname).toLowerCase();
  if (!allowedAttachmentExtensions.has(extension)) throw new MessageError("Unsupported attachment type.");
  const buffer = await fs.promises.readFile(file.path);
  const valid = (() => {
    if (extension === ".pdf") return startsWith(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d]);
    if (extension === ".jpg" || extension === ".jpeg") return startsWith(buffer, [0xff, 0xd8, 0xff]);
    if (extension === ".png") return startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (extension === ".gif") return buffer.subarray(0, 6).toString("ascii") === "GIF87a" || buffer.subarray(0, 6).toString("ascii") === "GIF89a";
    if (extension === ".zip" || extension === ".docx" || extension === ".xlsx") {
      return startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]) || startsWith(buffer, [0x50, 0x4b, 0x05, 0x06]);
    }
    if (extension === ".doc" || extension === ".xls") return startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    if (extension === ".txt" || extension === ".csv") {
      if (buffer.includes(0)) return false;
      const text = buffer.toString("utf8");
      return Buffer.from(text, "utf8").equals(buffer);
    }
    return false;
  })();
  if (!valid) throw new MessageError("Attachment contents do not match the file type.");
}

function attachmentDisposition(name: string): string {
  const extension = path.extname(name).toLowerCase();
  const disposition = inlineAttachmentExtensions.has(extension) ? "inline" : "attachment";
  if (/^[A-Za-z0-9._-]+$/.test(name) && name.length <= 120) return `${disposition}; filename="${name}"`;
  const fallback = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_").slice(0, 120) || "attachment";
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

const viewMessages = requireAnyPermission(messageViewPermissions);
const manageMessages = requireAnyPermission(managementMessagePermissions);

router.get("/unread-count", requireAuth, viewMessages, wrap(async (req, res) => {
  const count = await getUnreadCount(req.auth!.userId, isManagement(req));
  res.status(200).json({ count });
}));

router.get("/summary", requireAuth, viewMessages, wrap(async (req, res) => {
  res.status(200).json(await getConversationSummary(req.auth!.userId, isManagement(req)));
}));

router.get("/conversations", requireAuth, viewMessages, wrap(async (req, res) => {
  const result = await listConversations(req.auth!.userId, isManagement(req), filtersFromQuery(req));
  res.status(200).json(result);
}));

router.get("/conversations/:id", requireAuth, viewMessages, wrap(async (req, res) => {
  const id = parseId(req.params.id, "conversation id");
  const result = await getConversation(req.auth!.userId, isManagement(req), id, {
    beforeId: optionalNumber(req.query.beforeId),
    messageLimit: optionalNumber(req.query.messageLimit)
  });
  res.status(200).json(result);
}));

router.post("/conversations/:id/read", requireAuth, viewMessages, doubleCsrfProtection, wrap(async (req, res) => {
  const id = parseId(req.params.id, "conversation id");
  await markConversationRead(req.auth!.userId, isManagement(req), id);
  res.status(200).json({ ok: true });
}));

router.post("/conversations", requireAuth, requirePermission(clientMessagePermission), doubleCsrfProtection, uploadAttachment, wrap(async (req, res) => {
  try {
    if (isManagement(req)) throw new MessageError("Clients only.", 403, "FORBIDDEN");
    await validateUploadedAttachment(req.file);
    const subject = String(req.body?.subject ?? "").trim();
    const body = String(req.body?.body ?? "").trim();
    const siteIdValue = req.body?.siteId;
    const siteId = siteIdValue === undefined || siteIdValue === null || siteIdValue === "" ? null : parseId(String(siteIdValue), "site id");
    if (!subject || subject.length > 255) throw new MessageError("Subject is required and must be 255 characters or fewer.");
    if (!body || body.length > 10000) throw new MessageError("Message is required and must be 10,000 characters or fewer.");
    const id = await createConversation(req.auth!.userId, { siteId, subject, body, ...attachmentInfo(req.file) });
    res.status(201).json({ id });
  } catch (error) {
    await deleteUploadedFile(req.file);
    throw error;
  }
}));

router.post("/conversations/:id/messages", requireAuth, viewMessages, doubleCsrfProtection, uploadAttachment, wrap(async (req, res) => {
  try {
    await validateUploadedAttachment(req.file);
    const id = parseId(req.params.id, "conversation id");
    const body = String(req.body?.body ?? "").trim();
    if (!body && !req.file) throw new MessageError("Message is required.");
    if (body.length > 10000) throw new MessageError("Message must be 10,000 characters or fewer.");
    const message = await addMessage(req.auth!.userId, isManagement(req), id, { body, ...attachmentInfo(req.file) });
    res.status(201).json({ ok: true, message });
  } catch (error) {
    await deleteUploadedFile(req.file);
    throw error;
  }
}));

router.patch("/conversations/:id/status", requireAuth, manageMessages, doubleCsrfProtection, wrap(async (req, res) => {
  if (!isManagement(req)) throw new MessageError("Management only.", 403, "FORBIDDEN");
  const id = parseId(req.params.id, "conversation id");
  const statusValue = String(req.body?.status ?? "");
  if (statusValue !== "open" && statusValue !== "in_progress" && statusValue !== "resolved") throw new MessageError("Invalid status.");
  const conversation = await updateStatus(req.auth!.userId, id, statusValue, {
    actorUserId: req.auth!.userId,
    ipAddress: typeof req.ip === "string" ? req.ip : undefined,
    userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined
  });
  res.status(200).json({ ok: true, conversation });
}));

router.get("/attachments/:messageId", requireAuth, viewMessages, wrap(async (req, res) => {
  const messageId = parseId(req.params.messageId, "attachment id");
  const attachment = await getAttachmentAccess(req.auth!.userId, isManagement(req), messageId);
  if (!/^[A-Za-z0-9._-]+$/.test(attachment.filename) || attachment.filename.includes("..")) {
    throw new MessageError("Attachment not found.", 404, "NOT_FOUND");
  }
  const filePath = path.resolve(uploadDir, attachment.filename);
  if (!filePath.startsWith(`${uploadDir}${path.sep}`)) throw new MessageError("Attachment not found.", 404, "NOT_FOUND");
  let buffer: Buffer;
  try {
    buffer = await fs.promises.readFile(filePath);
  } catch {
    throw new MessageError("Attachment not found.", 404, "NOT_FOUND");
  }
  const extension = path.extname(filePath).toLowerCase();
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", attachmentContentTypes[extension] ?? "application/octet-stream");
  res.setHeader("Content-Disposition", attachmentDisposition(attachment.attachmentName));
  res.status(200).send(buffer);
}));

export default router;
