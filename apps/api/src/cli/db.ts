import { resolve } from "node:path";
import { discoverMigrations, getMigrationStatus, applyMigrations } from "../db/migrations.js";
import { loadDatabaseConfig } from "../db/config.js";

const args = process.argv.slice(2);
const command = args[0] ?? "status";
const confirm = args.includes("--confirm") || process.env.SAM_DB_CONFIRMED === "true";
const dryRun = args.includes("--dry-run");

const migrationsDir = resolve(process.cwd(), "../../database/migrations");

async function main() {
  const config = loadDatabaseConfig();

  if (command === "status") {
    const status = await getMigrationStatus(config, migrationsDir);
    console.log("Applied migrations:");
    status.applied.forEach((name) => console.log(`  - ${name}`));
    console.log("Pending migrations:");
    status.pending.forEach((name) => console.log(`  - ${name}`));
    return;
  }

  if (command === "migrate") {
    const result = await applyMigrations(config, migrationsDir, { confirm, dryRun });
    console.log("Applied:");
    result.applied.forEach((name) => console.log(`  - ${name}`));
    console.log("Skipped (already applied):");
    result.skipped.forEach((name) => console.log(`  - ${name}`));
    return;
  }

  if (command === "seed") {
    // Seeds are applied through reviewed SQL migrations; this command reports status only.
    const migrations = await discoverMigrations(migrationsDir);
    console.log(`Migration files discovered: ${migrations.length}`);
    const status = await getMigrationStatus(config, migrationsDir);
    console.log(`Applied: ${status.applied.length}, Pending: ${status.pending.length}`);
    return;
  }

  throw new Error(`Unknown command: ${command}. Use status, migrate, or seed.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
