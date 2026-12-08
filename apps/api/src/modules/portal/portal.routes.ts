import { Router } from "express";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { getClientIdForUser, provisionClientAccount } from "./portal.service.js";
import { getPool } from "../../db/pool.js";
import { getReportById, getRevisionById } from "../reports/reports.service.js";
import { getRevisionFile } from "../reports/reports.service.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";

const router = Router();

router.post("/client-accounts", requireAuth, doubleCsrfProtection, requirePermission("client_accounts.manage"), async (req, res) => {
  const email = String(req.body?.email ?? "").trim();
  const password = String(req.body?.password ?? "");
  const clientId = Number(req.body?.clientId);
  if (!email || password.length < 12 || !Number.isInteger(clientId) || clientId <= 0) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Valid email, password (>=12 chars) and clientId are required." } });
    return;
  }
  try {
    const result = await provisionClientAccount({ email, password, clientId }, req.auth!.userId);
    res.status(201).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to provision client account.";
    if (message === "DUPLICATE_EMAIL") { res.status(409).json({ error: { code: "CONFLICT", message: "Email already in use." } }); return; }
    if (message === "INVALID_CLIENT") { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid client." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.get("/portal/profile", requireAuth, requirePermission("client_portal.read"), async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const clientId = await getClientIdForUser(req.auth.userId);
  if (!clientId) { res.status(200).json({ client: null }); return; }
  const pool = getPool();
  const [rows] = await pool.execute("SELECT id, client_code, name, email, phone, address, is_active FROM clients WHERE id = ? LIMIT 1", [clientId]);
  const client = (rows as Array<{ id: number; client_code: string; name: string; email: string | null; phone: string | null; address: string | null; is_active: number }>)[0];
  if (!client) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Client not found." } }); return; }
  res.status(200).json({ client });
});

router.get("/portal/visits", requireAuth, requirePermission("client_portal.read"), async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const clientId = await getClientIdForUser(req.auth.userId);
  if (!clientId) { res.status(200).json({ items: [] }); return; }
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT v.id, v.site_id, v.employee_id, v.planned_start, v.planned_end, v.status, v.purpose,
            s.name AS site_name, s.address AS site_address, s.city AS site_city, s.time_zone AS site_time_zone,
            e.full_name AS auditor_name
     FROM site_visits v
     JOIN sites s ON s.id = v.site_id
     LEFT JOIN employees e ON e.id = v.employee_id
     WHERE s.client_id = ?
     ORDER BY v.planned_start ASC`,
    [clientId]
  );
  res.status(200).json({ items: rows });
});

router.get("/portal/sites", requireAuth, requirePermission("client_portal.read"), async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const clientId = await getClientIdForUser(req.auth.userId);
  if (!clientId) { res.status(200).json({ items: [] }); return; }
  const pool = getPool();
  const [rows] = await pool.execute("SELECT id, site_code, name, city, country, is_active FROM sites WHERE client_id = ? ORDER BY name ASC", [clientId]);
  res.status(200).json({ items: rows });
});

router.get("/portal/reports", requireAuth, requirePermission("client_portal.read"), async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const clientId = await getClientIdForUser(req.auth.userId);
  if (!clientId) { res.status(200).json({ items: [] }); return; }
  const pool = getPool();
  const [rows] = await pool.execute(
    `SELECT r.id, r.report_number, r.status, r.current_revision_id, r.created_at
     FROM reports r
     WHERE r.client_id = ? AND r.status = 'issued'
     ORDER BY r.id DESC`,
    [clientId]
  );
  res.status(200).json({ items: rows });
});

router.get("/portal/reports/:id", requireAuth, requirePermission("client_portal.read"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid report id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const clientId = await getClientIdForUser(req.auth.userId);
  const report = await getReportById(id);
  if (!report || report.clientId !== clientId || report.status !== "issued") {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Report not found." } }); return;
  }
  const revision = report.currentRevisionId ? await getRevisionById(report.currentRevisionId) : null;
  res.status(200).json({ report, revision });
});

router.get("/portal/reports/:id/revisions/:revisionId/download/:type", requireAuth, requirePermission("client_portal.read"), async (req, res) => {
  const reportId = Number(req.params.id);
  const revisionId = Number(req.params.revisionId);
  const type = req.params.type === "pdf" ? "pdf" : req.params.type === "word" ? "word" : null;
  if (!type || !Number.isInteger(reportId) || !Number.isInteger(revisionId)) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid parameters." } }); return;
  }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const clientId = await getClientIdForUser(req.auth.userId);
  const report = await getReportById(reportId);
  if (!report || report.clientId !== clientId || report.status !== "issued") {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Report not found." } }); return;
  }
  const revision = await getRevisionById(revisionId);
  if (!revision || revision.reportId !== reportId || revision.status !== "issued") {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Revision not found." } }); return;
  }
  const file = await getRevisionFile(revisionId, type);
  if (!file) { res.status(404).json({ error: { code: "NOT_FOUND", message: "File not found." } }); return; }
  res.setHeader("Content-Type", file.contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
});

export default router;
