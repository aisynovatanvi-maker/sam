import { mkdir, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { env } from "../config/env.js";

export function getUploadRoot(): string {
  return path.resolve(process.cwd(), env.UPLOAD_DIR);
}

export async function storeEvidenceFile(storageKey: string, buffer: Buffer): Promise<void> {
  const fullPath = path.join(getUploadRoot(), storageKey);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, buffer);
}

export function resolveEvidencePath(storageKey: string): string {
  const root = getUploadRoot();
  const fullPath = path.resolve(root, storageKey);
  if (fullPath !== root && !fullPath.startsWith(root + path.sep)) {
    throw new Error("Invalid storage key.");
  }
  return fullPath;
}

/** Best-effort removal of an uploaded file. Used to avoid orphans when a DB write fails. */
export async function removeStoredFile(storageKey: string): Promise<void> {
  try {
    await unlink(resolveEvidencePath(storageKey));
  } catch {
    // File may not exist; nothing else to clean up.
  }
}
