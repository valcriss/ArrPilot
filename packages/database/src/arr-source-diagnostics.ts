import type { CustomSourceReadAuthorization } from "./web-business-role-contract.mjs";
import { readScheduledDiagnosticsSnapshot } from "./arr-scheduled-diagnostics.js";
import type { ScheduledDiagnostics } from "./arr-scheduled-diagnostics-types.js";
import { readSourceIncidentsSnapshot } from "./arr-incident-centre.js";
import type { SourceIncidentReport } from "./arr-incident-centre-types.js";
import type { DatabaseSync } from "node:sqlite";
import { withArrConnectionRead as read } from "./arr-active-connection.js";
import {
  readHealthHistorySnapshot,
  readVisibleActivation,
} from "./arr-health-observation.js";
import { readDownloadObservationsSnapshot } from "./arr-download-observation.js";
import type { HealthHistory } from "./arr-health-types.js";
import type { DownloadObservationReport } from "./arr-download-types.js";

export type SourceDiagnosticEvidence = {
  health: HealthHistory;
  downloads: DownloadObservationReport;
};

const sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
function evidenceSnapshot(
  db: DatabaseSync,
  actor: string,
  source: string,
  now: number,
  days: 1 | 7 = 1,
  customRead?: CustomSourceReadAuthorization,
): SourceDiagnosticEvidence | null {
  if (
    !readVisibleActivation(
      db,
      actor,
      source,
      ["diagnostics:read", "health:read", "downloads:read", "history:read"],
      customRead,
    )
  )
    return null;
  const health = readHealthHistorySnapshot(
    db,
    actor,
    source,
    days,
    now,
    undefined,
    customRead,
  );
  const downloads = readDownloadObservationsSnapshot(
    db,
    actor,
    source,
    days,
    now,
    customRead,
  );
  return health && downloads ? { health, downloads } : null;
}
/** Up to eight independently grant-checked sources, read in a single SQLite snapshot.
 * No lookup for sources omitted by the OAuth restriction at the caller. */
export function readSourceDiagnosticEvidenceGroupUnderLease(
  file: string,
  actor: string,
  sources: readonly string[],
) {
  if (
    typeof actor !== "string" ||
    !Array.isArray(sources) ||
    sources.length < 1 ||
    sources.length > 8 ||
    new Set(sources).size !== sources.length ||
    sources.some((s) => typeof s !== "string" || !sourcePattern.test(s))
  )
    return null;
  return read(file, (db) => {
    const observedAtMs = Date.now();
    const items = sources.flatMap((source) => {
      const evidence = evidenceSnapshot(db, actor, source, observedAtMs);
      return evidence ? [{ source, evidence }] : [];
    });
    return items.length ? { observedAtMs, items } : null;
  });
}
/** One read transaction and one clock for both reports. Denial or malformed
 * stored evidence fails closed; an authorized empty report remains explicit. */
export function readSourceDiagnosticEvidenceUnderLease(
  file: string,
  actor: string,
  source: string,
  customRead?: CustomSourceReadAuthorization,
): SourceDiagnosticEvidence | null {
  if (
    typeof actor !== "string" ||
    typeof source !== "string" ||
    !/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(source)
  )
    return null;
  return read(file, (db) =>
    evidenceSnapshot(db, actor, source, Date.now(), 1, customRead),
  );
}

export type SourceDiagnosticReportEvidence = {
  current: SourceDiagnosticEvidence;
  period: SourceDiagnosticEvidence;
  incidents: SourceIncidentReport;
  scheduled: ScheduledDiagnostics;
};
/** Current and period observations plus retained incident episodes from one
 * SQLite snapshot, with a single authorization/activation/clock basis. */
export function readSourceDiagnosticReportUnderLease(
  file: string,
  actor: string,
  source: string,
  days: 1 | 7,
): SourceDiagnosticReportEvidence | null {
  if (
    typeof actor !== "string" ||
    typeof source !== "string" ||
    !sourcePattern.test(source) ||
    ![1, 7].includes(days)
  )
    return null;
  return read(file, (db) => {
    const now = Date.now();
    const current = evidenceSnapshot(db, actor, source, now, 1);
    if (!current) return null;
    const period =
      days === 1 ? current : evidenceSnapshot(db, actor, source, now, days);
    const incidents = readSourceIncidentsSnapshot(db, actor, source, days, now);
    const scheduled = readScheduledDiagnosticsSnapshot(db, actor, source, now);
    return period && incidents && scheduled
      ? { current, period, incidents, scheduled }
      : null;
  });
}
