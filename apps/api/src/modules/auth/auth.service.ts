import { z } from "zod";
import { findUserByEmail, recordFailedLogin, resetFailedLogin, updateLastLogin, buildUserProfile } from "../../auth/user.js";
import { verifyPassword } from "../../auth/password.js";
import { createSession, revokeSession } from "../../auth/session.js";
import { recordAuditEvent } from "../../audit/audit.js";

export const loginSchema = z.object({
  email: z.string().transform((value) => value.trim().toLowerCase()).pipe(z.string().email()),
  password: z.string().min(1).max(200)
});

export interface LoginResult {
  success: boolean;
  user?: { id: number; email: string; roles: string[]; permissions: string[] };
  sessionToken?: string;
  failureReason?: string;
}

export async function login(input: { email: string; password: string; ipAddress?: string; userAgent?: string }): Promise<LoginResult> {
  const user = await findUserByEmail(input.email);

  if (!user) {
    await recordAuditEvent({
      actorUserId: null,
      eventType: "auth.login_failed",
      targetType: "user",
      metadata: { email: input.email, reason: "unknown_user" },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent
    });
    return { success: false, failureReason: "invalid_credentials" };
  }

  if (user.accountStatus === "locked") {
    await recordAuditEvent({
      actorUserId: user.id,
      eventType: "auth.login_failed",
      targetType: "user",
      targetId: user.id,
      metadata: { reason: "account_locked" },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent
    });
    return { success: false, failureReason: "account_locked" };
  }

  if (user.accountStatus !== "active") {
    await recordAuditEvent({
      actorUserId: user.id,
      eventType: "auth.login_failed",
      targetType: "user",
      targetId: user.id,
      metadata: { reason: "account_inactive" },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent
    });
    return { success: false, failureReason: "account_inactive" };
  }

  if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
    await recordAuditEvent({
      actorUserId: user.id,
      eventType: "auth.login_failed",
      targetType: "user",
      targetId: user.id,
      metadata: { reason: "account_locked" },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent
    });
    return { success: false, failureReason: "account_locked" };
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    await recordFailedLogin(user.id);
    await recordAuditEvent({
      actorUserId: user.id,
      eventType: "auth.login_failed",
      targetType: "user",
      targetId: user.id,
      metadata: { reason: "invalid_password" },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent
    });
    return { success: false, failureReason: "invalid_credentials" };
  }

  await resetFailedLogin(user.id);
  await updateLastLogin(user.id);
  const sessionToken = await createSession(user.id, { ipAddress: input.ipAddress, userAgent: input.userAgent });

  const profile = await buildUserProfile(user.id, user.email);

  await recordAuditEvent({
    actorUserId: user.id,
    eventType: "auth.login_success",
    targetType: "user",
    targetId: user.id,
    metadata: { roles: profile.roles.join(",") },
    ipAddress: input.ipAddress,
    userAgent: input.userAgent
  });

  return { success: true, user: profile, sessionToken };
}

export async function logout(sessionId: number, userId: number, metadata: { ipAddress?: string; userAgent?: string }): Promise<void> {
  await revokeSession(sessionId);
  await recordAuditEvent({
    actorUserId: userId,
    eventType: "auth.logout",
    targetType: "session",
    targetId: sessionId,
    ipAddress: metadata.ipAddress,
    userAgent: metadata.userAgent
  });
}
