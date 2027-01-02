import { readCustomSourceProofUnderSnapshot } from "./web-business-role.js";
import type {
  CustomSourceReadAuthorization,
  CustomWebSourceReadAuthorization,
} from "./web-business-role-contract.mjs";
import { readLiveSessionAssurance } from "./mfa-policy-store.mjs";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { isIP } from "node:net";
import type { SecretEnvelopeContext } from "@arrpilot/security";
import { pathToFileURL } from "node:url";
import { readSourceNotifications } from "./local-notifications.js";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import type {
  LibraryQualityGoalCriterion,
  LibraryQualityGoalGroupRef,
  LibraryQualityGoalGroup,
  LibraryQualityGoalTarget,
  LibraryQualityGoalBinding,
  LibraryQualityGoalDraft,
  LibraryQualityGoalAuthorization,
  LibraryQualityGoalMutationAuthorization,
  ProductionGoalWriteAuth,
  LibraryQualityGoalReadAuthorization,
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
type CustomGoalReadAuth = { customRead: CustomSourceReadAuthorization } & (
  | { sessionDigest: Uint8Array }
  | {
      authorizeRead: (
        actor: string,
        source: string,
        revision: string,
      ) => boolean;
    }
);
function isCustomGoalReadAuth(a: unknown): a is CustomGoalReadAuth {
  if (!a || typeof a !== "object") return false;
  const r = a as Record<string, unknown>,
    proof = r.customRead as CustomSourceReadAuthorization | undefined;
  if (!proof || typeof proof !== "object" || !Array.isArray(proof.permissions))
    return false;
  if (exact(a, ["sessionDigest", "customRead"]))
    return (
      "sessionDigest" in proof &&
      !("channel" in proof) &&
      a.sessionDigest instanceof Uint8Array &&
      proof.sessionDigest instanceof Uint8Array &&
      a.sessionDigest.length === 32 &&
      proof.sessionDigest.length === 32 &&
      timingSafeEqual(a.sessionDigest, proof.sessionDigest)
    );
  return (
    exact(a, ["authorizeRead", "customRead"]) &&
    typeof a.authorizeRead === "function" &&
    "channel" in proof &&
    proof.channel === "mcp"
  );
}
type CustomGoalWriteAuth = {
  sessionDigest: Uint8Array;
  customRead: CustomWebSourceReadAuthorization;
};
function isCustomGoalWriteAuth(a: unknown): a is CustomGoalWriteAuth {
  return (
    isCustomGoalReadAuth(a) &&
    "sessionDigest" in a &&
    "sessionDigest" in a.customRead &&
    !("channel" in a.customRead) &&
    [
      "library:read",
      "preferences:read",
      "preferences:write",
      "quality:read",
    ].every((permission) =>
      a.customRead.permissions.some((p) => p === permission),
    )
  );
}
function isProductionGoalWriteAuth(a: unknown): a is ProductionGoalWriteAuth {
  return (
    exact(a, ["productionGoalWrite"]) &&
    typeof a.productionGoalWrite === "function"
  );
}
function validMutationAuthorization(
  a: unknown,
): a is LibraryQualityGoalMutationAuthorization {
  return (
    validAuthorization(a) ||
    isCustomGoalWriteAuth(a) ||
    isProductionGoalWriteAuth(a)
  );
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
function parseSeriesManifest(raw: unknown) {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 25) return null;
  const series: { seriesId: number; tvdbId: number }[] = [];
  for (const entry of raw) {
    if (
      !exact(entry, ["seriesId", "tvdbId"]) ||
      !int(entry.seriesId, 1, 2147483647) ||
      !int(entry.tvdbId, 1, 2147483647) ||
      (series.length > 0 &&
        series[series.length - 1]!.seriesId >= entry.seriesId) ||
      series.some((r) => r.tvdbId === entry.tvdbId)
    )
      return null;
    series.push({ seriesId: entry.seriesId, tvdbId: entry.tvdbId });
  }
  return series;
}
function parseGroupReference(
  value: unknown,
  targets: Bound[],
): LibraryQualityGoalGroupRef | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const raw = value as Record<string, unknown>;
  if (raw.kind === "mixed-personal-list") {
    if (
      !exact(raw, ["kind", "listId", "filmSource", "seriesSource", "series"]) ||
      !text(raw.listId, uuid) ||
      !text(raw.filmSource, sourcePattern) ||
      !text(raw.seriesSource, sourcePattern) ||
      raw.filmSource === raw.seriesSource
    )
      return null;
    const series = parseSeriesManifest(raw.series);
    if (
      !series ||
      !targets.some(
        (t) => t.source === raw.filmSource && t.target.kind === "film",
      ) ||
      !targets.some(
        (t) => t.source === raw.seriesSource && t.target.kind === "episode",
      ) ||
      !targets.every((t) =>
        t.target.kind === "film"
          ? t.source === raw.filmSource
          : t.source === raw.seriesSource &&
            series.some(
              (r) =>
                r.seriesId ===
                (t.target.kind === "episode" ? t.target.seriesId : 0),
            ),
      )
    )
      return null;
    return {
      kind: raw.kind,
      listId: raw.listId,
      filmSource: raw.filmSource,
      seriesSource: raw.seriesSource,
      series,
    };
  }
  if (
    !text(raw.source, sourcePattern) ||
    !targets.every((t) => t.source === raw.source)
  )
    return null;
  if (raw.kind === "sonarr-instance" || raw.kind === "sonarr-personal-list") {
    if (
      !exact(
        raw,
        raw.kind === "sonarr-instance"
          ? ["kind", "source", "series"]
          : ["kind", "source", "listId", "series"],
      ) ||
      !Array.isArray(raw.series) ||
      raw.series.length < 1 ||
      raw.series.length > 25 ||
      (raw.kind === "sonarr-personal-list" && !text(raw.listId, uuid))
    )
      return null;
    const series = parseSeriesManifest(raw.series);
    if (!series) return null;
    if (
      !targets.every(
        (t) =>
          t.target.kind === "episode" &&
          series.some(
            (r) =>
              r.seriesId ===
              (t.target.kind === "episode" ? t.target.seriesId : 0),
          ),
      )
    )
      return null;
    return raw.kind === "sonarr-instance"
      ? { kind: raw.kind, source: raw.source as string, series }
      : {
          kind: raw.kind,
          source: raw.source as string,
          listId: raw.listId as string,
          series,
        };
  }
  if (
    exact(raw, ["kind", "source", "listId"]) &&
    raw.kind === "radarr-personal-list" &&
    text(raw.listId, uuid) &&
    targets.every((t) => t.target.kind === "film")
  )
    return { kind: raw.kind, source: raw.source as string, listId: raw.listId };
  if (
    exact(raw, ["kind", "source"]) &&
    raw.kind === "radarr-instance" &&
    targets.every((t) => t.target.kind === "film")
  )
    return { kind: raw.kind, source: raw.source as string };
  if (
    exact(raw, ["kind", "source", "seriesId", "tvdbId"]) &&
    raw.kind === "sonarr-series" &&
    int(raw.seriesId, 1, 2147483647) &&
    int(raw.tvdbId, 1, 2147483647) &&
    targets.every(
      (t) => t.target.kind === "episode" && t.target.seriesId === raw.seriesId,
    )
  )
    return {
      kind: raw.kind,
      source: raw.source as string,
      seriesId: raw.seriesId,
      tvdbId: raw.tvdbId,
    };
  if (
    exact(raw, ["kind", "source", "collectionId", "tmdbId"]) &&
    raw.kind === "radarr-collection" &&
    int(raw.collectionId, 1, 2147483647) &&
    int(raw.tmdbId, 1, 2147483647) &&
    targets.every((t) => t.target.kind === "film")
  )
    return {
      kind: raw.kind,
      source: raw.source as string,
      collectionId: raw.collectionId,
      tmdbId: raw.tmdbId,
    };
  return null;
}
function readGroup(
  db: DatabaseSync,
  id: string,
  targets: Bound[],
  created: number,
  now: number,
): LibraryQualityGoalGroup | null {
  const r = db
    .prepare(
      "SELECT kind,source_id AS source,native_id AS native,provider_id AS provider,state,checked_at_ms AS checkedAtMs,list_id AS listId,series_json AS seriesJson,series_source_id AS seriesSource FROM library_quality_goal_groups WHERE goal_id=?",
    )
    .get(id);
  if (!r) return null;
  const ref =
    r.kind === "mixed-personal-list"
      ? {
          kind: r.kind,
          listId: r.listId,
          filmSource: r.source,
          seriesSource: r.seriesSource,
          series: JSON.parse(String(r.seriesJson)),
        }
      : r.kind === "sonarr-instance" || r.kind === "sonarr-personal-list"
        ? {
            kind: r.kind,
            source: r.source,
            ...(r.kind === "sonarr-personal-list" ? { listId: r.listId } : {}),
            series: JSON.parse(String(r.seriesJson)),
          }
        : r.kind === "sonarr-series"
          ? {
              kind: r.kind,
              source: r.source,
              seriesId: r.native,
              tvdbId: r.provider,
            }
          : r.kind === "radarr-collection"
            ? {
                kind: r.kind,
                source: r.source,
                collectionId: r.native,
                tmdbId: r.provider,
              }
            : r.kind === "radarr-personal-list"
              ? { kind: r.kind, source: r.source, listId: r.listId }
              : { kind: r.kind, source: r.source };
  const reference = parseGroupReference(ref, targets);
  if (
    !reference ||
    !int(r.checkedAtMs, created, now) ||
    (r.state !== "reviewed" && r.state !== "review-required")
  )
    throw Error("INVALID_GROUP");
  return { reference, state: r.state, checkedAtMs: r.checkedAtMs };
}
/** Under the goal transaction: list ownership and exact canonical contents
 * must still match. No list name/title/share/recipient is read or persisted. */
function listGroupStillMatches(
  db: DatabaseSync,
  actor: string,
  reference: LibraryQualityGoalGroupRef | null | undefined,
  targets: Bound[],
) {
  if (
    reference?.kind !== "radarr-personal-list" &&
    reference?.kind !== "sonarr-personal-list" &&
    reference?.kind !== "mixed-personal-list"
  )
    return true;
  if (
    !db
      .prepare("SELECT 1 FROM library_personal_lists WHERE id=? AND owner_id=?")
      .get(reference.listId, actor)
  )
    return false;
  const rows = db
    .prepare(
      "SELECT kind,canonical_id AS canonicalId FROM library_personal_list_items WHERE list_id=? LIMIT 26",
    )
    .all(reference.listId);
  const expected: string[] = [];
  if (reference.kind !== "sonarr-personal-list") {
    for (const t of targets) {
      if (t.target.kind === "film") expected.push("film:" + t.target.tmdbId);
      else if (reference.kind !== "mixed-personal-list") return false;
    }
  }
  if (
    reference.kind === "sonarr-personal-list" ||
    reference.kind === "mixed-personal-list"
  )
    expected.push(...reference.series.map((r) => "series:" + r.tvdbId));
  return (
    rows.length === expected.length &&
    new Set(expected).size === expected.length &&
    new Set(rows.map((r) => r.kind + ":" + r.canonicalId)).size ===
      rows.length &&
    rows.every((r) => expected.includes(r.kind + ":" + r.canonicalId))
  );
}
function parseDraft(raw: unknown, now: number): LibraryQualityGoalDraft | null {
  if (
    (!exact(raw, ["criterion", "dueOn", "preparedAtMs", "targets"]) &&
      !exact(raw, [
        "criterion",
        "dueOn",
        "preparedAtMs",
        "targets",
        "group",
      ])) ||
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
  const group =
    "group" in raw ? parseGroupReference(raw.group, targets) : undefined;
  if (group === null) return null;
  return {
    ...(group ? { group } : {}),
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
      "SELECT id AS session_id,created_at_ms AS created,last_activity_at_ms AS last,absolute_expires_at_ms AS expiry FROM web_sessions WHERE user_id=? AND token_digest=? AND revoked_at_ms IS NULL LIMIT 1",
    )
    .get(actor, digest);
  return (
    !!row &&
    typeof row.session_id === "string" &&
    readLiveSessionAssurance(db, row.session_id, actor, now) !== null &&
    int(row.created, 1, now) &&
    int(row.last, row.created, now) &&
    int(row.expiry, now + 1, row.created + 30 * dayMs) &&
    now - row.last < dayMs
  );
}
function currentGoalSource(
  db: DatabaseSync,
  actor: string,
  source: string,
  customRead?: CustomSourceReadAuthorization,
) {
  const current = db
    .prepare(
      `SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,r.key AS role,r.is_builtin AS builtin
    FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id JOIN arr_instance_grants g ON g.instance_id=i.id JOIN user_accounts u ON u.id=g.user_id JOIN roles r ON r.key=u.role_key
    WHERE i.id=? AND i.is_enabled=1 AND u.id=? AND u.is_active=1 AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) LIMIT 1`,
    )
    .get(source, actor);
  if (!current || !text(current.activationId, uuid)) return null;
  let suffix: readonly unknown[] = [];
  if (current.builtin === 1) {
    if (
      customRead ||
      !["administrator", "user", "observer"].includes(String(current.role))
    )
      return null;
  } else if (current.builtin === 0 && customRead) {
    const proof = readCustomSourceProofUnderSnapshot(
      db,
      actor,
      source,
      customRead,
      ["preferences:read", "quality:read"],
    );
    if (!proof || proof.authority.activationId !== current.activationId)
      return null;
    suffix = proof.stampSuffix;
  } else return null;
  const pin = [
    source,
    current.kind,
    current.baseUrl,
    current.envelope,
    current.address,
    String(current.activated),
    current.version,
    current.activationId,
  ];
  const baseRevision = createHash("sha256")
      .update(JSON.stringify(pin))
      .digest("hex"),
    revision = createHash("sha256")
      .update(JSON.stringify([...pin, ...suffix]))
      .digest("hex");
  return {
    kind: current.kind,
    role: current.role,
    activationId: current.activationId,
    revision,
    baseRevision,
  };
}

function binding(
  db: DatabaseSync,
  actor: string,
  row: Bound,
  editing: boolean,
  customRead?: CustomSourceReadAuthorization,
) {
  const current = currentGoalSource(db, actor, row.source, customRead);
  if (
    !current ||
    current.kind !== (row.target.kind === "film" ? "radarr" : "sonarr") ||
    (row.activationId !== null && current.activationId !== row.activationId) ||
    (editing && current.role === "observer")
  )
    return null;
  return current.revision === row.sourceRevision ? current.activationId : null;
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
  auth: LibraryQualityGoalMutationAuthorization,
  editing: boolean,
  previous?: Uint8Array,
) {
  let first: Uint8Array | null = null;
  const production = isProductionGoalWriteAuth(auth);
  if (
    production &&
    (targets.length !== 1 || targets[0]?.target.kind !== "film")
  )
    return null;
  try {
    for (const row of targets) {
      if (
        !binding(
          db,
          actor,
          row,
          editing,
          isCustomGoalWriteAuth(auth) ? auth.customRead : undefined,
        )
      )
        return null;
      if ("sessionDigest" in auth) {
        if (!validSession(db, actor, auth.sessionDigest, Date.now()))
          return null;
        continue;
      }
      const token = production
        ? auth.productionGoalWrite(
            db,
            actor,
            row.source,
            row.sourceRevision,
            Date.now(),
          )
        : auth.authorize(actor, row.source, row.sourceRevision);
      try {
        if (
          !(token instanceof Uint8Array) ||
          token.length !== 32 ||
          (!production && !validSession(db, actor, token, Date.now())) ||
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
  if (
    !draft ||
    !validActor(actor) ||
    !validMutationAuthorization(auth) ||
    (isProductionGoalWriteAuth(auth) &&
      (draft.group ||
        draft.targets.length !== 1 ||
        draft.targets[0]?.target.kind !== "film"))
  )
    return invalid;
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
      const custom = isCustomGoalWriteAuth(auth) ? auth.customRead : undefined;
      const activation = binding(db, actor, row, true, custom);
      const persistedRevision = custom
        ? currentGoalSource(db, actor, row.source, custom)?.baseRevision
        : row.sourceRevision;
      if (!activation || !persistedRevision) return denied;
      const t = row.target;
      insert.run(
        id,
        ordinal,
        row.source,
        activation,
        persistedRevision,
        t.kind,
        t.kind === "film" ? t.movieId : t.episodeId,
        t.kind === "film" ? t.tmdbId : null,
        t.kind === "episode" ? t.seriesId : null,
        t.kind === "episode" ? t.seasonNumber : null,
        t.kind === "episode" ? t.episodeNumber : null,
        row.profileRevision,
      );
    }
    if (!listGroupStillMatches(db, actor, draft.group, draft.targets))
      return denied;
    if (draft.group) {
      const g = draft.group;
      db.prepare(
        "INSERT INTO library_quality_goal_groups VALUES(?,?,?,?,?,'reviewed',?,?,?,?)",
      ).run(
        id,
        g.kind,
        g.kind === "mixed-personal-list" ? g.filmSource : g.source,
        g.kind === "sonarr-series"
          ? g.seriesId
          : g.kind === "radarr-collection"
            ? g.collectionId
            : null,
        g.kind === "sonarr-series"
          ? g.tvdbId
          : g.kind === "radarr-collection"
            ? g.tmdbId
            : null,
        now,
        g.kind === "radarr-personal-list" ||
          g.kind === "sonarr-personal-list" ||
          g.kind === "mixed-personal-list"
          ? g.listId
          : null,
        g.kind === "sonarr-personal-list" ||
          g.kind === "sonarr-instance" ||
          g.kind === "mixed-personal-list"
          ? JSON.stringify(g.series)
          : null,
        g.kind === "mixed-personal-list" ? g.seriesSource : null,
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
  customRead?: CustomSourceReadAuthorization,
): LibraryQualityGoalDefinition | null {
  const row = db
    .prepare(
      "SELECT g.criterion,g.due_on AS dueOn,g.status,g.version,g.created_at_ms AS createdAtMs,g.updated_at_ms AS updatedAtMs,r.key AS role,r.is_builtin AS builtin FROM library_quality_goals g JOIN user_accounts u ON u.id=g.creator_id JOIN roles r ON r.key=u.role_key WHERE g.id=? AND g.creator_id=? AND u.is_active=1",
    )
    .get(id, actor);
  if (
    !row ||
    (customRead
      ? row.builtin !== 0
      : row.builtin !== 1 ||
        !["administrator", "user", "observer"].includes(String(row.role))) ||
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
  const group = readGroup(db, id, checked.targets, row.createdAtMs, now);
  let visibleTargets = checked.targets;
  if (customRead) {
    const projected: Bound[] = [];
    for (const target of checked.targets) {
      const source = currentGoalSource(db, actor, target.source, customRead);
      if (
        !source ||
        source.kind !== (target.target.kind === "film" ? "radarr" : "sonarr") ||
        source.activationId !== target.activationId ||
        source.baseRevision !== target.sourceRevision
      )
        return null;
      projected.push({ ...target, sourceRevision: source.revision });
    }
    visibleTargets = projected;
  }
  return {
    ...(group ? { group } : {}),
    id,
    status: row.status,
    canEdit: customRead
      ? "sessionDigest" in customRead &&
        !("channel" in customRead) &&
        visibleTargets.every(
          (t) =>
            !!readCustomSourceProofUnderSnapshot(
              db,
              actor,
              t.source,
              customRead,
              [
                "library:read",
                "preferences:read",
                "preferences:write",
                "quality:read",
              ],
              now,
            ),
        )
      : row.role === "administrator" || row.role === "user",
    version: row.version,
    createdAtMs: row.createdAtMs,
    updatedAtMs: row.updatedAtMs,
    criterion: checked.criterion,
    dueOn: checked.dueOn,
    targets: visibleTargets,
    progress,
  };
}
function verifyCustomGoalRead(
  db: DatabaseSync,
  actor: string,
  targets: Bound[],
  auth: CustomGoalReadAuth,
) {
  return targets.every(
    (t) =>
      !!binding(db, actor, t, false, auth.customRead) &&
      ("authorizeRead" in auth
        ? auth.authorizeRead(actor, t.source, t.sourceRevision) === true
        : validSession(db, actor, auth.sessionDigest, Date.now())),
  );
}
/** INTERNAL load: includes private binding revisions for the trusted evaluator.
 * Do not expose this object directly in Web/MCP. Every source must still be
 * readable; a stale, revoked, foreign or orphaned selection returns no fields. */
/** Production MCP may touch only the user's unscheduled single-film goals. */
function productionGoalEditable(
  db: DatabaseSync,
  value: LibraryQualityGoalDefinition,
) {
  return (
    !value.group &&
    value.targets.length === 1 &&
    value.targets[0]?.target.kind === "film" &&
    !db
      .prepare("SELECT 1 FROM library_quality_goal_schedules WHERE goal_id=?")
      .get(value.id)
  );
}
export function loadLibraryQualityGoalUnderLease(
  canonical: string,
  actor: unknown,
  id: unknown,
  auth: unknown,
): LibraryQualityGoalLoadedResult {
  if (
    !validActor(actor) ||
    !text(id, uuid) ||
    (!validAuthorization(auth) &&
      !isReadAuthorization(auth) &&
      !isProductionGoalWriteAuth(auth) &&
      !isCustomGoalReadAuth(auth))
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
    const custom = isCustomGoalReadAuth(auth) ? auth : null;
    const value = readOwnedDefinition(
      db,
      actor,
      id,
      Date.now(),
      custom?.customRead,
    );
    if (
      !value ||
      (isProductionGoalWriteAuth(auth) && !productionGoalEditable(db, value))
    )
      return denied;
    if (custom) {
      if (
        !verifyCustomGoalRead(db, actor, value.targets, custom) ||
        !verifyCustomGoalRead(db, actor, value.targets, custom)
      )
        return denied;
    } else if (isReadAuthorization(auth)) {
      const verified = () =>
        value.targets.every(
          (row) =>
            !!binding(db!, actor, row, false) &&
            auth.authorizeRead(actor, row.source, row.sourceRevision) === true,
        );
      if (!verified() || !verified()) return denied;
    } else if (validAuthorization(auth) || isProductionGoalWriteAuth(auth)) {
      first = authorizeAll(db, actor, value.targets, auth, false);
      if (!first) return denied;
      const last = authorizeAll(db, actor, value.targets, auth, false, first);
      try {
        if (!last || !timingSafeEqual(first, last)) return denied;
      } finally {
        last?.fill(0);
      }
    } else return denied;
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
/** Internal proof from the bounded native evaluator, never accepted from a transport. */
function groupCheck(
  raw: unknown,
  d: LibraryQualityGoalDefinition,
  now: number,
) {
  if (
    !d.group ||
    d.group.state !== "reviewed" ||
    !exact(raw, ["state", "definitionVersion", "checkedAtMs"]) ||
    raw.definitionVersion !== d.version ||
    (raw.state !== "matched" && raw.state !== "changed") ||
    !int(raw.checkedAtMs, Math.max(d.group.checkedAtMs, now - 30_000), now)
  )
    return null;
  return { state: raw.state, checkedAtMs: raw.checkedAtMs };
}
function applyGroupCheck(
  db: DatabaseSync,
  d: LibraryQualityGoalDefinition,
  check: NonNullable<ReturnType<typeof groupCheck>>,
) {
  const changed = check.state === "changed";
  const updated = db
    .prepare(
      "UPDATE library_quality_goal_groups SET state=?,checked_at_ms=? WHERE goal_id=? AND state='reviewed' AND checked_at_ms<=?",
    )
    .run(
      changed ? "review-required" : "reviewed",
      check.checkedAtMs,
      d.id,
      check.checkedAtMs,
    );
  if (updated.changes !== 1) throw Error("GROUP_CONFLICT");
  if (changed) {
    suspendSchedule(db, d.id, "goal-changed");
    recordQualityGoalNotice(
      db,
      d,
      "group-changed",
      check.checkedAtMs,
      Date.now(),
    );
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
  if (
    !validActor(actor) ||
    !text(id, uuid) ||
    !validMutationAuthorization(auth)
  )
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
    const value = readOwnedDefinition(
      db,
      actor,
      id,
      now,
      isCustomGoalWriteAuth(auth) ? auth.customRead : undefined,
    );
    if (
      !value ||
      value.status !== "active" ||
      (isProductionGoalWriteAuth(auth) && !productionGoalEditable(db, value))
    )
      return denied;
    first = authorizeAll(db, actor, value.targets, auth, true);
    if (!first) return denied;
    const grouped = !!value.group;
    const wrapped = exact(raw, ["progress", "groupCheck"]);
    const check =
      grouped && wrapped ? groupCheck(raw.groupCheck, value, now) : null;
    if ((grouped && !check) || (!grouped && wrapped)) return invalid;
    const listChanged =
      !!check &&
      !listGroupStillMatches(db, actor, value.group?.reference, value.targets);
    if (check && (check.state === "changed" || listChanged)) {
      if (!wrapped || (check.state === "changed" && raw.progress !== null))
        return invalid;
      const last = authorizeAll(db, actor, value.targets, auth, true, first);
      try {
        if (!last || !timingSafeEqual(first, last)) return denied;
      } finally {
        last?.fill(0);
      }
      applyGroupCheck(db, value, { ...check, state: "changed" });
      db.exec("COMMIT");
      return { state: "review-required" };
    }
    const progress = progressValue(
      wrapped ? raw.progress : raw,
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
    if (check) applyGroupCheck(db, value, check);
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
  singleFilmOnly = false,
  maxExplicitFilmTargets = 1,
  includeNamedSeries = false,
  includeNamedFilms = false,
  includeNamedSeriesAggregates = false,
): LibraryQualityGoalListedResult {
  if (
    !int(maxExplicitFilmTargets, 1, 10) ||
    typeof includeNamedSeries !== "boolean" ||
    typeof includeNamedFilms !== "boolean" ||
    typeof includeNamedSeriesAggregates !== "boolean" ||
    (includeNamedSeriesAggregates && !includeNamedSeries) ||
    ((includeNamedSeries ||
      includeNamedFilms ||
      includeNamedSeriesAggregates) &&
      (!singleFilmOnly ||
        !validAuthorization(auth) ||
        !("sessionDigest" in auth))) ||
    !validActor(actor) ||
    (!validAuthorization(auth) &&
      !isReadAuthorization(auth) &&
      !isCustomGoalReadAuth(auth)) ||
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
    const custom = isCustomGoalReadAuth(auth) ? auth : null;
    const role = db
      .prepare(
        "SELECT r.key,r.is_builtin AS builtin FROM user_accounts u JOIN roles r ON r.key=u.role_key WHERE u.id=? AND u.is_active=1",
      )
      .get(actor);
    if (
      !role ||
      (custom
        ? role.builtin !== 0
        : role.builtin !== 1 ||
          !["administrator", "user", "observer"].includes(String(role.key)))
    )
      return denied;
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
      if (custom)
        return verifyCustomGoalRead(db!, actor, value.targets, custom);
      if (isReadAuthorization(auth))
        return value.targets.every(
          (row) =>
            !!binding(db!, actor, row, false) &&
            auth.authorizeRead(actor, row.source, row.sourceRevision) === true,
        );
      if (!validAuthorization(auth)) return false;
      const token = authorizeAll(db!, actor, value.targets, auth, false);
      try {
        return !!token;
      } finally {
        token?.fill(0);
      }
    };
    for (const row of rows) {
      if (!text(row.id, uuid)) return unavailable;
      const value = readOwnedDefinition(
        db,
        actor,
        row.id,
        now,
        custom?.customRead,
      );
      if (!value) {
        if (custom) continue;
        return unavailable;
      }
      const filmRef =
        value.group?.reference.kind === "radarr-collection" ||
        value.group?.reference.kind === "radarr-instance" ||
        value.group?.reference.kind === "radarr-personal-list"
          ? value.group.reference
          : null;
      const seriesRef =
        value.group?.reference.kind === "sonarr-series"
          ? value.group.reference
          : null;
      const seriesAggregateRef =
        value.group?.reference.kind === "sonarr-instance" ||
        value.group?.reference.kind === "sonarr-personal-list"
          ? value.group.reference
          : null;
      if (
        (!singleFilmOnly ||
          (!value.group &&
            value.targets.length >= 1 &&
            value.targets.length <= (custom ? 1 : maxExplicitFilmTargets) &&
            value.targets.every(
              (t) =>
                t.target.kind === "film" &&
                t.source === value.targets[0]?.source,
            ) &&
            new Set(
              value.targets.map((t) =>
                t.target.kind === "film" ? t.target.movieId : 0,
              ),
            ).size === value.targets.length &&
            new Set(
              value.targets.map((t) =>
                t.target.kind === "film" ? t.target.tmdbId : 0,
              ),
            ).size === value.targets.length) ||
          (includeNamedSeries &&
            !custom &&
            ["administrator", "user"].includes(String(role.key)) &&
            sources.size === 1 &&
            seriesRef &&
            value.targets.length >= 1 &&
            value.targets.length <= 25 &&
            value.targets.every(
              (t) =>
                t.target.kind === "episode" &&
                t.source === seriesRef.source &&
                t.target.seriesId === seriesRef.seriesId,
            )) ||
          (includeNamedSeriesAggregates &&
            !custom &&
            ["administrator", "user"].includes(String(role.key)) &&
            sources.size === 1 &&
            seriesAggregateRef &&
            value.targets.length >= 1 &&
            value.targets.length <= 25 &&
            value.targets.every(
              (t) =>
                t.target.kind === "episode" &&
                t.source === seriesAggregateRef.source &&
                seriesAggregateRef.series?.some(
                  (row) =>
                    row.seriesId ===
                    (t.target.kind === "episode" ? t.target.seriesId : 0),
                ),
            )) ||
          (includeNamedFilms &&
            !custom &&
            ["administrator", "user"].includes(String(role.key)) &&
            sources.size === 1 &&
            filmRef &&
            value.targets.length >= 1 &&
            value.targets.length <= 25 &&
            value.targets.every(
              (t) => t.target.kind === "film" && t.source === filmRef.source,
            ))) &&
        checked(value)
      )
        visible.push(value);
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
      canEdit: custom
        ? isCustomGoalWriteAuth(auth) &&
          [...sources].every(
            (source) =>
              !!readCustomSourceProofUnderSnapshot(
                db!,
                actor,
                source,
                custom.customRead,
                [
                  "library:read",
                  "preferences:read",
                  "preferences:write",
                  "quality:read",
                ],
                now,
              ),
          )
        : role.key !== "observer",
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
    !validMutationAuthorization(auth) ||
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
    const custom = isCustomGoalWriteAuth(auth) ? auth.customRead : undefined;
    if (!role && !custom) return denied;
    const value = readOwnedDefinition(db, actor, id, now, custom);
    if (
      !value ||
      (isProductionGoalWriteAuth(auth) && !productionGoalEditable(db, value))
    )
      return denied;
    const mustBind =
      !!custom || action === "resume" || !("sessionDigest" in auth);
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
      (action === "resume" &&
        (value.status !== "paused" || value.group?.state === "review-required"))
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

// The opt-in periodic evaluator has a separate durable authority. It is never
// a synthetic Web/OAuth session and cannot admit a native mutation.
type GoalSchedule =
  import("./library-quality-goals-types.js").LibraryQualityGoalSchedule;
type ScheduleResult =
  import("./library-quality-goals-types.js").LibraryQualityGoalScheduleResult;
type CycleResult =
  import("./library-quality-goals-types.js").LibraryQualityGoalScheduleCycleResult;
type Claim =
  import("./library-quality-goals-types.js").LibraryQualityGoalScheduledClaim;
type ScheduleRow = GoalSchedule & {
  goalId: string;
  claimId: string | null;
  claimedAtMs: number | null;
};
const maxScheduledGoals = 500;
const claimTtlMs = 60_000;
const scheduleColumns =
  "goal_id AS goalId,definition_version AS definitionVersion,version,interval_days AS intervalDays,status,reason,next_due_at_ms AS nextDueAtMs,claim_id AS claimId,claimed_at_ms AS claimedAtMs";
const scheduleReasons = [
  "configured",
  "disabled",
  "authority-changed",
  "goal-changed",
  "profile-changed",
  "restored",
  "interrupted",
] as const;
function asSchedule(
  row: Record<string, unknown> | undefined,
): ScheduleRow | null {
  if (
    !row ||
    !text(row.goalId, uuid) ||
    !int(row.definitionVersion, 1, 2147483647) ||
    !int(row.version, 1, 2147483647) ||
    (row.intervalDays !== 1 && row.intervalDays !== 7) ||
    !["enabled", "disabled", "suspended"].includes(String(row.status)) ||
    !scheduleReasons.includes(row.reason as GoalSchedule["reason"]) ||
    (row.status === "enabled"
      ? !int(row.nextDueAtMs, 1, Number.MAX_SAFE_INTEGER)
      : row.nextDueAtMs !== null) ||
    (row.claimId === null
      ? row.claimedAtMs !== null
      : !text(row.claimId, uuid) ||
        !int(row.claimedAtMs, 1, Number.MAX_SAFE_INTEGER) ||
        row.status !== "enabled")
  )
    return null;
  return row as ScheduleRow;
}
function showSchedule(row: ScheduleRow): GoalSchedule {
  return {
    version: row.version,
    definitionVersion: row.definitionVersion,
    intervalDays: row.intervalDays,
    status: row.status,
    reason: row.reason,
    nextDueAtMs: row.nextDueAtMs,
  };
}
function scheduleFor(db: DatabaseSync, goalId: string) {
  return asSchedule(
    db
      .prepare(
        `SELECT ${scheduleColumns} FROM library_quality_goal_schedules WHERE goal_id=?`,
      )
      .get(goalId),
  );
}
function scheduleTx<T>(
  canonical: string,
  work: (db: DatabaseSync) => T,
): T | typeof unavailable {
  let db: DatabaseSync | null = null;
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
    const result = work(db);
    db.exec("COMMIT");
    return result;
  } catch {
    return unavailable;
  } finally {
    if (db?.isTransaction) db.exec("ROLLBACK");
    db?.close();
  }
}
function scheduleRead<T>(
  canonical: string,
  work: (db: DatabaseSync) => T,
): T | null {
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(canonical, {
      readOnly: true,
      allowExtension: false,
      timeout: 500,
    });
    db.exec("PRAGMA trusted_schema=OFF;PRAGMA query_only=ON;BEGIN");
    return work(db);
  } catch {
    return null;
  } finally {
    if (db?.isTransaction) db.exec("ROLLBACK");
    db?.close();
  }
}
type NamedGoalScheduleRealm = Readonly<{
  kind: "production-named";
  explicitGroups: boolean;
  series: boolean;
  films: boolean;
  aggregates?: boolean;
}>;
type GoalScheduleRealm =
  "local" | "production" | "production-group" | NamedGoalScheduleRealm;
type NamedScheduleKind =
  | "sonarr-series"
  | "radarr-collection"
  | "radarr-instance"
  | "radarr-personal-list"
  | "sonarr-instance"
  | "sonarr-personal-list";
const aggregateScheduleKind = (kind: unknown) =>
  kind === "sonarr-instance" || kind === "sonarr-personal-list";
const explicitGroupsAllowed = (realm: GoalScheduleRealm) =>
  realm === "production-group" ||
  (typeof realm === "object" && realm.explicitGroups === true);
function namedScheduleKindAllowed(
  realm: GoalScheduleRealm,
  kind: unknown,
): kind is NamedScheduleKind {
  return (
    typeof realm === "object" &&
    realm.kind === "production-named" &&
    (kind === "sonarr-series"
      ? realm.series === true
      : aggregateScheduleKind(kind)
        ? realm.series === true && realm.aggregates === true
        : (kind === "radarr-collection" ||
            kind === "radarr-instance" ||
            kind === "radarr-personal-list") &&
          realm.films === true)
  );
}
const productionRealm = (realm: GoalScheduleRealm) => realm !== "local";
function productionGoalConsent(db: DatabaseSync, goalId: string) {
  return db
    .prepare(
      "SELECT * FROM library_production_quality_goal_consents WHERE goal_id=?",
    )
    .get(goalId);
}
function productionGroupGoalConsent(db: DatabaseSync, goalId: string) {
  return db
    .prepare(
      "SELECT selection_digest FROM library_production_quality_goal_group_consents WHERE goal_id=?",
    )
    .get(goalId);
}
function productionNamedGoalConsent(db: DatabaseSync, goalId: string) {
  return db
    .prepare(
      "SELECT reference_kind,selection_digest FROM library_production_quality_goal_named_consents WHERE goal_id=?",
    )
    .get(goalId);
}
function productionAggregateGoalConsent(db: DatabaseSync, goalId: string) {
  return db
    .prepare(
      "SELECT reference_kind,selection_digest FROM library_production_quality_goal_aggregate_consents WHERE goal_id=?",
    )
    .get(goalId);
}
function explicitProductionFilmSelection(
  d: LibraryQualityGoalDefinition,
  realm: GoalScheduleRealm,
) {
  if (
    d.group ||
    d.targets.length < 1 ||
    d.targets.length > (explicitGroupsAllowed(realm) ? 10 : 1)
  )
    return false;
  const native = new Set<number>(),
    canonical = new Set<number>();
  return d.targets.every((t) => {
    if (
      t.target.kind !== "film" ||
      t.source !== d.targets[0]?.source ||
      native.has(t.target.movieId) ||
      canonical.has(t.target.tmdbId)
    )
      return false;
    native.add(t.target.movieId);
    canonical.add(t.target.tmdbId);
    return true;
  });
}
function productionNamedSelection(
  d: LibraryQualityGoalDefinition,
  realm: GoalScheduleRealm,
  requireReviewed = true,
): NamedScheduleKind | null {
  const ref = d.group?.reference;
  if (
    !ref ||
    ref.kind === "mixed-personal-list" ||
    !namedScheduleKindAllowed(realm, ref.kind) ||
    (requireReviewed && d.group?.state !== "reviewed") ||
    d.targets.length < 1 ||
    d.targets.length > 25
  )
    return null;
  const ids = new Set<number>(),
    positions = new Set<string>();
  for (const row of d.targets) {
    const t = row.target;
    if (row.source !== ref.source) return null;
    if (
      ref.kind === "sonarr-series" ||
      ref.kind === "sonarr-instance" ||
      ref.kind === "sonarr-personal-list"
    ) {
      if (
        t.kind !== "episode" ||
        !(ref.kind === "sonarr-series"
          ? t.seriesId === ref.seriesId
          : ref.series.some(
              (s) => s.seriesId === (t.kind === "episode" ? t.seriesId : 0),
            )) ||
        ids.has(t.episodeId) ||
        positions.has(`${t.seriesId}:${t.seasonNumber}:${t.episodeNumber}`)
      )
        return null;
      ids.add(t.episodeId);
      positions.add(`${t.seriesId}:${t.seasonNumber}:${t.episodeNumber}`);
    } else {
      if (
        t.kind !== "film" ||
        ids.has(t.movieId) ||
        positions.has(String(t.tmdbId))
      )
        return null;
      ids.add(t.movieId);
      positions.add(String(t.tmdbId));
    }
  }
  return ref.kind;
}
function namedSelectionDigest(d: LibraryQualityGoalDefinition) {
  return createHash("sha256")
    .update(JSON.stringify([d.group?.reference, selectionDigest(d)]))
    .digest("hex");
}
function selectionDigest(d: LibraryQualityGoalDefinition) {
  return createHash("sha256")
    .update(
      JSON.stringify(
        d.targets.map((t) => [
          t.source,
          t.activationId,
          t.sourceRevision,
          t.target,
          t.profileRevision,
        ]),
      ),
    )
    .digest("hex");
}
/** A runtime starting without the independent group opt-in revokes only the
 * actual group consents and suspends the associated schedule. Even turning
 * the flag back on cannot restore authority without explicit owner consent. */
export function revokeDisabledProductionGoalGroupsUnderLease(
  canonical: string,
) {
  return (
    scheduleTx(canonical, (db) => {
      db.exec(
        "UPDATE library_quality_goal_schedules SET status='suspended',reason='authority-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL WHERE status='enabled' AND goal_id IN (SELECT goal_id FROM library_production_quality_goal_group_consents)",
      );
      db.exec("DELETE FROM library_production_quality_goal_group_consents");
      return true as const;
    }) === true
  );
}
export function revokeDisabledProductionNamedGoalSchedulesUnderLease(
  canonical: string,
  series = false,
  films = false,
  aggregates = false,
) {
  return (
    scheduleTx(canonical, (db) => {
      const selection =
        "SELECT goal_id FROM library_production_quality_goal_named_consents WHERE (reference_kind='sonarr-series' AND ?=0) OR (reference_kind<>'sonarr-series' AND ?=0)";
      db.prepare(
        "UPDATE library_quality_goal_schedules SET status='suspended',reason='authority-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL WHERE status='enabled' AND goal_id IN (" +
          selection +
          ")",
      ).run(series ? 1 : 0, films ? 1 : 0);
      db.prepare(
        "DELETE FROM library_production_quality_goal_named_consents WHERE goal_id IN (" +
          selection +
          ")",
      ).run(series ? 1 : 0, films ? 1 : 0);
      if (!series || !aggregates) {
        db.exec(
          "UPDATE library_quality_goal_schedules SET status='suspended',reason='authority-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL WHERE status='enabled' AND goal_id IN (SELECT goal_id FROM library_production_quality_goal_aggregate_consents)",
        );
        db.exec(
          "DELETE FROM library_production_quality_goal_aggregate_consents",
        );
      }
      return true as const;
    }) === true
  );
}
function goalRealmMatches(
  db: DatabaseSync,
  goalId: string,
  realm: GoalScheduleRealm,
) {
  const consent = productionGoalConsent(db, goalId);
  if (!productionRealm(realm)) return !consent;
  if (!consent) return false;
  const group = productionGroupGoalConsent(db, goalId),
    named = productionNamedGoalConsent(db, goalId),
    aggregate = productionAggregateGoalConsent(db, goalId);
  if ([group, named, aggregate].filter(Boolean).length > 1) return false;
  return (
    (!group || explicitGroupsAllowed(realm)) &&
    (!named || namedScheduleKindAllowed(realm, named.reference_kind)) &&
    (!aggregate || namedScheduleKindAllowed(realm, aggregate.reference_kind))
  );
}
/** Single-film production schedule approval excludes historical groups and
 * binds role assignment, exact confirmed MFA factor and source grant epoch. */
function productionGoalAuthority(
  db: DatabaseSync,
  actor: string,
  d: LibraryQualityGoalDefinition,
  realm: GoalScheduleRealm,
) {
  const target = d.targets[0];
  const namedKind = productionNamedSelection(d, realm);
  if (!target || (!namedKind && !explicitProductionFilmSelection(d, realm)))
    return null;
  const row = db
    .prepare(
      `SELECT ar.revision,f.id AS factor_id,f.confirmed_at_ms,gr.revision AS grant_revision,c.base_url
    FROM user_accounts u JOIN roles r ON r.key=u.role_key AND r.is_builtin=1
    JOIN account_role_assignment_revisions ar ON ar.user_id=u.id
    JOIN totp_factors f ON f.user_id=u.id
    JOIN arr_instance_grants g ON g.user_id=u.id AND g.instance_id=?
    JOIN custom_source_grant_revisions gr ON gr.user_id=g.user_id AND gr.instance_id=g.instance_id
    JOIN arr_instance_connections c ON c.instance_id=g.instance_id
    WHERE u.id=? AND u.is_active=1 AND r.key IN ('administrator','user')
    AND g.level IN ('read','write') AND f.confirmed_at_ms IS NOT NULL`,
    )
    .get(target.source, actor);
  return row &&
    int(row.revision, 1, Number.MAX_SAFE_INTEGER) &&
    typeof row.factor_id === "string" &&
    row.factor_id.length > 0 &&
    row.factor_id.length <= 128 &&
    int(row.confirmed_at_ms, 1, Number.MAX_SAFE_INTEGER) &&
    text(row.grant_revision, /^[0-9a-f]{32}$/u) &&
    typeof row.base_url === "string" &&
    row.base_url.startsWith("https://")
    ? {
        assignmentRevision: row.revision,
        factorId: row.factor_id,
        factorAt: row.confirmed_at_ms,
        grantRevision: row.grant_revision,
        groupDigest:
          !namedKind && d.targets.length > 1 ? selectionDigest(d) : null,
        namedKind,
        namedDigest: namedKind ? namedSelectionDigest(d) : null,
      }
    : null;
}
function productionGoalMfa(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  const sessionId = db
    .prepare(
      "SELECT id FROM web_sessions WHERE user_id=? AND token_digest=? AND revoked_at_ms IS NULL",
    )
    .get(actor, digest)?.id;
  return (
    typeof sessionId === "string" &&
    validSession(db, actor, digest, now) &&
    readLiveSessionAssurance(db, sessionId, actor, now) === "mfa"
  );
}
function scheduleOwner(
  db: DatabaseSync,
  row: ScheduleRow,
  now: number,
  realm: GoalScheduleRealm = "local",
) {
  const owner = db
    .prepare("SELECT creator_id AS actor FROM library_quality_goals WHERE id=?")
    .get(row.goalId)?.actor;
  if (!validActor(owner)) return null;
  const d = readOwnedDefinition(db, owner, row.goalId, now);
  if (
    !d ||
    !d.canEdit ||
    d.status !== "active" ||
    d.group?.state === "review-required" ||
    d.version !== row.definitionVersion ||
    !d.targets.every((t) => !!binding(db, owner, t, true))
  )
    return null;
  if (!goalRealmMatches(db, row.goalId, realm)) return null;
  if (productionRealm(realm)) {
    const authority = productionGoalAuthority(db, owner, d, realm),
      consent = productionGoalConsent(db, row.goalId),
      group = productionGroupGoalConsent(db, row.goalId),
      named = productionNamedGoalConsent(db, row.goalId),
      aggregate = productionAggregateGoalConsent(db, row.goalId);
    const aggregateKind = aggregateScheduleKind(authority?.namedKind);
    const actualNamed = aggregateKind ? aggregate : named;
    if (
      !authority ||
      !consent ||
      consent.schedule_version !== row.version ||
      consent.definition_version !== row.definitionVersion ||
      consent.assignment_revision !== authority.assignmentRevision ||
      consent.factor_id !== authority.factorId ||
      consent.factor_confirmed_at_ms !== authority.factorAt ||
      consent.source_grant_revision !== authority.grantRevision ||
      (authority.groupDigest === null
        ? !!group
        : group?.selection_digest !== authority.groupDigest) ||
      (aggregateKind ? !!named : !!aggregate) ||
      (authority.namedDigest === null
        ? !!actualNamed
        : !actualNamed ||
          actualNamed.selection_digest !== authority.namedDigest ||
          actualNamed.reference_kind !== authority.namedKind)
    )
      return null;
  }
  return { actor: owner, definition: d };
}
function suspendSchedule(
  db: DatabaseSync,
  goalId: string,
  reason: "authority-changed" | "goal-changed" | "profile-changed",
) {
  db.prepare(
    "UPDATE library_quality_goal_schedules SET status='suspended',reason=?,version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL WHERE goal_id=? AND status='enabled'",
  ).run(reason, goalId);
}
function exactClaim(raw: unknown): raw is Claim {
  return (
    exact(raw, ["goalId", "claimId"]) &&
    text(raw.goalId, uuid) &&
    text(raw.claimId, uuid)
  );
}
function liveClaim(
  db: DatabaseSync,
  claim: Claim,
  now: number,
  realm: GoalScheduleRealm = "local",
) {
  const row = scheduleFor(db, claim.goalId);
  if (
    !row ||
    row.status !== "enabled" ||
    row.claimId !== claim.claimId ||
    row.claimedAtMs === null ||
    !int(row.claimedAtMs, now - claimTtlMs + 1, now)
  )
    return null;
  const owner = scheduleOwner(db, row, now, realm);
  return owner ? { row, ...owner } : null;
}

/** Explicit local opt-in only: live current owner, current definition and
 * independent schedule CAS. Turning a schedule off also invalidates a claim.
 * No operator or global switch can silently enroll existing goals. */
export function configureLibraryQualityGoalScheduleUnderLease(
  canonical: string,
  actor: unknown,
  raw: unknown,
  auth: unknown,
  realm: GoalScheduleRealm = "local",
): ScheduleResult {
  if (
    !validActor(actor) ||
    !validAuthorization(auth) ||
    !exact(raw, [
      "goalId",
      "expectedDefinitionVersion",
      "expectedScheduleVersion",
      "mode",
      "confirmedByUser",
    ]) ||
    !text(raw.goalId, uuid) ||
    !int(raw.expectedDefinitionVersion, 1, 2147483647) ||
    !int(raw.expectedScheduleVersion, 0, 2147483646) ||
    !["off", "daily", "weekly"].includes(String(raw.mode)) ||
    raw.confirmedByUser !== true
  )
    return invalid;
  const { goalId, expectedDefinitionVersion, expectedScheduleVersion, mode } =
    raw;
  return scheduleTx(canonical, (db): ScheduleResult => {
    const now = Date.now(),
      d = readOwnedDefinition(db, actor, goalId, now);
    if (!d?.canEdit) return denied;
    const existingConsent = productionGoalConsent(db, goalId);
    if (realm === "local" && existingConsent) return denied;
    const authority =
      productionRealm(realm) && mode !== "off"
        ? productionGoalAuthority(db, actor, d, realm)
        : null;
    if (
      productionRealm(realm) &&
      (!("sessionDigest" in auth) ||
        (mode !== "off" &&
          (!authority ||
            !productionGoalMfa(db, actor, auth.sessionDigest, now))))
    )
      return denied;
    const bindRequired = mode !== "off" || !("sessionDigest" in auth);
    const first = bindRequired
      ? authorizeAll(db, actor, d.targets, auth, true)
      : null;
    try {
      if (
        bindRequired
          ? !first
          : !("sessionDigest" in auth) ||
            !validSession(db, actor, auth.sessionDigest, now)
      )
        return denied;
      if (
        d.version !== expectedDefinitionVersion ||
        (mode !== "off" &&
          (d.status !== "active" || d.group?.state === "review-required"))
      )
        return { state: "conflict" };
      const existing = scheduleFor(db, goalId);
      if ((existing?.version ?? 0) !== expectedScheduleVersion)
        return { state: "conflict" };
      if (mode !== "off") {
        const count = db
          .prepare(
            "SELECT count(*) AS n FROM library_quality_goal_schedules WHERE status='enabled' AND goal_id<>?",
          )
          .get(goalId)?.n;
        if (!int(count, 0, maxScheduledGoals - 1)) return unavailable;
      }
      const days =
        mode === "weekly"
          ? 7
          : mode === "daily"
            ? 1
            : (existing?.intervalDays ?? 1);
      const version = expectedScheduleVersion + 1;
      db.prepare(
        `INSERT INTO library_quality_goal_schedules VALUES(?,?,?,?,?,?,?,NULL,NULL)
       ON CONFLICT(goal_id) DO UPDATE SET definition_version=excluded.definition_version,version=excluded.version,interval_days=excluded.interval_days,status=excluded.status,reason=excluded.reason,next_due_at_ms=excluded.next_due_at_ms,claim_id=NULL,claimed_at_ms=NULL`,
      ).run(
        goalId,
        d.version,
        version,
        days,
        mode === "off" ? "disabled" : "enabled",
        mode === "off" ? "disabled" : "configured",
        mode === "off" ? null : now + days * dayMs,
      );
      const last = bindRequired
        ? authorizeAll(db, actor, d.targets, auth, true, first ?? undefined)
        : null;
      try {
        if (
          bindRequired
            ? !last || !first || !timingSafeEqual(first, last)
            : !("sessionDigest" in auth) ||
              !validSession(db, actor, auth.sessionDigest, Date.now())
        )
          throw Error("GOAL_SCHEDULE_REVOKED");
      } finally {
        last?.fill(0);
      }
      if (productionRealm(realm)) {
        if (mode === "off") {
          db.prepare(
            "DELETE FROM library_production_quality_goal_consents WHERE goal_id=?",
          ).run(goalId);
        } else {
          const fresh = productionGoalAuthority(db, actor, d, realm);
          if (
            !authority ||
            !fresh ||
            JSON.stringify(authority) !== JSON.stringify(fresh) ||
            !("sessionDigest" in auth) ||
            !productionGoalMfa(db, actor, auth.sessionDigest, Date.now())
          )
            throw Error("PRODUCTION_GOAL_SCHEDULE_REVOKED");
          db.prepare(
            `INSERT INTO library_production_quality_goal_consents VALUES(?,?,?,?,?,?,?)
             ON CONFLICT(goal_id) DO UPDATE SET schedule_version=excluded.schedule_version,definition_version=excluded.definition_version,
             assignment_revision=excluded.assignment_revision,factor_id=excluded.factor_id,
             factor_confirmed_at_ms=excluded.factor_confirmed_at_ms,source_grant_revision=excluded.source_grant_revision`,
          ).run(
            goalId,
            version,
            d.version,
            authority.assignmentRevision,
            authority.factorId,
            authority.factorAt,
            authority.grantRevision,
          );
          if (authority.groupDigest !== null) {
            db.prepare(
              "INSERT INTO library_production_quality_goal_group_consents VALUES(?,?) ON CONFLICT(goal_id) DO UPDATE SET selection_digest=excluded.selection_digest",
            ).run(goalId, authority.groupDigest);
          } else
            db.prepare(
              "DELETE FROM library_production_quality_goal_group_consents WHERE goal_id=?",
            ).run(goalId);
          const aggregateKind = aggregateScheduleKind(authority.namedKind);
          if (
            authority.namedDigest !== null &&
            authority.namedKind &&
            aggregateKind
          )
            db.prepare(
              "INSERT INTO library_production_quality_goal_aggregate_consents VALUES(?,?,?) ON CONFLICT(goal_id) DO UPDATE SET reference_kind=excluded.reference_kind,selection_digest=excluded.selection_digest",
            ).run(goalId, authority.namedKind, authority.namedDigest);
          else
            db.prepare(
              "DELETE FROM library_production_quality_goal_aggregate_consents WHERE goal_id=?",
            ).run(goalId);
          if (
            authority.namedDigest !== null &&
            authority.namedKind &&
            !aggregateKind
          ) {
            db.prepare(
              "INSERT INTO library_production_quality_goal_named_consents VALUES(?,?,?) ON CONFLICT(goal_id) DO UPDATE SET reference_kind=excluded.reference_kind,selection_digest=excluded.selection_digest",
            ).run(goalId, authority.namedKind, authority.namedDigest);
          } else
            db.prepare(
              "DELETE FROM library_production_quality_goal_named_consents WHERE goal_id=?",
            ).run(goalId);
        }
      }
      const row = scheduleFor(db, goalId);
      if (!row) throw Error("GOAL_SCHEDULE_INVALID");
      return { state: "configured", schedule: showSchedule(row) };
    } finally {
      first?.fill(0);
    }
  });
}

/** Read metadata for the exact owner. OAuth must still be authorized for all
 * selected sources; Web may inspect its own disabled or orphaned schedule. */
export function readLibraryQualityGoalScheduleUnderLease(
  canonical: string,
  actor: unknown,
  id: unknown,
  auth: unknown,
  realm: GoalScheduleRealm = "local",
): ScheduleResult {
  if (
    !validActor(actor) ||
    !text(id, uuid) ||
    (!validAuthorization(auth) &&
      !isReadAuthorization(auth) &&
      !isCustomGoalReadAuth(auth))
  )
    return invalid;
  return (
    scheduleRead(canonical, (db): ScheduleResult => {
      const custom = isCustomGoalReadAuth(auth) ? auth : null;
      const d = readOwnedDefinition(
        db,
        actor,
        id,
        Date.now(),
        custom?.customRead,
      );
      if (!d) return denied;
      if (custom) {
        if (
          !verifyCustomGoalRead(db, actor, d.targets, custom) ||
          !verifyCustomGoalRead(db, actor, d.targets, custom)
        )
          return denied;
      } else if (validAuthorization(auth) && "sessionDigest" in auth) {
        if (!validSession(db, actor, auth.sessionDigest, Date.now()))
          return denied;
      } else if (isReadAuthorization(auth)) {
        const ok = () =>
          d.targets.every(
            (t) =>
              !!binding(db, actor, t, false) &&
              auth.authorizeRead(actor, t.source, t.sourceRevision) === true,
          );
        if (!ok() || !ok()) return denied;
      } else if (validAuthorization(auth)) {
        const first = authorizeAll(db, actor, d.targets, auth, false);
        if (!first) return denied;
        const last = authorizeAll(db, actor, d.targets, auth, false, first);
        try {
          if (!last || !timingSafeEqual(first, last)) return denied;
        } finally {
          first.fill(0);
          last?.fill(0);
        }
      } else return denied;
      const row = scheduleFor(db, id);
      const namedKind = productionNamedSelection(d, realm, false);
      const namedConsent = productionRealm(realm)
        ? aggregateScheduleKind(namedKind)
          ? productionAggregateGoalConsent(db, id)
          : productionNamedGoalConsent(db, id)
        : null;
      // Preserve CAS version so an owner can explicitly configure a legacy
      // schedule, but never present it as enabled in a different realm.
      return {
        state: "schedule",
        schedule: row
          ? goalRealmMatches(db, id, realm) &&
            (!productionRealm(realm) ||
              (namedKind
                ? namedConsent?.reference_kind === namedKind &&
                  namedConsent.selection_digest === namedSelectionDigest(d)
                : !d.group &&
                  (d.targets.length === 1 ||
                    productionGroupGoalConsent(db, id)?.selection_digest ===
                      selectionDigest(d))))
            ? showSchedule(row)
            : {
                ...showSchedule(row),
                status: "disabled",
                reason: "disabled",
                nextDueAtMs: null,
              }
          : null,
      };
    }) ?? unavailable
  );
}

/** One claim globally; a crash or expired claim consumes its interval instead
 * of producing a restart burst. No changes to native media are possible. */
export function claimLibraryQualityGoalScheduleUnderLease(
  canonical: string,
  realm: GoalScheduleRealm = "local",
): CycleResult {
  return scheduleTx(canonical, (db): CycleResult => {
    const now = Date.now();
    const prior = asSchedule(
      db
        .prepare(
          `SELECT ${scheduleColumns} FROM library_quality_goal_schedules WHERE claim_id IS NOT NULL LIMIT 1`,
        )
        .get(),
    );
    if (prior) {
      if (!goalRealmMatches(db, prior.goalId, realm)) {
        // The global single claim can outlive a runtime switch; do not
        // execute or revoke the foreign realm. Expired claims skip one interval.
        if (
          prior.claimedAtMs !== null &&
          int(prior.claimedAtMs, now - claimTtlMs + 1, now)
        )
          return { state: "busy" };
        db.prepare(
          "UPDATE library_quality_goal_schedules SET reason='interrupted',claim_id=NULL,claimed_at_ms=NULL,next_due_at_ms=? WHERE goal_id=? AND claim_id=?",
        ).run(now + prior.intervalDays * dayMs, prior.goalId, prior.claimId);
        return { state: "interrupted" };
      }
      if (!scheduleOwner(db, prior, now, realm)) {
        suspendSchedule(db, prior.goalId, "authority-changed");
        return { state: "suspended" };
      }
      if (
        prior.claimedAtMs !== null &&
        int(prior.claimedAtMs, now - claimTtlMs + 1, now)
      )
        return { state: "busy" };
      db.prepare(
        "UPDATE library_quality_goal_schedules SET reason='interrupted',claim_id=NULL,claimed_at_ms=NULL,next_due_at_ms=? WHERE goal_id=? AND claim_id=?",
      ).run(now + prior.intervalDays * dayMs, prior.goalId, prior.claimId);
      return { state: "interrupted" };
    }
    const row = asSchedule(
      db
        .prepare(
          `SELECT ${scheduleColumns} FROM library_quality_goal_schedules WHERE status='enabled' AND next_due_at_ms<=? AND (EXISTS(SELECT 1 FROM library_production_quality_goal_consents p WHERE p.goal_id=library_quality_goal_schedules.goal_id))=? ORDER BY next_due_at_ms,goal_id LIMIT 1`,
        )
        .get(now, productionRealm(realm) ? 1 : 0),
    );
    if (!row) return { state: "idle" };
    const owner = scheduleOwner(db, row, now, realm);
    if (!owner) {
      suspendSchedule(db, row.goalId, "authority-changed");
      return { state: "suspended" };
    }
    const claimId = randomUUID();
    const changed = db
      .prepare(
        "UPDATE library_quality_goal_schedules SET claim_id=?,claimed_at_ms=? WHERE goal_id=? AND version=? AND status='enabled' AND claim_id IS NULL",
      )
      .run(claimId, now, row.goalId, row.version);
    if (changed.changes !== 1) return unavailable;
    return {
      state: "claimed",
      claim: { goalId: row.goalId, claimId },
      ...owner,
    };
  });
}
/** Called before each network request and again immediately before commit. */
export function preflightLibraryQualityGoalScheduleUnderLease(
  canonical: string,
  raw: unknown,
  realm: GoalScheduleRealm = "local",
): CycleResult {
  if (!exactClaim(raw)) return invalid;
  return (
    scheduleRead(canonical, (db): CycleResult => {
      const ctx = liveClaim(db, raw, Date.now(), realm);
      return ctx
        ? { state: "authorized", actor: ctx.actor, definition: ctx.definition }
        : denied;
    }) ?? unavailable
  );
}
/** Commit only trusted aggregate observations from the claim-specific worker.
 * No replay, no fabricated retroactive history and no native mutation. */
export function finishLibraryQualityGoalScheduleUnderLease(
  canonical: string,
  raw: unknown,
  result: unknown,
  realm: GoalScheduleRealm = "local",
): CycleResult {
  if (
    !exactClaim(raw) ||
    (!exact(result, ["progress"]) && !exact(result, ["progress", "groupCheck"]))
  )
    return invalid;
  return scheduleTx(canonical, (db): CycleResult => {
    const now = Date.now(),
      ctx = liveClaim(db, raw, now, realm);
    if (!ctx) return denied;
    const { row, definition: d } = ctx;
    const wrapped = "groupCheck" in result;
    const check = wrapped ? groupCheck(result.groupCheck, d, now) : null;
    if (
      (wrapped && !check) ||
      (d.group && result.progress !== null && !check) ||
      (check && check.checkedAtMs < (row.claimedAtMs ?? now))
    )
      return invalid;
    const listChanged =
      !!check &&
      !listGroupStillMatches(db, ctx.actor, d.group?.reference, d.targets);
    if (check && (check.state === "changed" || listChanged)) {
      if (check.state === "changed" && result.progress !== null) return invalid;
      applyGroupCheck(db, d, { ...check, state: "changed" });
      return { state: "suspended" };
    }
    const progress =
      result.progress === null
        ? null
        : progressValue(
            result.progress,
            d.targets.length,
            d.version,
            d.createdAtMs,
            now,
          );
    if (
      result.progress !== null &&
      (!progress ||
        now - progress.evaluatedAtMs > 30_000 ||
        progress.evaluatedAtMs < (row.claimedAtMs ?? now))
    )
      return invalid;
    const superseded = !!(
      progress &&
      d.progress &&
      progress.evaluatedAtMs <= d.progress.evaluatedAtMs
    );
    if (progress && !superseded) {
      db.prepare(
        "INSERT INTO library_quality_goal_progress VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(goal_id) DO UPDATE SET definition_version=excluded.definition_version,evaluated_at_ms=excluded.evaluated_at_ms,total=excluded.total,met=excluded.met,not_met=excluded.not_met,unknown=excluded.unknown,profile_changed=excluded.profile_changed",
      ).run(
        d.id,
        progress.definitionVersion,
        progress.evaluatedAtMs,
        progress.total,
        progress.met,
        progress.notMet,
        progress.unknown,
        progress.profileChanged,
      );
    }
    if (!liveClaim(db, raw, Date.now(), realm))
      throw Error("GOAL_SCHEDULE_REVOKED");
    if (check) applyGroupCheck(db, d, check);
    if (progress && !superseded)
      recordQualityGoalMilestone(db, d, progress, now);
    if (progress && !superseded && progress.profileChanged > 0) {
      suspendSchedule(db, d.id, "profile-changed");
      return { state: "suspended" };
    }
    db.prepare(
      "UPDATE library_quality_goal_schedules SET reason=?,next_due_at_ms=?,claim_id=NULL,claimed_at_ms=NULL WHERE goal_id=? AND claim_id=?",
    ).run(
      progress ? "configured" : "interrupted",
      now + row.intervalDays * dayMs,
      d.id,
      raw.claimId,
    );
    return {
      state: superseded ? "superseded" : progress ? "finished" : "interrupted",
    };
  });
}

/** Internal key material is available only through the live exact claim and
 * current pin. The worker never creates a Web session or receives a broad
 * reusable credential. Every target remains read-only. */
export function readLibraryQualityGoalScheduleKeyUnderLease(
  canonical: string,
  raw: unknown,
  source: unknown,
  baseUrl: unknown,
  address: unknown,
  digest: unknown,
  open: (encoded: string, context: SecretEnvelopeContext) => Buffer | null,
  realm: GoalScheduleRealm = "local",
): Buffer | null {
  if (
    !exactClaim(raw) ||
    !text(source, sourcePattern) ||
    typeof baseUrl !== "string" ||
    (productionRealm(realm) && !baseUrl.startsWith("https://")) ||
    typeof address !== "string" ||
    !isIP(address) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32 ||
    typeof open !== "function"
  )
    return null;
  let handed: Buffer | null = null;
  try {
    return scheduleRead(canonical, (db) => {
      const ctx = liveClaim(db, raw, Date.now(), realm);
      if (!ctx || !ctx.definition.targets.some((t) => t.source === source))
        return null;
      const row = db
        .prepare(
          "SELECT base_url AS baseUrl,address,api_key_envelope AS envelope FROM arr_instance_connections WHERE instance_id=?",
        )
        .get(source);
      if (
        !row ||
        row.baseUrl !== baseUrl ||
        row.address !== address ||
        typeof row.envelope !== "string"
      )
        return null;
      const key = open(row.envelope, {
        purpose: "arr-api-key",
        ownerId: "arrpilot-instance",
        recordId: source,
      });
      if (!Buffer.isBuffer(key)) return null;
      try {
        if (
          key.length < 1 ||
          key.length > 256 ||
          !key.every((b) => b >= 33 && b <= 126) ||
          !timingSafeEqual(createHash("sha256").update(key).digest(), digest) ||
          !liveClaim(db, raw, Date.now(), realm)
        )
          return null;
        handed = key;
        return key;
      } finally {
        if (!handed) key.fill(0);
      }
    });
  } catch {
    (handed as Buffer | null)?.fill(0);
    return null;
  }
}

/** A missing or changed approved network pin requires an explicit new opt-in. */
export function suspendLibraryQualityGoalScheduleUnderLease(
  canonical: string,
  raw: unknown,
  realm: GoalScheduleRealm = "local",
): CycleResult {
  if (!exactClaim(raw)) return invalid;
  return scheduleTx(canonical, (db): CycleResult => {
    const ctx = liveClaim(db, raw, Date.now(), realm);
    if (!ctx) return denied;
    suspendSchedule(db, ctx.row.goalId, "authority-changed");
    return { state: "suspended" };
  });
}

type NoticePreference =
  import("./library-quality-goals-types.js").LibraryQualityGoalNoticePreference;
type GoalNotice =
  import("./library-quality-goals-types.js").LibraryQualityGoalNotice;
type NoticeResult =
  import("./library-quality-goals-types.js").LibraryQualityGoalNoticeResult;
const noticeRetentionMs = 366 * dayMs;
const maxOwnerNotices = 500;
function noticePreference(
  db: DatabaseSync,
  goalId: string,
): NoticePreference | null {
  const row = db
    .prepare(
      "SELECT mode,version FROM library_quality_goal_notice_preferences WHERE goal_id=?",
    )
    .get(goalId);
  return !row
    ? { mode: "none", version: 0 }
    : (row.mode === "none" || row.mode === "internal") &&
        int(row.version, 1, 2147483647)
      ? { mode: row.mode, version: row.version }
      : null;
}
/** Local internal notice only, in the same transaction as the independently
 * observed scheduled aggregate. A goal never inserts a shared source event,
 * and no SMTP, webhook, token or device identity is involved. No backfill. */
function recordQualityGoalMilestone(
  db: DatabaseSync,
  d: LibraryQualityGoalDefinition,
  progress: LibraryQualityGoalProgress,
  now: number,
) {
  if (noticePreference(db, d.id)?.mode !== "internal") return;
  const code =
    progress.profileChanged > 0
      ? "profile-changed"
      : progress.met === progress.total &&
          (!d.progress || d.progress.met !== d.progress.total)
        ? "goal-met"
        : null;
  if (!code) return;
  recordQualityGoalNotice(db, d, code, progress.evaluatedAtMs, now);
}
function recordQualityGoalNotice(
  db: DatabaseSync,
  d: LibraryQualityGoalDefinition,
  code: "goal-met" | "profile-changed" | "group-changed",
  observedAtMs: number,
  now: number,
) {
  if (noticePreference(db, d.id)?.mode !== "internal") return;
  const actor = db
    .prepare("SELECT creator_id AS actor FROM library_quality_goals WHERE id=?")
    .get(d.id)?.actor;
  if (!validActor(actor)) return;
  db.prepare(
    "DELETE FROM library_quality_goal_notices WHERE observed_at_ms<? AND goal_id IN (SELECT id FROM library_quality_goals WHERE creator_id=?)",
  ).run(now - noticeRetentionMs, actor);
  db.prepare(
    "INSERT INTO library_quality_goal_notices VALUES(?,?,?,?,?,NULL) ON CONFLICT(goal_id,definition_version,code) DO NOTHING",
  ).run(randomUUID(), d.id, d.version, code, observedAtMs);
  // Retain a bounded private inbox, with no cross-owner eviction.
  db.prepare(
    "DELETE FROM library_quality_goal_notices WHERE id IN (SELECT n.id FROM library_quality_goal_notices n JOIN library_quality_goals g ON g.id=n.goal_id WHERE g.creator_id=? ORDER BY n.observed_at_ms DESC,n.id DESC LIMIT -1 OFFSET ?)",
  ).run(actor, maxOwnerNotices);
}
function visibleNoticeGoal(
  db: DatabaseSync,
  actor: string,
  id: string,
  auth: LibraryQualityGoalReadAuthorization,
  scope: string[] | null,
  realm: GoalScheduleRealm = "local",
) {
  const custom = isCustomGoalReadAuth(auth) ? auth : null;
  const d = readOwnedDefinition(db, actor, id, Date.now(), custom?.customRead);
  if (
    !d ||
    (productionRealm(realm) &&
      ((!explicitProductionFilmSelection(d, realm) &&
        !(
          productionNamedSelection(d, realm, false) &&
          !custom &&
          validAuthorization(auth) &&
          "sessionDigest" in auth
        )) ||
        (custom && d.targets.length > 1))) ||
    !d.targets.every(
      (t) =>
        !!binding(db, actor, t, false, custom?.customRead) &&
        (!scope || scope.includes(t.source)),
    )
  )
    return null;
  if (custom)
    return verifyCustomGoalRead(db, actor, d.targets, custom) ? d : null;
  if (isReadAuthorization(auth))
    return d.targets.every(
      (t) => auth.authorizeRead(actor, t.source, t.sourceRevision) === true,
    )
      ? d
      : null;
  if (!validAuthorization(auth)) return null;
  const first = authorizeAll(db, actor, d.targets, auth, false);
  if (!first) return null;
  first.fill(0);
  return d;
}
/** Explicit notification preference, independent of automatic scheduling. */
export function setLibraryQualityGoalNoticePreferenceUnderLease(
  canonical: string,
  actor: unknown,
  raw: unknown,
  auth: unknown,
): NoticeResult {
  if (
    !validActor(actor) ||
    !validAuthorization(auth) ||
    !exact(raw, ["goalId", "expectedVersion", "mode", "confirmedByUser"]) ||
    !text(raw.goalId, uuid) ||
    !int(raw.expectedVersion, 0, 2147483646) ||
    (raw.mode !== "none" && raw.mode !== "internal") ||
    raw.confirmedByUser !== true
  )
    return invalid;
  const { goalId, expectedVersion, mode } = raw;
  return scheduleTx(canonical, (db): NoticeResult => {
    const d = readOwnedDefinition(db, actor, goalId, Date.now());
    if (!d?.canEdit) return denied;
    const bindRequired = mode !== "none" || !("sessionDigest" in auth);
    const first = bindRequired
      ? authorizeAll(db, actor, d.targets, auth, true)
      : null;
    try {
      if (
        bindRequired
          ? !first
          : !("sessionDigest" in auth) ||
            !validSession(db, actor, auth.sessionDigest, Date.now())
      )
        return denied;
      const p = noticePreference(db, goalId);
      if (!p || p.version !== expectedVersion) return { state: "conflict" };
      const next = expectedVersion + 1;
      db.prepare(
        "INSERT INTO library_quality_goal_notice_preferences VALUES(?,?,?) ON CONFLICT(goal_id) DO UPDATE SET mode=excluded.mode,version=excluded.version",
      ).run(goalId, mode, next);
      const last = bindRequired
        ? authorizeAll(db, actor, d.targets, auth, true, first ?? undefined)
        : null;
      try {
        if (
          bindRequired
            ? !first || !last || !timingSafeEqual(first, last)
            : !("sessionDigest" in auth) ||
              !validSession(db, actor, auth.sessionDigest, Date.now())
        )
          throw Error("GOAL_NOTICE_REVOKED");
      } finally {
        last?.fill(0);
      }
      return { state: "preference", preference: { mode, version: next } };
    } finally {
      first?.fill(0);
    }
  });
}
export function readLibraryQualityGoalNoticePreferenceUnderLease(
  canonical: string,
  actor: unknown,
  goalId: unknown,
  auth: unknown,
  scope: unknown,
): NoticeResult {
  if (
    !validActor(actor) ||
    !text(goalId, uuid) ||
    (!validAuthorization(auth) &&
      !isReadAuthorization(auth) &&
      !isCustomGoalReadAuth(auth)) ||
    !noticeScope(scope, auth)
  )
    return invalid;
  return (
    scheduleRead(canonical, (db): NoticeResult => {
      if (!visibleNoticeGoal(db, actor, goalId, auth, scope)) return denied;
      const preference = noticePreference(db, goalId);
      return preference && visibleNoticeGoal(db, actor, goalId, auth, scope)
        ? { state: "preference", preference }
        : denied;
    }) ?? unavailable
  );
}
function noticeScope(
  raw: unknown,
  auth: LibraryQualityGoalReadAuthorization,
): raw is string[] | null {
  // Only a live Web session may ask for its own global inbox. OAuth always
  // supplies the exact currently approved source set; never infer wildcards.
  return raw === null
    ? validAuthorization(auth) && "sessionDigest" in auth
    : Array.isArray(raw) &&
        raw.length > 0 &&
        raw.length <= 25 &&
        raw.every((s) => text(s, sourcePattern)) &&
        new Set(raw).size === raw.length;
}
function parseGoalNotice(
  row: Record<string, unknown>,
  now: number,
): GoalNotice | null {
  if (
    !text(row.id, uuid) ||
    !text(row.goalId, uuid) ||
    !int(row.definitionVersion, 1, 2147483647) ||
    (row.code !== "goal-met" &&
      row.code !== "profile-changed" &&
      row.code !== "group-changed") ||
    !int(row.observedAtMs, 1, now) ||
    (row.readAtMs !== null && !int(row.readAtMs, row.observedAtMs, now))
  )
    return null;
  return row as GoalNotice;
}
/** Filter for the verified owner and every current source grant BEFORE
 * counting/paging. A global Web inbox is never an administrator bypass. */
export function listLibraryQualityGoalNoticesUnderLease(
  canonical: string,
  actor: unknown,
  raw: unknown,
  auth: unknown,
  realm: GoalScheduleRealm = "local",
): NoticeResult {
  if (
    !validActor(actor) ||
    (!validAuthorization(auth) &&
      !isReadAuthorization(auth) &&
      !isCustomGoalReadAuth(auth)) ||
    !exact(raw, ["page", "sources", "unreadOnly"]) ||
    !int(raw.page, 1, 25) ||
    typeof raw.unreadOnly !== "boolean" ||
    !noticeScope(raw.sources, auth)
  )
    return invalid;
  const { page, sources, unreadOnly } = raw;
  return (
    scheduleRead(canonical, (db): NoticeResult => {
      return readGoalNotices(
        db,
        actor,
        page,
        sources,
        unreadOnly,
        auth,
        Date.now(),
        realm,
      );
    }) ?? unavailable
  );
}
function readGoalNotices(
  db: DatabaseSync,
  actor: string,
  page: number,
  sources: string[] | null,
  unreadOnly: boolean,
  auth: LibraryQualityGoalReadAuthorization,
  now = Date.now(),
  realm: GoalScheduleRealm = "local",
): NoticeResult {
  if (
    sources === null &&
    (!(validAuthorization(auth) && "sessionDigest" in auth) ||
      !validSession(db, actor, auth.sessionDigest, now))
  )
    return denied;
  const rows = db
    .prepare(
      "SELECT n.id,n.goal_id AS goalId,n.definition_version AS definitionVersion,n.code,n.observed_at_ms AS observedAtMs,n.read_at_ms AS readAtMs FROM library_quality_goal_notices n JOIN library_quality_goals g ON g.id=n.goal_id WHERE g.creator_id=? AND n.observed_at_ms BETWEEN ? AND ? ORDER BY n.observed_at_ms DESC,n.id DESC LIMIT 501",
    )
    .all(actor, now - noticeRetentionMs, now);
  if (rows.length > maxOwnerNotices) return unavailable;
  const notices: GoalNotice[] = [];
  for (const row of rows) {
    const n = parseGoalNotice(row, now);
    if (!n) return unavailable;
    if (visibleNoticeGoal(db, actor, n.goalId, auth, sources, realm))
      notices.push(n);
  }
  if (
    sources === null &&
    (!(validAuthorization(auth) && "sessionDigest" in auth) ||
      !validSession(db, actor, auth.sessionDigest, Date.now()))
  )
    return denied;
  if (
    notices.some(
      (n) => !visibleNoticeGoal(db, actor, n.goalId, auth, sources, realm),
    )
  )
    return denied;
  const filtered = unreadOnly
    ? notices.filter((n) => n.readAtMs === null)
    : notices;
  return {
    state: "notices",
    page,
    total: filtered.length,
    unread: notices.filter((n) => n.readAtMs === null).length,
    notices: filtered.slice((page - 1) * 20, page * 20),
  };
}

type OverviewResult =
  import("./library-quality-goals-types.js").NotificationOverviewReadResult;
/** Use one bounded, read-only snapshot for all explicitly selected source
 * inboxes and the owner's eligible goal notices. Never include administration
 * or account security events; no partial result on an inaccessible source. */
export function readNotificationOverviewUnderLease(
  canonical: string,
  actor: unknown,
  raw: unknown,
  auth: unknown,
): OverviewResult {
  if (
    !validActor(actor) ||
    (!validAuthorization(auth) && !isReadAuthorization(auth)) ||
    !exact(raw, ["sources", "days"]) ||
    !noticeScope(raw.sources, auth) ||
    raw.sources === null ||
    raw.sources.length > 16 ||
    (raw.days !== 1 && raw.days !== 7 && raw.days !== 30 && raw.days !== 365)
  )
    return invalid;
  const { sources, days } = raw;
  return (
    scheduleRead(canonical, (db): OverviewResult => {
      const authorize = (source: string) => {
        const current = currentGoalSource(db, actor, source);
        if (!current) return false;
        if (isReadAuthorization(auth))
          return auth.authorizeRead(actor, source, current.revision) === true;
        return (
          "sessionDigest" in auth &&
          validSession(db, actor, auth.sessionDigest, Date.now())
        );
      };
      if (!sources.every(authorize)) return denied;
      const observedAtMs = Date.now();
      const inboxes = [];
      for (const source of sources) {
        const inbox = readSourceNotifications(
          db,
          actor,
          {
            source,
            days,
            page: 1,
            unreadOnly: false,
          },
          observedAtMs,
        );
        if (!inbox) return denied;
        inboxes.push(inbox);
      }
      const goals = readGoalNotices(
        db,
        actor,
        1,
        sources,
        false,
        auth,
        observedAtMs,
      );
      if (goals.state !== "notices")
        return goals.state === "not-visible" ? denied : unavailable;
      if (!sources.every(authorize)) return denied;
      return { state: "overview", observedAtMs, inboxes, goals };
    }) ?? unavailable
  );
}
export function markLibraryQualityGoalNoticeUnderLease(
  canonical: string,
  actor: unknown,
  raw: unknown,
  auth: unknown,
  realm: GoalScheduleRealm = "local",
): NoticeResult {
  if (
    !validActor(actor) ||
    !validAuthorization(auth) ||
    !exact(raw, ["id", "sources"]) ||
    !text(raw.id, uuid) ||
    !noticeScope(raw.sources, auth)
  )
    return invalid;
  const { id, sources } = raw;
  return scheduleTx(canonical, (db): NoticeResult => {
    const now = Date.now(),
      row = db
        .prepare(
          "SELECT n.id,n.goal_id AS goalId,n.definition_version AS definitionVersion,n.code,n.observed_at_ms AS observedAtMs,n.read_at_ms AS readAtMs FROM library_quality_goal_notices n JOIN library_quality_goals g ON g.id=n.goal_id WHERE g.creator_id=? AND n.id=? AND n.observed_at_ms BETWEEN ? AND ?",
        )
        .get(actor, id, now - noticeRetentionMs, now);
    const n = row ? parseGoalNotice(row, now) : null;
    if (!n) return denied;
    const d = visibleNoticeGoal(db, actor, n.goalId, auth, sources, realm);
    if (!d) return denied;
    const first = authorizeAll(db, actor, d.targets, auth, false);
    if (!first) return denied;
    try {
      if (n.readAtMs === null)
        db.prepare(
          "UPDATE library_quality_goal_notices SET read_at_ms=? WHERE id=? AND read_at_ms IS NULL",
        ).run(now, id);
      const last = authorizeAll(db, actor, d.targets, auth, false, first);
      try {
        if (!last || !timingSafeEqual(first, last))
          throw Error("GOAL_NOTICE_REVOKED");
      } finally {
        last?.fill(0);
      }
      return { state: "marked", id, readAtMs: n.readAtMs ?? now };
    } finally {
      first.fill(0);
    }
  });
}
