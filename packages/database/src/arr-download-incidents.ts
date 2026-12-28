import { recordDownloadConditionNotification } from "./local-notifications.js";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  DownloadQueueSnapshot,
  DownloadStagnationSummary,
} from "./arr-download-types.js";

export const downloadIncidentCodes = [
  "download-queue-blocked",
  "download-queue-failed",
  "download-possible-stagnation",
] as const;
import type { DownloadIncidentCode } from "./arr-incident-centre-types.js";

function open(
  db: DatabaseSync,
  source: string,
  activation: string,
  code: DownloadIncidentCode,
  at: number,
  count: number,
) {
  const n = db
    .prepare(
      "UPDATE arr_download_incidents SET last_seen_ms=?,last_observed_count=? WHERE instance_id=? AND activation_id=? AND code=? AND closed_at_ms IS NULL AND last_seen_ms<=?",
    )
    .run(at, count, source, activation, code, at);
  if (n.changes === 0) {
    const id = randomUUID();
    db.prepare(
      "INSERT INTO arr_download_incidents(id,instance_id,activation_id,code,opened_at_ms,last_seen_ms,last_observed_count) VALUES(?,?,?,?,?,?,?)",
    ).run(id, source, activation, code, at, at, count);
    recordDownloadConditionNotification(
      db,
      source,
      activation,
      id,
      code,
      "opened",
      at,
    );
  }
}
function absent(
  db: DatabaseSync,
  source: string,
  activation: string,
  code: DownloadIncidentCode,
  at: number,
) {
  const episode = db
    .prepare(
      "SELECT id FROM arr_download_incidents WHERE instance_id=? AND activation_id=? AND code=? AND closed_at_ms IS NULL AND last_seen_ms<=?",
    )
    .get(source, activation, code, at);
  if (typeof episode?.id !== "string") return;
  const n = db
    .prepare(
      "UPDATE arr_download_incidents SET closed_at_ms=?,resolution='condition-not-observed' WHERE id=? AND closed_at_ms IS NULL",
    )
    .run(at, episode.id);
  if (n.changes === 1)
    recordDownloadConditionNotification(
      db,
      source,
      activation,
      episode.id,
      code,
      "condition-ended",
      at,
    );
}
/** Only complete aggregate queue observations can change a source-level episode.
 * A disappearance is evidence that the aggregate condition is not observed,
 * never evidence that a specific transfer succeeded. No identity is retained. */
export function updateDownloadIncidents(
  db: DatabaseSync,
  source: string,
  activation: string,
  at: number,
  queue: DownloadQueueSnapshot | null,
  stagnation: DownloadStagnationSummary | undefined,
) {
  db.prepare(
    "UPDATE arr_download_incidents SET closed_at_ms=max(last_seen_ms,?),resolution='activation-ended' WHERE instance_id=? AND activation_id<>? AND closed_at_ms IS NULL",
  ).run(at, source, activation);
  if (queue && queue.rows === queue.total) {
    for (const [code, count] of [
      ["download-queue-blocked", queue.blocked],
      ["download-queue-failed", queue.failed],
    ] as const) {
      if (count > 0) open(db, source, activation, code, at, count);
      else if (queue.other === 0) absent(db, source, activation, code, at);
    }
    if (stagnation && stagnation.possible > 0)
      open(
        db,
        source,
        activation,
        "download-possible-stagnation",
        at,
        stagnation.possible,
      );
    // After an observation gap or reset, possible=0 with active downloads
    // is not evidence that the previous risk ended. Only an observed lack
    // of active downloads and unknown/other states can clear this condition.
    else if (queue.downloading === 0 && queue.other === 0)
      absent(db, source, activation, "download-possible-stagnation", at);
  }
  pruneDownloadIncidents(db, at);
}
/** Called also by periodic health rollup maintenance for disabled sources. */
export function pruneDownloadIncidents(db: DatabaseSync, at: number) {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE name='arr_download_incidents' AND type='table'",
      )
      .get()
  )
    return 0;
  return db
    .prepare(
      "DELETE FROM arr_download_incidents WHERE closed_at_ms IS NOT NULL AND closed_at_ms<?",
    )
    .run(at - 366 * 86400000).changes;
}

export function endDownloadSourceObservation(
  db: DatabaseSync,
  source: string,
  at: number,
) {
  db.prepare(
    "UPDATE arr_download_incidents SET closed_at_ms=max(last_seen_ms,?),resolution='activation-ended' WHERE instance_id=? AND closed_at_ms IS NULL",
  ).run(at, source);
}
