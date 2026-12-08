import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { getPool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";
import { env } from "../src/config/env.js";

const hasDb = Boolean(process.env.DB_NAME);

describe.skipIf(!hasDb)("messages integration", () => {
  const app = createApp();
  const managerAgent = request.agent(app);
  const clientAgent = request.agent(app);
  const otherClientAgent = request.agent(app);
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const password = "MessagesPass123!";
  const managerEmail = `msg-mgr-${stamp}@example.com`;
  const clientEmail = `msg-client-${stamp}@example.com`;
  const otherClientEmail = `msg-other-${stamp}@example.com`;
  const managerRoleKey = `msg_mgr_${stamp}`.replace(/-/g, "_");
  const clientRoleKey = `msg_client_${stamp}`.replace(/-/g, "_");
  const conversationIds: number[] = [];
  let managerUserId: number;
  let clientUserId: number;
  let otherClientUserId: number;
  let clientId: number;
  let otherClientId: number;
  let siteId: number;

  type TestAgent = ReturnType<typeof request.agent>;

  function firstRow<T>(rows: T[], label: string): T {
    const row = rows[0];
    if (!row) throw new Error(`${label} not found.`);
    return row;
  }

  async function csrf(agent: TestAgent): Promise<string> {
    const response = await agent.get("/api/auth/csrf-token");
    return String(response.body.csrfToken);
  }

  async function postForm(agent: TestAgent, path: string, fields: Record<string, string>, attachment?: { buffer: Buffer; filename: string }) {
    const token = await csrf(agent);
    let call = agent.post(path).set("X-CSRF-Token", token);
    Object.entries(fields).forEach(([key, value]) => { call = call.field(key, value); });
    if (attachment) call = call.attach("attachment", attachment.buffer, attachment.filename);
    return call;
  }

  async function patchStatus(agent: TestAgent, id: number, status: string) {
    const token = await csrf(agent);
    return agent.patch(`/api/messages/conversations/${id}/status`).set("X-CSRF-Token", token).send({ status });
  }

  async function markRead(agent: TestAgent, id: number) {
    const token = await csrf(agent);
    return agent.post(`/api/messages/conversations/${id}/read`).set("X-CSRF-Token", token);
  }

  beforeAll(async () => {
    const pool = getPool();
    const hash = await hashPassword(password);

    const [clientResult] = await pool.execute("INSERT INTO clients (client_code, name, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?)", [`MC-${stamp}`, "Message Client", 1, 1]);
    clientId = (clientResult as { insertId: number }).insertId;
    const [otherClientResult] = await pool.execute("INSERT INTO clients (client_code, name, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?)", [`MO-${stamp}`, "Other Message Client", 1, 1]);
    otherClientId = (otherClientResult as { insertId: number }).insertId;
    const [siteResult] = await pool.execute("INSERT INTO sites (site_code, name, client_id, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?, ?)", [`MS-${stamp}`, "Message Site", clientId, 1, 1]);
    siteId = (siteResult as { insertId: number }).insertId;

    const [managerResult] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [managerEmail, hash]);
    managerUserId = (managerResult as { insertId: number }).insertId;
    const [clientResultUser] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [clientEmail, hash]);
    clientUserId = (clientResultUser as { insertId: number }).insertId;
    const [otherResultUser] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", [otherClientEmail, hash]);
    otherClientUserId = (otherResultUser as { insertId: number }).insertId;
    await pool.execute("UPDATE users SET client_id = ? WHERE id = ?", [clientId, clientUserId]);
    await pool.execute("UPDATE users SET client_id = ? WHERE id = ?", [otherClientId, otherClientUserId]);

    await pool.execute("INSERT INTO roles (role_key, display_name) VALUES (?, ?)", [managerRoleKey, "Message Test Manager"]);
    await pool.execute("INSERT INTO roles (role_key, display_name) VALUES (?, ?)", [clientRoleKey, "Message Test Client"]);
    const [managerRole] = await pool.execute("SELECT id FROM roles WHERE role_key = ?", [managerRoleKey]);
    const [clientRole] = await pool.execute("SELECT id FROM roles WHERE role_key = ?", [clientRoleKey]);
    const managerRoleId = firstRow(managerRole as Array<{ id: number }>, "Manager role").id;
    const clientRoleId = firstRow(clientRole as Array<{ id: number }>, "Client role").id;
    await pool.execute("INSERT IGNORE INTO permissions (permission_key, description) VALUES ('clients.read', 'View client records')");
    await pool.execute("INSERT IGNORE INTO permissions (permission_key, description) VALUES ('client_portal.read', 'View the client portal')");
    const [clientsRead] = await pool.execute("SELECT id FROM permissions WHERE permission_key = 'clients.read'");
    const [portalRead] = await pool.execute("SELECT id FROM permissions WHERE permission_key = 'client_portal.read'");
    await pool.execute("INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)", [managerRoleId, firstRow(clientsRead as Array<{ id: number }>, "Clients permission").id]);
    await pool.execute("INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)", [clientRoleId, firstRow(portalRead as Array<{ id: number }>, "Portal permission").id]);
    await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [managerUserId, managerRoleId]);
    await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [clientUserId, clientRoleId]);
    await pool.execute("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", [otherClientUserId, clientRoleId]);

    await managerAgent.post("/api/auth/login").send({ email: managerEmail, password });
    const csrfSetupFormanagerAgent = await managerAgent.get("/api/auth/csrf-token");
    managerAgent.set("X-CSRF-Token", csrfSetupFormanagerAgent.body.csrfToken);
    await clientAgent.post("/api/auth/login").send({ email: clientEmail, password });
    const csrfSetupForclientAgent = await clientAgent.get("/api/auth/csrf-token");
    clientAgent.set("X-CSRF-Token", csrfSetupForclientAgent.body.csrfToken);
    await otherClientAgent.post("/api/auth/login").send({ email: otherClientEmail, password });
    const csrfSetupForotherClientAgent = await otherClientAgent.get("/api/auth/csrf-token");
    otherClientAgent.set("X-CSRF-Token", csrfSetupForotherClientAgent.body.csrfToken);
  });

  afterAll(async () => {
    const pool = getPool();
    if (conversationIds.length) {
      const placeholders = conversationIds.map(() => "?").join(",");
      const [attachments] = await pool.execute(`SELECT attachment_path FROM messages WHERE conversation_id IN (${placeholders}) AND attachment_path IS NOT NULL`, conversationIds);
      const uploadDir = path.resolve(process.cwd(), env.UPLOAD_DIR, "messages");
      for (const row of attachments as Array<{ attachment_path: string | null }>) {
        if (!row.attachment_path) continue;
        await fs.promises.unlink(path.join(uploadDir, path.basename(row.attachment_path))).catch(() => undefined);
      }
      await pool.execute(`DELETE FROM notifications WHERE related_type = 'conversation' AND related_id IN (${placeholders})`, conversationIds);
      await pool.execute(`DELETE FROM audit_events WHERE target_type = 'conversation' AND target_id IN (${placeholders})`, conversationIds);
    }
    await pool.execute("DELETE FROM users WHERE id IN (?, ?, ?)", [managerUserId, clientUserId, otherClientUserId]);
    await pool.execute("DELETE FROM roles WHERE role_key IN (?, ?)", [managerRoleKey, clientRoleKey]);
    await pool.execute("DELETE FROM sites WHERE id = ?", [siteId]);
    await pool.execute("DELETE FROM clients WHERE id IN (?, ?)", [clientId, otherClientId]);
  });

  async function createConversation(subject = "General enquiry", body = "Please review the site documents."): Promise<number> {
    const response = await postForm(clientAgent, "/api/messages/conversations", {
      siteId: String(siteId),
      subject,
      body
    });
    expect(response.status).toBe(201);
    const id = Number(response.body.id);
    conversationIds.push(id);
    return id;
  }

  it("creates a client conversation with CSRF and queues manager unread state", async () => {
    const id = await createConversation();
    expect(id).toBeGreaterThan(0);
    const summary = await managerAgent.get("/api/messages/summary");
    expect(summary.status).toBe(200);
    expect(summary.body.unread).toBeGreaterThanOrEqual(1);
    const [rows] = await getPool().execute("SELECT management_unread_count AS count FROM conversations WHERE id = ?", [id]);
    expect(firstRow(rows as Array<{ count: number }>, "Conversation").count).toBe(1);

    const detail = await managerAgent.get(`/api/messages/conversations/${id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.conversation.subject).toBe("General enquiry");
    expect(detail.body.conversation.siteName).toBe("Message Site");
    expect(detail.body.conversation.latestSenderEmail).toBe(clientEmail);
    expect(detail.body.messages[0].senderEmail).toBe(clientEmail);

    const list = await managerAgent.get("/api/messages/conversations").query({ search: "General enquiry" });
    const item = list.body.items.find((entry: { id: number }) => entry.id === id);
    expect(item).toBeTruthy();
    expect(item.subject).toBe("General enquiry");
    expect(item.siteName).toBe("Message Site");
    expect(item.latestSenderEmail).toBe(clientEmail);
  });

  it("supports search, pagination, and details without marking read", async () => {
    const firstId = await createConversation("Searchable subject one", "First searchable body");
    await createConversation("Different subject two", "Second searchable body");
    const search = await managerAgent.get("/api/messages/conversations").query({ search: "Searchable subject one", pageSize: 1 });
    expect(search.status).toBe(200);
    expect(search.body.total).toBeGreaterThanOrEqual(1);
    expect(search.body.items.some((item: { id: number }) => item.id === firstId)).toBe(true);
    expect(search.body.items.length).toBeLessThanOrEqual(1);

    const detail = await managerAgent.get(`/api/messages/conversations/${firstId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.messages.length).toBeGreaterThan(0);
    expect(detail.body.messages[0].hasAttachment).toBe(false);
    expect(detail.body.messages[0].attachmentPath).toBeUndefined();
    const [rows] = await getPool().execute("SELECT management_unread_count AS count FROM conversations WHERE id = ?", [firstId]);
    expect(firstRow(rows as Array<{ count: number }>, "Conversation").count).toBe(1);

    const read = await markRead(managerAgent, firstId);
    expect(read.status).toBe(200);
    const [afterRead] = await getPool().execute("SELECT management_unread_count AS count FROM conversations WHERE id = ?", [firstId]);
    expect(firstRow(afterRead as Array<{ count: number }>, "Conversation").count).toBe(0);
  });

  it("allows management replies, notifies the client, and increments client unread", async () => {
    const id = await createConversation("Reply subject", "Initial client message");
    const reply = await postForm(managerAgent, `/api/messages/conversations/${id}/messages`, { body: "Management reply body" });
    expect(reply.status).toBe(201);
    expect(reply.body.message.body).toBe("Management reply body");
    expect(reply.body.message.senderRole).toBe("management");
    expect(reply.body.message.senderEmail).toBe(managerEmail);
    expect(reply.body.message.attachmentPath).toBeUndefined();
    const [rows] = await getPool().execute("SELECT client_unread_count AS count FROM conversations WHERE id = ?", [id]);
    expect(firstRow(rows as Array<{ count: number }>, "Conversation").count).toBe(1);
    const [notifications] = await getPool().execute(
      "SELECT id FROM notifications WHERE user_id = ? AND related_type = 'conversation' AND related_id = ? AND dedupe_key LIKE ?",
      [clientUserId, id, "message:sent:%"]
    );
    expect((notifications as Array<{ id: number }>).length).toBe(1);

    const clientDetail = await clientAgent.get(`/api/messages/conversations/${id}`);
    expect(clientDetail.body.conversation.latestSenderEmail).toBe(managerEmail);
    expect(clientDetail.body.messages.some((message: { body: string }) => message.body === "Management reply body")).toBe(true);
    await markRead(clientAgent, id);
    const [afterRead] = await getPool().execute("SELECT client_unread_count AS count FROM conversations WHERE id = ?", [id]);
    expect(firstRow(afterRead as Array<{ count: number }>, "Conversation").count).toBe(0);
  });

  it("validates status transitions and records audit history", async () => {
    const id = await createConversation("Status subject", "Status body");
    const inProgress = await patchStatus(managerAgent, id, "in_progress");
    expect(inProgress.status).toBe(200);
    const resolved = await patchStatus(managerAgent, id, "resolved");
    expect(resolved.status).toBe(200);
    const invalid = await patchStatus(managerAgent, id, "in_progress");
    expect(invalid.status).toBe(409);
    const [rows] = await getPool().execute(
      "SELECT event_type FROM audit_events WHERE target_type = 'conversation' AND target_id = ? AND event_type = 'message.status_changed'",
      [id]
    );
    expect((rows as Array<{ event_type: string }>).length).toBe(2);
  });

  it("prevents clients from accessing another client's conversation", async () => {
    const id = await createConversation("Private subject", "Private body");
    const detail = await otherClientAgent.get(`/api/messages/conversations/${id}`);
    expect(detail.status).toBe(404);
    const reply = await postForm(otherClientAgent, `/api/messages/conversations/${id}/messages`, { body: "Should be forbidden" });
    expect(reply.status).toBe(404);
  });

  it("validates attachment types and serves attachments only to authorized participants", async () => {
    const rejected = await postForm(clientAgent, "/api/messages/conversations", {
      subject: "Bad attachment",
      body: "This should be rejected"
    }, { buffer: Buffer.from("MZ"), filename: "unsafe.exe" });
    expect(rejected.status).toBe(400);

    const id = await createConversation("Attachment subject", "Attachment body");
    const uploaded = await postForm(clientAgent, `/api/messages/conversations/${id}/messages`, {
      body: "Please find the note attached."
    }, { buffer: Buffer.from("message attachment test"), filename: "note.txt" });
    expect(uploaded.status).toBe(201);
    const detail = await clientAgent.get(`/api/messages/conversations/${id}`);
    const attachmentMessage = detail.body.messages.find((message: { hasAttachment: boolean }) => message.hasAttachment);
    expect(attachmentMessage).toBeTruthy();

    const ownerDownload = await clientAgent.get(`/api/messages/attachments/${attachmentMessage.id}`);
    expect(ownerDownload.status).toBe(200);
    expect(ownerDownload.headers["content-disposition"]).toMatch(/^inline; filename="note\.txt"$/);
    const forbiddenDownload = await otherClientAgent.get(`/api/messages/attachments/${attachmentMessage.id}`);
    expect(forbiddenDownload.status).toBe(404);

    const zipUpload = await postForm(clientAgent, `/api/messages/conversations/${id}/messages`, {
      body: "Please find the archive attached."
    }, { buffer: Buffer.from("PK\x03\x04attachment test"), filename: "notes.zip" });
    expect(zipUpload.status).toBe(201);
    const zipDetail = await clientAgent.get(`/api/messages/conversations/${id}`);
    const zipMessage = zipDetail.body.messages.find((message: { attachmentName: string | null }) => message.attachmentName === "notes.zip");
    expect(zipMessage).toBeTruthy();
    const zipDownload = await clientAgent.get(`/api/messages/attachments/${zipMessage.id}`);
    expect(zipDownload.status).toBe(200);
    expect(zipDownload.headers["content-disposition"]).toMatch(/^attachment; filename="notes\.zip"$/);
  });
});
