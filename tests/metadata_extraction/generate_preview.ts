import { readFileSync, writeFileSync } from "node:fs";

const data = JSON.parse(readFileSync("tests/metadata_extraction/results/metadata_extraction_results.json", "utf8"));
const imgs = data.images;

let rows = "";
for (let i = 0; i < imgs.length; i++) {
  const im = imgs[i];
  const num = String(i + 1).padStart(2, "0");
  rows += `<div class="photo-block">
  <div class="photo-header">Photograph ${num}</div>
  <div class="photo-body">
    <img class="photo-img" src="../samples/${encodeURIComponent(im.fileName)}" alt="${im.fileName}" />
    <table class="meta-table">
      <tr><td>File name</td><td>${im.fileName}</td></tr>
      <tr><td>Capture date/time</td><td>Not available</td></tr>
      <tr><td>Device</td><td>Not available</td></tr>
      <tr><td>EXIF GPS</td><td>Not available</td></tr>
      <tr><td>Image dimensions</td><td>${im.imageWidth} x ${im.imageHeight}</td></tr>
      <tr><td>Upload date/time</td><td>${im.processingTime} (test run)</td></tr>
      <tr><td>SHA-256</td><td class="hash">${im.sha256Hash}</td></tr>
      <tr><td>Verification status</td><td class="status-unverified">Metadata unavailable</td></tr>
    </table>
  </div>
</div>
`;
}

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>SAM Inspection Photograph &amp; Metadata Report Preview</title>
<style>
body { font-family: "Segoe UI", Arial, sans-serif; background: #fff; color: #1f2937; margin: 0; padding: 20px; }
h1 { font-size: 1.4rem; margin: 0 0 4px; color: #1e3a8a; }
.subtitle { color: #6b7280; font-size: 0.9rem; margin: 0 0 20px; }
.photo-block { border: 1px solid #e5e7eb; border-radius: 8px; margin-bottom: 20px; overflow: hidden; page-break-inside: avoid; }
.photo-header { background: #f3f6fb; padding: 8px 12px; font-weight: 700; font-size: 0.95rem; border-bottom: 1px solid #e5e7eb; }
.photo-body { display: flex; flex-wrap: wrap; gap: 12px; padding: 12px; align-items: flex-start; }
.photo-img { max-width: 280px; max-height: 200px; object-fit: contain; border: 1px solid #e5e7eb; border-radius: 6px; background: #f9fafb; }
.meta-table { flex: 1; min-width: 260px; border-collapse: collapse; font-size: 0.85rem; }
.meta-table td { padding: 4px 8px; border-bottom: 1px solid #f3f6fb; vertical-align: top; }
.meta-table td:first-child { font-weight: 600; width: 160px; color: #374151; }
.meta-table td:last-child { color: #1f2937; word-break: break-all; }
.status-unverified { color: #ca8a04; font-weight: 600; }
.hash { font-family: monospace; font-size: 0.75rem; }
@media print { .photo-block { page-break-inside: avoid; } body { padding: 10px; } }
</style>
</head>
<body>
<h1>SAM Inspection Photograph &amp; Metadata Report Preview</h1>
<p class="subtitle">Site Audit Management — Photograph Evidence Table (${imgs.length} screenshots, no EXIF metadata)</p>
${rows}
</body>
</html>`;

writeFileSync("tests/metadata_extraction/results/metadata_report_preview.html", html);
console.log("Written. Images:", imgs.length);