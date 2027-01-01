import { readLiveSessionAssurance } from "./mfa-policy-store.mjs";
import { createHash, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import type {
  CommandTarget,
  PersonalMediaPreference,
  PersonalMediaPreferenceResult,
} from "./startup-check.mjs";

const maxId = 2147483647;
const sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const revisionPattern = /^[0-9a-f]{64}$/u;
const day = 86_400_000;
const invisible = { state: "not-visible" } as const;
const invalid = { state: "invalid" } as const;

function object(
  value: unknown,
  keys: readonly string[],
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((k) => Object.hasOwn(value, k))
  );
}
function numeric(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}
function targetKey(
  raw: unknown,
): { target: CommandTarget; key: string } | null {
  if (
    object(raw, ["kind", "movieId", "tmdbId"]) &&
    raw.kind === "film" &&
    numeric(raw.movieId, 1, maxId) &&
    numeric(raw.tmdbId, 1, maxId)
  ) {
    return {
      target: { kind: "film", movieId: raw.movieId, tmdbId: raw.tmdbId },
      key: JSON.stringify(["film", raw.movieId, raw.tmdbId]),
    };
  }
  if (
    object(raw, [
      "kind",
      "seriesId",
      "episodeId",
      "seasonNumber",
      "episodeNumber",
    ]) &&
    raw.kind === "episode" &&
    numeric(raw.seriesId, 1, maxId) &&
    numeric(raw.episodeId, 1, maxId) &&
    numeric(raw.seasonNumber, 0, maxId) &&
    numeric(raw.episodeNumber, 1, maxId)
  ) {
    return {
      target: {
        kind: "episode",
        seriesId: raw.seriesId,
        episodeId: raw.episodeId,
        seasonNumber: raw.seasonNumber,
        episodeNumber: raw.episodeNumber,
      },
      key: JSON.stringify([
        "episode",
        raw.seriesId,
        raw.episodeId,
        raw.seasonNumber,
        raw.episodeNumber,
      ]),
    };
  }
  return null;
}
type Fields = Pick<
  PersonalMediaPreference,
  "priority" | "exclusion" | "untilMs" | "reason"
>;
function fields(raw: unknown): Fields | null {
  if (!object(raw, ["priority", "exclusion", "untilMs", "reason"])) return null;
  const { priority, exclusion, untilMs, reason } = raw;
  if (
    (priority !== "low" && priority !== "normal" && priority !== "high") ||
    (exclusion !== "none" &&
      exclusion !== "ignored" &&
      exclusion !== "deferred") ||
    (exclusion === "deferred"
      ? !numeric(untilMs, 1, 8_640_000_000_000_000)
      : untilMs !== null) ||
    (reason !== null &&
      (typeof reason !== "string" ||
        reason !== reason.trim() ||
        reason.length < 1 ||
        reason.length > 160 ||
        Array.from(reason).some((c) => {
          const code = c.charCodeAt(0);
          return code < 32 || code === 127;
        })))
  )
    return null;
  return {
    priority,
    exclusion,
    untilMs: untilMs === null ? null : (untilMs as number),
    reason: reason === null ? null : (reason as string),
  };
}
function view(
  row: Record<string, unknown> | undefined,
  now: number,
): PersonalMediaPreference | null {
  if (!row)
    return {
      priority: "normal",
      exclusion: "none",
      untilMs: null,
      reason: null,
      version: 0,
      updatedAtMs: null,
      effectiveExclusion: "none",
      expired: false,
    };
  const data = fields({
    priority: row.priority,
    exclusion: row.exclusion,
    untilMs: row.until_ms,
    reason: row.reason,
  });
  if (
    !data ||
    !numeric(row.version, 1, maxId) ||
    !numeric(row.updated_at_ms, 1, Number.MAX_SAFE_INTEGER) ||
    (data.untilMs !== null && data.untilMs <= row.updated_at_ms)
  )
    return null;
  const expired =
    data.exclusion === "deferred" &&
    data.untilMs !== null &&
    data.untilMs <= now;
  return {
    ...data,
    version: row.version,
    updatedAtMs: row.updated_at_ms,
    effectiveExclusion: expired ? "none" : data.exclusion,
    expired,
  };
}

/** Run only under the verified startup lease. Writes are local preferences,
 * never Arr requests or permission grants. Recheck session, role, grant and exact
 * active revision in the same SQLite transaction as compare-and-set. */
export function runPersonalMediaPreferenceUnderLease(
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
): PersonalMediaPreferenceResult {
  const write = action === "save",
    page = action === "page";
  if (
    (action !== "read" && !write && !page) ||
    (!write && authorizeOAuthWrite !== undefined) ||
    typeof actor !== "string" ||
    actor.length < 1 ||
    actor.length > 128 ||
    !object(
      raw,
      write
        ? ["source", "revision", "target", "expectedVersion", "preference"]
        : page
          ? ["source", "revision", "targets"]
          : ["source", "revision", "target"],
    )
  )
    return invalid;
  const source = raw.source,
    revision = raw.revision;
  const rawTargets = page ? raw.targets : [raw.target];
  if (!Array.isArray(rawTargets) || rawTargets.length > 25) return invalid;
  const mapped = rawTargets.map(targetKey);
  if (mapped.some((t) => t === null)) return invalid;
  const targets = mapped.filter((t) => t !== null);
  if (new Set(targets.map((t) => t.key)).size !== targets.length)
    return invalid;
  const target = targets[0];
  if (
    typeof source !== "string" ||
    !sourcePattern.test(source) ||
    typeof revision !== "string" ||
    !revisionPattern.test(revision) ||
    (!page && !target)
  )
    return invalid;
  const preference = write ? fields(raw.preference) : null;
  if (
    write &&
    (!preference ||
      !numeric(raw.expectedVersion, 0, maxId - 1) ||
      (authorizeOAuthWrite
        ? sessionDigest !== undefined ||
          typeof authorizeOAuthWrite !== "function"
        : !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.length !== 32))
  )
    return invalid;
  const uri = pathToFileURL(canonical);
  uri.searchParams.set("mode", "rw");
  const db = new DatabaseSync(write ? uri.href : canonical, {
    readOnly: !write,
    allowExtension: false,
    timeout: 500,
  });
  let firstOAuthDigest: Uint8Array | null = null;
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
    if (write) {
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
    const row = db
      .prepare(
        `SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,
      c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,r.key AS role
      FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id
      JOIN arr_instance_grants g ON g.instance_id=i.id JOIN user_accounts u ON u.id=g.user_id JOIN roles r ON r.key=u.role_key
      WHERE i.id=? AND i.is_enabled=1 AND u.id=? AND u.is_active=1 AND r.is_builtin=1
      AND r.key IN ('administrator','user','observer') AND g.level IN ('read','write')
      AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) LIMIT 1`,
      )
      .get(source, actor);
    if (
      !row ||
      targets.some(
        (t) => row.kind !== (t.target.kind === "film" ? "radarr" : "sonarr"),
      )
    )
      return invisible;
    // Same exact stamp as readActiveArrMaterialUnderLease. A new activation
    // or changed binding must never inherit old personal choices by numeric ID.
    const stamp = createHash("sha256")
      .update(
        JSON.stringify([
          source,
          row.kind,
          row.baseUrl,
          row.envelope,
          row.address,
          String(row.activated),
          row.version,
          row.activationId,
        ]),
      )
      .digest("hex");
    if (stamp !== revision) return invisible;
    if (write) {
      if (row.role === "observer") return invisible;
      firstOAuthDigest = authorizeOAuthWrite?.(actor, source, revision) ?? null;
      const digest = authorizeOAuthWrite ? firstOAuthDigest : sessionDigest;
      if (!(digest instanceof Uint8Array) || digest.length !== 32) {
        return invisible;
      }
      const session = db
        .prepare(
          `SELECT id AS session_id,created_at_ms AS created,last_activity_at_ms AS last,absolute_expires_at_ms AS expiry
          FROM web_sessions WHERE user_id=? AND token_digest=? AND revoked_at_ms IS NULL LIMIT 1`,
        )
        .get(actor, digest);
      if (
        !session ||
        typeof session.session_id !== "string" ||
        readLiveSessionAssurance(db, session.session_id, actor, now) === null ||
        !numeric(session.created, 1, now) ||
        !numeric(session.last, session.created, now) ||
        !numeric(session.expiry, now + 1, session.created + 30 * day) ||
        now - session.last >= day
      )
        return invisible;
    }
    const lookup =
      db.prepare(`SELECT priority,exclusion,until_ms,reason,version,updated_at_ms
      FROM arr_personal_media_preferences WHERE user_id=? AND instance_id=? AND binding_revision=? AND target_key=?`);
    const get = (key: string) =>
      view(lookup.get(actor, source, revision, key), now);
    if (page) {
      const entries = [];
      for (const wanted of targets) {
        const p = get(wanted.key);
        if (!p) return { state: "unavailable" };
        entries.push({
          target: wanted.target,
          priority: p.priority,
          exclusion: p.exclusion,
          effectiveExclusion: p.effectiveExclusion,
          expired: p.expired,
        });
      }
      return { state: "page", entries };
    }
    if (!target) return invalid;
    const current = get(target.key);
    if (!current) return { state: "unavailable" };
    if (!write)
      return {
        state: "visible",
        preference: current,
        canEdit: row.role !== "observer",
      };
    if (current.version !== raw.expectedVersion) return { state: "conflict" };
    if (
      !preference ||
      (preference.untilMs !== null && preference.untilMs <= now)
    )
      return invalid;
    if (current.version === 0) {
      const count = db
        .prepare(
          "SELECT count(*) AS count FROM arr_personal_media_preferences WHERE user_id=? AND instance_id=?",
        )
        .get(actor, source)?.count;
      if (typeof count !== "number" || count >= 10000)
        return { state: "unavailable" };
    }
    const version = current.version + 1;
    db.prepare(
      `INSERT INTO arr_personal_media_preferences(user_id,instance_id,binding_revision,target_key,priority,exclusion,until_ms,reason,version,updated_at_ms)
      VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,instance_id,binding_revision,target_key)
      DO UPDATE SET priority=excluded.priority,exclusion=excluded.exclusion,until_ms=excluded.until_ms,reason=excluded.reason,version=excluded.version,updated_at_ms=excluded.updated_at_ms`,
    ).run(
      actor,
      source,
      revision,
      target.key,
      preference.priority,
      preference.exclusion,
      preference.untilMs,
      preference.reason,
      version,
      now,
    );
    // The local grant could expire while a synchronous DB step executes.
    // Re-check the process-local capability before committing; the SQLite
    // write lock already prevents session/source/rule changes in other
    // processes, and all checks and commit are synchronous in this process.
    if (authorizeOAuthWrite) {
      const digest = authorizeOAuthWrite(actor, source, revision);
      try {
        if (
          !(digest instanceof Uint8Array) ||
          digest.length !== 32 ||
          !firstOAuthDigest ||
          !timingSafeEqual(digest, firstOAuthDigest)
        )
          return invisible;
        const live = db
          .prepare(
            "SELECT id AS session_id FROM web_sessions WHERE user_id=? AND token_digest=? AND revoked_at_ms IS NULL AND absolute_expires_at_ms>? AND last_activity_at_ms>?",
          )
          .get(actor, digest, Date.now(), Date.now() - day);
        if (
          !live ||
          typeof live.session_id !== "string" ||
          readLiveSessionAssurance(db, live.session_id, actor, Date.now()) ===
            null
        )
          return invisible;
      } finally {
        if (digest instanceof Uint8Array) digest.fill(0);
      }
    }
    db.exec("COMMIT");
    return {
      state: "saved",
      canEdit: true,
      preference: {
        ...preference,
        version,
        updatedAtMs: now,
        effectiveExclusion: preference.exclusion,
        expired: false,
      },
    };
  } catch {
    return { state: "unavailable" };
  } finally {
    if (firstOAuthDigest instanceof Uint8Array) firstOAuthDigest.fill(0);
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}
