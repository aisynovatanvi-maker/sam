import { describe, it, expect } from "vitest";
import { discoverMigrations } from "../src/db/migrations.js";
import path from "node:path";

describe("migration discovery", () => {
  it("discovers SQL migrations in sorted order", async () => {
    const dir = path.resolve(process.cwd(), "../../database/migrations");
    const migrations = await discoverMigrations(dir);
    const names = migrations.map((m) => m.name);
    expect(names.length).toBeGreaterThanOrEqual(2);
    expect(names).toEqual([...names].sort());
    expect(names[0]).toMatch(/^001_/);
  });
});
