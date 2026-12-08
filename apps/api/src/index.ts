import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { closePool, getPool } from "./db/pool.js";
import { ensurePermanentAdmin } from "./auth/admin-bootstrap.js";

const app = createApp();

const server = app.listen(env.PORT, env.HOST, () => {
  console.log(`SAM API listening on http://${env.HOST}:${env.PORT}`);
  void checkDatabase();
});

async function checkDatabase(): Promise<void> {
  try {
    const pool = getPool();
    await pool.query("SELECT 1");
    console.log("Database connection OK.");
    await ensurePermanentAdmin().catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Admin bootstrap failed: ${message}`);
    });
  } catch (error) {
    const code = (error as { code?: string }).code ?? "UNKNOWN";
    console.error(`Database connection unavailable (${code}). API will remain available for health checks.`);
  }
}

server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${env.PORT} is already in use. Set PORT to a different value or stop the conflicting process.`);
    return;
  }
  console.error(`Failed to start API: ${error.message}`);
});

function logBackgroundError(label: string, error: unknown): void {
  const code = (error as { code?: string } | null)?.code;
  const message = error instanceof Error ? error.message : String(error);
  console.error(`${label}${code ? ` [${code}]` : ""}: ${message}`);
}

process.on("unhandledRejection", (reason) => logBackgroundError("Unhandled promise rejection", reason));
process.on("uncaughtException", (error) => logBackgroundError("Uncaught exception", error));

async function shutdown(signal: string): Promise<void> {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    await closePool().catch(() => undefined);
    process.exit(0);
  });
}

process.on("SIGINT", () => { void shutdown("SIGINT"); });
process.on("SIGTERM", () => { void shutdown("SIGTERM"); });
