import type { Pool, PoolConnection } from "mysql2/promise";
import { getPool } from "../../db/pool.js";

export interface NotificationRecord {
  id: number;
  userId: number;
  title: string;
  message: string;
  notificationType: string;
  relatedType: string | null;
  relatedId: number | null;
  isRead: boolean;
  createdAt: string;
  readAt: string | null;
}

export interface CreateNotificationInput {
  userId: number;
  title: string;
  message: string;
  notificationType?: string;
  relatedType?: string;
  relatedId?: number;
  dedupeKey?: string;
}

async function insertNotification(executor: Pool | PoolConnection, input: CreateNotificationInput): Promise<void> {
  await executor.execute(
    `INSERT IGNORE INTO notifications
      (user_id, title, message, notification_type, related_type, related_id, dedupe_key)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      input.userId,
      input.title,
      input.message,
      input.notificationType ?? "info",
      input.relatedType ?? null,
      input.relatedId ?? null,
      input.dedupeKey ?? null
    ]
  );
}

export async function createNotification(input: CreateNotificationInput): Promise<void> {
  await insertNotification(getPool(), input);
}

export async function createNotificationForConnection(connection: PoolConnection, input: CreateNotificationInput): Promise<void> {
  await insertNotification(connection, input);
}

export async function createNotificationForExecutor(executor: Pool | PoolConnection, input: CreateNotificationInput): Promise<void> {
  await insertNotification(executor, input);
}

export interface NotificationListResult {
  items: NotificationRecord[];
  total: number;
  unreadCount: number;
}

function mapNotification(row: Record<string, unknown>): NotificationRecord {
  return {
    id: row.id as number,
    userId: row.user_id as number,
    title: row.title as string,
    message: row.message as string,
    notificationType: row.notification_type as string,
    relatedType: row.related_type as string | null,
    relatedId: row.related_id === null ? null : Number(row.related_id),
    isRead: Boolean(row.is_read),
    createdAt: String(row.created_at),
    readAt: row.read_at ? String(row.read_at) : null
  };
}

export async function countUnreadNotifications(userId: number): Promise<number> {
  const pool = getPool();
  const [rows] = await pool.execute(
    "SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND is_read = 0",
    [userId]
  );
  return Number((rows as Array<{ total: number }>)[0]?.total ?? 0);
}

export async function listNotifications(userId: number, unreadOnly = false): Promise<NotificationListResult> {
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT * FROM notifications WHERE user_id = ?${unreadOnly ? " AND is_read = 0" : ""} ORDER BY created_at DESC`,
    [userId]
  );
  const [summaryRows] = await pool.execute(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) AS unread_count
     FROM notifications WHERE user_id = ?`,
    [userId]
  );
  const summary = (summaryRows as Array<{ total: number; unread_count: number | null }>)[0];
  return {
    items: (rows as Record<string, unknown>[]).map(mapNotification),
    total: Number(summary?.total ?? 0),
    unreadCount: Number(summary?.unread_count ?? 0)
  };
}

export async function markNotificationRead(id: number, userId: number): Promise<boolean> {
  const pool = getPool();
  const [rows] = await pool.execute(
    "SELECT is_read FROM notifications WHERE id = ? AND user_id = ? LIMIT 1",
    [id, userId]
  );
  const notification = (rows as Array<{ is_read: number }>)[0];
  if (!notification) return false;
  if (!notification.is_read) {
    await pool.execute(
      "UPDATE notifications SET is_read = 1, read_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?",
      [id, userId]
    );
  }
  return true;
}

export async function markAllNotificationsRead(userId: number): Promise<void> {
  const pool = getPool();
  await pool.execute("UPDATE notifications SET is_read = 1, read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND is_read = 0", [userId]);
}