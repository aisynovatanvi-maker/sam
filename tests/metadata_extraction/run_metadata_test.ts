// SAM Metadata Extraction Test Runner
// Imports and uses the ACTUAL production extraction function from checkin.service.ts
// Does NOT write to the database or create inspection records.

import { extractImageMetadata } from "../../apps/api/src/checkin/checkin.service.js";
import { createHash } from "node:crypto";
import { readdir, readFile, stat, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const SAMPLES_DIR = path.resolve("tests/metadata_extraction/samples");
const RESULTS_DIR = path.resolve("tests/metadata_extraction/results");

const SUPPORTED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

interface TestResult {
  fileName: string;
  fileFormat: string;
  mimeType: string;
  fileSize: number;
  imageWidth: number | null;
  imageHeight: number | null;
  exifCaptureDateTime: string | null;
  cameraMake: string | null;
  cameraModel: string | null;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  imageOrientation: string | number | null;
  software: string | null;
  sha256Hash: string;
  independentSha256: string;
  hashMatch: boolean;
  fileModificationTime: string;
  extractionStatus: "success" | "error" | "no_exif";
  missingFields: string[];
  extractionError: string | null;
  processingTime: string;
}

async function main() {
  console.log("SAM Metadata Extraction Test Runner");
  console.log("==================================");
  console.log(`Samples directory: ${SAMPLES_DIR}`);
  console.log("");

  let files: string[];
  try {
    files = await readdir(SAMPLES_DIR);
  } catch {
    console.error("Cannot read samples directory.");
    process.exit(1);
  }

  const imageFiles = files.filter((f) => {
    const ext = path.extname(f).toLowerCase();
    return SUPPORTED_EXTENSIONS.has(ext);
  });

  if (imageFiles.length === 0) {
    console.log("No supported image files found in samples folder.");
    console.log("Place JPEG, PNG or WebP images in: tests/metadata_extraction/samples/");
    console.log("Then re-run this script.");
    // Write empty results
    await mkdir(RESULTS_DIR, { recursive: true });
    await writeFile(path.join(RESULTS_DIR, "metadata_extraction_results.json"), JSON.stringify({ images: [], generatedAt: new Date().toISOString() }, null, 2));
    await writeFile(path.join(RESULTS_DIR, "metadata_extraction_results.csv"), "fileName,fileFormat,mimeType,fileSize,exifCaptureDateTime,cameraMake,cameraModel,gpsLatitude,gpsLongitude,sha256Hash,extractionStatus\n");
    await writeFile(path.join(RESULTS_DIR, "METADATA_TEST_REPORT.md"), "# SAM Metadata Extraction Test Report\n\nNo sample images found. Place images in `tests/metadata_extraction/samples/` and re-run.\n");
    return;
  }

  console.log(`Found ${imageFiles.length} supported image(s).`);
  console.log("");

  const results: TestResult[] = [];

  for (const fileName of imageFiles.sort()) {
    const filePath = path.join(SAMPLES_DIR, fileName);
    const processingStart = new Date().toISOString();

    console.log(`Processing: ${fileName}`);

    let buffer: Buffer;
    let fileStat: { size: number; mtime: Date };
    try {
      buffer = await readFile(filePath);
      const st = await stat(filePath);
      fileStat = { size: st.size, mtime: st.mtime };
    } catch (e) {
      console.error(`  Error reading file: ${e}`);
      results.push({
        fileName, fileFormat: path.extname(fileName), mimeType: "unknown", fileSize: 0,
        imageWidth: null, imageHeight: null, exifCaptureDateTime: null, cameraMake: null,
        cameraModel: null, gpsLatitude: null, gpsLongitude: null, imageOrientation: null,
        software: null, sha256Hash: "", independentSha256: "", hashMatch: false,
        fileModificationTime: "", extractionStatus: "error", missingFields: [],
        extractionError: `File read error: ${e}`, processingTime: processingStart
      });
      continue;
    }

    const ext = path.extname(fileName).toLowerCase();
    const mimeMap: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
    const mimeType = mimeMap[ext] || "application/octet-stream";
    const formatMap: Record<string, string> = { ".jpg": "JPEG", ".jpeg": "JPEG", ".png": "PNG", ".webp": "WebP" };
    const fileFormat = formatMap[ext] || "Unknown";

    // Independent SHA-256
    const independentHash = createHash("sha256").update(buffer).digest("hex");

    // Call the ACTUAL production extraction function
    let metadata: Record<string, unknown>;
    let extractionError: string | null = null;
    try {
      metadata = await extractImageMetadata(buffer);
    } catch (e) {
      metadata = {};
      extractionError = e instanceof Error ? e.message : String(e);
    }

    const exif = (metadata.exif && typeof metadata.exif === "object" && !("error" in (metadata.exif as Record<string, unknown>)))
      ? (metadata.exif as Record<string, unknown>) : null;

    const missingFields: string[] = [];
    if (!exif) missingFields.push("EXIF metadata");
    else {
      if (!exif.dateTimeOriginal) missingFields.push("capture date/time");
      if (exif.latitude === null || exif.latitude === undefined) missingFields.push("GPS latitude");
      if (exif.longitude === null || exif.longitude === undefined) missingFields.push("GPS longitude");
      if (!exif.make) missingFields.push("camera manufacturer");
      if (!exif.model) missingFields.push("camera model");
      if (!exif.imageWidth) missingFields.push("image width");
      if (!exif.imageHeight) missingFields.push("image height");
      if (exif.orientation === null || exif.orientation === undefined) missingFields.push("orientation");
    }

    const hashMatch = independentHash === (metadata.sha256 as string);

    let extractionStatus: "success" | "error" | "no_exif" = "success";
    if (extractionError) extractionStatus = "error";
    else if (!exif) extractionStatus = "no_exif";

    const result: TestResult = {
      fileName,
      fileFormat,
      mimeType,
      fileSize: buffer.length,
      imageWidth: (exif?.imageWidth as number) ?? null,
      imageHeight: (exif?.imageHeight as number) ?? null,
      exifCaptureDateTime: exif?.dateTimeOriginal ? String(exif.dateTimeOriginal) : null,
      cameraMake: (exif?.make as string) ?? null,
      cameraModel: (exif?.model as string) ?? null,
      gpsLatitude: (exif?.latitude as number) ?? null,
      gpsLongitude: (exif?.longitude as number) ?? null,
      imageOrientation: exif?.orientation !== undefined ? (exif.orientation as string | number) : null,
      software: null,
      sha256Hash: (metadata.sha256 as string) ?? "",
      independentSha256: independentHash,
      hashMatch,
      fileModificationTime: fileStat.mtime.toISOString(),
      extractionStatus,
      missingFields,
      extractionError,
      processingTime: processingStart
    };

    results.push(result);

    console.log(`  Format: ${fileFormat}, Size: ${buffer.length} bytes`);
    console.log(`  Capture: ${result.exifCaptureDateTime ?? "N/A"}`);
    console.log(`  Device: ${result.cameraMake ?? "N/A"} ${result.cameraModel ?? ""}`);
    console.log(`  GPS: ${result.gpsLatitude ?? "N/A"}, ${result.gpsLongitude ?? "N/A"}`);
    console.log(`  Hash match: ${hashMatch}`);
    console.log(`  Status: ${extractionStatus}${missingFields.length > 0 ? " (missing: " + missingFields.join(", ") + ")" : ""}`);
    console.log("");
  }

  // Write JSON results
  await mkdir(RESULTS_DIR, { recursive: true });
  const jsonOutput = { images: results, generatedAt: new Date().toISOString(), totalImages: results.length };
  await writeFile(path.join(RESULTS_DIR, "metadata_extraction_results.json"), JSON.stringify(jsonOutput, null, 2));

  // Write CSV
  const csvHeader = "fileName,fileFormat,mimeType,fileSize,exifCaptureDateTime,cameraMake,cameraModel,gpsLatitude,gpsLongitude,imageWidth,imageHeight,sha256Hash,hashMatch,extractionStatus,missingFields,processingTime\n";
  const csvRows = results.map((r) =>
    `"${r.fileName}","${r.fileFormat}","${r.mimeType}",${r.fileSize},"${r.exifCaptureDateTime ?? ""}","${r.cameraMake ?? ""}","${r.cameraModel ?? ""}",${r.gpsLatitude ?? ""},${r.gpsLongitude ?? ""},${r.imageWidth ?? ""},${r.imageHeight ?? ""},"${r.sha256Hash}",${r.hashMatch},"${r.extractionStatus}","${r.missingFields.join("; ")}","${r.processingTime}"`
  ).join("\n");
  await writeFile(path.join(RESULTS_DIR, "metadata_extraction_results.csv"), csvHeader + csvRows + "\n");

  // Write Markdown report
  const md = generateMarkdownReport(results);
  await writeFile(path.join(RESULTS_DIR, "METADATA_TEST_REPORT.md"), md);

  console.log("Reports written to tests/metadata_extraction/results/");
}

function generateMarkdownReport(results: TestResult[]): string {
  const lines: string[] = [];
  lines.push("# SAM Metadata Extraction Test Report");
  lines.push("");
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push(`Total images tested: ${results.length}`);
  lines.push("");

  // Summary table
  lines.push("## Summary");
  lines.push("");
  lines.push("| Image | EXIF? | Capture Time | Device | GPS? | Dimensions | Hash (first 12) | Result |");
  lines.push("|---|---|---|---|---|---|---|---|");
  for (const r of results) {
    const exifAvail = r.extractionStatus === "no_exif" ? "No" : "Yes";
    const gpsAvail = r.gpsLatitude !== null ? "Yes" : "No";
    const dims = r.imageWidth && r.imageHeight ? `${r.imageWidth}×${r.imageHeight}` : "N/A";
    lines.push(`| ${r.fileName} | ${exifAvail} | ${r.exifCaptureDateTime ?? "N/A"} | ${r.cameraMake ?? "N/A"} ${r.cameraModel ?? ""} | ${gpsAvail} | ${dims} | ${r.sha256Hash.slice(0, 12)} | ${r.extractionStatus} |`);
  }
  lines.push("");

  // Per-image details
  for (const r of results) {
    lines.push(`## ${r.fileName}`);
    lines.push("");
    lines.push(`- **Format:** ${r.fileFormat}`);
    lines.push(`- **MIME type:** ${r.mimeType}`);
    lines.push(`- **File size:** ${r.fileSize} bytes`);
    lines.push(`- **Image dimensions:** ${r.imageWidth ?? "N/A"} × ${r.imageHeight ?? "N/A"}`);
    lines.push(`- **EXIF capture date/time:** ${r.exifCaptureDateTime ?? "Unavailable"}`);
    lines.push(`- **File modification time:** ${r.fileModificationTime}`);
    lines.push(`- **Camera manufacturer:** ${r.cameraMake ?? "Unavailable"}`);
    lines.push(`- **Camera model:** ${r.cameraModel ?? "Unavailable"}`);
    lines.push(`- **Image orientation:** ${r.imageOrientation ?? "Unavailable"}`);
    lines.push(`- **EXIF GPS latitude:** ${r.gpsLatitude ?? "Unavailable"}`);
    lines.push(`- **EXIF GPS longitude:** ${r.gpsLongitude ?? "Unavailable"}`);
    lines.push(`- **SHA-256 hash:** ${r.sha256Hash}`);
    lines.push(`- **Independent SHA-256:** ${r.independentSha256}`);
    lines.push(`- **Hash match:** ${r.hashMatch ? "Yes" : "No"}`);
    lines.push(`- **Extraction status:** ${r.extractionStatus}`);
    if (r.missingFields.length > 0) {
      lines.push(`- **Missing fields:** ${r.missingFields.join(", ")}`);
    }
    if (r.extractionError) {
      lines.push(`- **Extraction error:** ${r.extractionError}`);
    }
    lines.push(`- **Processing time:** ${r.processingTime}`);
    lines.push("");
    lines.push("---");
    lines.push("");
  }

  return lines.join("\n");
}

void main().catch((e) => { console.error("Fatal:", e); process.exitCode = 1; });
