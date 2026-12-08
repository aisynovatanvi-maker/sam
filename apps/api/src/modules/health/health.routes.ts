import { Router } from "express";
import { env } from "../../config/env.js";
import type { ApiHealth } from "@sam/shared";

const router = Router();

router.get("/health", (_req, res) => {
  const payload: ApiHealth = {
    status: "ok",
    service: env.APP_NAME,
    timestamp: new Date().toISOString()
  };
  res.status(200).json(payload);
});

export default router;
