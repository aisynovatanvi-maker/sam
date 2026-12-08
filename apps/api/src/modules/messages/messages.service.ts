import { getPool } from "../../db/pool.js";
import { getClientIdForUser } from "../portal/portal.service.js";
import { recordAuditEventForExecutor } from "../../audit/audit.js";

export type ConversationStatus = "open" | "in_progress" | "resolved";

export class MessageError extends Error {
  constructor(message: string, readonly status = 400, readonly code = "VALIDATION_ERROR") {
    super(message);
    this.name = "MessageError";
  }
}

interface ConversationRow {
  id: number;
  client_id: number;
  site_id: number | null;
  subject: string;
  status: ConversationStatus;
  client_unread_count: number;
  management_unread_count: number;
  created_by_user_id: number;
  created_at: unknown;
  updated_at: unknown;
  client_name?: string;
  client_email?: string | null;
  client_phone?: string | null;
  client_contact_person?: string | null;
  site_name?: string | null;
  latest_message?: string | null;
  latest_sender?: string | null;
  latest_sender_email?: string | null;
}

interface MessageRow {
  id: number;
  conversation_id: number;
  client_id: number;
  sender_user_id: number;
  sender_email: string;
  sender_client_id: number | null;
  sender_client_name?: string | null;
  sender_role_keys?: string | null;
  sender_permission_keys?: string | null;
  body: string;
  attachment_name: string | null;
  attachment_path: string | null;
  created_at: unknown;
}

export interface ConversationRecord {
  id: number;
  clientId: number;
  siteId: number | null;
  subject: string;
  status: ConversationStatus;
  clientUnreadCount: number;
  managementUnreadCount: number;
  createdByUserId: number;
  createdAt: string;
  updatedAt: string;
  clientName?: string;
  clientEmail?: string | null;
  clientPhone?: string | null;
  clientContactPerson?: string | null;
  siteName?: string | null;
  latestMessage?: string | null;
  latestSender?: string | null;
  latestSenderEmail?: string | null;
}

export interface MessageRecord {
  id: number;
  conversationId: number;
  senderUserId: number;
  senderEmail?: string;
  senderName?: string;
  senderRole?: string;
  body: string;
  attachmentName: string | null;
  hasAttachment: boolean;
  createdAt: string;
}

export interface ConversationFilters {
  search?: string;
  status?: ConversationStatus;
  dateFrom?: string;
  dateTo?: string;
  sortBy?: "updatedAt" | "createdAt";
  sortDir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

export interface ConversationListResult {
  items: ConversationRecord[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ConversationSummary {
  total: number;
  open: number;
  inProgress: number;
  resolved: number;
  unread: number;
}

export interface ConversationDetail {
  conversation: ConversationRecord;
  messages: MessageRecord[];
  hasMore: boolean;
  oldestMessageId: number | null;
}

export interface ConversationDetailOptions {
  beforeId?: number | null;
  messageLimit?: number;
}

export interface StatusChangeContext {
  actorUserId: number;
  ipAddress?: string;
  userAgent?: string;
}

export interface AttachmentAccess {
  messageId: number;
  conversationId: number;
  filename: string;
  attachmentName: string;
  attachmentPath: string;
}

const conversationSelect = `SELECT c.*, cl.name AS client_name, cl.email AS client_email, cl.phone AS client_phone,
  cl.contact_person AS client_contact_person, s.name AS site_name,
  latest.latest_message AS latest_message,
  latest.latest_sender_email AS latest_sender,
  latest.latest_sender_email AS latest_sender_email
  FROM conversations c
  JOIN clients cl ON cl.id = c.client_id
  LEFT JOIN sites s ON s.id = c.site_id
  LEFT JOIN (
    SELECT lm.conversation_id, lm.body AS latest_message, lu.email AS latest_sender_email
    FROM messages lm JOIN users lu ON lu.id = lm.sender_user_id
    WHERE lm.id = (SELECT MAX(lm2.id) FROM messages lm2 WHERE lm2.conversation_id = lm.conversation_id)
  ) latest ON latest.conversation_id = c.id`;

const messageSelect = `SELECT m.*, c.client_id AS client_id, u.email AS sender_email, u.client_id AS sender_client_id,
  scl.contact_person AS sender_client_name,
  (SELECT GROUP_CONCAT(DISTINCT r.role_key ORDER BY r.role_key SEPARATOR ',')
     FROM user_roles ur JOIN roles r ON r.id = ur.role_id
    WHERE ur.user_id = m.sender_user_id AND r.is_active = 1) AS sender_role_keys,
  (SELECT GROUP_CONCAT(DISTINCT p.permission_key ORDER BY p.permission_key SEPARATOR ',')
     FROM user_roles ur
     JOIN role_permissions rp ON rp.role_id = ur.role_id
     JOIN permissions p ON p.id = rp.permission_id
    WHERE ur.user_id = m.sender_user_id) AS sender_permission_keys
  FROM messages m
  JOIN conversations c ON c.id = m.conversation_id
  JOIN users u ON u.id = m.sender_user_id
  LEFT JOIN clients scl ON scl.id = u.client_id`;

function rowToConversation(row: ConversationRow): ConversationRecord {
  return {
    id: row.id,
    clientId: row.client_id,
    siteId: row.site_id,
    subject: row.subject,
    status: row.status,
    clientUnreadCount: Number(row.client_unread_count ?? 0),
    managementUnreadCount: Number(row.management_unread_count ?? 0),
    createdByUserId: row.created_by_user_id,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    clientName: row.client_name,
    clientEmail: row.client_email,
    clientPhone: row.client_phone ?? null,
    clientContactPerson: row.client_contact_person ?? null,
    siteName: row.site_name,
    latestMessage: row.latest_message,
    latestSender: row.latest_sender,
    latestSenderEmail: row.latest_sender_email ?? row.latest_sender ?? null
  };
}

function keys(value: string | null | undefined): string[] {
  return String(value ?? "").split(",").map((key) => key.trim()).filter(Boolean);
}

function rowToMessage(row: MessageRow, conversationClientId: number): MessageRecord {
  const roles = keys(row.sender_role_keys);
  const permissions = keys(row.sender_permission_keys);
  const managementSender = permissions.some((permission) => permission === "clients.read" || permission === "reports.read")
    || roles.some((role) => role === "sam_administrator" || role === "audit_manager");
  const clientSender = !managementSender && row.sender_client_id !== null && Number(row.sender_client_id) === Number(conversationClientId);
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderUserId: row.sender_user_id,
    senderEmail: row.sender_email,
    senderName: clientSender ? row.sender_client_name || row.sender_email : row.sender_email,
    senderRole: clientSender ? "client" : "management",
    body: row.body,
    attachmentName: row.attachment_name,
    hasAttachment: Boolean(row.attachment_path),
    createdAt: String(row.created_at)
  };
}

function assertValidTransition(from: ConversationStatus, to: ConversationStatus): void {
  const allowed: Record<ConversationStatus, ConversationStatus[]> = {
    open: ["in_progress", "resolved"],
    in_progress: ["open", "resolved"],
    resolved: ["open"]
  };
  if (!allowed[from].includes(to)) {
    throw new MessageError(`Cannot change status from ${from} to ${to}.`, 409, "CONFLICT");
  }
}

function optionalDate(value: string | undefined, label: string): string | undefined {
  if (!value) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
    throw new MessageError(`Invalid ${label}.`);
  }
  return value;
}

function normalizedSearch(value: string | undefined): string | undefined {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed ? trimmed.slice(0, 200) : undefined;
}

function boundedPage(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

async function getAccessibleClientId(userId: number, isManagement: boolean): Promise<number | null> {
  if (isManagement) return null;
  const clientId = await getClientIdForUser(userId);
  if (!clientId) throw new MessageError("Client account not found.", 403, "FORBIDDEN");
  return clientId;
}

async function getConversationRow(userId: number, isManagement: boolean, id: number): Promise<ConversationRow> {
  const pool = getPool();
  const [rows] = await pool.execute(`${conversationSelect} WHERE c.id = ? LIMIT 1`, [id]);
  const row = (rows as ConversationRow[])[0];
  if (!row) throw new MessageError("Conversation not found.", 404, "NOT_FOUND");
  if (!isManagement) {
    const clientId = await getAccessibleClientId(userId, isManagement);
    if (clientId !== row.client_id) throw new MessageError("Conversation not found.", 404, "NOT_FOUND");
  }
  return row;
}

function buildConversationWhere(clientId: number | null, filters: ConversationFilters): { sql: string; params: Array<string | number> } {
  const params: Array<string | number> = [];
  let sql = " WHERE 1=1";
  if (clientId !== null) {
    sql += " AND c.client_id = ?";
    params.push(clientId);
  }
  if (filters.status) {
    sql += " AND c.status = ?";
    params.push(filters.status);
  }
  const dateFrom = optionalDate(filters.dateFrom, "date from");
  const dateTo = optionalDate(filters.dateTo, "date to");
  if (dateFrom) {
    sql += " AND c.updated_at >= ?";
    params.push(`${dateFrom} 00:00:00`);
  }
  if (dateTo) {
    const upper = new Date(`${dateTo}T00:00:00Z`);
    upper.setUTCDate(upper.getUTCDate() + 1);
    sql += " AND c.updated_at < ?";
    params.push(upper.toISOString().slice(0, 19).replace("T", " "));
  }
  const search = normalizedSearch(filters.search);
  if (search) {
    const like = `%${search}%`;
    sql += ` AND (c.subject LIKE ? OR cl.name LIKE ? OR cl.email LIKE ? OR s.name LIKE ? OR EXISTS
      (SELECT 1 FROM messages sm WHERE sm.conversation_id = c.id AND sm.body LIKE ?))`;
    params.push(like, like, like, like, like);
  }
  return { sql, params };
}

async function getManagementUserIds(connection: Parameters<typeof recordAuditEventForExecutor>[0], excludeUserId: number): Promise<number[]> {
  const [rows] = await connection.execute(
    `SELECT DISTINCT u.id FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN role_permissions rp ON rp.role_id = ur.role_id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE p.permission_key IN ('clients.read', 'reports.read') AND u.id <> ?`,
    [excludeUserId]
  );
  return (rows as Array<{ id: number }>).map((row) => Number(row.id));
}

async function notifyUsers(connection: Parameters<typeof recordAuditEventForExecutor>[0], userIds: number[], input: { title: string; message: string; conversationId: number; dedupePrefix: string }): Promise<void> {
  if (userIds.length === 0) return;
  const values = userIds.map(() => "(?, ?, ?, ?, ?, ?, ?)").join(", ");
  const params = userIds.flatMap((userId) => [
    userId,
    input.title,
    input.message.slice(0, 240),
    "message",
    "conversation",
    input.conversationId,
    `${input.dedupePrefix}:${userId}`
  ]);
  await connection.execute(
    `INSERT IGNORE INTO notifications (user_id, title, message, notification_type, related_type, related_id, dedupe_key) VALUES ${values}`,
    params
  );
}

function messagePreview(body: string): string {
  const trimmed = body.trim();
  return trimmed.length > 140 ? `${trimmed.slice(0, 137)}...` : trimmed || "Attachment sent";
}

export async function listConversations(userId: number, isManagement: boolean, filters: ConversationFilters = {}): Promise<ConversationListResult> {
  const pool = getPool();
  const clientId = await getAccessibleClientId(userId, isManagement);
  const where = buildConversationWhere(clientId, filters);
  const sortColumn = filters.sortBy === "createdAt" ? "c.created_at" : "c.updated_at";
  const sortDir = filters.sortDir === "asc" ? "ASC" : "DESC";
  const page = boundedPage(filters.page, 1, 1, 100000);
  const pageSize = boundedPage(filters.pageSize, 20, 1, 100);

  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total FROM conversations c
     JOIN clients cl ON cl.id = c.client_id
     LEFT JOIN sites s ON s.id = c.site_id${where.sql}`,
    where.params
  );
  const total = Number((countRows as Array<{ total: number }>)[0]?.total ?? 0);

  const [rows] = await pool.execute(
    `${conversationSelect}${where.sql} ORDER BY ${sortColumn} ${sortDir}, c.id DESC LIMIT ? OFFSET ?`,
    [...where.params, pageSize, (page - 1) * pageSize]
  );
  return { items: (rows as ConversationRow[]).map(rowToConversation), total, page, pageSize };
}

export async function getConversation(userId: number, isManagement: boolean, id: number, options: ConversationDetailOptions = {}): Promise<ConversationDetail> {
  const pool = getPool();
  const row = await getConversationRow(userId, isManagement, id);
  const beforeId = options.beforeId && Number.isInteger(options.beforeId) && options.beforeId > 0 ? options.beforeId : null;
  const limit = boundedPage(options.messageLimit, 100, 1, 200);

  const [countRows] = await pool.execute(
    "SELECT COUNT(*) AS total FROM messages WHERE conversation_id = ? AND (? IS NULL OR id < ?)",
    [id, beforeId, beforeId]
  );
  const total = Number((countRows as Array<{ total: number }>)[0]?.total ?? 0);

  const [msgRows] = await pool.execute(
    `${messageSelect}
     WHERE m.conversation_id = ? AND (? IS NULL OR m.id < ?)
     ORDER BY m.id DESC LIMIT ?`,
    [id, beforeId, beforeId, limit]
  );
  const messages = (msgRows as MessageRow[]).map((row) => rowToMessage(row, Number(row.client_id))).reverse();

  return {
    conversation: rowToConversation(row),
    messages,
    hasMore: total > messages.length,
    oldestMessageId: messages[0]?.id ?? null
  };
}

export async function createConversation(userId: number, input: { siteId?: number | null; subject: string; body: string; attachmentName?: string | null; attachmentPath?: string | null }): Promise<number> {
  const pool = getPool();
  const clientId = await getAccessibleClientId(userId, false);
  if (!clientId) throw new MessageError("Client account not found.", 403, "FORBIDDEN");
  const subject = input.subject.trim();
  const body = input.body.trim();
  if (!subject || subject.length > 255) throw new MessageError("Subject is required and must be 255 characters or fewer.");
  if (!body || body.length > 10000) throw new MessageError("Message is required and must be 10,000 characters or fewer.");

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    if (input.siteId) {
      const [siteRows] = await connection.execute("SELECT id FROM sites WHERE id = ? AND client_id = ? LIMIT 1", [input.siteId, clientId]);
      if ((siteRows as Array<{ id: number }>).length === 0) throw new MessageError("Invalid site.", 400, "INVALID_SITE");
    }
    const [result] = await connection.execute(
      `INSERT INTO conversations (client_id, site_id, subject, status, management_unread_count, created_by_user_id)
       VALUES (?, ?, ?, 'open', 1, ?)`,
      [clientId, input.siteId ?? null, subject, userId]
    );
    const conversationId = (result as { insertId: number }).insertId;
    await connection.execute(
      `INSERT INTO messages (conversation_id, sender_user_id, body, attachment_name, attachment_path)
       VALUES (?, ?, ?, ?, ?)`,
      [conversationId, userId, body, input.attachmentName ?? null, input.attachmentPath ?? null]
    );
    const managementIds = await getManagementUserIds(connection, userId);
    await notifyUsers(connection, managementIds, {
      title: "New client message",
      message: `${subject}: ${messagePreview(body)}`,
      conversationId,
      dedupePrefix: `message:conversation-created:${conversationId}`
    });
    await recordAuditEventForExecutor(connection, { actorUserId: userId, eventType: "message.conversation_created", targetType: "conversation", targetId: conversationId, metadata: { clientId, siteId: input.siteId ?? null } });
    await connection.commit();
    return conversationId;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function addMessage(userId: number, isManagement: boolean, conversationId: number, input: { body: string; attachmentName?: string | null; attachmentPath?: string | null }): Promise<MessageRecord> {
  const pool = getPool();
  const body = input.body.trim();
  if (!body && !input.attachmentPath) throw new MessageError("Message is required.");
  if (body.length > 10000) throw new MessageError("Message must be 10,000 characters or fewer.");

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      "SELECT id, client_id, subject FROM conversations WHERE id = ? LIMIT 1 FOR UPDATE",
      [conversationId]
    );
    const conversation = (rows as Array<{ id: number; client_id: number; subject: string }>)[0];
    if (!conversation) throw new MessageError("Conversation not found.", 404, "NOT_FOUND");
    if (!isManagement) {
      const clientId = await getAccessibleClientId(userId, isManagement);
      if (clientId !== conversation.client_id) throw new MessageError("Conversation not found.", 404, "NOT_FOUND");
    }

    const [messageResult] = await connection.execute(
      `INSERT INTO messages (conversation_id, sender_user_id, body, attachment_name, attachment_path)
       VALUES (?, ?, ?, ?, ?)`,
      [conversationId, userId, body || "(attachment)", input.attachmentName ?? null, input.attachmentPath ?? null]
    );
    const messageId = (messageResult as { insertId: number }).insertId;
    const [savedRows] = await connection.execute(`${messageSelect} WHERE m.id = ? LIMIT 1`, [messageId]);
    const savedRow = (savedRows as MessageRow[])[0];
    if (!savedRow) throw new MessageError("Saved message not found.", 500, "SERVER_ERROR");
    const savedMessage = rowToMessage(savedRow, Number(conversation.client_id));

    if (isManagement) {
      await connection.execute(
        "UPDATE conversations SET client_unread_count = client_unread_count + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [conversationId]
      );
      const [clientUsers] = await connection.execute("SELECT id FROM users WHERE client_id = ? AND id <> ?", [conversation.client_id, userId]);
      await notifyUsers(connection, (clientUsers as Array<{ id: number }>).map((row) => Number(row.id)), {
        title: "New reply",
        message: `${conversation.subject}: ${messagePreview(body || "(attachment)")}`,
        conversationId,
        dedupePrefix: `message:sent:${messageId}`
      });
    } else {
      await connection.execute(
        "UPDATE conversations SET management_unread_count = management_unread_count + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [conversationId]
      );
      const managementIds = await getManagementUserIds(connection, userId);
      await notifyUsers(connection, managementIds, {
        title: "New client reply",
        message: `${conversation.subject}: ${messagePreview(body || "(attachment)")}`,
        conversationId,
        dedupePrefix: `message:sent:${messageId}`
      });
    }
    await recordAuditEventForExecutor(connection, { actorUserId: userId, eventType: "message.sent", targetType: "conversation", targetId: conversationId, metadata: { messageId } });
    await connection.commit();
    return savedMessage;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function updateStatus(userId: number, conversationId: number, status: ConversationStatus, context: StatusChangeContext): Promise<ConversationRecord> {
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      "SELECT * FROM conversations WHERE id = ? LIMIT 1 FOR UPDATE",
      [conversationId]
    );
    const conversation = (rows as ConversationRow[])[0];
    if (!conversation) throw new MessageError("Conversation not found.", 404, "NOT_FOUND");
    assertValidTransition(conversation.status, status);
    await connection.execute("UPDATE conversations SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [status, conversationId]);

    const [clientUsers] = await connection.execute("SELECT id FROM users WHERE client_id = ? AND id <> ?", [conversation.client_id, userId]);
    await notifyUsers(connection, (clientUsers as Array<{ id: number }>).map((row) => Number(row.id)), {
      title: "Conversation status updated",
      message: `${conversation.subject} is now ${status.replace("_", " ")}.`,
      conversationId,
      dedupePrefix: `message:status:${conversationId}:${status}:${Date.now()}`
    });
    await recordAuditEventForExecutor(connection, {
      actorUserId: userId,
      eventType: "message.status_changed",
      targetType: "conversation",
      targetId: conversationId,
      metadata: { from: conversation.status, to: status },
      ipAddress: context.ipAddress,
      userAgent: context.userAgent
    });
    await connection.commit();
    const [updatedRows] = await connection.execute(`${conversationSelect} WHERE c.id = ? LIMIT 1`, [conversationId]);
    const updated = (updatedRows as ConversationRow[])[0] ?? { ...conversation, status };
    return rowToConversation(updated);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function markConversationRead(userId: number, isManagement: boolean, conversationId: number): Promise<void> {
  await getConversationRow(userId, isManagement, conversationId);
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute("SELECT id FROM conversations WHERE id = ? LIMIT 1 FOR UPDATE", [conversationId]);
    if ((rows as Array<{ id: number }>).length === 0) throw new MessageError("Conversation not found.", 404, "NOT_FOUND");
    const column = isManagement ? "management_unread_count" : "client_unread_count";
    await connection.execute(`UPDATE conversations SET ${column} = 0 WHERE id = ?`, [conversationId]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function getUnreadCount(userId: number, isManagement: boolean): Promise<number> {
  const pool = getPool();
  if (isManagement) {
    const [rows] = await pool.execute("SELECT COALESCE(SUM(management_unread_count),0) AS c FROM conversations");
    return Number((rows as Array<{ c: number }>)[0]?.c ?? 0);
  }
  const clientId = await getAccessibleClientId(userId, isManagement);
  if (!clientId) return 0;
  const [rows] = await pool.execute("SELECT COALESCE(SUM(client_unread_count),0) AS c FROM conversations WHERE client_id = ?", [clientId]);
  return Number((rows as Array<{ c: number }>)[0]?.c ?? 0);
}

export async function getConversationSummary(userId: number, isManagement: boolean): Promise<ConversationSummary> {
  const pool = getPool();
  const clientId = await getAccessibleClientId(userId, isManagement);
  const where = clientId !== null ? " WHERE client_id = ?" : "";
  const params = clientId !== null ? [clientId] : [];
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS total,
       COALESCE(SUM(status = 'open'),0) AS open,
       COALESCE(SUM(status = 'in_progress'),0) AS in_progress,
       COALESCE(SUM(status = 'resolved'),0) AS resolved,
       COALESCE(SUM(${isManagement ? "management_unread_count" : "client_unread_count"}),0) AS unread
     FROM conversations${where}`,
    params
  );
  const row = (rows as Array<{ total: number; open: number; in_progress: number; resolved: number; unread: number }>)[0];
  return {
    total: Number(row?.total ?? 0),
    open: Number(row?.open ?? 0),
    inProgress: Number(row?.in_progress ?? 0),
    resolved: Number(row?.resolved ?? 0),
    unread: Number(row?.unread ?? 0)
  };
}

export async function getAttachmentAccess(userId: number, isManagement: boolean, messageId: number): Promise<AttachmentAccess> {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT m.id AS message_id, m.conversation_id, m.attachment_name, m.attachment_path, c.client_id
     FROM messages m JOIN conversations c ON c.id = m.conversation_id
     WHERE m.id = ? AND m.attachment_path IS NOT NULL LIMIT 1`,
    [messageId]
  );
  const row = (rows as Array<{ message_id: number; conversation_id: number; attachment_name: string; attachment_path: string; client_id: number }>)[0];
  if (!row) throw new MessageError("Attachment not found.", 404, "NOT_FOUND");
  if (!isManagement) {
    const clientId = await getAccessibleClientId(userId, isManagement);
    if (clientId !== row.client_id) throw new MessageError("Attachment not found.", 404, "NOT_FOUND");
  }
  return {
    messageId: Number(row.message_id),
    conversationId: Number(row.conversation_id),
    filename: row.attachment_path.replace(/^.*[\\/]/, ""),
    attachmentName: row.attachment_name,
    attachmentPath: row.attachment_path
  };
}
