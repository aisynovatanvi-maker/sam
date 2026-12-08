import { doubleCsrf } from "csrf-csrf";
import type { Request, Response } from "express";
import { env } from "../config/env.js";

const { doubleCsrfProtection, generateCsrfToken } = doubleCsrf({
  getSecret: () => {
    const secret = env.CSRF_SECRET ?? env.JWT_SECRET;
    if (env.NODE_ENV === "production" && (!secret || secret.length < 32 || secret === "sam-dev-csrf-secret-change-in-production")) {
      throw new Error("Invalid environment configuration: CSRF secret must be set to a strong value in production.");
    }
    return secret ?? "sam-dev-csrf-secret-change-in-production";
  },
  getSessionIdentifier: (req) => req.ip ?? "anonymous",
  cookieName: "sam_csrf",
  cookieOptions: {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: env.NODE_ENV === "production"
  },
  size: 64,
  ignoredMethods: ["GET", "HEAD", "OPTIONS"],
  getCsrfTokenFromRequest: (req) => req.headers["x-csrf-token"] as string
});

export { doubleCsrfProtection, generateCsrfToken };

export function csrfTokenHandler(req: Request, res: Response): void {
  const token = generateCsrfToken(req, res);
  res.status(200).json({ csrfToken: token });
}
