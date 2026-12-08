import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { countUnreadNotifications, listNotifications, markNotificationRead, markAllNotificationsRead } from "./notifications.service.js";
import { doubleCsrfProtection } from "../../middleware/csrf.js";

const router = Router();

router.get("/unread-count", requireAuth, async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const unreadCount = await countUnreadNotifications(req.auth.userId);
  res.status(200).json({ unreadCount });
});

router.get("/", requireAuth, async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const unreadOnly = req.query.unread === "true";
  const result = await listNotifications(req.auth.userId, unreadOnly);
  res.status(200).json(result);
});

router.post("/:id/read", requireAuth, doubleCsrfProtection, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid notification id." } }); return; }
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const ok = await markNotificationRead(id, req.auth.userId);
  if (!ok) { res.status(404).json({ error: { code: "NOT_FOUND", message: "Notification not found." } }); return; }
  const unreadCount = await countUnreadNotifications(req.auth.userId);
  res.status(200).json({ read: true, unreadCount });
});

router.post("/read-all", requireAuth, doubleCsrfProtection, async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  await markAllNotificationsRead(req.auth.userId);
  const unreadCount = await countUnreadNotifications(req.auth.userId);
  res.status(200).json({ read: true, unreadCount });
});

export default router;
