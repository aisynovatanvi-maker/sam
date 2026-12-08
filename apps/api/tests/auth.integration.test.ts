import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("auth integration", () => {
  const app = createApp();
  const agent = request.agent(app);
  const email = `sam-integration-${Date.now()}@example.com`;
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
    if (roleId) {
      await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [userId, roleId]);
    }
  });

  afterAll(async () => {
    const pool = getPool();
    await pool.execute("DELETE FROM sessions WHERE user_id = ?", [userId]);
    await pool.execute("DELETE FROM user_roles WHERE user_id = ?", [userId]);
    await pool.execute("DELETE FROM audit_events WHERE actor_user_id = ?", [userId]);
    await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    await pool.end();
  });

  it("rejects invalid credentials", async () => {
    const res = await agent.post("/api/auth/login").send({ email, password: "wrong" });
    const csrfSetupForagent = await agent.get("/api/auth/csrf-token");
    agent.set("X-CSRF-Token", csrfSetupForagent.body.csrfToken);
    expect(res.status).toBe(401);
  });

  it("logs in with valid credentials", async () => {
    const res = await agent.post("/api/auth/login").send({ email, password });
    const csrfSetupForagent = await agent.get("/api/auth/csrf-token");
    agent.set("X-CSRF-Token", csrfSetupForagent.body.csrfToken);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(email);
    expect(res.body.user.permissions).toContain("users.read");
  });

  it("returns the current user", async () => {
    const res = await agent.get("/api/auth/me");
    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(userId);
  });

  it("rejects unauthenticated access after logout", async () => {
    const csrfRes = await agent.get("/api/auth/csrf-token");
    const csrfToken = csrfRes.body.csrfToken;
    const logoutRes = await agent.post("/api/auth/logout").set("X-CSRF-Token", csrfToken);
    expect(logoutRes.status).toBe(204);

    const meRes = await agent.get("/api/auth/me");
    expect(meRes.status).toBe(401);
  });

  it("rejects logout without a CSRF token", async () => {
    const noCsrfAgent = request.agent(app);
    await noCsrfAgent.post("/api/auth/login").send({ email, password });
    const res = await noCsrfAgent.post("/api/auth/logout");
    expect(res.status).toBe(403);
    // cleanup
    const csrfRes = await noCsrfAgent.get("/api/auth/csrf-token");
    await noCsrfAgent.post("/api/auth/logout").set("X-CSRF-Token", csrfRes.body.csrfToken);
  });
});
