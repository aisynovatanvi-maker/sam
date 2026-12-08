import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("auth security", () => {
  const app = createApp();
  const agent = request.agent(app);
  const email = `sam-auth-security-${Date.now()}@example.com`;
  const password = "IntegrationPass123!";
  let userId: number;

  beforeAll(async () => {
    const pool = getPool();
    await pool.execute("DELETE FROM rate_limit_entries");
    const hash = await hashPassword(password);
    const [result] = await pool.execute(
      "INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')",
      [email, hash]
    );
    userId = (result as { insertId: number }).insertId;
    const [roleRows] = await pool.execute("SELECT id FROM roles WHERE role_key = 'sam_administrator' LIMIT 1");
    const roleId = (roleRows as Array<{ id: number }>)[0]?.id;
    if (roleId) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [userId, roleId]);
  });

  afterAll(async () => {
    const pool = getPool();
    await pool.execute("DELETE FROM rate_limit_entries");
    await pool.execute("DELETE FROM sessions WHERE user_id = ?", [userId]);
    await pool.execute("DELETE FROM user_roles WHERE user_id = ?", [userId]);
    await pool.execute("DELETE FROM audit_events WHERE actor_user_id = ?", [userId]);
    await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    await pool.end();
  });

  it("normalizes uppercase and spaced email during login", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: `  ${email.toUpperCase()}  `, password });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(email);
  });

  it("rejects an incorrect password", async () => {
    const res = await request(app).post("/api/auth/login").send({ email, password: "wrong-password" });
    expect(res.status).toBe(401);
  });

  it("rejects an unknown email", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: "does-not-exist@example.com", password });
    expect(res.status).toBe(401);
  });

  it("creates a session and returns the current user", async () => {
    await agent.post("/api/auth/login").send({ email, password });
    const csrfSetupForagent = await agent.get("/api/auth/csrf-token");
    agent.set("X-CSRF-Token", csrfSetupForagent.body.csrfToken);
    const res = await agent.get("/api/auth/me");
    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(userId);
  });

  it("requires a CSRF token for logout", async () => {
    const noCsrfAgent = request.agent(app);
    await noCsrfAgent.post("/api/auth/login").send({ email, password });
    const res = await noCsrfAgent.post("/api/auth/logout");
    expect(res.status).toBe(403);
    const csrfRes = await noCsrfAgent.get("/api/auth/csrf-token");
    await noCsrfAgent.post("/api/auth/logout").set("X-CSRF-Token", csrfRes.body.csrfToken);
  });

  it("logs out and invalidates the session with a CSRF token", async () => {
    await agent.post("/api/auth/login").send({ email, password });
    const csrfRes = await agent.get("/api/auth/csrf-token");
    agent.set("X-CSRF-Token", csrfRes.body.csrfToken);
    const logoutRes = await agent.post("/api/auth/logout").set("X-CSRF-Token", csrfRes.body.csrfToken);
    expect(logoutRes.status).toBe(204);
    const meRes = await agent.get("/api/auth/me");
    expect(meRes.status).toBe(401);
  });

  it("locks the account after repeated failed attempts", async () => {
    await request(app).post("/api/auth/dev/reset-login-rate-limit");
    for (let i = 0; i < 5; i += 1) {
      await request(app).post("/api/auth/login").send({ email, password: "wrong-password" });
    }
    const res = await request(app).post("/api/auth/login").send({ email, password });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("ACCOUNT_LOCKED");
    // reset for cleanup
    const pool = getPool();
    await pool.execute("UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = ?", [userId]);
  });

  it("rejects inactive accounts", async () => {
    await request(app).post("/api/auth/dev/reset-login-rate-limit");
    const pool = getPool();
    await pool.execute("UPDATE users SET account_status = 'disabled' WHERE id = ?", [userId]);
    const res = await request(app).post("/api/auth/login").send({ email, password });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("ACCOUNT_INACTIVE");
    await pool.execute("UPDATE users SET account_status = 'active', failed_login_count = 0, locked_until = NULL WHERE id = ?", [userId]);
  });

  it("rejects locked-status accounts", async () => {
    await request(app).post("/api/auth/dev/reset-login-rate-limit");
    const pool = getPool();
    await pool.execute("UPDATE users SET account_status = 'locked' WHERE id = ?", [userId]);
    const res = await request(app).post("/api/auth/login").send({ email, password });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("ACCOUNT_LOCKED");
    await pool.execute("UPDATE users SET account_status = 'active', failed_login_count = 0, locked_until = NULL WHERE id = ?", [userId]);
  });

  it("allows login after lock expiration", async () => {
    const pool = getPool();
    await pool.execute("UPDATE users SET account_status = 'active', failed_login_count = 5, locked_until = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE id = ?", [userId]);
    await request(app).post("/api/auth/dev/reset-login-rate-limit");
    const res = await request(app).post("/api/auth/login").send({ email, password });
    expect(res.status).toBe(200);
    const [rows] = await pool.execute("SELECT failed_login_count, locked_until FROM users WHERE id = ?", [userId]);
    const row = (rows as Array<{ failed_login_count: number; locked_until: Date | null }>)[0]!;
    expect(row.failed_login_count).toBe(0);
    expect(row.locked_until).toBeNull();
  });

  it("recovers an account through password reset", async () => {
    await request(app).post("/api/auth/dev/reset-login-rate-limit");
    const forgot = await request(app).post("/api/auth/forgot-password").send({ email });
    expect(forgot.status).toBe(200);
    const devToken = forgot.body.devToken as string;
    expect(devToken).toBeTruthy();
    const reset = await request(app).post("/api/auth/reset-password").send({ token: devToken, password: "RecoveredPass123!" });
    expect(reset.status).toBe(200);
    const login = await request(app).post("/api/auth/login").send({ email, password: "RecoveredPass123!" });
    expect(login.status).toBe(200);
  });
});
