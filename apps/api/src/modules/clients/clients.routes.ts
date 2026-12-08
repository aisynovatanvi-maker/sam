import { Router } from "express";
import { z } from "zod";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { getClientById, listClients, createClient, updateClient, setClientStatus, clientCreateSchema, clientUpdateSchema } from "./clients.service.js";
import { getPool } from "../../db/pool.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";

const router = Router();

router.get("/", requireAuth, async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const canReadAll = req.auth.permissions.includes("clients.read");
  const canReadOwn = req.auth.permissions.includes("clients.read_own");
  if (!canReadAll && !canReadOwn) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view clients." } }); return; }

  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 20)));
  const q = typeof req.query.q === "string" ? req.query.q : undefined;
  const active = req.query.active === "true" ? true : req.query.active === "false" ? false : undefined;

  if (canReadOwn && !canReadAll) {
    const [rows] = await getPool().execute("SELECT client_id FROM users WHERE id = ? LIMIT 1", [req.auth.userId]);
    const clientId = (rows as Array<{ client_id: number | null }>)[0]?.client_id;
    if (!clientId) { res.status(200).json({ items: [], total: 0 }); return; }
    const client = await getClientById(clientId);
    res.status(200).json({ items: client ? [client] : [], total: client ? 1 : 0 });
    return;
  }

  const result = await listClients({ q, active, page, pageSize });
  res.status(200).json(result);
});

router.get("/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid client id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }

  const canReadAll = req.auth.permissions.includes("clients.read");
  const canReadOwn = req.auth.permissions.includes("clients.read_own");
  if (!canReadAll && !canReadOwn) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view clients." } }); return; }

  const client = await getClientById(id);
  if (!client) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Client not found." } }); return; }

  if (canReadOwn && !canReadAll) {
    const [rows] = await getPool().execute("SELECT client_id FROM users WHERE id = ? LIMIT 1", [req.auth.userId]);
    const clientId = (rows as Array<{ client_id: number | null }>)[0]?.client_id;
    if (clientId !== id) { res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to view this client." } }); return; }
  }

  res.status(200).json({ client });
});

router.post("/", requireAuth, doubleCsrfProtection, requirePermission("clients.manage"), async (req, res) => {
  const parsed = clientCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } });
    return;
  }
  try {
    const client = await createClient(parsed.data, req.auth!.userId);
    res.status(201).json({ client });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create client.";
    if (message.includes("Duplicate entry")) {
      res.status(409).json({ error: { code: "CONFLICT", message: "Client code already exists." } });
      return;
    }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
});

router.put("/:id", requireAuth, doubleCsrfProtection, requirePermission("clients.manage"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid client id." } }); return; }
  const parsed = clientUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues.map((i) => i.message).join("; ") } });
    return;
  }
  const client = await updateClient(id, parsed.data, req.auth!.userId);
  if (!client) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Client not found." } }); return; }
  res.status(200).json({ client });
});

router.patch("/:id/status", requireAuth, doubleCsrfProtection, requirePermission("clients.manage"), async (req, res) => {
  const id = Number(req.params.id);
  const isActive = z.boolean().safeParse(req.body?.isActive);
  if (!Number.isInteger(id) || id <= 0 || !isActive.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid client id or status." } });
    return;
  }
  const client = await setClientStatus(id, isActive.data, req.auth!.userId);
  if (!client) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Client not found." } }); return; }
  res.status(200).json({ client });
});

export default router;
