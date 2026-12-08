import { z } from "zod";
import { env } from "../config/env.js";

const dbConfigSchema = z.object({
  host: z.string().min(1, "DB_HOST is required"),
  port: z.coerce.number().int().positive().default(3306),
  database: z.string().min(1, "DB_NAME is required"),
  user: z.string().min(1, "DB_USER is required"),
  password: z.string(),
  connectionLimit: z.coerce.number().int().positive().default(10)
});

export type DatabaseConfig = z.infer<typeof dbConfigSchema>;

export function loadDatabaseConfig(): DatabaseConfig {
  const parsed = dbConfigSchema.safeParse({
    host: env.DB_HOST,
    port: env.DB_PORT,
    database: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD ?? "",
    connectionLimit: env.DB_POOL_SIZE ?? 10
  });

  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid database configuration: ${issues}. Set DB_HOST, DB_PORT, DB_NAME, DB_USER, and DB_PASSWORD.`);
  }

  const config = parsed.data;

  // Guard against accidentally targeting the reference HRMS database.
  if (/hrms/i.test(config.database)) {
    throw new Error("Refusing to use a database name that appears to belong to the HRMS reference application.");
  }

  return config;
}
