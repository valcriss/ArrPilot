import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  DownloadQueueSnapshot,
  DownloadStagnationInput,
  DownloadTransferTracking,
} from "./arr-download-types.js";

const hex = /^[a-f0-9]{64}$/u,
  day = 86400000;
function object(
  v: unknown,
  keys: readonly string[],
): v is Record<string, unknown> {
  return (
    !!v &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => Object.hasOwn(v, k))
  );
}
export function validTransferTracking(
  raw: unknown,
  queue: DownloadQueueSnapshot,
  stagnation?: DownloadStagnationInput,
): raw is DownloadTransferTracking {
  if (
    queue.rows !== queue.total ||
    !object(raw, ["scope", "rows"]) ||
    typeof raw.scope !== "string" ||
    !hex.test(raw.scope) ||
    !Array.isArray(raw.rows) ||
    raw.rows.length > queue.rows
  )
    return false;
  const keys = new Set<string>(),
    stagnationKeys = new Set<string>(),
    allowed = new Set(stagnation?.candidates.map((r) => r.key) ?? []);
  let blocked = 0,
    failed = 0,
    downloading = 0;
  for (const r of raw.rows) {
    if (
      !object(r, [
        "key",
        "state",
        ...(r && typeof r === "object" && Object.hasOwn(r, "stagnationKey")
          ? ["stagnationKey"]
          : []),
      ]) ||
      typeof r.key !== "string" ||
      !hex.test(r.key) ||
      keys.has(r.key) ||
      typeof r.state !== "string" ||
      !["blocked", "failed", "downloading", "clear", "unknown"].includes(
        r.state,
      ) ||
      (r.stagnationKey !== undefined &&
        (typeof r.stagnationKey !== "string" ||
          !allowed.has(r.stagnationKey) ||
          stagnationKeys.has(r.stagnationKey) ||
          r.state !== "downloading"))
    )
      return false;
    keys.add(r.key);
    if (typeof r.stagnationKey === "string")
      stagnationKeys.add(r.stagnationKey);
    if (r.state === "blocked") blocked++;
    if (r.state === "failed") failed++;
    if (r.state === "downloading") downloading++;
  }
  return (
    blocked <= queue.blocked &&
    failed <= queue.failed &&
    downloading <= queue.downloading
  );
}
export function hasTransferConditionEpisodes(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE name='arr_transfer_condition_episodes' AND type='table'",
    )
    .get();
}
export function expiredTransferConditionEpisodes(db: DatabaseSync, at: number) {
  return (
    hasTransferConditionEpisodes(db) &&
    !!db
      .prepare(
        "SELECT 1 FROM arr_transfer_condition_episodes WHERE closed_at_ms IS NOT NULL AND closed_at_ms<? LIMIT 1",
      )
      .get(at - 366 * day)
  );
}
export function pruneTransferConditionEpisodes(db: DatabaseSync, at: number) {
  if (!hasTransferConditionEpisodes(db)) return 0;
  return Number(
    db
      .prepare(
        "DELETE FROM arr_transfer_condition_episodes WHERE closed_at_ms IS NOT NULL AND closed_at_ms<?",
      )
      .run(at - 366 * day).changes,
  );
}
type Code =
  | "download-queue-blocked"
  | "download-queue-failed"
  | "download-possible-stagnation";
const codes = [
  "download-queue-blocked",
  "download-queue-failed",
  "download-possible-stagnation",
] as const;
function mark(
  db: DatabaseSync,
  source: string,
  activation: string,
  scope: string,
  key: string,
  code: Code,
  at: number,
) {
  if (
    db
      .prepare(
        "UPDATE arr_transfer_condition_episodes SET last_seen_ms=? WHERE instance_id=? AND activation_id=? AND scope_hash=? AND transfer_hash=? AND code=? AND closed_at_ms IS NULL AND last_seen_ms<=?",
      )
      .run(at, source, activation, scope, key, code, at).changes === 1
  )
    return;
  // Bound open records per source so unknown or incomplete identities cannot
  // exhaust storage or make a bounded incident report claim omitted open rows.
  if (
    Number(
      db
        .prepare(
          "SELECT count(*) AS n FROM arr_transfer_condition_episodes WHERE instance_id=? AND closed_at_ms IS NULL",
        )
        .get(source)?.n,
    ) >= 64 ||
    Number(
      db
        .prepare("SELECT count(*) AS n FROM arr_transfer_condition_episodes")
        .get()?.n,
    ) >= 200000
  )
    return;
  db.prepare(
    "INSERT OR IGNORE INTO arr_transfer_condition_episodes(id,instance_id,activation_id,scope_hash,transfer_hash,code,opened_at_ms,last_seen_ms) VALUES(?,?,?,?,?,?,?,?)",
  ).run(randomUUID(), source, activation, scope, key, code, at, at);
}
function end(
  db: DatabaseSync,
  source: string,
  activation: string,
  scope: string,
  key: string,
  code: Code,
  at: number,
) {
  db.prepare(
    "UPDATE arr_transfer_condition_episodes SET closed_at_ms=?,resolution='condition-not-observed' WHERE instance_id=? AND activation_id=? AND scope_hash=? AND transfer_hash=? AND code=? AND closed_at_ms IS NULL AND last_seen_ms<=?",
  ).run(at, source, activation, scope, key, code, at);
}
/** Only complete unfiltered observations can update exact-identity episodes.
 * Missing identity/partial/gap leaves prior evidence stale, not resolved.
 * A condition ending is not a successful transfer or an observed import. */
export function updateTransferConditionEpisodes(
  db: DatabaseSync,
  source: string,
  activation: string,
  at: number,
  queue: DownloadQueueSnapshot | null,
  tracking: DownloadTransferTracking | undefined,
  stagnation?: Readonly<{
    possibleKeys: ReadonlySet<string>;
    progressedKeys: ReadonlySet<string>;
  }>,
) {
  if (!hasTransferConditionEpisodes(db)) return;
  db.prepare(
    "UPDATE arr_transfer_condition_episodes SET closed_at_ms=max(last_seen_ms,?),resolution='activation-ended' WHERE instance_id=? AND activation_id<>? AND closed_at_ms IS NULL",
  ).run(at, source, activation);
  if (!queue || queue.rows !== queue.total || !tracking) {
    pruneTransferConditionEpisodes(db, at);
    return;
  }
  db.prepare(
    "UPDATE arr_transfer_condition_episodes SET closed_at_ms=max(last_seen_ms,?),resolution='activation-ended' WHERE instance_id=? AND activation_id=? AND scope_hash<>? AND closed_at_ms IS NULL",
  ).run(at, source, activation, tracking.scope);
  const known = new Set(tracking.rows.map((r) => r.key));
  if (tracking.rows.length === queue.rows) {
    // Full identity coverage: disappearance is only "condition not observed".
    const old = db
      .prepare(
        "SELECT transfer_hash,code FROM arr_transfer_condition_episodes WHERE instance_id=? AND activation_id=? AND scope_hash=? AND closed_at_ms IS NULL",
      )
      .all(source, activation, tracking.scope);
    for (const r of old)
      if (
        typeof r.transfer_hash === "string" &&
        !known.has(r.transfer_hash) &&
        codes.includes(r.code as Code)
      )
        end(
          db,
          source,
          activation,
          tracking.scope,
          r.transfer_hash,
          r.code as Code,
          at,
        );
  }
  for (const r of tracking.rows) {
    for (const [code, state] of [
      ["download-queue-blocked", "blocked"],
      ["download-queue-failed", "failed"],
    ] as const) {
      if (r.state === state)
        mark(db, source, activation, tracking.scope, r.key, code, at);
      else if (r.state !== "unknown")
        end(db, source, activation, tracking.scope, r.key, code, at);
    }
    const code = "download-possible-stagnation";
    if (r.stagnationKey && stagnation?.possibleKeys.has(r.stagnationKey))
      mark(db, source, activation, tracking.scope, r.key, code, at);
    else if (
      (r.state !== "unknown" && r.state !== "downloading") ||
      (r.stagnationKey && stagnation?.progressedKeys.has(r.stagnationKey))
    )
      end(db, source, activation, tracking.scope, r.key, code, at);
  }
  pruneTransferConditionEpisodes(db, at);
}
export function endTransferConditionObservation(
  db: DatabaseSync,
  source: string,
  at: number,
) {
  if (hasTransferConditionEpisodes(db))
    db.prepare(
      "UPDATE arr_transfer_condition_episodes SET closed_at_ms=max(last_seen_ms,?),resolution='activation-ended' WHERE instance_id=? AND closed_at_ms IS NULL",
    ).run(at, source);
}
