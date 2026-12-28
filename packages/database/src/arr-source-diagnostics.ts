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
  return read(file, (db) => {
    const activation = readVisibleActivation(db, actor, source);
    if (!activation) return null;
    const now = Date.now();
    const health = readHealthHistorySnapshot(db, actor, source, 1, now);
    const downloads = readDownloadObservationsSnapshot(
      db,
      actor,
      source,
      1,
      now,
    );
    return health && downloads ? { health, downloads } : null;
  });
}
