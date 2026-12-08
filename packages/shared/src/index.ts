// Shared types and validation schemas for SAM.
// Keep this package small until business modules are implemented.

export type SamRole =
  | "sam_administrator"
  | "hr"
  | "site_coordinator"
  | "auditor"
  | "audit_manager"
  | "client";

export interface ApiHealth {
  status: "ok" | "degraded";
  service: string;
  timestamp: string;
}

export const SAM_APP_NAME = "Site Audit Management";