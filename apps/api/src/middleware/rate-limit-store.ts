import type { Store, ClientRateLimitInfo } from "express-rate-limit";
import { getPool } from "../db/pool.js";

export class MySqlRateLimitStore implements Store {
  private readonly windowMs: number;

  constructor(windowMs: number) {
    this.windowMs = windowMs;
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const pool = getPool();
    const [rows] = await pool.execute(
      "SELECT hits, reset_at FROM rate_limit_entries WHERE rate_key = ? LIMIT 1",
      [key]
    );
    const row = (rows as Array<{ hits: number; reset_at: Date }>)[0];
    if (!row) return undefined;
    const resetTime = new Date(row.reset_at);
    if (resetTime.getTime() <= Date.now()) {
      await pool.execute("DELETE FROM rate_limit_entries WHERE rate_key = ?", [key]);
      return undefined;
    }
    return { totalHits: row.hits, resetTime };
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const pool = getPool();
    const now = Date.now();
    const resetAt = new Date(now + this.windowMs);
    await pool.execute(
      `INSERT INTO rate_limit_entries (rate_key, hits, reset_at)
       VALUES (?, 1, ?)
       ON DUPLICATE KEY UPDATE
         hits = CASE WHEN reset_at <= ? THEN 1 ELSE hits + 1 END,
         reset_at = CASE WHEN reset_at <= ? THEN ? ELSE reset_at END`,
      [key, resetAt, new Date(now), new Date(now), resetAt]
    );
    const info = await this.get(key);
    if (!info) {
      return { totalHits: 1, resetTime: resetAt };
    }
    return info;
  }

  async decrement(key: string): Promise<void> {
    const pool = getPool();
    await pool.execute(
      "UPDATE rate_limit_entries SET hits = CASE WHEN hits > 0 THEN hits - 1 ELSE 0 END WHERE rate_key = ?",
      [key]
    );
  }

  async resetKey(key: string): Promise<void> {
    const pool = getPool();
    await pool.execute("DELETE FROM rate_limit_entries WHERE rate_key = ?", [key]);
  }

  async resetAll(): Promise<void> {
    const pool = getPool();
    await pool.execute("DELETE FROM rate_limit_entries");
  }

  shutdown(): void {
    // No persistent timer to stop.
  }
}

export function createSharedRateLimitStore(windowMs: number): Store | undefined {
  if (!process.env.DB_NAME) return undefined;
  return new MySqlRateLimitStore(windowMs);
}
