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
): SourceDiagnosticEvidence | null {
  if (!readVisibleActivation(db, actor, source)) return null;
  const health = readHealthHistorySnapshot(db, actor, source, 1, now);
  const downloads = readDownloadObservationsSnapshot(db, actor, source, 1, now);
  return health && downloads ? { health, downloads } : null;
}
/** Two independently grant-checked sources, read in a single SQLite snapshot.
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
    sources.length > 2 ||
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
): SourceDiagnosticEvidence | null {
  if (
    typeof actor !== "string" ||
    typeof source !== "string" ||
    !/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(source)
  )
    return null;
  return read(file, (db) => evidenceSnapshot(db, actor, source, Date.now()));
}
