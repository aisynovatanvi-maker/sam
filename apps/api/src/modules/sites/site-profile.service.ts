import { getPool } from "../../db/pool.js";
import { getSiteById, type SiteRecord } from "./sites.service.js";

export type ProfileRow = Record<string, unknown>;

export interface SiteProfileCapabilities {
  assignments: boolean;
  visits: boolean;
  attendance: boolean;
  inspections: boolean;
  findings: boolean;
  correctiveActions: boolean;
  reports: boolean;
  map: boolean;
}

export interface SiteAnalytics {
  totalVisits: number;
  upcomingVisits: number;
  completedVisits: number;
  ongoingInspections: number;
  completedInspections: number;
  pendingReports: number;
  openFindings: number;
  overdueCorrectiveActions: number;
}

export interface SiteProfile {
  site: SiteRecord;
  analytics: SiteAnalytics;
  assignments: ProfileRow[];
  visits: ProfileRow[];
  attendance: {
    checkIns: ProfileRow[];
    checkOuts: ProfileRow[];
    evidenceReferences: ProfileRow[];
  };
  inspections: ProfileRow[];
  findings: ProfileRow[];
  correctiveActions: ProfileRow[];
  reports: ProfileRow[];
  activityHistory: ProfileRow[];
  capabilities: SiteProfileCapabilities;
  generatedAt: string;
}

type DbValue = string | number | boolean | Date | Buffer | null;

async function queryRows(sql: string, values: DbValue[] = []): Promise<ProfileRow[]> {
  const pool = getPool();
  const [rows] = await pool.execute(sql, values);
  return rows as ProfileRow[];
}

function asNumber(value: unknown): number {
  return Number(value ?? 0);
}

export async function getSiteAnalytics(siteId: number): Promise<SiteAnalytics> {
  const rows = await queryRows(
    `SELECT
       (SELECT COUNT(*) FROM site_visits WHERE site_id = ?) AS totalVisits,
       (SELECT COUNT(*) FROM site_visits WHERE site_id = ? AND status = 'scheduled') AS upcomingVisits,
       (SELECT COUNT(*) FROM site_visits WHERE site_id = ? AND status = 'completed') AS completedVisits,
       (SELECT COUNT(*) FROM inspections WHERE site_id = ? AND status IN ('draft', 'amended')) AS ongoingInspections,
       (SELECT COUNT(*) FROM inspections WHERE site_id = ? AND status = 'submitted' AND submitted_at IS NOT NULL) AS completedInspections,
       (SELECT COUNT(*) FROM reports WHERE site_id = ? AND status <> 'issued') AS pendingReports,
       (SELECT COUNT(*) FROM findings f JOIN inspections i ON i.id = f.inspection_id
          WHERE i.site_id = ? AND f.status IN ('open', 'in_progress', 'resolved_pending_verification')) AS openFindings,
       (SELECT COUNT(*) FROM corrective_actions ca JOIN findings f ON f.id = ca.finding_id JOIN inspections i ON i.id = f.inspection_id
          WHERE i.site_id = ? AND ca.target_date < CURDATE()
            AND ca.status IN ('open', 'in_progress', 'completed_pending_verification')) AS overdueCorrectiveActions`,
    [siteId, siteId, siteId, siteId, siteId, siteId, siteId, siteId]
  );
  const row = rows[0] ?? {};
  return {
    totalVisits: asNumber(row.totalVisits),
    upcomingVisits: asNumber(row.upcomingVisits),
    completedVisits: asNumber(row.completedVisits),
    ongoingInspections: asNumber(row.ongoingInspections),
    completedInspections: asNumber(row.completedInspections),
    pendingReports: asNumber(row.pendingReports),
    openFindings: asNumber(row.openFindings),
    overdueCorrectiveActions: asNumber(row.overdueCorrectiveActions)
  };
}

export async function getSiteProfile(
  siteId: number,
  capabilities: SiteProfileCapabilities
): Promise<SiteProfile | null> {
  const site = await getSiteById(siteId);
  if (!site) return null;

  const [assignments, visits, checkIns, checkOuts, evidenceReferences, inspections, findings, correctiveActions, reports, activityHistory] = await Promise.all([
    capabilities.assignments ? queryRows(
      `SELECT sa.id AS assignmentId, sa.employee_id AS employeeId, sa.status,
              sa.effective_from AS effectiveFrom, sa.effective_to AS effectiveTo, sa.created_at AS createdAt,
              e.employee_code AS employeeCode, e.full_name AS auditorName,
              s.name AS siteName, s.site_code AS siteCode, c.name AS clientName,
              (SELECT COUNT(*) FROM site_visits sv WHERE sv.assignment_id = sa.id) AS assignedVisits
       FROM site_assignments sa
       JOIN employees e ON e.id = sa.employee_id
       JOIN sites s ON s.id = sa.site_id
       LEFT JOIN clients c ON c.id = s.client_id
       WHERE sa.site_id = ?
       ORDER BY sa.status ASC, sa.created_at DESC`,
      [siteId]
    ) : Promise.resolve([]),
    capabilities.visits ? queryRows(
      `SELECT sv.id AS visitId, sv.site_id AS siteId, sv.employee_id AS employeeId,
              sv.assignment_id AS assignmentId, sv.planned_start AS plannedStart,
              sv.planned_end AS plannedEnd, sv.actual_start AS actualStart, sv.actual_end AS actualEnd,
              sv.status, sv.purpose, sv.notes, sv.created_at AS createdAt,
              e.full_name AS auditorName, e.employee_code AS employeeCode,
              s.name AS siteName, s.site_code AS siteCode, COALESCE(c.name, 'Client record unavailable') AS clientName
       FROM site_visits sv
       JOIN sites s ON s.id = sv.site_id
       LEFT JOIN clients c ON c.id = s.client_id
       JOIN employees e ON e.id = sv.employee_id
       WHERE sv.site_id = ?
       ORDER BY sv.planned_start DESC`,
      [siteId]
    ) : Promise.resolve([]),
    capabilities.attendance ? queryRows(
      `SELECT ce.id AS eventId, ce.visit_id AS visitId, ce.employee_id AS employeeId,
              ce.event_type AS eventType, ce.server_recorded_at AS recordedAt,
              ce.latitude, ce.longitude, ce.location_source AS locationSource,
              ce.location_verified AS locationVerified, ce.geofence_status AS geofenceStatus,
              e.full_name AS auditorName,
              (SELECT COUNT(*) FROM evidence_files ef WHERE ef.checkin_event_id = ce.id) AS evidenceCount
       FROM checkin_events ce
       JOIN site_visits sv ON sv.id = ce.visit_id
       JOIN employees e ON e.id = ce.employee_id
       WHERE sv.site_id = ? AND ce.event_type = 'check_in'
       ORDER BY ce.server_recorded_at DESC`,
      [siteId]
    ) : Promise.resolve([]),
    capabilities.attendance ? queryRows(
      `SELECT ce.id AS eventId, ce.visit_id AS visitId, ce.employee_id AS employeeId,
              ce.event_type AS eventType, ce.server_recorded_at AS recordedAt,
              ce.latitude, ce.longitude, ce.location_source AS locationSource,
              ce.location_verified AS locationVerified, ce.geofence_status AS geofenceStatus,
              e.full_name AS auditorName,
              (SELECT COUNT(*) FROM evidence_files ef WHERE ef.checkin_event_id = ce.id) AS evidenceCount
       FROM checkin_events ce
       JOIN site_visits sv ON sv.id = ce.visit_id
       JOIN employees e ON e.id = ce.employee_id
       WHERE sv.site_id = ? AND ce.event_type = 'check_out'
       ORDER BY ce.server_recorded_at DESC`,
      [siteId]
    ) : Promise.resolve([]),
    capabilities.attendance && capabilities.findings ? queryRows(
      `SELECT ef.id AS evidenceFileId, ef.original_filename AS originalFilename,
              ef.content_type AS contentType, ef.sha256_hash AS sha256Hash, ef.created_at AS createdAt,
              ce.id AS checkinEventId, ce.event_type AS eventType, sv.id AS visitId,
              (SELECT COUNT(*) FROM inspection_evidence ie WHERE ie.evidence_file_id = ef.id) AS referenceCount
       FROM evidence_files ef
       JOIN checkin_events ce ON ce.id = ef.checkin_event_id
       JOIN site_visits sv ON sv.id = ce.visit_id
       WHERE sv.site_id = ?
       ORDER BY ef.created_at DESC`,
      [siteId]
    ) : Promise.resolve([]),
    capabilities.inspections ? queryRows(
      `SELECT i.id AS inspectionId, i.visit_id AS visitId, i.status, i.inspection_date AS inspectionDate,
              i.summary, i.submitted_at AS submittedAt, i.created_at AS createdAt,
              e.full_name AS auditorName
       FROM inspections i JOIN employees e ON e.id = i.employee_id
       WHERE i.site_id = ? ORDER BY i.inspection_date DESC`,
      [siteId]
    ) : Promise.resolve([]),
    capabilities.findings ? queryRows(
      `SELECT f.id AS findingId, f.inspection_id AS inspectionId, f.title, f.description,
              f.severity, f.status, f.manual_status AS manualStatus, f.created_at AS createdAt,
              (SELECT COUNT(*) FROM corrective_actions ca WHERE ca.finding_id = f.id) AS correctiveActionCount
       FROM findings f JOIN inspections i ON i.id = f.inspection_id
       WHERE i.site_id = ? ORDER BY f.created_at DESC`,
      [siteId]
    ) : Promise.resolve([]),
    capabilities.correctiveActions ? queryRows(
      `SELECT ca.id AS correctiveActionId, ca.finding_id AS findingId, ca.action_text AS actionText,
              ca.status, ca.target_date AS targetDate, ca.completed_at AS completedAt,
              ca.verified_at AS verifiedAt, ca.created_at AS createdAt, f.title AS findingTitle
       FROM corrective_actions ca
       JOIN findings f ON f.id = ca.finding_id
       JOIN inspections i ON i.id = f.inspection_id
       WHERE i.site_id = ? ORDER BY ca.created_at DESC`,
      [siteId]
    ) : Promise.resolve([]),
    capabilities.reports ? queryRows(
      `SELECT r.id AS reportId, r.report_number AS reportNumber, r.status, r.created_at AS createdAt,
              r.updated_at AS updatedAt,
              (SELECT MAX(rr.revision_number) FROM report_revisions rr WHERE rr.report_id = r.id) AS revisionNumber
       FROM reports r WHERE r.site_id = ? ORDER BY r.created_at DESC`,
      [siteId]
    ) : Promise.resolve([]),
    queryRows(
      `SELECT ae.id AS eventId, ae.event_type AS eventType, ae.target_type AS targetType,
              ae.target_id AS targetId, ae.metadata, ae.occurred_at AS occurredAt,
              u.email AS actorEmail
       FROM audit_events ae LEFT JOIN users u ON u.id = ae.actor_user_id
       WHERE (ae.target_type = 'site' AND ae.target_id = ?)
          OR (ae.target_type = 'site_assignment' AND ae.target_id IN (SELECT sa.id FROM site_assignments sa WHERE sa.site_id = ?))
          OR (ae.target_type = 'site_visit' AND ae.target_id IN (SELECT sv.id FROM site_visits sv WHERE sv.site_id = ?))
          OR (ae.target_type = 'inspection' AND ae.target_id IN (SELECT i.id FROM inspections i WHERE i.site_id = ?))
          OR (ae.target_type = 'finding' AND ae.target_id IN (SELECT f.id FROM findings f JOIN inspections i ON i.id = f.inspection_id WHERE i.site_id = ?))
          OR (ae.target_type = 'corrective_action' AND ae.target_id IN (
               SELECT ca.id FROM corrective_actions ca JOIN findings f ON f.id = ca.finding_id JOIN inspections i ON i.id = f.inspection_id WHERE i.site_id = ?))
          OR (ae.target_type = 'report' AND ae.target_id IN (SELECT r.id FROM reports r WHERE r.site_id = ?))
       ORDER BY ae.occurred_at DESC LIMIT 200`,
      [siteId, siteId, siteId, siteId, siteId, siteId, siteId]
    )
  ]);

  return {
    site,
    analytics: await getSiteAnalytics(siteId),
    assignments,
    visits,
    attendance: { checkIns, checkOuts, evidenceReferences },
    inspections,
    findings,
    correctiveActions,
    reports,
    activityHistory,
    capabilities,
    generatedAt: new Date().toISOString()
  };
}
