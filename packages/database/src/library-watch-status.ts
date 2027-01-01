import { readLiveSessionAssurance } from "./mfa-policy-store.mjs";
import { createHash, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import {
  libraryWatchStatuses,
  type LibraryWatchTarget,
  type LibraryWatchStatus,
  type LibraryWatchEntry,
  type LibraryWatchResult,
} from "./library-watch-status-types.js";

const sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u,
  revisionPattern = /^[0-9a-f]{64}$/u;
const number = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;
const exact = (
  v: unknown,
  keys: readonly string[],
): v is Record<string, unknown> =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
function target(raw: unknown): LibraryWatchTarget | null {
  if (
    !raw ||
    typeof raw !== "object" ||
    !("kind" in raw) ||
    !("canonicalId" in raw) ||
    !number(raw.canonicalId, 1, 2147483647)
  )
    return null;
  if (
    (raw.kind === "film" || raw.kind === "series") &&
    exact(raw, ["kind", "canonicalId"])
  )
    return { kind: raw.kind, canonicalId: raw.canonicalId as number };
  if (
    raw.kind === "season" &&
    exact(raw, ["kind", "canonicalId", "seasonNumber"]) &&
    "seasonNumber" in raw &&
    number(raw.seasonNumber, 0, 10000)
  )
    return {
      kind: "season",
      canonicalId: raw.canonicalId as number,
      seasonNumber: raw.seasonNumber,
    };
  if (
    raw.kind === "episode" &&
    exact(raw, ["kind", "canonicalId", "seasonNumber", "episodeNumber"]) &&
    "seasonNumber" in raw &&
    number(raw.seasonNumber, 0, 10000) &&
    "episodeNumber" in raw &&
    number(raw.episodeNumber, 1, 100000)
  )
    return {
      kind: "episode",
      canonicalId: raw.canonicalId as number,
      seasonNumber: raw.seasonNumber,
      episodeNumber: raw.episodeNumber,
    };
  return null;
}
function status(raw: unknown): raw is LibraryWatchStatus {
  return (
    typeof raw === "string" &&
    libraryWatchStatuses.includes(raw as LibraryWatchStatus)
  );
}
function view(
  row: Record<string, unknown> | undefined,
  t: LibraryWatchTarget,
  now: number,
): LibraryWatchEntry | null {
  if (!row)
    return { target: t, status: "unknown", version: 0, updatedAtMs: null };
  if (
    !status(row.status) ||
    !number(row.version, 1, 2147483647) ||
    !number(row.updated_at_ms, 1, now)
  )
    return null;
  return {
    target: t,
    status: row.status,
    version: row.version,
    updatedAtMs: row.updated_at_ms,
  };
}
const denied = { state: "not-visible" as const };
const day = 86400000;
function validSession(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  const s = db
    .prepare(
      "SELECT id AS session_id,created_at_ms AS created,last_activity_at_ms AS last,absolute_expires_at_ms AS expiry FROM web_sessions WHERE user_id=? AND token_digest=? AND revoked_at_ms IS NULL LIMIT 1",
    )
    .get(actor, digest);
  return (
    !!s &&
    typeof s.session_id === "string" &&
    readLiveSessionAssurance(db, s.session_id, actor, now) !== null &&
    number(s.created, 1, now) &&
    number(s.last, s.created, now) &&
    number(s.expiry, now + 1, s.created + 30 * day) &&
    now - s.last < day
  );
}
/** Account-owned declarative watch state; an approved current source anchors Web/OAuth.
 * No native read or write or inference of view state from a file.
 * Writes revalidate exact session and OAuth capability inside the transaction. */
export function runLibraryWatchStatusUnderLease(
  canonical: string,
  actor: unknown,
  action: unknown,
  raw: unknown,
  sessionDigest?: Uint8Array,
  authorizeOAuthWrite?: (
    actor: string,
    source: string,
    revision: string,
  ) => Uint8Array | null,
): LibraryWatchResult {
  const saving = action === "save";
  const batch = action === "read-batch";
  if (
    (action !== "read" && action !== "read-series" && !batch && !saving) ||
    typeof actor !== "string" ||
    actor.length < 1 ||
    actor.length > 128 ||
    !exact(
      raw,
      saving
        ? ["source", "revision", "expectedVersion", "target", "status"]
        : action === "read-series"
          ? ["source", "revision", "canonicalId"]
          : batch
            ? ["source", "revision", "targets"]
            : ["source", "revision", "target"],
    ) ||
    typeof raw.source !== "string" ||
    !sourcePattern.test(raw.source) ||
    typeof raw.revision !== "string" ||
    !revisionPattern.test(raw.revision) ||
    (!saving &&
      (sessionDigest !== undefined || authorizeOAuthWrite !== undefined))
  )
    return { state: "invalid" };
  const source = raw.source,
    revision = raw.revision,
    t = action === "read-series" || batch ? null : target(raw.target);
  const batchTargets: LibraryWatchTarget[] = [];
  if (batch) {
    if (!Array.isArray(raw.targets) || raw.targets.length > 512)
      return { state: "invalid" };
    const seen = new Set<string>();
    for (const entry of raw.targets) {
      const parsed = target(entry);
      if (!parsed) return { state: "invalid" };
      const key = JSON.stringify(parsed);
      if (seen.has(key)) return { state: "invalid" };
      seen.add(key);
      batchTargets.push(parsed);
    }
  } else if (
    action === "read-series" ? !number(raw.canonicalId, 1, 2147483647) : !t
  )
    return { state: "invalid" };
  if (
    saving &&
    (!status(raw.status) ||
      !number(raw.expectedVersion, 0, 2147483646) ||
      (authorizeOAuthWrite
        ? sessionDigest !== undefined ||
          typeof authorizeOAuthWrite !== "function"
        : !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.length !== 32))
  )
    return { state: "invalid" };
  const uri = pathToFileURL(canonical);
  uri.searchParams.set("mode", "rw");
  const db = new DatabaseSync(saving ? uri.href : canonical, {
    readOnly: !saving,
    allowExtension: false,
    timeout: 500,
  });
  let first: Uint8Array | null = null;
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
    if (saving) {
      if (
        !isSupportedWalEngine(
          db.prepare("SELECT sqlite_version() AS version").get()?.version,
        ) ||
        db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal"
      )
        return { state: "unavailable" };
      db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE");
    } else db.exec("PRAGMA query_only=ON; BEGIN");
    const now = Date.now();
    const binding = db
      .prepare(
        `SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,r.key AS role
  FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id JOIN arr_instance_grants g ON g.instance_id=i.id JOIN user_accounts u ON u.id=g.user_id JOIN roles r ON r.key=u.role_key
  WHERE i.id=? AND i.is_enabled=1 AND u.id=? AND u.is_active=1 AND r.is_builtin=1 AND r.key IN ('administrator','user','observer') AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) LIMIT 1`,
      )
      .get(source, actor);
    if (!binding) return denied;
    const stamp = createHash("sha256")
      .update(
        JSON.stringify([
          source,
          binding.kind,
          binding.baseUrl,
          binding.envelope,
          binding.address,
          String(binding.activated),
          binding.version,
          binding.activationId,
        ]),
      )
      .digest("hex");
    if (stamp !== revision) return denied;
    const canEdit = binding.role !== "observer";
    if (saving) {
      if (!canEdit) return denied;
      first = authorizeOAuthWrite?.(actor, source, revision) ?? null;
      const digest = authorizeOAuthWrite ? first : sessionDigest;
      if (
        !(digest instanceof Uint8Array) ||
        digest.length !== 32 ||
        !validSession(db, actor, digest, now)
      )
        return denied;
    }
    if (batch) {
      // A calendar batch is bound to the exact active source and media kind.
      // Read-only, one SQLite snapshot, no inferred statuses from files.
      if (
        batchTargets.some((ref) =>
          binding.kind === "radarr"
            ? ref.kind !== "film"
            : binding.kind !== "sonarr" || ref.kind === "film",
        )
      )
        return denied;
      const statement = db.prepare(
        "SELECT status,version,updated_at_ms FROM library_watch_status WHERE user_id=? AND kind=? AND canonical_id=? AND season_number=? AND episode_number=?",
      );
      const entries: LibraryWatchEntry[] = [];
      for (const ref of batchTargets) {
        const row = statement.get(
          actor,
          ref.kind,
          ref.canonicalId,
          "seasonNumber" in ref ? ref.seasonNumber : -1,
          "episodeNumber" in ref ? ref.episodeNumber : -1,
        );
        const entry = view(row, ref, now);
        if (!entry) return { state: "unavailable" };
        entries.push(entry);
      }
      return { state: "batch", entries };
    }
    if (action === "read-series") {
      const canonicalId = raw.canonicalId as number;
      const rows = db
        .prepare(
          "SELECT kind,canonical_id,season_number,episode_number,status,version,updated_at_ms FROM library_watch_status WHERE user_id=? AND canonical_id=? AND kind IN ('series','season','episode') ORDER BY kind,season_number,episode_number LIMIT 50001",
        )
        .all(actor, canonicalId);
      if (rows.length > 50000) return { state: "unavailable" };
      const entries: LibraryWatchEntry[] = [];
      for (const row of rows) {
        const ref = target({
          kind: row.kind,
          canonicalId: row.canonical_id,
          ...(row.kind === "season" || row.kind === "episode"
            ? { seasonNumber: row.season_number }
            : {}),
          ...(row.kind === "episode"
            ? { episodeNumber: row.episode_number }
            : {}),
        });
        if (!ref) return { state: "unavailable" };
        const entry = view(row, ref, now);
        if (!entry) return { state: "unavailable" };
        entries.push(entry);
      }
      return { state: "series", canonicalId, entries, canEdit };
    }
    if (!t) return { state: "invalid" };
    const season = "seasonNumber" in t ? t.seasonNumber : -1,
      episode = "episodeNumber" in t ? t.episodeNumber : -1;
    const current = view(
      db
        .prepare(
          "SELECT status,version,updated_at_ms FROM library_watch_status WHERE user_id=? AND kind=? AND canonical_id=? AND season_number=? AND episode_number=?",
        )
        .get(actor, t.kind, t.canonicalId, season, episode),
      t,
      now,
    );
    if (!current) return { state: "unavailable" };
    if (!saving) return { state: "visible", entry: current, canEdit };
    if (!status(raw.status)) return { state: "invalid" };
    if (current.version !== raw.expectedVersion) return { state: "conflict" };
    if (current.version === 0) {
      const size = db
        .prepare(
          "SELECT count(*) AS n FROM library_watch_status WHERE user_id=?",
        )
        .get(actor)?.n;
      if (!number(size, 0, 199999)) return { state: "unavailable" };
    }
    const version = current.version + 1;
    db.prepare(
      "INSERT INTO library_watch_status(user_id,kind,canonical_id,season_number,episode_number,status,version,updated_at_ms) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(user_id,kind,canonical_id,season_number,episode_number) DO UPDATE SET status=excluded.status,version=excluded.version,updated_at_ms=excluded.updated_at_ms",
    ).run(
      actor,
      t.kind,
      t.canonicalId,
      season,
      episode,
      raw.status,
      version,
      now,
    );
    if (authorizeOAuthWrite) {
      const digest = authorizeOAuthWrite(actor, source, revision);
      try {
        if (
          !(digest instanceof Uint8Array) ||
          digest.length !== 32 ||
          !first ||
          !timingSafeEqual(first, digest) ||
          !validSession(db, actor, digest, Date.now())
        )
          return denied;
      } finally {
        if (digest instanceof Uint8Array) digest.fill(0);
      }
    }
    db.exec("COMMIT");
    return {
      state: "saved",
      canEdit: true,
      entry: { target: t, status: raw.status, version, updatedAtMs: now },
    };
  } catch {
    return { state: "unavailable" };
  } finally {
    first?.fill(0);
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}
