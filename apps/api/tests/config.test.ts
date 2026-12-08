import { describe, it, expect } from "vitest";
import { env } from "../src/config/env.js";
import { loadDatabaseConfig } from "../src/db/config.js";

describe("API configuration", () => {
  it("defaults HOST to 127.0.0.1", () => {
    // HOST is optional with a safe local default.
    expect(env.HOST).toBe("127.0.0.1");
  });

});

describe("database configuration", () => {
  it("loads the configured SAM database", () => {
    const config = loadDatabaseConfig();
    expect(config.database).toBe("sam_dev");
    expect(config.host).toBe("127.0.0.1");
    expect(config.user).toBe("sam_dev");
  });
});
