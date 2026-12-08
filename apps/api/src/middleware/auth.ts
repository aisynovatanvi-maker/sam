import type { Request, Response, NextFunction } from "express";
import { SESSION_COOKIE_NAME, findActiveSession, revokeSession, touchSession } from "../auth/session.js";
import { findUserById, getUserRolesAndPermissions } from "../auth/user.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: {
        userId: number;
        sessionId: number;
        roles: string[];
        permissions: string[];
      };
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const sessionToken = req.cookies?.[SESSION_COOKIE_NAME];
    const session = await findActiveSession(sessionToken ?? "");
    if (!session) {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } });
      return;
    }

    const user = await findUserById(session.userId);
    if (!user || user.accountStatus !== "active") {
      await revokeSession(session.sessionId);
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Authentication required." } });
      return;
    }

    const { roles, permissions } = await getUserRolesAndPermissions(user.id);
    req.auth = { userId: user.id, sessionId: session.sessionId, roles, permissions };

    await touchSession(session.sessionId);
    next();
  } catch (error) {
    next(error);
  }
}


export function requirePermission(permission: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth || !req.auth.permissions.includes(permission)) {
      res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to perform this action." } });
      return;
    }
    next();
  };
}

export function requireAnyPermission(permissions: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth || !permissions.some((permission) => req.auth!.permissions.includes(permission))) {
      res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to perform this action." } });
      return;
    }
    next();
  };
}
