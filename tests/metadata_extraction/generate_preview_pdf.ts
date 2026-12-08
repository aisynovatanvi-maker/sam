import PDFDocument from "pdfkit";
import { readFileSync, createWriteStream } from "node:fs";
import { join } from "node:path";

const data = JSON.parse(readFileSync("tests/metadata_extraction/results/metadata_extraction_results.json", "utf8"));
const imgs = data.images;

const doc = new PDFDocument({ size: "A4", margin: 40 });
const stream = createWriteStream("tests/metadata_extraction/results/metadata_report_preview.pdf");
doc.pipe(stream);

doc.fontSize(16).fillColor("#1e3a8a").text("SAM Inspection Photograph & Metadata Report Preview", { align: "center" });
doc.fontSize(10).fillColor("#6b7280").text(`Site Audit Management — ${imgs.length} screenshots, no EXIF metadata`, { align: "center" });
doc.moveDown(1);

for (let i = 0; i < imgs.length; i++) {
  const im = imgs[i];
  doc.fontSize(12).fillColor("#1f2937").text(`Photograph ${String(i + 1).padStart(2, "0")}`, { bold: true });
  doc.moveDown(0.3);

  const imgPath = join("tests/metadata_extraction/samples", im.fileName);
  try {
    doc.image(imgPath, { width: 200, height: 120, fit: [200, 120] });
  } catch {
    doc.text("[Image could not be embedded]", { color: "red" });
  }
  doc.moveDown(0.3);

  const meta = [
    ["File name", im.fileName],
    ["Capture date/time", "Not available"],
    ["Device", "Not available"],
    ["EXIF GPS", "Not available"],
    ["Image dimensions", `${im.imageWidth} x ${im.imageHeight}`],
    ["Upload date/time", im.processingTime + " (test run)"],
    ["SHA-256", im.sha256Hash],
    ["Verification status", "Metadata unavailable"]
  ];

  for (const [label, value] of meta) {
    doc.fontSize(9).fillColor("#374151").text(`${label}: `, { continued: true });
    doc.fillColor("#1f2937").text(value);
  }
  doc.moveDown(0.8);
}

doc.end();
stream.on("finish", () => console.log("PDF written."));