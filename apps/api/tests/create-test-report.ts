import { getPool, closePool } from "../src/db/pool.js";
import { hashPassword } from "../src/auth/password.js";
import { readFileSync } from "node:fs";
import { uploadInspectionEvidence } from "../src/modules/inspections/inspections.service.js";
import { createReport } from "../src/modules/reports/reports.service.js";

async function main() {
  const pool = getPool();
  const password = "TestReport!2345678";
  const hash = await hashPassword(password);

  const [u] = await pool.execute("INSERT INTO users (email, password_hash, account_status) VALUES (?, ?, 'active')", ["reporttest@sam-test.invalid", hash]);
  const userId = (u as { insertId: number }).insertId;
  const [roleRows] = await pool.execute("SELECT id FROM roles WHERE role_key = 'sam_administrator' LIMIT 1");
  const roleId = (roleRows as Array<{ id: number }>)[0]?.id;
  if (roleId) await pool.execute("INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", [userId, roleId]);

  const [emp] = await pool.execute("INSERT INTO employees (employee_code, full_name, work_email, auditor_eligible, employment_status, user_id, created_by_user_id) VALUES (?, ?, ?, 1, 'active', ?, ?)", [`EMP-${userId}`, "Report Test Auditor", "reporttest@sam-test.invalid", userId, userId]);
  const employeeId = (emp as { insertId: number }).insertId;

  const [c] = await pool.execute("INSERT INTO clients (client_code, name, created_by_user_id) VALUES (?, ?, ?)", [`CLT-${Date.now()}`, "Report Test Client", userId]);
  const clientId = (c as { insertId: number }).insertId;
  const [s] = await pool.execute("INSERT INTO sites (site_code, name, client_id, is_active, created_by_user_id) VALUES (?, ?, ?, 1, ?)", [`SITE-${Date.now()}`, "Report Test Site", clientId, userId]);
  const siteId = (s as { insertId: number }).insertId;

  const [v] = await pool.execute("INSERT INTO site_visits (site_id, employee_id, planned_start, planned_end, status, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, ?, 'completed', ?, ?)", [siteId, employeeId, "2026-12-15 09:00:00", "2026-12-15 11:00:00", userId, userId]);
  const visitId = (v as { insertId: number }).insertId;

  const [ins] = await pool.execute("INSERT INTO inspections (visit_id, site_id, employee_id, status, inspection_date, summary, created_by_user_id, updated_by_user_id) VALUES (?, ?, ?, 'submitted', ?, ?, ?, ?)", [visitId, siteId, employeeId, "2026-12-15 10:00:00", "Test inspection for report", userId, userId]);
  const inspectionId = (ins as { insertId: number }).insertId;

  const [item] = await pool.execute("INSERT INTO inspection_items (inspection_id, description, result, notes, created_by_user_id) VALUES (?, ?, ?, ?, ?)", [inspectionId, "Test observation", "non_compliant", "Test remarks", userId]);
  const itemId = (item as { insertId: number }).insertId;

  const imgBuffer = readFileSync("C:/xampp/htdocs/Site audit management/tests/metadata_extraction/samples/Screenshot 2026-07-07 101717.png");
  const entry = await uploadInspectionEvidence({
    inspectionId,
    inspectionItemId: itemId,
    originalFilename: "test-photo.png",
    mimetype: "image/png",
    buffer: imgBuffer,
    actorUserId: userId,
    captureMethod: "gallery",
    inspectionDate: "2026-12-15 10:00:00"
  });
  console.log("Evidence entry created:", entry.id, "fileId:", entry.evidenceFileId);

  const { report, revision } = await createReport(inspectionId, userId);
  console.log("Report created:", report.reportNumber, "revision:", revision.id);

  console.log("CLEANUP_IDS:", JSON.stringify({ userId, employeeId, clientId, siteId, visitId, inspectionId, itemId, evidenceFileId: entry.evidenceFileId, evidenceEntryId: entry.id, reportId: report.id, revisionId: revision.id }));

  await closePool();
}

void main().catch(async (e) => { console.error("FATAL:", e); await closePool(); process.exitCode = 1; });