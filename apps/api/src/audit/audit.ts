import type { Pool, PoolConnection } from "mysql2/promise";
import { getPool } from "../db/pool.js";

export type AuditMetadata = Record<string, string | number | boolean | null>;

export interface AuditEventInput {
  actorUserId: number | null;
  eventType: string;
  targetType?: string;
  targetId?: number;
  metadata?: AuditMetadata;
  ipAddress?: string;
  userAgent?: string;
}

function auditValues(input: AuditEventInput): Array<string | number | null> {
  return [
    input.actorUserId,
    input.eventType,
    input.targetType ?? null,
    input.targetId ?? null,
    input.metadata ? JSON.stringify(input.metadata) : null,
    input.ipAddress ?? null,
    input.userAgent ?? null
  ];
}

const auditInsert = `INSERT INTO audit_events (actor_user_id, event_type, target_type, target_id, metadata, ip_address, user_agent)
  VALUES (?, ?, ?, ?, ?, ?, ?)`;

export async function recordAuditEvent(input: AuditEventInput): Promise<void> {
  const pool = getPool();
  await pool.execute(auditInsert, auditValues(input));
}

export async function recordAuditEventForExecutor(executor: Pool | PoolConnection, input: AuditEventInput): Promise<void> {
  await executor.execute(auditInsert, auditValues(input));
}
