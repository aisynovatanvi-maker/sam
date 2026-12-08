import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(moduleDir, "../../../../.env");
dotenv.config({ path: rootEnvPath });
dotenv.config(); // Fall back to a local .env in the current working directory.

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_NAME: z.string().min(1).default("Site Audit Management"),
  APP_URL: z.string().url().default("http://localhost:5173"),
  API_URL: z.string().url().default("http://localhost:4000"),
  CORS_ORIGINS: z.string().optional(),
  HOST: z.string().min(1).default("127.0.0.1"),
  DB_HOST: z.string().optional(),
  DB_PORT: z.coerce.number().int().positive().optional(),
  DB_NAME: z.string().optional(),
  DB_USER: z.string().optional(),
  DB_PASSWORD: z.string().optional(),
  DB_POOL_SIZE: z.coerce.number().int().positive().optional(),
  JWT_SECRET: z.string().optional(),
  CSRF_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().default("15m"),
  REFRESH_TOKEN_EXPIRES_IN: z.string().default("7d"),
  UPLOAD_DIR: z.string().default("./uploads"),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().int().positive().default(10),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  LOGIN_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
  SAM_ADMIN_EMAIL: z.string().optional(),
  SAM_ADMIN_PASSWORD: z.string().optional(),
  SAM_ADMIN_RESET_PASSWORD: z.string().optional()
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

export function loadEnv(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    // Avoid printing secret values; only field names and messages.
  // Phase 2 must make DB and auth settings required and validate them before service startup.
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  cached = parsed.data;

  if (cached.NODE_ENV === "production") {
    if (!cached.JWT_SECRET || cached.JWT_SECRET.length < 32) {
      throw new Error("Invalid environment configuration: JWT_SECRET must be set to a strong value in production.");
    }
    const csrfSecret = cached.CSRF_SECRET ?? cached.JWT_SECRET;
    if (!csrfSecret || csrfSecret.length < 32 || csrfSecret === "sam-dev-csrf-secret-change-in-production") {
      throw new Error("Invalid environment configuration: CSRF_SECRET or JWT_SECRET must be set to a strong value in production.");
    }
    if (cached.APP_URL.startsWith("http://localhost") || cached.API_URL.startsWith("http://localhost")) {
      throw new Error("Invalid environment configuration: production APP_URL and API_URL must not use localhost.");
    }
  }

  return cached;
}

export const env = loadEnv();
