import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import type {
  LibraryQualityGoalCriterion,
  LibraryQualityGoalTarget,
  LibraryQualityGoalBinding,
  LibraryQualityGoalDraft,
  LibraryQualityGoalAuthorization,
  LibraryQualityGoalProgress,
  LibraryQualityGoalDefinition,
  LibraryQualityGoalCreatedResult,
  LibraryQualityGoalLoadedResult,
  LibraryQualityGoalListedResult,
  LibraryQualityGoalRecordedResult,
  LibraryQualityGoalManagedResult,
} from "./library-quality-goals-types.js";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const digestPattern = /^[0-9a-f]{64}$/u;
const int = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const exact = (
  v: unknown,
  keys: readonly string[],
): v is Record<string, unknown> =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const text = (v: unknown, re: RegExp): v is string =>
  typeof v === "string" && re.test(v);
const dayMs = 86_400_000;
const maxGoalsPerCreator = 100;
const maxTargets = 25;
const criteria = [
  "declared-file",
  "configured-quality-cutoff",
  "configured-quality-and-format-target",
] as const;
type Criterion = LibraryQualityGoalCriterion;
type ExactTarget = LibraryQualityGoalTarget;
type Bound = LibraryQualityGoalBinding;
export type { LibraryQualityGoalDraft } from "./library-quality-goals-types.js";
function isReadAuthorization(a: unknown): a is {
  authorizeRead: (actor: string, source: string, revision: string) => boolean;
} {
  return exact(a, ["authorizeRead"]) && typeof a.authorizeRead === "function";
}
const denied = { state: "not-visible" as const },
  invalid = { state: "invalid" as const },
  unavailable = { state: "unavailable" as const };
function parseTarget(v: unknown): ExactTarget | null {
  if (
    exact(v, ["kind", "movieId", "tmdbId"]) &&
    v.kind === "film" &&
    int(v.movieId, 1, 2147483647) &&
    int(v.tmdbId, 1, 2147483647)
  )
    return { kind: v.kind, movieId: v.movieId, tmdbId: v.tmdbId };
  if (
    exact(v, [
      "kind",
      "episodeId",
      "seriesId",
      "seasonNumber",
      "episodeNumber",
    ]) &&
    v.kind === "episode" &&
    int(v.episodeId, 1, 2147483647) &&
    int(v.seriesId, 1, 2147483647) &&
    int(v.seasonNumber, 0, 2147483647) &&
    int(v.episodeNumber, 1, 2147483647)
  )
    return {
      kind: v.kind,
      episodeId: v.episodeId,
      seriesId: v.seriesId,
      seasonNumber: v.seasonNumber,
      episodeNumber: v.episodeNumber,
    };
  return null;
}
function validDate(v: unknown): v is string | null {
  if (v === null) return true;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(v)) return false;
  const ms = Date.parse(v + "T00:00:00Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === v;
}
function parseDraft(raw: unknown, now: number): LibraryQualityGoalDraft | null {
  if (
    !exact(raw, ["criterion", "dueOn", "preparedAtMs", "targets"]) ||
    !criteria.includes(raw.criterion as Criterion) ||
    !validDate(raw.dueOn) ||
    !int(raw.preparedAtMs, now - 30_000, now) ||
    !Array.isArray(raw.targets) ||
    raw.targets.length < 1 ||
    raw.targets.length > maxTargets
  )
    return null;
  const targets: Bound[] = [],
    seen = new Set<string>();
  for (const row of raw.targets) {
    if (
      !exact(row, [
        "source",
        "activationId",
        "sourceRevision",
        "target",
        "profileRevision",
      ]) ||
      !text(row.source, sourcePattern) ||
      !(row.activationId === null || text(row.activationId, uuid)) ||
      !text(row.sourceRevision, digestPattern) ||
      !(raw.criterion === "declared-file"
        ? row.profileRevision === null
        : text(row.profileRevision, digestPattern))
    )
      return null;
    const t = parseTarget(row.target);
    if (!t) return null;
    const key = JSON.stringify([
      row.source,
      t.kind,
      t.kind === "film" ? t.movieId : t.episodeId,
    ]);
    if (seen.has(key)) return null;
    seen.add(key);
    targets.push({
      source: row.source,
      activationId: row.activationId,
      sourceRevision: row.sourceRevision,
      target: t,
      profileRevision: row.profileRevision as string | null,
    });
  }
  return {
    criterion: raw.criterion as Criterion,
    dueOn: raw.dueOn,
    preparedAtMs: raw.preparedAtMs,
    targets,
  };
}
function validSession(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  const row = db
    .prepare(
      "SELECT created_at_ms AS created,last_activity_at_ms AS last,absolute_expires_at_ms AS expiry FROM web_sessions WHERE user_id=? AND token_digest=? AND revoked_at_ms IS NULL LIMIT 1",
    )
    .get(actor, digest);
  return (
    !!row &&
    int(row.created, 1, now) &&
    int(row.last, row.created, now) &&
    int(row.expiry, now + 1, row.created + 30 * dayMs) &&
    now - row.last < dayMs
  );
}
function binding(
  db: DatabaseSync,
  actor: string,
  row: Bound,
  editing: boolean,
) {
  const current = db
    .prepare(
      `SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,r.key AS role
    FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id JOIN arr_instance_grants g ON g.instance_id=i.id JOIN user_accounts u ON u.id=g.user_id JOIN roles r ON r.key=u.role_key
    WHERE i.id=? AND i.is_enabled=1 AND u.id=? AND u.is_active=1 AND r.is_builtin=1 AND r.key IN ('administrator','user','observer') AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) LIMIT 1`,
    )
    .get(row.source, actor);
  if (
    !current ||
    current.kind !== (row.target.kind === "film" ? "radarr" : "sonarr") ||
    !text(current.activationId, uuid) ||
    (row.activationId !== null && current.activationId !== row.activationId) ||
    (editing && current.role === "observer")
  )
    return null;
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        row.source,
        current.kind,
        current.baseUrl,
        current.envelope,
        current.address,
        String(current.activated),
        current.version,
        current.activationId,
      ]),
    )
    .digest("hex");
  return revision === row.sourceRevision ? current.activationId : null;
}
function validAuthorization(a: unknown): a is LibraryQualityGoalAuthorization {
  return (
    (exact(a, ["sessionDigest"]) &&
      a.sessionDigest instanceof Uint8Array &&
      a.sessionDigest.length === 32) ||
    (exact(a, ["authorize"]) && typeof a.authorize === "function")
  );
}
function validActor(actor: unknown): actor is string {
  return typeof actor === "string" && actor.length > 0 && actor.length <= 128;
}
/** Each source must be approved under the same live session. Guards come only
 * from the trusted Web/OAuth layer, never from an external request. The caller
 * enforces the appropriate preferences scope and explicit confirmation. */
function authorizeAll(
  db: DatabaseSync,
  actor: string,
  targets: Bound[],
  auth: LibraryQualityGoalAuthorization,
  editing: boolean,
  previous?: Uint8Array,
) {
  let first: Uint8Array | null = null;
  try {
    for (const row of targets) {
      if (!binding(db, actor, row, editing)) return null;
      if ("sessionDigest" in auth) {
        if (!validSession(db, actor, auth.sessionDigest, Date.now()))
          return null;
        continue;
      }
      const token = auth.authorize(actor, row.source, row.sourceRevision);
      try {
        if (
          !(token instanceof Uint8Array) ||
          token.length !== 32 ||
          !validSession(db, actor, token, Date.now()) ||
          (first && !timingSafeEqual(first, token)) ||
          (previous && !timingSafeEqual(previous, token))
        )
          return null;
        if (!first) first = Uint8Array.from(token);
      } finally {
        if (token instanceof Uint8Array) token.fill(0);
      }
    }
    const result =
      "sessionDigest" in auth ? Uint8Array.from(auth.sessionDigest) : first;
    first = null;
    return result;
  } finally {
    first?.fill(0);
  }
}
/** First local persistence operation. No transport registration, scheduling,
 * notification or Arr mutation. Begin-immediate and reauthorize all source
 * bindings at commit. A failed last source rolls back the complete selection. */
export function createLibraryQualityGoalUnderLease(
  canonical: string,
  actor: unknown,
  raw: unknown,
  auth: unknown,
): LibraryQualityGoalCreatedResult {
  const draft = parseDraft(raw, Date.now());
  if (!draft || !validActor(actor) || !validAuthorization(auth)) return invalid;
  let db: DatabaseSync | null = null;
  let first: Uint8Array | null = null;
  try {
    const uri = pathToFileURL(canonical);
    uri.searchParams.set("mode", "rw");
    db = new DatabaseSync(uri.href, { allowExtension: false, timeout: 500 });
    db.exec("PRAGMA trusted_schema=OFF;PRAGMA foreign_keys=ON");
    if (
      !isSupportedWalEngine(
        db.prepare("SELECT sqlite_version() AS version").get()?.version,
      ) ||
      db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal"
    )
      return unavailable;
    db.exec("PRAGMA synchronous=FULL;BEGIN IMMEDIATE");
    first = authorizeAll(db, actor, draft.targets, auth, true);
    if (!first) return denied;
    const count = db
      .prepare(
        "SELECT count(*) AS n FROM library_quality_goals WHERE creator_id=?",
      )
      .get(actor)?.n;
    if (!int(count, 0, maxGoalsPerCreator - 1)) return unavailable;
    const id = randomUUID(),
      now = Date.now();
    if (!int(draft.preparedAtMs, now - 30_000, now)) return unavailable;
    db.prepare(
      "INSERT INTO library_quality_goals VALUES(?,?,?,?,'active',1,?,?)",
    ).run(id, actor, draft.criterion, draft.dueOn, now, now);
    const insert = db.prepare(
      "INSERT INTO library_quality_goal_targets VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
    );
    for (const [ordinal, row] of draft.targets.entries()) {
      const activation = binding(db, actor, row, true);
      if (!activation) return denied;
      const t = row.target;
      insert.run(
        id,
        ordinal,
        row.source,
        activation,
        row.sourceRevision,
        t.kind,
        t.kind === "film" ? t.movieId : t.episodeId,
        t.kind === "film" ? t.tmdbId : null,
        t.kind === "episode" ? t.seriesId : null,
        t.kind === "episode" ? t.seasonNumber : null,
        t.kind === "episode" ? t.episodeNumber : null,
        row.profileRevision,
      );
    }
    const last = authorizeAll(db, actor, draft.targets, auth, true, first);
    try {
      if (
        !last ||
        !timingSafeEqual(first, last) ||
        !int(draft.preparedAtMs, Date.now() - 30_000, Date.now())
      )
        return denied;
    } finally {
      last?.fill(0);
    }
    db.exec("COMMIT");
    return { state: "created" as const, goalId: id, version: 1 };
  } catch {
    return unavailable;
  } finally {
    first?.fill(0);
    if (db?.isTransaction) db.exec("ROLLBACK");
    db?.close();
  }
}

type Progress = LibraryQualityGoalProgress;
function progressValue(
  raw: unknown,
  total: number,
  version: number,
  created: number,
  now: number,
): Progress | null {
  if (
    !exact(raw, [
      "definitionVersion",
      "evaluatedAtMs",
      "total",
      "met",
      "notMet",
      "unknown",
      "profileChanged",
    ]) ||
    raw.definitionVersion !== version ||
    !int(raw.evaluatedAtMs, created, now) ||
    raw.total !== total ||
    !int(raw.met, 0, total) ||
    !int(raw.notMet, 0, total) ||
    !int(raw.unknown, 0, total) ||
    !int(raw.profileChanged, 0, total) ||
    raw.met + raw.notMet + raw.unknown + raw.profileChanged !== total
  )
    return null;
  return {
    definitionVersion: version,
    evaluatedAtMs: raw.evaluatedAtMs,
    total,
    met: raw.met,
    notMet: raw.notMet,
    unknown: raw.unknown,
    profileChanged: raw.profileChanged,
  };
}
function readOwnedDefinition(
  db: DatabaseSync,
  actor: string,
  id: string,
  now: number,
): LibraryQualityGoalDefinition | null {
  const row = db
    .prepare(
      "SELECT g.criterion,g.due_on AS dueOn,g.status,g.version,g.created_at_ms AS createdAtMs,g.updated_at_ms AS updatedAtMs,r.key AS role FROM library_quality_goals g JOIN user_accounts u ON u.id=g.creator_id JOIN roles r ON r.key=u.role_key WHERE g.id=? AND g.creator_id=? AND u.is_active=1 AND r.is_builtin=1 AND r.key IN ('administrator','user','observer')",
    )
    .get(id, actor);
  if (
    !row ||
    !criteria.includes(row.criterion as Criterion) ||
    !validDate(row.dueOn) ||
    (row.status !== "active" && row.status !== "paused") ||
    !int(row.version, 1, 2147483647) ||
    !int(row.createdAtMs, 1, now) ||
    !int(row.updatedAtMs, row.createdAtMs, now)
  )
    return null;
  const rows = db
    .prepare(
      "SELECT ordinal,source_id AS source,activation_id AS activationId,source_revision AS sourceRevision,kind,native_id AS nativeId,tmdb_id AS tmdbId,series_id AS seriesId,season_number AS seasonNumber,episode_number AS episodeNumber,profile_revision AS profileRevision FROM library_quality_goal_targets WHERE goal_id=? ORDER BY ordinal LIMIT 26",
    )
    .all(id);
  if (
    !rows.length ||
    rows.length > maxTargets ||
    rows.some((r, i) => r.ordinal !== i)
  )
    return null;
  const targets = rows.map(
    ({
      source,
      activationId,
      sourceRevision,
      kind,
      nativeId,
      tmdbId,
      seriesId,
      seasonNumber,
      episodeNumber,
      profileRevision,
    }) => ({
      source,
      activationId,
      sourceRevision,
      profileRevision,
      target:
        kind === "film"
          ? { kind, movieId: nativeId, tmdbId }
          : {
              kind,
              episodeId: nativeId,
              seriesId,
              seasonNumber,
              episodeNumber,
            },
    }),
  );
  // Reuse structural target validation; the original persisted creation time
  // is returned unchanged. The parse timestamp here does not make old evidence fresh.
  const checked = parseDraft(
    { criterion: row.criterion, dueOn: row.dueOn, preparedAtMs: now, targets },
    now,
  );
  if (!checked || checked.targets.some((entry) => entry.activationId === null))
    return null;
  const savedProgress = db
    .prepare(
      "SELECT definition_version AS definitionVersion,evaluated_at_ms AS evaluatedAtMs,total,met,not_met AS notMet,unknown,profile_changed AS profileChanged FROM library_quality_goal_progress WHERE goal_id=?",
    )
    .get(id);
  const progress = savedProgress
    ? progressValue(
        savedProgress,
        targets.length,
        row.version,
        row.createdAtMs,
        now,
      )
    : null;
  return {
    id,
    status: row.status,
    canEdit: row.role === "administrator" || row.role === "user",
    version: row.version,
    createdAtMs: row.createdAtMs,
    updatedAtMs: row.updatedAtMs,
    criterion: checked.criterion,
    dueOn: checked.dueOn,
    targets: checked.targets,
    progress,
  };
}
/** INTERNAL load: includes private binding revisions for the trusted evaluator.
 * Do not expose this object directly in Web/MCP. Every source must still be
 * readable; a stale, revoked, foreign or orphaned selection returns no fields. */
export function loadLibraryQualityGoalUnderLease(
  canonical: string,
  actor: unknown,
  id: unknown,
  auth: unknown,
): LibraryQualityGoalLoadedResult {
  if (
    !validActor(actor) ||
    !text(id, uuid) ||
    (!validAuthorization(auth) && !isReadAuthorization(auth))
  )
    return invalid;
  let db: DatabaseSync | null = null,
    first: Uint8Array | null = null;
  try {
    db = new DatabaseSync(canonical, {
      readOnly: true,
      allowExtension: false,
      timeout: 500,
    });
    db.exec(
      "PRAGMA trusted_schema=OFF;PRAGMA foreign_keys=ON;PRAGMA query_only=ON;BEGIN",
    );
    const value = readOwnedDefinition(db, actor, id, Date.now());
    if (!value) return denied;
    if (isReadAuthorization(auth)) {
      const verified = () =>
        value.targets.every(
          (row) =>
            !!binding(db!, actor, row, false) &&
            auth.authorizeRead(actor, row.source, row.sourceRevision) === true,
        );
      if (!verified() || !verified()) return denied;
    } else {
      first = authorizeAll(db, actor, value.targets, auth, false);
      if (!first) return denied;
      const last = authorizeAll(db, actor, value.targets, auth, false, first);
      try {
        if (!last || !timingSafeEqual(first, last)) return denied;
      } finally {
        last?.fill(0);
      }
    }
    db.exec("COMMIT");
    return { state: "loaded" as const, definition: value };
  } catch {
    return unavailable;
  } finally {
    first?.fill(0);
    if (db?.isTransaction) db.exec("ROLLBACK");
    db?.close();
  }
}
/** INTERNAL persistence of a fresh result computed by the exact read-only
 * goal evaluator. The transport must never accept client-supplied progress.
 * CAS and monotonic sample time prevent an outdated concurrent observation
 * replacing a later one. No scheduler or Arr side effects are registered. */
export function recordLibraryQualityGoalProgressUnderLease(
  canonical: string,
  actor: unknown,
  id: unknown,
  raw: unknown,
  auth: unknown,
): LibraryQualityGoalRecordedResult {
  if (!validActor(actor) || !text(id, uuid) || !validAuthorization(auth))
    return invalid;
  let db: DatabaseSync | null = null,
    first: Uint8Array | null = null;
  try {
    const uri = pathToFileURL(canonical);
    uri.searchParams.set("mode", "rw");
    db = new DatabaseSync(uri.href, { allowExtension: false, timeout: 500 });
    db.exec("PRAGMA trusted_schema=OFF;PRAGMA foreign_keys=ON");
    if (
      !isSupportedWalEngine(
        db.prepare("SELECT sqlite_version() AS version").get()?.version,
      ) ||
      db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal"
    )
      return unavailable;
    db.exec("PRAGMA synchronous=FULL;BEGIN IMMEDIATE");
    const now = Date.now();
    const value = readOwnedDefinition(db, actor, id, now);
    if (!value || value.status !== "active") return denied;
    first = authorizeAll(db, actor, value.targets, auth, true);
    if (!first) return denied;
    const progress = progressValue(
      raw,
      value.targets.length,
      value.version,
      value.createdAtMs,
      now,
    );
    if (!progress || now - progress.evaluatedAtMs > 30_000) return invalid;
    if (
      value.progress &&
      progress.evaluatedAtMs <= value.progress.evaluatedAtMs
    )
      return { state: "conflict" as const };
    db.prepare(
      "INSERT INTO library_quality_goal_progress VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(goal_id) DO UPDATE SET definition_version=excluded.definition_version,evaluated_at_ms=excluded.evaluated_at_ms,total=excluded.total,met=excluded.met,not_met=excluded.not_met,unknown=excluded.unknown,profile_changed=excluded.profile_changed",
    ).run(
      id,
      progress.definitionVersion,
      progress.evaluatedAtMs,
      progress.total,
      progress.met,
      progress.notMet,
      progress.unknown,
      progress.profileChanged,
    );
    const last = authorizeAll(db, actor, value.targets, auth, true, first);
    try {
      if (
        !last ||
        !timingSafeEqual(first, last) ||
        Date.now() - progress.evaluatedAtMs > 30_000
      )
        return denied;
    } finally {
      last?.fill(0);
    }
    db.exec("COMMIT");
    return { state: "recorded" as const, progress };
  } catch {
    return unavailable;
  } finally {
    first?.fill(0);
    if (db?.isTransaction) db.exec("ROLLBACK");
    db?.close();
  }
}

/** Internal paginated owner list. Filter before pagination, not by returned page.
 * Ineligible and foreign-source goals are not included in the denominator.
 * The transport must redact source/profile revisions from returned definitions. */
export function listLibraryQualityGoalsUnderLease(
  canonical: string,
  actor: unknown,
  raw: unknown,
  auth: unknown,
): LibraryQualityGoalListedResult {
  if (
    !validActor(actor) ||
    (!validAuthorization(auth) && !isReadAuthorization(auth)) ||
    !exact(raw, ["sources", "page"]) ||
    !int(raw.page, 1, 100) ||
    !Array.isArray(raw.sources) ||
    raw.sources.length < 1 ||
    raw.sources.length > maxTargets ||
    !raw.sources.every((s) => text(s, sourcePattern)) ||
    new Set(raw.sources).size !== raw.sources.length
  )
    return invalid;
  const sources = new Set(raw.sources),
    page = raw.page;
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(canonical, {
      readOnly: true,
      allowExtension: false,
      timeout: 500,
    });
    db.exec(
      "PRAGMA trusted_schema=OFF;PRAGMA foreign_keys=ON;PRAGMA query_only=ON;BEGIN",
    );
    const now = Date.now();
    const role = db
      .prepare(
        "SELECT r.key FROM user_accounts u JOIN roles r ON r.key=u.role_key WHERE u.id=? AND u.is_active=1 AND r.is_builtin=1 AND r.key IN ('administrator','user','observer')",
      )
      .get(actor);
    if (!role) return denied;
    if (
      "sessionDigest" in auth &&
      !validSession(db, actor, auth.sessionDigest, now)
    )
      return denied;
    const rows = db
      .prepare(
        "SELECT id FROM library_quality_goals WHERE creator_id=? ORDER BY updated_at_ms DESC,id LIMIT 101",
      )
      .all(actor);
    if (rows.length > maxGoalsPerCreator) return unavailable;
    const visible: NonNullable<ReturnType<typeof readOwnedDefinition>>[] = [];
    const checked = (
      value: NonNullable<ReturnType<typeof readOwnedDefinition>>,
    ) => {
      if (!value.targets.every((row) => sources.has(row.source))) return false;
      if (isReadAuthorization(auth))
        return value.targets.every(
          (row) =>
            !!binding(db!, actor, row, false) &&
            auth.authorizeRead(actor, row.source, row.sourceRevision) === true,
        );
      const token = authorizeAll(db!, actor, value.targets, auth, false);
      try {
        return !!token;
      } finally {
        token?.fill(0);
      }
    };
    for (const row of rows) {
      if (!text(row.id, uuid)) return unavailable;
      const value = readOwnedDefinition(db, actor, row.id, now);
      if (!value) return unavailable;
      if (checked(value)) visible.push(value);
    }
    if (!visible.every(checked)) return denied;
    if (
      "sessionDigest" in auth &&
      !validSession(db, actor, auth.sessionDigest, Date.now())
    )
      return denied;
    db.exec("COMMIT");
    return {
      state: "listed" as const,
      page,
      total: visible.length,
      canEdit: role.key !== "observer",
      definitions: visible.slice((page - 1) * 20, page * 20),
    };
  } catch {
    return unavailable;
  } finally {
    if (db?.isTransaction) db.exec("ROLLBACK");
    db?.close();
  }
}

/** Pause/resume/delete local goals, never media. A Web owner can pause or
 * delete their stale goal after source access disappears. Resuming and all
 * OAuth mutations require every exact source grant and live revision. */
export function manageLibraryQualityGoalUnderLease(
  canonical: string,
  actor: unknown,
  raw: unknown,
  auth: unknown,
): LibraryQualityGoalManagedResult {
  if (
    !validActor(actor) ||
    !validAuthorization(auth) ||
    !exact(raw, ["id", "action", "expectedVersion"]) ||
    !text(raw.id, uuid) ||
    !int(raw.expectedVersion, 1, 2147483646) ||
    !(
      raw.action === "pause" ||
      raw.action === "resume" ||
      raw.action === "delete"
    )
  )
    return invalid;
  const { id, action, expectedVersion } = raw;
  let db: DatabaseSync | null = null,
    first: Uint8Array | null = null;
  try {
    const uri = pathToFileURL(canonical);
    uri.searchParams.set("mode", "rw");
    db = new DatabaseSync(uri.href, { allowExtension: false, timeout: 500 });
    db.exec("PRAGMA trusted_schema=OFF;PRAGMA foreign_keys=ON");
    if (
      !isSupportedWalEngine(
        db.prepare("SELECT sqlite_version() AS version").get()?.version,
      ) ||
      db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal"
    )
      return unavailable;
    db.exec("PRAGMA synchronous=FULL;BEGIN IMMEDIATE");
    const now = Date.now();
    const role = db
      .prepare(
        "SELECT r.key FROM user_accounts u JOIN roles r ON r.key=u.role_key WHERE u.id=? AND u.is_active=1 AND r.is_builtin=1 AND r.key IN ('administrator','user')",
      )
      .get(actor);
    if (!role) return denied;
    const value = readOwnedDefinition(db, actor, id, now);
    if (!value) return denied;
    const mustBind = action === "resume" || !("sessionDigest" in auth);
    if (mustBind) {
      first = authorizeAll(db, actor, value.targets, auth, true);
      if (!first) return denied;
    } else if (
      "sessionDigest" in auth &&
      !validSession(db, actor, auth.sessionDigest, now)
    )
      return denied;
    if (value.version !== expectedVersion)
      return { state: "conflict" as const };
    if (
      (action === "pause" && value.status !== "active") ||
      (action === "resume" && value.status !== "paused")
    )
      return { state: "conflict" as const };
    if (action === "delete")
      db.prepare(
        "DELETE FROM library_quality_goals WHERE id=? AND creator_id=? AND version=?",
      ).run(id, actor, expectedVersion);
    else
      db.prepare(
        "UPDATE library_quality_goals SET status=?,version=version+1,updated_at_ms=? WHERE id=? AND creator_id=? AND version=?",
      ).run(
        action === "pause" ? "paused" : "active",
        now,
        id,
        actor,
        expectedVersion,
      );
    if (mustBind) {
      const last = authorizeAll(
        db,
        actor,
        value.targets,
        auth,
        true,
        first ?? undefined,
      );
      try {
        if (!last || !first || !timingSafeEqual(first, last)) return denied;
      } finally {
        last?.fill(0);
      }
    } else if (
      "sessionDigest" in auth &&
      !validSession(db, actor, auth.sessionDigest, Date.now())
    )
      return denied;
    db.exec("COMMIT");
    return {
      state: action === "delete" ? ("deleted" as const) : ("updated" as const),
      id,
      version: action === "delete" ? expectedVersion : expectedVersion + 1,
    };
  } catch {
    return unavailable;
  } finally {
    first?.fill(0);
    if (db?.isTransaction) db.exec("ROLLBACK");
    db?.close();
  }
}
/** Web owner housekeeping includes goals whose source lost authorization.
 * Only local header metadata is returned: no source/target, evidence, count,
 * activation or profile information. This is intentionally not an MCP route. */
export function listOwnedLibraryQualityGoalHeadersUnderLease(
  canonical: string,
  actor: unknown,
  raw: unknown,
  auth: unknown,
): import("./library-quality-goals-types.js").LibraryQualityGoalHeadersResult {
  if (
    !validActor(actor) ||
    !exact(raw, ["page"]) ||
    !int(raw.page, 1, 100) ||
    !validAuthorization(auth) ||
    !("sessionDigest" in auth)
  )
    return invalid;
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(canonical, {
      readOnly: true,
      allowExtension: false,
      timeout: 500,
    });
    db.exec(
      "PRAGMA trusted_schema=OFF;PRAGMA foreign_keys=ON;PRAGMA query_only=ON;BEGIN",
    );
    if (!validSession(db, actor, auth.sessionDigest, Date.now())) return denied;
    const role = db
      .prepare(
        "SELECT r.key FROM user_accounts u JOIN roles r ON r.key=u.role_key WHERE u.id=? AND u.is_active=1 AND r.is_builtin=1 AND r.key IN ('administrator','user','observer')",
      )
      .get(actor);
    if (!role) return denied;
    const total = db
      .prepare(
        "SELECT count(*) AS n FROM library_quality_goals WHERE creator_id=?",
      )
      .get(actor)?.n;
    if (!int(total, 0, maxGoalsPerCreator)) return unavailable;
    const page = raw.page,
      rows = db
        .prepare(
          "SELECT id,criterion,due_on AS dueOn,status,version FROM library_quality_goals WHERE creator_id=? ORDER BY updated_at_ms DESC,id LIMIT 20 OFFSET ?",
        )
        .all(actor, (page - 1) * 20);
    const headers: import("./library-quality-goals-types.js").LibraryQualityGoalHeader[] =
      [];
    for (const row of rows) {
      if (
        !text(row.id, uuid) ||
        !criteria.includes(row.criterion as Criterion) ||
        !validDate(row.dueOn) ||
        (row.status !== "active" && row.status !== "paused") ||
        !int(row.version, 1, 2147483647)
      )
        return unavailable;
      headers.push({
        id: row.id,
        criterion: row.criterion as Criterion,
        dueOn: row.dueOn,
        status: row.status,
        version: row.version,
      });
    }
    if (!validSession(db, actor, auth.sessionDigest, Date.now())) return denied;
    db.exec("COMMIT");
    return {
      state: "headers",
      page,
      total,
      canEdit: role.key !== "observer",
      headers,
    };
  } catch {
    return unavailable;
  } finally {
    if (db?.isTransaction) db.exec("ROLLBACK");
    db?.close();
  }
}
