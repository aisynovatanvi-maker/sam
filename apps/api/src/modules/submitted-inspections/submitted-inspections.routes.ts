import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";
import { exportInspectionDocx } from "../reports/reports.service.js";
import {
  assertSubmittedInspectionAccess,
  decideSubmittedInspection,
  exportSubmittedInspectionsCsv,
  getSubmittedInspectionDetail,
  listSubmittedInspections,
  startSubmittedInspectionReview,
  type InspectionReviewDecision,
  type SubmittedInspectionListQuery
} from "./submitted-inspections.service.js";

const router = Router();

function optionalPositiveInt(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error("VALIDATION_ERROR");
  return parsed;
}

function viewerFromRequest(req: Parameters<typeof requireAuth>[0]) {
  if (!req.auth) {
    throw new Error("UNAUTHORIZED");
  }
  return {
    userId: req.auth.userId,
    roles: req.auth.roles,
    permissions: req.auth.permissions
  };
}

function sendError(res: Parameters<typeof requireAuth>[1], error: unknown): void {
  const message = error instanceof Error ? error.message : "Request failed.";
  if (message === "FORBIDDEN") {
    res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to perform this action." } });
    return;
  }
  if (message === "UNAUTHORIZED") {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } });
    return;
  }
  if (message === "NOT_FOUND") {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Submitted inspection not found." } });
    return;
  }
  if (message === "VALIDATION_ERROR") {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid filter value." } });
    return;
  }
  if (message === "REMARKS_REQUIRED") {
    res.status(400).json({ error: { code: "REMARKS_REQUIRED", message: "A reason is required for this decision." } });
    return;
  }
  if (message === "CONFLICT") {
    res.status(409).json({ error: { code: "CONFLICT", message: "This inspection has already been decided or is no longer in review." } });
    return;
  }
  res.status(500).json({ error: { code: "SERVER_ERROR", message } });
}

function queryFromRequest(req: Parameters<typeof requireAuth>[0]): SubmittedInspectionListQuery {
  return {
    search: typeof req.query.search === "string" && req.query.search.trim() ? req.query.search.trim() : undefined,
    status: typeof req.query.status === "string" ? req.query.status : undefined,
    reviewStatus: typeof req.query.reviewStatus === "string" ? req.query.reviewStatus : undefined,
    reportStatus: typeof req.query.reportStatus === "string" ? req.query.reportStatus : undefined,
    clientId: optionalPositiveInt(req.query.clientId) ?? null,
    siteId: optionalPositiveInt(req.query.siteId) ?? null,
    auditor: typeof req.query.auditor === "string" && req.query.auditor.trim() ? req.query.auditor.trim() : undefined,
    dateFrom: typeof req.query.dateFrom === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.dateFrom) ? req.query.dateFrom : undefined,
    dateTo: typeof req.query.dateTo === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.dateTo) ? req.query.dateTo : undefined,
    sort: typeof req.query.sort === "string" ? req.query.sort : undefined,
    direction: typeof req.query.direction === "string" ? req.query.direction : undefined,
    page: optionalPositiveInt(req.query.page),
    pageSize: optionalPositiveInt(req.query.pageSize)
  };
}

router.get("/", requireAuth, async (req, res) => {
  try {
    res.status(200).json(await listSubmittedInspections(viewerFromRequest(req), queryFromRequest(req)));
  } catch (error) {
    sendError(res, error);
  }
});

router.get("/export/csv", requireAuth, async (req, res) => {
  try {
    const csv = await exportSubmittedInspectionsCsv(viewerFromRequest(req), queryFromRequest(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="submitted-inspections.csv"');
    res.status(200).send(csv);
  } catch (error) {
    sendError(res, error);
  }
});

router.get("/:id/report/docx", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error("VALIDATION_ERROR");
    await assertSubmittedInspectionAccess(viewerFromRequest(req), id);
    const file = await exportInspectionDocx(id);
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  } catch (error) {
    sendError(res, error);
  }
});

router.post("/:id/review/start", requireAuth, doubleCsrfProtection, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error("VALIDATION_ERROR");
    await startSubmittedInspectionReview(viewerFromRequest(req), id);
    res.status(200).json({ ok: true });
  } catch (error) {
    sendError(res, error);
  }
});

const decisionRoutes: Array<{ path: string; decision: InspectionReviewDecision }> = [
  { path: "/:id/review/approve", decision: "approve" },
  { path: "/:id/review/request-amendment", decision: "request_amendment" },
  { path: "/:id/review/reject", decision: "reject" }
];

for (const route of decisionRoutes) {
  router.post(route.path, requireAuth, doubleCsrfProtection, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new Error("VALIDATION_ERROR");
      const result = await decideSubmittedInspection(viewerFromRequest(req), id, route.decision, {
        remarks: typeof req.body?.remarks === "string" ? req.body.remarks : undefined,
        findingIds: Array.isArray(req.body?.findingIds) ? req.body.findingIds : undefined,
        checklistItemIds: Array.isArray(req.body?.checklistItemIds) ? req.body.checklistItemIds : undefined
      });
      res.status(200).json(result);
    } catch (error) {
      sendError(res, error);
    }
  });
}

router.get("/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new Error("VALIDATION_ERROR");
    res.status(200).json(await getSubmittedInspectionDetail(viewerFromRequest(req), id));
  } catch (error) {
    sendError(res, error);
  }
});

export default router;
