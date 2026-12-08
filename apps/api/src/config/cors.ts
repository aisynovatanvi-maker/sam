import type { CorsOptions } from "cors";
import { env } from "./env.js";

const DEV_LOCALHOST_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;
const DEFAULT_DEV_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:5176",
  "http://localhost:5177",
  "http://localhost:5178",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
  "http://127.0.0.1:5176",
  "http://127.0.0.1:5177",
  "http://127.0.0.1:5178"
];

export function normalizeOrigin(origin: string): string {
  const trimmed = origin.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    return `${url.protocol}//${url.host}`;
  } catch {
    return trimmed.replace(/\/+$/, "");
  }
}

export function parseCorsOrigins(value: string | undefined, fallback?: string): string[] {
  const source = value ?? fallback ?? "";
  const origins = source
    .split(",")
    .map((entry) => normalizeOrigin(entry))
    .filter((entry) => entry.length > 0 && entry !== "*");

  return [...new Set(origins)];
}

export function getAllowedCorsOrigins(): string[] {
  const configured = process.env.CORS_ORIGINS ?? env.CORS_ORIGINS;
  const origins = parseCorsOrigins(configured, env.APP_URL);
  if (env.NODE_ENV !== "production") {
    for (const origin of DEFAULT_DEV_ORIGINS) origins.push(origin);
  }
  return [...new Set(origins.map((o) => normalizeOrigin(o)).filter(Boolean))];
}

export function isAllowedCorsOrigin(origin: string): boolean {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  const allowed = new Set(getAllowedCorsOrigins());
  if (allowed.has(normalized)) return true;
  // Allow any localhost/127.0.0.1 dev origin in non-production to support Vite port changes.
  return env.NODE_ENV !== "production" && DEV_LOCALHOST_ORIGIN.test(normalized);
}

export function createCorsOptions(): CorsOptions {
  return {
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }
      const normalized = normalizeOrigin(origin);
      callback(null, isAllowedCorsOrigin(normalized));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Accept",
      "X-Requested-With",
      "X-CSRF-Token"
    ],
    credentials: true,
    exposedHeaders: ["Content-Disposition"],
    optionsSuccessStatus: 204,
    preflightContinue: false
  };
}

export const corsOptions = createCorsOptions();
