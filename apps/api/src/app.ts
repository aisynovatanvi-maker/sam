import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import { env } from "./config/env.js";
import { createCorsOptions } from "./config/cors.js";
import healthRoutes from "./modules/health/health.routes.js";
import dashboardRoutes from "./modules/dashboard/dashboard.routes.js";
import authRoutes from "./modules/auth/auth.routes.js";
import accountRoutes from "./modules/account/account.routes.js";
import employeeRoutes from "./modules/employees/employees.routes.js";
import workforceRoutes from "./modules/workforce/workforce.routes.js";
import leaveRoutes from "./modules/leave/leave.routes.js";
import leaveWorkspaceRoutes from "./modules/leave/leave-workspace.routes.js";
import clientRoutes from "./modules/clients/clients.routes.js";
import clientRelationshipRoutes from "./modules/client-relationships/client-relationships.routes.js";
import siteRoutes from "./modules/sites/sites.routes.js";
import inspectionRoutes from "./modules/inspections/inspections.routes.js";
import reportRoutes from "./modules/reports/reports.routes.js";
import portalRoutes from "./modules/portal/portal.routes.js";
import assignmentRoutes from "./modules/scheduling/assignments.routes.js";
import visitRoutes from "./modules/scheduling/visits.routes.js";
import siteScheduleRoutes from "./modules/scheduling/site-schedule.routes.js";
import checkinRoutes from "./checkin/checkin.routes.js";
import notificationRoutes from "./modules/notifications/notifications.routes.js";
import messageRoutes from "./modules/messages/messages.routes.js";
import auditorRoutes from "./modules/auditor/auditor.routes.js";
import auditorOperationsRoutes from "./modules/auditor/auditor-operations.routes.js";
import submittedInspectionRoutes from "./modules/submitted-inspections/submitted-inspections.routes.js";
import { notFoundHandler, errorHandler } from "./middleware/error-handler.js";

export function createApp() {
  const app = express();

  app.use(cors(createCorsOptions()));
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));

  // Limit request body size for safety.
  app.use(express.json({ limit: `${env.MAX_UPLOAD_SIZE_MB}mb` }));
  app.use(express.urlencoded({ extended: false, limit: `${env.MAX_UPLOAD_SIZE_MB}mb` }));
  app.use(cookieParser());

  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  // Request logging without bodies or secrets.
  const logFormat = env.NODE_ENV === "production" ? "combined" : "dev";
  app.use(morgan(logFormat));

  app.get("/", (_req, res) => {
    res.status(200).json({
      name: env.APP_NAME,
      status: "ok",
      environment: env.NODE_ENV,
      message: "SAM API is running."
    });
  });

  app.use("/api", healthRoutes);
  app.use("/api/auth", authRoutes);
  app.use("/api/account", accountRoutes);
  app.use("/api/employees", employeeRoutes);
  app.use("/api/workforce", workforceRoutes);
  app.use("/api/leave", leaveRoutes);
  app.use("/api/leave-workspace", leaveWorkspaceRoutes);
  app.use("/api/clients", clientRoutes);
  app.use("/api/client-relationships", clientRelationshipRoutes);
  app.use("/api/sites", siteRoutes);
  app.use("/api/inspections", inspectionRoutes);
  app.use("/api/reports", reportRoutes);
  app.use("/api", portalRoutes);
  app.use("/api/assignments", assignmentRoutes);
  app.use("/api/visits", visitRoutes);
  app.use("/api/schedule-workspace", siteScheduleRoutes);
  app.use("/api", checkinRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/messages", messageRoutes);
  app.use("/api/auditor", auditorRoutes);
  app.use("/api/auditor/operations", auditorOperationsRoutes);
  app.use("/api/dashboard", dashboardRoutes);
  app.use("/api/submitted-inspections", submittedInspectionRoutes);

  app.get("*", (req, res, next) => {
    const accept = req.get("accept") ?? "";
    const isWebRoute = /^\/(auditor|admin|client|submitted-inspections)(\/|$)/.test(req.path);
    if (!accept.includes("text/html") || !isWebRoute) {
      next();
      return;
    }
    res.redirect(302, `${env.APP_URL.replace(/\/$/, "")}${req.originalUrl}`);
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
