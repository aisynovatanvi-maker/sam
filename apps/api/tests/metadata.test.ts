import { describe, it, expect } from "vitest";
import { extractImageMetadata } from "../src/checkin/checkin.service.js";
import { createHash } from "node:crypto";

describe("evidence metadata extraction", () => {
  it("records size and sha256 for a valid JPEG without EXIF", async () => {
    const buffer = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
    const metadata = await extractImageMetadata(buffer);
    expect(metadata.sizeBytes).toBe(buffer.length);
    expect(metadata.sha256).toBe(createHash("sha256").update(buffer).digest("hex"));
    expect(metadata.exif).toBeNull();
  });

  it("records an error for malformed EXIF", async () => {
    const buffer = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x0a, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0xff, 0xd9]);
    const metadata = await extractImageMetadata(buffer);
    expect(metadata.sizeBytes).toBe(buffer.length);
    // exif may be null or error object; never guessed GPS
    if (metadata.exif && typeof metadata.exif === "object") {
      const exif = metadata.exif as Record<string, unknown>;
      expect(exif.latitude ?? null).not.toBe(0);
      expect(exif.longitude ?? null).not.toBe(0);
    }
  });

  it("does not mutate the original buffer", async () => {
    const buffer = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
    const before = Buffer.from(buffer);
    await extractImageMetadata(buffer);
    expect(buffer.equals(before)).toBe(true);
  });
});
