import { Router } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { loginSchema, login, logout } from "./auth.service.js";
import { requireAuth } from "../../middleware/auth.js";
import { findUserById, buildUserProfile, changeUserPassword } from "../../auth/user.js";
import { csrfTokenHandler, doubleCsrfProtection } from "../../middleware/csrf.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { createSharedRateLimitStore } from "../../middleware/rate-limit-store.js";
import { env } from "../../config/env.js";

import { forgotPassword, resetPassword, activateAccount } from "../../modules/account/account.service.js";

const router = Router();

const loginRateLimitStore = createSharedRateLimitStore(env.LOGIN_RATE_LIMIT_WINDOW_MS);

const loginLimiter = rateLimit({
  windowMs: env.LOGIN_RATE_LIMIT_WINDOW_MS,
  max: env.LOGIN_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  ...(loginRateLimitStore ? { store: loginRateLimitStore } : {}),
  keyGenerator: (req) => {
    const ip = ipKeyGenerator(req.ip ?? "127.0.0.1");
    const email = String((req.body as { email?: unknown } | undefined)?.email ?? "").trim().toLowerCase();
    return email ? `${ip}:${email}` : ip;
  },
  message: { error: { code: "RATE_LIMITED", message: "Too many login attempts. Please try again later." } }
});

// Dev-only: reset the in-memory login rate limiter.
if (env.NODE_ENV !== "production") {
  router.post("/dev/reset-login-rate-limit", async (req, res) => {
    try {
      const store = (loginLimiter as unknown as { store?: { resetKey?: (k: string) => void; resetAll?: () => void } }).store;
      if (store?.resetAll) await store.resetAll();
      else if (store?.resetKey) await store.resetKey(ipKeyGenerator(req.ip ?? "127.0.0.1"));
    } catch {
      // best effort
    }
    res.status(204).send();
  });
}

router.get("/csrf-token", csrfTokenHandler);

router.post("/login", loginLimiter, asyncHandler(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid email or password." } });
    return;
  }

  const ipAddress = req.ip;
  const userAgent = req.get("user-agent") ?? undefined;

  const result = await login({
    email: parsed.data.email,
    password: parsed.data.password,
    ipAddress,
    userAgent
  });

  if (!result.success || !result.sessionToken || !result.user) {
    let code = "INVALID_CREDENTIALS";
    let message = "Invalid email or password.";
    if (result.failureReason === "account_inactive") { code = "ACCOUNT_INACTIVE"; message = "Your account is inactive. Please contact an administrator."; }
    else if (result.failureReason === "account_locked") { code = "ACCOUNT_LOCKED"; message = "Your account is temporarily locked. Please try again later."; }
    res.status(401).json({ error: { code, message } });
    return;
  }
  const rl = (req as unknown as { rateLimit?: { key: string; resetKey?: (k: string) => void } }).rateLimit;
  if (rl?.resetKey) rl.resetKey(rl.key);

  const secure = env.NODE_ENV === "production";
  res.cookie("sam_session", result.sessionToken, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000
  });

  res.status(200).json({ user: result.user });
}));


router.post("/logout", requireAuth, doubleCsrfProtection, asyncHandler(async (req, res) => {
  if (!req.auth) {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } });
    return;
  }

  await logout(req.auth.sessionId, req.auth.userId, {
    ipAddress: req.ip,
    userAgent: req.get("user-agent") ?? undefined
  });

  res.clearCookie("sam_session", { httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax", path: "/" });
  res.status(204).send();
}));


router.get("/me", requireAuth, asyncHandler(async (req, res) => {
  if (!req.auth) {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } });
    return;
  }

  const user = await findUserById(req.auth.userId);
  if (!user) {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } });
    return;
  }

  const profile = await buildUserProfile(user.id, user.email);
  res.status(200).json({ user: profile });
}));


const recoveryRateLimitStore = createSharedRateLimitStore(15 * 60 * 1000);

const recoveryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  ...(recoveryRateLimitStore ? { store: recoveryRateLimitStore } : {})
});

router.post("/forgot-password", recoveryLimiter, asyncHandler(async (req, res) => {
  const email = String(req.body?.email ?? "").trim();
  if (!email) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Email is required." } }); return; }
  const result = await forgotPassword(email);
  const response: Record<string, unknown> = { message: "If an account exists, a recovery request has been recorded." };
  if (env.NODE_ENV !== "production" && result.devToken) response.devToken = result.devToken;
  res.status(200).json(response);
}));


router.post("/reset-password", recoveryLimiter, asyncHandler(async (req, res) => {
  const token = String(req.body?.token ?? "");
  const password = String(req.body?.password ?? "");
  if (!token || !password) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Token and password are required." } }); return; }
  try {
    await resetPassword(token, password);
    res.status(200).json({ message: "Password reset successful. Please sign in." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Reset failed.";
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message } });
  }
}));


router.post("/activate", recoveryLimiter, asyncHandler(async (req, res) => {
  const token = String(req.body?.token ?? "");
  const password = String(req.body?.password ?? "");
  if (!token || !password) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Token and password are required." } }); return; }
  try {
    await activateAccount(token, password);
    res.status(200).json({ message: "Account activated. Please sign in." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Activation failed.";
    res.status(400).json({ error: { code: "VALIDATION_ERROR", message } });
  }
}));




router.post("/change-password", requireAuth, doubleCsrfProtection, asyncHandler(async (req, res) => {
  if (!req.auth) { res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } }); return; }
  const currentPassword = String(req.body?.currentPassword ?? "");
  const newPassword = String(req.body?.newPassword ?? "");
  if (!currentPassword || !newPassword) { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Current and new passwords are required." } }); return; }
  try {
    await changeUserPassword(req.auth.userId, currentPassword, newPassword);
    res.status(200).json({ message: "Password changed successfully." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed.";
    if (message === "INVALID_CURRENT_PASSWORD") { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Current password is incorrect." } }); return; }
    if (message === "WEAK_PASSWORD") { res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "New password must be at least 8 characters." } }); return; }
    res.status(500).json({ error: { code: "SERVER_ERROR", message } });
  }
}));

export default router;
