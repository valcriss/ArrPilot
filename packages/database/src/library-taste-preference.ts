import { readLiveSessionAssurance } from "./mfa-policy-store.mjs";
import { createHash, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import {
  libraryTasteGenreKeys,
  type LibraryTasteFields,
  type LibraryTasteGenre,
  type LibraryTastePreference,
  type LibraryTasteResult,
} from "./library-taste-types.js";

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
function genres(raw: unknown): LibraryTasteGenre[] | null {
  if (
    !Array.isArray(raw) ||
    raw.length > libraryTasteGenreKeys.length ||
    raw.some(
      (g) =>
        typeof g !== "string" ||
        !libraryTasteGenreKeys.includes(g as LibraryTasteGenre),
    ) ||
    new Set(raw).size !== raw.length
  )
    return null;
  return libraryTasteGenreKeys.filter((g) => raw.includes(g));
}
export function normalizeLibraryTasteFields(
  raw: unknown,
): LibraryTasteFields | null {
  if (
    !exact(raw, [
      "likedGenres",
      "excludedGenres",
      "minimumRatingTenths",
      "endedSeriesOnly",
    ])
  )
    return null;
  const likedGenres = genres(raw.likedGenres),
    excludedGenres = genres(raw.excludedGenres);
  if (
    !likedGenres ||
    !excludedGenres ||
    likedGenres.some((g) => excludedGenres.includes(g)) ||
    (raw.minimumRatingTenths !== null &&
      !number(raw.minimumRatingTenths, 0, 100)) ||
    typeof raw.endedSeriesOnly !== "boolean"
  )
    return null;
  return {
    likedGenres,
    excludedGenres,
    minimumRatingTenths: raw.minimumRatingTenths,
    endedSeriesOnly: raw.endedSeriesOnly,
  };
}
function view(
  row: Record<string, unknown> | undefined,
  now: number,
): LibraryTastePreference | null {
  if (!row)
    return {
      likedGenres: [],
      excludedGenres: [],
      minimumRatingTenths: null,
      endedSeriesOnly: false,
      version: 0,
      updatedAtMs: null,
    };
  if (
    typeof row.liked_genres !== "string" ||
    typeof row.excluded_genres !== "string" ||
    !number(row.ended_series_only, 0, 1) ||
    !number(row.version, 1, 2147483647) ||
    !number(row.updated_at_ms, 1, now)
  )
    return null;
  try {
    const liked = JSON.parse(row.liked_genres),
      excluded = JSON.parse(row.excluded_genres);
    const fields = normalizeLibraryTasteFields({
      likedGenres: liked,
      excludedGenres: excluded,
      minimumRatingTenths: row.minimum_rating_tenths,
      endedSeriesOnly: row.ended_series_only === 1,
    });
    if (
      !fields ||
      JSON.stringify(fields.likedGenres) !== row.liked_genres ||
      JSON.stringify(fields.excludedGenres) !== row.excluded_genres
    )
      return null;
    return { ...fields, version: row.version, updatedAtMs: row.updated_at_ms };
  } catch {
    return null;
  }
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
/** Account-wide preferences, but an approved current source anchors both Web
 * and OAuth permissions. No native read or write needed to store tastes.
 * Writes revalidate exact session and OAuth capability inside the transaction. */
export function runLibraryTastePreferenceUnderLease(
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
): LibraryTasteResult {
  const saving = action === "save";
  if (
    (action !== "read" && !saving) ||
    typeof actor !== "string" ||
    actor.length < 1 ||
    actor.length > 128 ||
    !exact(
      raw,
      saving
        ? ["source", "revision", "expectedVersion", "preference"]
        : ["source", "revision"],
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
    fields = saving ? normalizeLibraryTasteFields(raw.preference) : null;
  if (
    saving &&
    (!fields ||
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
    const current = view(
      db
        .prepare(
          "SELECT liked_genres,excluded_genres,minimum_rating_tenths,ended_series_only,version,updated_at_ms FROM library_taste_preferences WHERE user_id=?",
        )
        .get(actor),
      now,
    );
    if (!current) return { state: "unavailable" };
    if (!saving) return { state: "visible", preference: current, canEdit };
    if (!fields) return { state: "invalid" };
    if (current.version !== raw.expectedVersion) return { state: "conflict" };
    const version = current.version + 1;
    db.prepare(
      "INSERT INTO library_taste_preferences(user_id,liked_genres,excluded_genres,minimum_rating_tenths,ended_series_only,version,updated_at_ms) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET liked_genres=excluded.liked_genres,excluded_genres=excluded.excluded_genres,minimum_rating_tenths=excluded.minimum_rating_tenths,ended_series_only=excluded.ended_series_only,version=excluded.version,updated_at_ms=excluded.updated_at_ms",
    ).run(
      actor,
      JSON.stringify(fields.likedGenres),
      JSON.stringify(fields.excludedGenres),
      fields.minimumRatingTenths,
      fields.endedSeriesOnly ? 1 : 0,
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
      preference: { ...fields, version, updatedAtMs: now },
    };
  } catch {
    return { state: "unavailable" };
  } finally {
    first?.fill(0);
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}
