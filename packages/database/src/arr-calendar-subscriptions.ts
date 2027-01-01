import { readLiveSessionAssurance } from "./mfa-policy-store.mjs";
import { createHash, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import type {
  CalendarSubscriptionAuthorization,
  CalendarSubscriptionFilters,
  CalendarSubscriptionBinding as Binding,
  CalendarSubscriptionMetadata as Metadata,
  CalendarSubscriptionResult as Result,
} from "./arr-calendar-subscriptions-types.js";

const day = 86400000;
const maxTime = Date.UTC(9999, 0, 1);
const capacity = 40;
const ownerCapacity = 5;
const idPattern = /^[a-f0-9]{32}$/u;
const sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const digestPattern = /^[a-f0-9]{64}$/u;
const exact = (v: unknown, keys: string[]): v is Record<string, unknown> =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const text = (v: unknown, pattern: RegExp): v is string =>
  typeof v === "string" && pattern.test(v);
const int = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const horizon = (v: unknown): v is Metadata["horizon"] =>
  v === 30 || v === 90 || v === 180 || v === 365;
const invalid = { state: "invalid" } as const;
const denied = { state: "denied" } as const;
const unavailable = { state: "unavailable" } as const;
type Mode = "create" | "list" | "rotate" | "revoke" | "resolve";
type Stored = Metadata & { owner: string; digest: string };

function parseFilters(
  value: unknown,
  includeUnmonitored: boolean,
): CalendarSubscriptionFilters | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>,
    result: CalendarSubscriptionFilters = {};
  if (
    Object.keys(raw).some(
      (key) => !["fileState", "eventKind", "monitoring"].includes(key),
    )
  )
    return null;
  const file = raw.fileState,
    event = raw.eventKind,
    monitoring = raw.monitoring;
  if (
    Object.hasOwn(raw, "fileState") &&
    file !== "reported" &&
    file !== "none" &&
    file !== "unknown"
  )
    return null;
  if (
    Object.hasOwn(raw, "eventKind") &&
    event !== "episode" &&
    event !== "movie-release" &&
    event !== "theatricalOn" &&
    event !== "digitalOn" &&
    event !== "physicalOn"
  )
    return null;
  if (
    Object.hasOwn(raw, "monitoring") &&
    ((monitoring !== "monitored" &&
      monitoring !== "unmonitored" &&
      monitoring !== "unknown") ||
      (monitoring !== "monitored" && !includeUnmonitored))
  )
    return null;
  return {
    ...result,
    ...(file !== undefined
      ? {
          fileState: file as NonNullable<
            CalendarSubscriptionFilters["fileState"]
          >,
        }
      : {}),
    ...(event !== undefined
      ? {
          eventKind: event as NonNullable<
            CalendarSubscriptionFilters["eventKind"]
          >,
        }
      : {}),
    ...(monitoring !== undefined
      ? {
          monitoring: monitoring as NonNullable<
            CalendarSubscriptionFilters["monitoring"]
          >,
        }
      : {}),
  };
}

function decode(row: Record<string, unknown> | undefined): Stored | null {
  if (
    !row ||
    !text(row.id, idPattern) ||
    typeof row.owner_id !== "string" ||
    !text(row.sonarr_source_id, sourcePattern) ||
    !text(row.radarr_source_id, sourcePattern) ||
    row.sonarr_source_id === row.radarr_source_id ||
    !text(row.sonarr_revision, digestPattern) ||
    !text(row.radarr_revision, digestPattern) ||
    !text(row.digest, digestPattern) ||
    !horizon(row.horizon_days) ||
    (row.include_unmonitored !== 0 && row.include_unmonitored !== 1) ||
    !int(row.expires_at_ms, 1, maxTime)
  )
    return null;
  const filters = parseFilters(
    {
      ...(row.file_state !== null ? { fileState: row.file_state } : {}),
      ...(row.event_kind !== null ? { eventKind: row.event_kind } : {}),
      ...(row.monitoring !== null ? { monitoring: row.monitoring } : {}),
    },
    row.include_unmonitored === 1,
  );
  if (!filters) return null;
  return {
    id: row.id,
    owner: row.owner_id,
    sonarr: { source: row.sonarr_source_id, revision: row.sonarr_revision },
    radarr: { source: row.radarr_source_id, revision: row.radarr_revision },
    digest: row.digest,
    horizon: row.horizon_days,
    includeUnmonitored: row.include_unmonitored === 1,
    filters,
    expiresAtMs: row.expires_at_ms,
  };
}
function metadata({
  id,
  sonarr,
  radarr,
  horizon,
  includeUnmonitored,
  filters,
  expiresAtMs,
}: Stored): Metadata {
  return {
    id,
    sonarr,
    radarr,
    horizon,
    includeUnmonitored,
    filters,
    expiresAtMs,
  };
}
function binding(
  db: DatabaseSync,
  actor: string,
  source: string,
  kind: "sonarr" | "radarr",
): Binding | null {
  const row = db
    .prepare(
      `SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,
    c.activated_at_ms AS activated,c.version,c.activation_id AS activationId
    FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id
    JOIN arr_instance_grants g ON g.instance_id=i.id JOIN user_accounts u ON u.id=g.user_id JOIN roles r ON r.key=u.role_key
    WHERE i.id=? AND i.kind=? AND i.is_enabled=1 AND u.id=? AND u.is_active=1 AND r.is_builtin=1
    AND r.key IN ('administrator','user') AND g.level IN ('read','write')
    AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) LIMIT 1`,
    )
    .get(source, kind, actor);
  if (!row) return null;
  const revision = createHash("sha256")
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
  return { source, revision };
}
function current(db: DatabaseSync, feed: Stored) {
  return (
    binding(db, feed.owner, feed.sonarr.source, "sonarr")?.revision ===
      feed.sonarr.revision &&
    binding(db, feed.owner, feed.radarr.source, "radarr")?.revision ===
      feed.radarr.revision
  );
}
function liveSession(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  if (!(digest instanceof Uint8Array) || digest.length !== 32) return false;
  const session = db
    .prepare(
      `SELECT id AS session_id,created_at_ms AS created,last_activity_at_ms AS last,absolute_expires_at_ms AS expiry
    FROM web_sessions WHERE user_id=? AND token_digest=? AND revoked_at_ms IS NULL LIMIT 1`,
    )
    .get(actor, digest);
  return (
    !!session &&
    typeof session.session_id === "string" &&
    readLiveSessionAssurance(db, session.session_id, actor, now) !== null &&
    int(session.created, 1, now) &&
    int(session.last, session.created, now) &&
    int(session.expiry, now + 1, session.created + 30 * day) &&
    now - session.last < day
  );
}
function authorizationShape(
  a: unknown,
): a is CalendarSubscriptionAuthorization {
  if (exact(a, ["sessionDigest"]))
    return (
      a.sessionDigest instanceof Uint8Array && a.sessionDigest.length === 32
    );
  return (
    (exact(a, ["authorize"]) && typeof a.authorize === "function") ||
    (exact(a, ["authorizeRead"]) && typeof a.authorizeRead === "function")
  );
}
function withAuthorization(
  db: DatabaseSync,
  actor: string,
  sonarr: Binding,
  radarr: Binding,
  a: CalendarSubscriptionAuthorization,
  now: number,
) {
  if (a.authorizeRead) {
    const guard = a.authorizeRead;
    return guard(actor, sonarr, radarr)
      ? () => guard(actor, sonarr, radarr)
      : null;
  }
  if (!a.authorize)
    return liveSession(db, actor, a.sessionDigest, now)
      ? () => liveSession(db, actor, a.sessionDigest, Math.max(now, Date.now()))
      : null;
  const first = a.authorize(actor, sonarr, radarr);
  if (!(first instanceof Uint8Array) || !liveSession(db, actor, first, now))
    return null;
  const boundSession = Buffer.from(first);
  return () => {
    const later = a.authorize(actor, sonarr, radarr);
    return (
      later instanceof Uint8Array &&
      later.length === 32 &&
      timingSafeEqual(boundSession, later) &&
      liveSession(db, actor, later, Math.max(now, Date.now()))
    );
  };
}

/** Internal startup-lease operation. No plaintext token, URL, native I/O or
 * privilege mutation crosses this boundary. Resolve is used only after hashing
 * the bearer secret in the application and rechecked after calendar collection. */
export function runCalendarSubscriptionUnderLease(
  canonical: string,
  actor: unknown,
  action: Mode,
  raw: unknown,
  authorization?: CalendarSubscriptionAuthorization,
): Result {
  if (!["create", "list", "rotate", "revoke", "resolve"].includes(action))
    return invalid;
  const resolve = action === "resolve";
  if (
    resolve
      ? actor !== null || authorization !== undefined
      : typeof actor !== "string" ||
        actor.length < 1 ||
        actor.length > 128 ||
        !authorizationShape(authorization)
  )
    return invalid;
  if (authorization?.authorizeRead && action !== "list") return invalid;
  if (action === "create") {
    if (
      !exact(raw, [
        "id",
        "digest",
        "sonarr",
        "radarr",
        "horizon",
        "lifetimeDays",
        "includeUnmonitored",
        "filters",
      ]) ||
      !text(raw.id, idPattern) ||
      !text(raw.digest, digestPattern) ||
      !text(raw.sonarr, sourcePattern) ||
      !text(raw.radarr, sourcePattern) ||
      raw.sonarr === raw.radarr ||
      !horizon(raw.horizon) ||
      !int(raw.lifetimeDays, 1, 365) ||
      typeof raw.includeUnmonitored !== "boolean" ||
      parseFilters(raw.filters, raw.includeUnmonitored) === null
    )
      return invalid;
  } else if (action === "rotate") {
    if (
      !exact(raw, ["id", "digest"]) ||
      !text(raw.id, idPattern) ||
      !text(raw.digest, digestPattern) ||
      !authorization ||
      authorization.authorize ||
      authorization.authorizeRead
    )
      return invalid;
  } else if (action === "revoke") {
    if (!exact(raw, ["id"]) || !text(raw.id, idPattern)) return invalid;
  } else if (resolve) {
    if (!exact(raw, ["digest"]) || !text(raw.digest, digestPattern))
      return invalid;
  } else if (!exact(raw, [])) return invalid;

  const input = raw as Record<string, unknown>;
  const uri = pathToFileURL(canonical);
  uri.searchParams.set("mode", "rw");
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(uri.href, { allowExtension: false, timeout: 500 });
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
    if (
      !isSupportedWalEngine(
        db.prepare("SELECT sqlite_version() AS version").get()?.version,
      ) ||
      db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal"
    )
      return unavailable;
    db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE");
    const previous = db
      .prepare(
        "SELECT high_water_ms FROM arr_calendar_subscription_clock WHERE singleton=1",
      )
      .get()?.high_water_ms;
    const rawNow = Date.now();
    if (!int(previous, 0, maxTime) || !int(rawNow, 1, maxTime))
      return unavailable;
    const now = Math.max(previous, rawNow);
    if (now !== previous)
      db.prepare(
        "UPDATE arr_calendar_subscription_clock SET high_water_ms=? WHERE singleton=1",
      ).run(now);
    db.prepare(
      "DELETE FROM arr_calendar_subscriptions WHERE expires_at_ms<=?",
    ).run(now);
    const finish = (r: Result) => {
      db!.exec("COMMIT");
      return r;
    };
    if (resolve) {
      const feed = decode(
        db
          .prepare("SELECT * FROM arr_calendar_subscriptions WHERE digest=?")
          .get(input.digest as string),
      );
      return finish(
        feed && current(db, feed)
          ? {
              state: "resolved",
              asOfMs: now,
              owner: feed.owner,
              subscription: metadata(feed),
            }
          : denied,
      );
    }
    const owner = actor as string,
      auth = authorization!;
    if (
      !db
        .prepare(
          "SELECT 1 AS live FROM user_accounts u JOIN roles r ON r.key=u.role_key WHERE u.id=? AND u.is_active=1 AND r.is_builtin=1 AND r.key IN ('administrator','user')",
        )
        .get(owner)
    )
      return finish(denied);
    if (
      !auth.authorize &&
      !auth.authorizeRead &&
      !liveSession(db, owner, auth.sessionDigest, now)
    )
      return finish(denied);
    if (action === "list") {
      const rows = db
        .prepare(
          "SELECT * FROM arr_calendar_subscriptions WHERE owner_id=? ORDER BY expires_at_ms,id LIMIT ?",
        )
        .all(owner, ownerCapacity + 1);
      if (rows.length > ownerCapacity) return unavailable;
      const subscriptions: Metadata[] = [];
      for (const row of rows) {
        const feed = decode(row);
        if (!feed || !current(db, feed)) continue;
        const recheck = withAuthorization(
          db,
          owner,
          feed.sonarr,
          feed.radarr,
          auth,
          now,
        );
        if (recheck?.()) subscriptions.push(metadata(feed));
      }
      return finish({ state: "listed", subscriptions });
    }
    if (action === "create") {
      const sonarr = binding(db, owner, input.sonarr as string, "sonarr"),
        radarr = binding(db, owner, input.radarr as string, "radarr");
      if (!sonarr || !radarr) return finish(denied);
      const verify = withAuthorization(db, owner, sonarr, radarr, auth, now);
      if (!verify?.()) return finish(denied);
      const total = db
        .prepare("SELECT count(*) AS n FROM arr_calendar_subscriptions")
        .get()?.n;
      const own = db
        .prepare(
          "SELECT count(*) AS n FROM arr_calendar_subscriptions WHERE owner_id=?",
        )
        .get(owner)?.n;
      if (!int(total, 0, capacity) || !int(own, 0, ownerCapacity))
        return unavailable;
      if (total >= capacity || own >= ownerCapacity)
        return finish({ state: "capacity" });
      const expiresAtMs = now + (input.lifetimeDays as number) * day;
      if (!int(expiresAtMs, now + 1, maxTime)) return finish(invalid);
      const feed: Stored = {
        id: input.id as string,
        owner,
        digest: input.digest as string,
        sonarr,
        radarr,
        horizon: input.horizon as Metadata["horizon"],
        includeUnmonitored: input.includeUnmonitored as boolean,
        filters: parseFilters(
          input.filters,
          input.includeUnmonitored as boolean,
        )!,
        expiresAtMs,
      };
      db.prepare(
        "INSERT INTO arr_calendar_subscriptions(id,owner_id,sonarr_source_id,radarr_source_id,sonarr_revision,radarr_revision,digest,horizon_days,include_unmonitored,file_state,event_kind,monitoring,expires_at_ms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
      ).run(
        feed.id,
        owner,
        sonarr.source,
        radarr.source,
        sonarr.revision,
        radarr.revision,
        feed.digest,
        feed.horizon,
        feed.includeUnmonitored ? 1 : 0,
        feed.filters.fileState ?? null,
        feed.filters.eventKind ?? null,
        feed.filters.monitoring ?? null,
        feed.expiresAtMs,
      );
      if (!verify() || !current(db, feed)) return denied; // rollback below
      return finish({ state: "created", subscription: metadata(feed) });
    }
    const feed = decode(
      db
        .prepare(
          "SELECT * FROM arr_calendar_subscriptions WHERE id=? AND owner_id=?",
        )
        .get(input.id as string, owner),
    );
    if (!feed || !current(db, feed)) return finish(denied);
    const verify = withAuthorization(
      db,
      owner,
      feed.sonarr,
      feed.radarr,
      auth,
      now,
    );
    if (!verify?.()) return finish(denied);
    if (action === "revoke") {
      db.prepare(
        "DELETE FROM arr_calendar_subscriptions WHERE id=? AND owner_id=?",
      ).run(feed.id, owner);
      if (!verify()) return denied;
      return finish({ state: "revoked" });
    }
    if (input.digest === feed.digest) return finish(invalid);
    db.prepare(
      "UPDATE arr_calendar_subscriptions SET digest=? WHERE id=? AND owner_id=?",
    ).run(input.digest as string, feed.id, owner);
    if (!verify() || !current(db, feed)) return denied;
    return finish({ state: "rotated", subscription: metadata(feed) });
  } catch {
    return unavailable;
  } finally {
    try {
      if (db?.isTransaction) db.exec("ROLLBACK");
    } catch {
      /* verified lease caller fails closed */
    }
    db?.close();
  }
}
