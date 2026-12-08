import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import mysql from "mysql2/promise";
import type { DatabaseConfig } from "./config.js";

export interface MigrationFile {
  name: string;
  fullPath: string;
}

export interface MigrationStatus {
  applied: string[];
  pending: string[];
}

const MIGRATION_TABLE = "schema_migrations";

export async function discoverMigrations(directory: string): Promise<MigrationFile[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, "en"));

  return files.map((name) => ({
    name,
    fullPath: path.join(directory, name)
  }));
}

async function createMigrationConnection(config: DatabaseConfig) {
  return mysql.createConnection({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    multipleStatements: true,
    timezone: "Z"
  });
}

async function ensureMigrationTable(connection: mysql.Connection): Promise<void> {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS ${MIGRATION_TABLE} (
      migration_name VARCHAR(255) NOT NULL PRIMARY KEY,
      checksum CHAR(64) NOT NULL,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

async function getAppliedMigrationNames(connection: mysql.Connection): Promise<Set<string>> {
  const [rows] = await connection.query(`SELECT migration_name FROM ${MIGRATION_TABLE}`);
  return new Set((rows as Array<{ migration_name: string }>).map((row) => row.migration_name));
}

function checksum(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export async function getMigrationStatus(config: DatabaseConfig, directory: string): Promise<MigrationStatus> {
  const migrations = await discoverMigrations(directory);
  const connection = await createMigrationConnection(config);

  try {
    await ensureMigrationTable(connection);
    const applied = await getAppliedMigrationNames(connection);
    const appliedNames = migrations.map((m) => m.name).filter((name) => applied.has(name));
    const pendingNames = migrations.map((m) => m.name).filter((name) => !applied.has(name));
    return { applied: appliedNames, pending: pendingNames };
  } finally {
    await connection.end();
  }
}

export async function applyMigrations(
  config: DatabaseConfig,
  directory: string,
  options: { confirm: boolean; dryRun?: boolean }
): Promise<{ applied: string[]; skipped: string[] }> {
  if (!options.confirm && !options.dryRun) {
    throw new Error("Migration execution requires explicit confirmation. Re-run with --confirm or SAM_DB_CONFIRMED=true.");
  }

  const migrations = await discoverMigrations(directory);
  const connection = await createMigrationConnection(config);

  const appliedNow: string[] = [];
  const skipped: string[] = [];

  try {
    await ensureMigrationTable(connection);
    const applied = await getAppliedMigrationNames(connection);

    for (const migration of migrations) {
      if (applied.has(migration.name)) {
        skipped.push(migration.name);
        continue;
      }

      const sql = await readFile(migration.fullPath, "utf8");
      const fileChecksum = checksum(sql);

      if (options.dryRun) {
        appliedNow.push(migration.name);
        continue;
      }

      try {
        await connection.beginTransaction();
        await connection.query(sql);
        await connection.query(
          `INSERT INTO ${MIGRATION_TABLE} (migration_name, checksum) VALUES (?, ?)`,
          [migration.name, fileChecksum]
        );
        await connection.commit();
        appliedNow.push(migration.name);
      } catch (error) {
        await connection.rollback();
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`Migration failed: ${migration.name}. ${message}`);
      }
    }

    return { applied: appliedNow, skipped };
  } finally {
    await connection.end();
  }
}
