import mysql, { type Pool, type PoolOptions } from "mysql2/promise";
import { loadDatabaseConfig, type DatabaseConfig } from "./config.js";

let pool: Pool | null = null;

export function createPool(config: DatabaseConfig = loadDatabaseConfig()): Pool {
  const options: PoolOptions = {
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    connectionLimit: config.connectionLimit,
    waitForConnections: true,
    queueLimit: 0,
    timezone: "Z"
  };

  const pool = mysql.createPool(options);

  // mysql2 does not synchronously initialize the session time zone. Patch
  // connection acquisition so every pooled connection is pinned to UTC before
  // it is handed out, preventing TIMESTAMP values from being interpreted in
  // the server's local time zone.
  const corePool = (pool as unknown as { pool?: { getConnection: (cb: (err: Error | null, connection: unknown) => void) => void } }).pool;
  if (corePool) {
    const originalGetConnection = corePool.getConnection.bind(corePool);
    corePool.getConnection = (cb: (err: Error | null, connection: unknown) => void) => {
      originalGetConnection((err: Error | null, connection: unknown) => {
        if (err || !connection) {
          cb(err, connection);
          return;
        }
        const conn = connection as { query: (sql: string, cb: (err: Error | null) => void) => void; _samTzSet?: boolean };
        if (conn._samTzSet) {
          cb(null, connection);
          return;
        }
        conn.query("SET time_zone = '+00:00'", (queryError: Error | null) => {
          if (!queryError) conn._samTzSet = true;
          cb(queryError, connection);
        });
      });
    };
  }

  pool.on("connection", (connection) => {
    (connection as unknown as { promise: () => { query: (sql: string) => Promise<unknown> } }).promise().query("SET time_zone = '+00:00'").catch((error: Error) => {
      console.error("Failed to set MySQL session time_zone:", error.message);
    });
  });
  return pool;
}

export function getPool(): Pool {
  if (!pool) {
    pool = createPool();
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
