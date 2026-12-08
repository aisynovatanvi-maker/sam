import { Router } from "express";
import rateLimit from "express-rate-limit";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { provisionEmployeeAccount } from "./account.service.js";
import { listRecoveryRequests, revokeRecoveryRequest, generateRecoveryResetLink } from "./account.service.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";

const router = Router();

const recoveryLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false });

router.post("/employees/:id/provision-account", requireAuth, doubleCsrfProtection, requirePermission("accounts.provision"), async (req, res) => {
  const employeeId = Number(req.params.id);
  const roleKey = String(req.body?.roleKey ?? "auditor");
  if (!Number.isInteger(employeeId) || employeeId <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid employee id." } }); return; }
  try {
    const result = await provisionEmployeeAccount(employeeId, roleKey, req.auth!.userId);
    res.status(201).json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to provision account.";
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message } });
  }
});

router.get("/recovery-requests", requireAuth, requirePermission("recovery.requests.read"), async (_req, res) => {
  const items = await listRecoveryRequests();
  res.status(200).json({ items });
});

router.post("/recovery-requests/:id/revoke", requireAuth, doubleCsrfProtection, requirePermission("recovery.requests.manage"), recoveryLimiter, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid request id." } }); return; }
  try {
    await revokeRecoveryRequest(id, req.auth!.userId);
    res.status(204).send();
  } catch {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "This request is no longer awaiting action." } });
  }
});

router.post("/recovery-requests/:id/generate-reset-link", requireAuth, doubleCsrfProtection, requirePermission("recovery.requests.manage"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid request id." } }); return; }
  try {
    const result = await generateRecoveryResetLink(id, req.auth!.userId);
    const response: Record<string, unknown> = { message: "Reset link generated.", expiresAt: result.expiresAt };
    if (result.devToken) response.resetUrl = `/reset?token=${result.devToken}`;
    if (result.devToken) response.devToken = result.devToken;
    res.status(200).json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to generate reset link.";
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message } });
  }
});

export default router;
