import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("client and site integration", () => {
  const app = createApp();
  const agent = request.agent(app);
  const email = `hr2-${Date.now()}@example.com`;
  const password = "IntegrationPass123!";
  let userId: number;
  let clientId: number;
  let clientCode: string;
  let siteId: number;
  let siteCode: string;

  beforeAll(async () => {
    const pool = getPool();
    const hash = await hashPassword(password);
    const [result] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [email, hash]);
    userId = (result as { insertId: number }).insertId;
    const [roleRows] = await pool.execute("SELECT id FROM roles WHERE role_key = 'hr' LIMIT 1");
    const roleId = (roleRows as Array<{ id: number }>)[0]?.id;
    if (roleId) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [userId, roleId]);
    await agent.post("/api/auth/login").send({ email, password });
    const csrfSetupForagent = await agent.get("/api/auth/csrf-token");
    agent.set("X-CSRF-Token", csrfSetupForagent.body.csrfToken);
  });

  afterAll(async () => {
    const pool = getPool();
    if (siteId) await pool.execute("DELETE FROM sites WHERE id = ?", [siteId]);
    if (clientId) await pool.execute("DELETE FROM clients WHERE id = ?", [clientId]);
    await pool.execute("DELETE FROM sessions WHERE user_id = ?", [userId]);
    await pool.execute("DELETE FROM user_roles WHERE user_id = ?", [userId]);
    await pool.execute("DELETE FROM audit_events WHERE actor_user_id = ?", [userId]);
    await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    await pool.end();
  });

  it("creates a client", async () => {
    clientCode = `CL-${Date.now()}`;
    const res = await agent.post("/api/clients").send({ clientCode, name: "Test Client" });
    expect(res.status).toBe(201);
    clientId = res.body.client.id;
  });

  it("rejects duplicate client code", async () => {
    const code = `DUP-${Date.now()}`;
    await agent.post("/api/clients").send({ clientCode: code, name: "First" });
    const res = await agent.post("/api/clients").send({ clientCode: code, name: "Second" });
    expect(res.status).toBe(409);
    // cleanup duplicate
    const pool = getPool();
    await pool.execute("DELETE FROM clients WHERE client_code = ?", [code]);
  });

  it("creates a site for the client", async () => {
    siteCode = `ST-${Date.now()}`;
    const res = await agent.post("/api/sites").send({ siteCode, name: "Test Site", clientId });
    expect(res.status).toBe(201);
    siteId = res.body.site.id;
    expect(res.body.site.clientId).toBe(clientId);
    expect(res.body.site.clientName).toBe("Test Client");
    expect(res.body.site.clientCode).toBe(clientCode);
    expect(res.body.site.siteCode).toBe(siteCode);
  });

  it("rejects site with invalid client", async () => {
    const res = await agent.post("/api/sites").send({ siteCode: `BAD-${Date.now()}`, name: "Bad", clientId: 999999 });
    expect(res.status).toBe(400);
  });

  it("lists clients and sites with resolved client fields", async () => {
    const clients = await agent.get("/api/clients");
    expect(clients.status).toBe(200);
    const sites = await agent.get(`/api/sites?clientId=${clientId}`);
    expect(sites.status).toBe(200);
    expect(sites.body.items.length).toBeGreaterThan(0);
    expect(sites.body.items[0].clientName).toBe("Test Client");
    expect(sites.body.items[0].clientCode).toBe(clientCode);

    const filtered = await agent.get(`/api/sites?siteName=Test Site&clientName=Test Client`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.items.some((item: { id: number }) => item.id === siteId)).toBe(true);
  });

  it("returns site profile, client options and scoped analytics", async () => {
    const profile = await agent.get(`/api/sites/${siteId}/profile`);
    expect(profile.status).toBe(200);
    expect(profile.body.profile.site.id).toBe(siteId);
    expect(profile.body.profile.site.clientName).toBe("Test Client");
    expect(profile.body.profile.analytics).toBeTypeOf("object");
    expect(profile.body.profile.capabilities).toBeTypeOf("object");

    const options = await agent.get("/api/sites/clients");
    expect(options.status).toBe(200);
    expect(options.body.items.some((item: { id: number }) => item.id === clientId)).toBe(true);
  });

  it("validates geofence pairs and stores configured coordinates", async () => {
    const invalid = await agent.post("/api/sites").send({
      siteCode: `GEO-${Date.now()}`,
      name: "Invalid geofence",
      clientId,
      latitude: 18.5204
    });
    expect(invalid.status).toBe(400);

    const updated = await agent.put(`/api/sites/${siteId}`).send({
      latitude: 18.5204,
      longitude: 73.8567,
      geofenceRadiusMeters: 150
    });
    expect(updated.status).toBe(200);
    expect(updated.body.site.latitude).toBe(18.5204);
    expect(updated.body.site.longitude).toBe(73.8567);
    expect(updated.body.site.geofenceRadiusMeters).toBe(150);

    const geofenced = await agent.get("/api/sites?geofenced=true");
    expect(geofenced.status).toBe(200);
    expect(geofenced.body.items.some((item: { id: number }) => item.id === siteId)).toBe(true);
  });

  it("deactivates client and site", async () => {
    const siteRes = await agent.patch(`/api/sites/${siteId}/status`).send({ isActive: false });
    expect(siteRes.status).toBe(200);
    expect(siteRes.body.site.isActive).toBe(false);
    const clientRes = await agent.patch(`/api/clients/${clientId}/status`).send({ isActive: false });
    expect(clientRes.status).toBe(200);
    expect(clientRes.body.client.isActive).toBe(false);
  });
});
