import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

describe("API health", () => {
  it("GET /api/health returns ok", async () => {
    const app = createApp();
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.service).toBe("Site Audit Management");
    expect(typeof res.body.timestamp).toBe("string");
  });

  it("GET /unknown returns 404", async () => {
    const app = createApp();
    const res = await request(app).get("/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("GET /auditor/inspections/:id from a browser redirects to the web app", async () => {
    const app = createApp();
    const res = await request(app).get("/auditor/inspections/151").set("Accept", "text/html");
    expect(res.status).toBe(302);
    expect(res.headers.location).toMatch(/\/auditor\/inspections\/151$/);
  });
});
