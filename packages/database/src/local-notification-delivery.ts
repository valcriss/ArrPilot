import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  withArrConnectionRead as read,
  withArrConnectionWrite as write,
  signedInAdministrator,
} from "./arr-active-connection.js";
import type {
  DeliveryClaim,
  DeliveryItem,
  DeliveryPayload,
  DeliveryResult,
  DeliveryRouteBinding,
  DeliveryRouteReview,
  DeliveryStatistics,
  DeliveryTestReceipt,
  DeliveryReceiptState,
} from "./local-notification-delivery-types.js";
const day = 86400000,
  maxRows = 50000,
  testLifetimeMs = 10 * 60000;
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const actorPattern = /^[A-Za-z0-9._-]{1,128}$/u;
const digestPattern = /^[0-9a-f]{64}$/u;
const time = (x: unknown): x is number =>
  typeof x === "number" && Number.isSafeInteger(x) && x > 0;
const digestValid = (d: unknown): d is Uint8Array =>
  d instanceof Uint8Array && d.byteLength === 32;
function formatter(zone: string) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      calendar: "iso8601",
      numberingSystem: "latn",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    return null;
  }
}
function routeValid(r: DeliveryRouteBinding): boolean {
  return (
    !!r &&
    idPattern.test(r.id) &&
    digestPattern.test(r.digest) &&
    actorPattern.test(r.actorId) &&
    (r.source === null || sourcePattern.test(r.source)) &&
    ((r.channel === "smtp" &&
      typeof r.recipientDigest === "string" &&
      digestPattern.test(r.recipientDigest)) ||
      (r.channel === "webhook" && r.recipientDigest === null)) &&
    ["individual", "daily", "weekly"].includes(r.mode) &&
    typeof r.timeZone === "string" &&
    r.timeZone.length <= 64 &&
    formatter(r.timeZone) !== null &&
    Number.isSafeInteger(r.hour) &&
    r.hour >= 0 &&
    r.hour <= 23
  );
}
function routesValid(routes: readonly DeliveryRouteBinding[]) {
  return (
    Array.isArray(routes) &&
    routes.length <= 16 &&
    routes.every(routeValid) &&
    new Set(routes.map((r) => r.id)).size === routes.length
  );
}
export function normalizedNotificationRecipientDigest(email: string): string {
  return createHash("sha256")
    .update("arrpilot:notification-recipient:v1:" + email)
    .digest("hex");
}
function account(db: DatabaseSync, actor: string) {
  const u = db
    .prepare(
      `SELECT u.role_key AS role,u.email_normalized AS email FROM user_accounts u
    JOIN roles r ON r.key=u.role_key AND r.is_builtin=1
    JOIN totp_factors f ON f.user_id=u.id AND f.confirmed_at_ms IS NOT NULL
    WHERE u.id=? AND u.is_active=1 AND r.key IN ('administrator','user','observer') LIMIT 1`,
    )
    .get(actor);
  return u && typeof u.role === "string" && typeof u.email === "string"
    ? { role: u.role, email: u.email }
    : null;
}
function activation(db: DatabaseSync, actor: string, source: string) {
  const r = db
    .prepare(
      `SELECT c.activation_id AS activation FROM arr_instances i
    JOIN arr_instance_connections c ON c.instance_id=i.id JOIN arr_instance_grants g ON g.instance_id=i.id
    WHERE i.id=? AND i.is_enabled=1 AND g.user_id=? AND g.level IN ('read','write')
    AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)`,
    )
    .get(source, actor);
  return typeof r?.activation === "string" && idPattern.test(r.activation)
    ? r.activation
    : null;
}
function currentRecipient(db: DatabaseSync, r: DeliveryRouteBinding) {
  const u = account(db, r.actorId);
  if (
    !u ||
    (r.channel === "smtp" &&
      normalizedNotificationRecipientDigest(u.email) !== r.recipientDigest)
  )
    return null;
  if (r.source === null)
    return u.role === "administrator"
      ? { role: u.role, activation: null }
      : null;
  const a = activation(db, r.actorId, r.source);
  return a ? { role: u.role, activation: a } : null;
}
function approved(db: DatabaseSync, r: DeliveryRouteBinding) {
  const current = currentRecipient(db, r);
  if (!current) return null;
  const row = db
    .prepare(
      "SELECT * FROM arr_notification_delivery_routes WHERE id=? AND enabled=1",
    )
    .get(r.id);
  if (
    !row ||
    row.route_digest !== r.digest ||
    row.actor_id !== r.actorId ||
    row.source_id !== r.source ||
    row.activation_id !== current.activation ||
    row.channel !== r.channel ||
    row.mode !== r.mode ||
    !time(row.approved_at_ms) ||
    typeof row.approved_by !== "string" ||
    account(db, row.approved_by)?.role !== "administrator" ||
    (r.source !== null &&
      activation(db, row.approved_by, r.source) !== current.activation)
  )
    return null;
  return {
    role: current.role,
    activation: current.activation,
    approvedAtMs: row.approved_at_ms,
  };
}
export function reviewNotificationRoutesUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  routes: readonly DeliveryRouteBinding[],
): readonly DeliveryRouteReview[] | null {
  if (!routesValid(routes) || !digestValid(digest)) return null;
  return read(file, (db) => {
    if (!signedInAdministrator(db, actor, digest, Date.now())) return null;
    return routes.map((r) => ({
      id: r.id,
      digest: r.digest,
      channel: r.channel,
      mode: r.mode,
      approved: approved(db, r) !== null,
      activationCurrent: currentRecipient(db, r) !== null,
      lastTest: latestDeliveryTest(db, r),
    }));
  });
}
export function approveNotificationRouteUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  r: DeliveryRouteBinding,
) {
  if (!routeValid(r) || !digestValid(digest)) return false;
  const now = Date.now();
  return write(file, (db) => {
    if (!signedInAdministrator(db, actor, digest, now)) return false;
    const c = currentRecipient(db, r);
    if (
      !c ||
      (r.source !== null && activation(db, actor, r.source) !== c.activation)
    )
      return false;
    if (approved(db, r)) return true;
    db.prepare(
      `INSERT INTO arr_notification_delivery_routes VALUES(?,?,?,?,?,?,?,?,?,1)
      ON CONFLICT(id) DO UPDATE SET route_digest=excluded.route_digest,actor_id=excluded.actor_id,source_id=excluded.source_id,activation_id=excluded.activation_id,channel=excluded.channel,mode=excluded.mode,approved_by=excluded.approved_by,approved_at_ms=excluded.approved_at_ms,enabled=1`,
    ).run(
      r.id,
      r.digest,
      r.actorId,
      r.source,
      c.activation,
      r.channel,
      r.mode,
      actor,
      now,
    );
    db.prepare(
      "UPDATE arr_notification_deliveries SET state='cancelled',reason='route-changed',claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE route_id=? AND route_digest<>? AND state IN ('pending','reserved')",
    ).run(now, r.id, r.digest);
    return true;
  });
}
function latestDeliveryTest(
  db: DatabaseSync,
  r: DeliveryRouteBinding,
): DeliveryTestReceipt | null {
  const x = db
    .prepare(
      "SELECT id,state,created_at_ms,updated_at_ms FROM arr_notification_deliveries WHERE route_id=? AND route_digest=? AND window_key='test:'||id ORDER BY created_at_ms DESC,id DESC LIMIT 1",
    )
    .get(r.id, r.digest);
  if (
    !x ||
    typeof x.id !== "string" ||
    !idPattern.test(x.id) ||
    !time(x.created_at_ms) ||
    !time(x.updated_at_ms) ||
    ![
      "pending",
      "reserved",
      "dispatching",
      "accepted",
      "failed",
      "unknown",
      "cancelled",
    ].includes(String(x.state))
  )
    return null;
  return {
    id: x.id,
    state: x.state as DeliveryReceiptState,
    createdAtMs: x.created_at_ms,
    updatedAtMs: x.updated_at_ms,
  };
}
/** A test is a separate, one-shot, synthetic payload, never a fake incident or
 * historical event. Only an explicit current MFA administrator action on an
 * already approved exact route may enqueue it. No content from Arr leaves. */
export function requestNotificationRouteTestUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  r: DeliveryRouteBinding,
): DeliveryTestReceipt | null {
  if (!routeValid(r) || !digestValid(digest)) return null;
  const now = Date.now();
  return write(file, (db) => {
    if (!signedInAdministrator(db, actor, digest, now)) return null;
    const c = approved(db, r);
    if (
      !c ||
      (r.source !== null && activation(db, actor, r.source) !== c.activation)
    )
      return null;
    if (
      db
        .prepare(
          "SELECT 1 FROM arr_notification_deliveries WHERE route_id=? AND window_key='test:'||id AND (created_at_ms>? OR state IN ('pending','reserved','dispatching')) LIMIT 1",
        )
        .get(r.id, now - testLifetimeMs)
    )
      return null;
    if (
      Number(
        db
          .prepare("SELECT count(*) AS n FROM arr_notification_deliveries")
          .get()?.n,
      ) >= maxRows
    )
      return null;
    const id = randomUUID();
    const result = db
      .prepare(
        `INSERT INTO arr_notification_deliveries(id,route_id,route_digest,actor_id,activation_id,window_key,item_count,truncated,state,attempts,due_at_ms,created_at_ms,updated_at_ms)
      VALUES(?,?,?,?,?, ?,1,0,'pending',0,?,?,?)`,
      )
      .run(
        id,
        r.id,
        r.digest,
        r.actorId,
        c.activation,
        "test:" + id,
        now,
        now,
        now,
      );
    return result.changes === 1
      ? { id, state: "pending", createdAtMs: now, updatedAtMs: now }
      : null;
  });
}
export function disableNotificationRouteUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  id: string,
) {
  if (!idPattern.test(id) || !digestValid(digest)) return false;
  const now = Date.now();
  return write(file, (db) => {
    if (!signedInAdministrator(db, actor, digest, now)) return false;
    const result = db
      .prepare(
        "UPDATE arr_notification_delivery_routes SET enabled=0 WHERE id=?",
      )
      .run(id);
    db.prepare(
      "UPDATE arr_notification_deliveries SET state='cancelled',reason='permission-ended',claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE route_id=? AND state IN ('pending','reserved')",
    ).run(now, id);
    return result.changes === 1;
  });
}
function localParts(f: Intl.DateTimeFormat, at: number) {
  const p = Object.fromEntries(
    f.formatToParts(at).map(({ type, value }) => [type, value]),
  );
  return {
    date: p["year"] + "-" + p["month"] + "-" + p["day"],
    hour: Number(p["hour"]),
  };
}
function midnight(f: Intl.DateTimeFormat, date: string) {
  const n = Date.parse(date + "T00:00:00Z");
  let lo = n - 2 * day,
    hi = n + 2 * day;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (localParts(f, mid).date < date) lo = mid;
    else hi = mid;
  }
  return hi;
}
/** Only the last completed local calendar period. No catch-up burst, including
 * Debian/Docker clock changes or a skipped/repeated DST hour. */
export function completedNotificationWindow(
  r: DeliveryRouteBinding,
  now: number,
) {
  if (r.mode === "individual" || !routeValid(r) || !time(now)) return null;
  const f = formatter(r.timeZone)!;
  const { date, hour } = localParts(f, now),
    serial = Date.parse(date + "T00:00:00Z") / day,
    weekday = (serial + 3) % 7;
  if (
    (r.mode === "daily" && hour < r.hour) ||
    (r.mode === "weekly" && weekday === 0 && hour < r.hour)
  )
    return null;
  const end = r.mode === "daily" ? serial : serial - weekday,
    start = end - (r.mode === "daily" ? 1 : 7);
  const fromLabel = new Date(start * day).toISOString().slice(0, 10),
    toLabel = new Date(end * day).toISOString().slice(0, 10);
  return {
    key: r.mode + ":" + fromLabel,
    from: midnight(f, fromLabel),
    to: midnight(f, toLabel),
  };
}
type Current = NonNullable<ReturnType<typeof approved>>;
function selector(db: DatabaseSync, r: DeliveryRouteBinding, c: Current) {
  const fallback = c.role === "administrator" ? "individual" : "none";
  if (r.source === null)
    return {
      join: "",
      where: "e.instance_id IS NULL AND e.category='system'",
      params: [] as (string | null)[],
    };
  const download = !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE name='arr_download_notification_preferences' AND type='table'",
    )
    .get();
  return {
    join: "LEFT JOIN arr_notification_preferences p ON p.user_id=? AND p.instance_id=e.instance_id AND p.category=e.category",
    where: `e.instance_id=? AND e.activation_id=? AND ((e.category IN ('health','version') AND coalesce(p.mode,?)=?) OR (e.category='calendar' AND EXISTS(SELECT 1 FROM arr_calendar_notification_preferences cp WHERE cp.user_id=? AND cp.instance_id=e.instance_id AND cp.code=e.code AND cp.channel=? AND cp.mode=? AND e.observed_at_ms>=cp.updated_at_ms) AND EXISTS(SELECT 1 FROM arr_calendar_notification_details cd WHERE cd.event_id=e.id)) ${download ? "OR (e.category='download' AND EXISTS(SELECT 1 FROM arr_download_notification_preferences dp WHERE dp.user_id=? AND dp.instance_id=e.instance_id AND dp.channel=? AND dp.mode=? AND e.observed_at_ms>dp.updated_at_ms))" : ""})`,
    params: [
      r.actorId,
      r.source,
      c.activation,
      fallback,
      r.mode,
      r.actorId,
      r.channel,
      r.mode,
      ...(download ? [r.actorId, r.channel, r.mode] : []),
    ],
  };
}
function eligibleItems(
  db: DatabaseSync,
  r: DeliveryRouteBinding,
  c: Current,
  from: number,
  to: number,
  individual: boolean,
) {
  const s = selector(db, r, c);
  return db
    .prepare(
      `SELECT e.id FROM arr_notification_events e ${s.join} WHERE ${s.where}
    AND e.observed_at_ms>=? AND e.observed_at_ms<?
    ${individual ? "AND NOT EXISTS(SELECT 1 FROM arr_notification_deliveries d WHERE d.route_id=? AND d.route_digest=? AND d.window_key='event:'||e.id)" : ""}
    ORDER BY e.observed_at_ms,e.id LIMIT ?`,
    )
    .all(
      ...s.params,
      Math.max(from, c.approvedAtMs),
      to,
      ...(individual ? [r.id, r.digest] : []),
      individual ? 10 : 101,
    )
    .flatMap((x) =>
      typeof x.id === "string" && idPattern.test(x.id) ? [x.id] : [],
    );
}
function enqueued(
  db: DatabaseSync,
  r: DeliveryRouteBinding,
  c: Current,
  key: string,
  ids: string[],
  truncated: boolean,
  now: number,
) {
  if (
    ids.length === 0 ||
    ids.length > 100 ||
    Number(
      db.prepare("SELECT count(*) AS n FROM arr_notification_deliveries").get()
        ?.n,
    ) >= maxRows
  )
    return false;
  const id = randomUUID();
  const result = db
    .prepare(
      `INSERT OR IGNORE INTO arr_notification_deliveries(id,route_id,route_digest,actor_id,activation_id,window_key,item_count,truncated,state,attempts,due_at_ms,created_at_ms,updated_at_ms)
    VALUES(?,?,?,?,?,?,?,?,'pending',0,?,?,?)`,
    )
    .run(
      id,
      r.id,
      r.digest,
      r.actorId,
      c.activation,
      key,
      ids.length,
      truncated ? 1 : 0,
      now,
      now,
      now,
    );
  if (result.changes !== 1) return false;
  for (const event of ids)
    db.prepare("INSERT INTO arr_notification_delivery_items VALUES(?,?)").run(
      id,
      event,
    );
  return true;
}
/** Called only with a freshly parsed operator file. A missing/invalid file
 * is not a request to deliver or cancel against an invented configuration. */
export function enqueueNotificationDeliveriesUnderLease(
  file: string,
  routes: readonly DeliveryRouteBinding[],
) {
  if (!routesValid(routes)) return 0;
  const now = Date.now();
  return write(file, (db) => {
    // Separate worker cycles are serial. A stranded reservation never sent
    // bytes; a stranded admission is uncertain and must not be replayed.
    db.prepare(
      "UPDATE arr_notification_deliveries SET state='pending',claim_digest=NULL,reason='interrupted',updated_at_ms=? WHERE state='reserved' AND updated_at_ms<?",
    ).run(now, now - 120000);
    db.prepare(
      "UPDATE arr_notification_deliveries SET state='unknown',claim_digest=NULL,reason='interrupted',updated_at_ms=? WHERE state='dispatching' AND updated_at_ms<?",
    ).run(now, now - 300000);
    const routeMap = new Map(routes.map((r) => [r.id, r]));
    const pending = db
      .prepare(
        "SELECT id,route_id,route_digest,created_at_ms FROM arr_notification_deliveries WHERE state IN ('pending','reserved') ORDER BY created_at_ms LIMIT 500",
      )
      .all();
    for (const row of pending) {
      const route = routeMap.get(String(row.route_id));
      if (
        !route ||
        route.digest !== row.route_digest ||
        !approved(db, route) ||
        !time(row.created_at_ms) ||
        now - row.created_at_ms >= 7 * day
      )
        db.prepare(
          "UPDATE arr_notification_deliveries SET state='cancelled',reason='permission-ended',claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE id=? AND state IN ('pending','reserved')",
        ).run(now, String(row.id));
    }
    db.prepare(
      "DELETE FROM arr_notification_deliveries WHERE state NOT IN ('pending','reserved','dispatching') AND updated_at_ms<?",
    ).run(now - 366 * day);
    let count = 0;
    for (const r of routes) {
      const c = approved(db, r);
      if (!c) continue;
      if (r.mode === "individual") {
        for (const event of eligibleItems(
          db,
          r,
          c,
          now - 7 * day,
          now + 1,
          true,
        ))
          if (enqueued(db, r, c, "event:" + event, [event], false, now))
            count++;
      } else {
        const window = completedNotificationWindow(r, now);
        if (!window) continue;
        if (
          db
            .prepare(
              "SELECT 1 FROM arr_notification_deliveries WHERE route_id=? AND route_digest=? AND window_key=?",
            )
            .get(r.id, r.digest, window.key)
        )
          continue;
        const ids = eligibleItems(db, r, c, window.from, window.to, false);
        if (
          enqueued(
            db,
            r,
            c,
            window.key,
            ids.slice(0, 100),
            ids.length > 100,
            now,
          )
        )
          count++;
      }
    }
    return count;
  });
}
function payload(
  db: DatabaseSync,
  r: DeliveryRouteBinding,
  row: Record<string, unknown>,
  now: number,
): DeliveryPayload | null {
  const c = approved(db, r);
  if (
    !c ||
    row.route_id !== r.id ||
    row.route_digest !== r.digest ||
    row.actor_id !== r.actorId ||
    row.activation_id !== c.activation ||
    typeof row.id !== "string" ||
    !idPattern.test(row.id) ||
    typeof row.window_key !== "string" ||
    !time(row.created_at_ms) ||
    now - row.created_at_ms >= 7 * day
  )
    return null;
  if (row.window_key === "test:" + row.id) {
    if (
      row.item_count !== 1 ||
      row.truncated !== 0 ||
      row.created_at_ms < c.approvedAtMs ||
      row.created_at_ms > now ||
      now - row.created_at_ms >= testLifetimeMs ||
      db
        .prepare(
          "SELECT 1 FROM arr_notification_delivery_items WHERE delivery_id=? LIMIT 1",
        )
        .get(row.id)
    )
      return null;
    return {
      deliveryId: row.id,
      channel: r.channel,
      mode: r.mode,
      windowKey: "test",
      items: [
        {
          category: "system",
          code: "delivery-test",
          transition: "available",
          severity: "info",
          observedAtMs: row.created_at_ms,
          candidateVersion: null,
        },
      ],
      truncated: false,
    };
  }
  const s = selector(db, r, c);
  const items = db
    .prepare(
      `SELECT e.category,e.code,e.transition,e.severity,e.observed_at_ms,e.candidate_version FROM arr_notification_events e
    ${s.join} JOIN arr_notification_delivery_items d ON d.event_id=e.id
    WHERE ${s.where} AND d.delivery_id=? AND e.observed_at_ms BETWEEN ? AND ? ORDER BY e.observed_at_ms,e.id LIMIT 101`,
    )
    .all(...s.params, row.id, c.approvedAtMs, now);
  if (
    items.length !== row.item_count ||
    items.length === 0 ||
    items.length > 100
  )
    return null;
  // No source/account identifier, delivery address, raw health response,
  // message, URL or secret in a wire payload.
  return {
    deliveryId: row.id,
    channel: r.channel,
    mode: r.mode,
    windowKey: r.mode === "individual" ? "event" : row.window_key,
    items: items.map((x) => ({
      category: x.category as DeliveryItem["category"],
      code: x.code as DeliveryItem["code"],
      transition: x.transition as DeliveryItem["transition"],
      severity: x.severity as DeliveryItem["severity"],
      observedAtMs: Number(x.observed_at_ms),
      candidateVersion:
        x.candidate_version === null ? null : String(x.candidate_version),
    })),
    truncated: row.truncated === 1,
  };
}
export function claimNotificationDeliveryUnderLease(
  file: string,
  routes: readonly DeliveryRouteBinding[],
  digest: Uint8Array,
): DeliveryClaim | null {
  if (!routesValid(routes) || !digestValid(digest)) return null;
  const now = Date.now();
  return write(file, (db) => {
    const map = new Map(routes.map((r) => [r.id, r]));
    const rows = db
      .prepare(
        "SELECT * FROM arr_notification_deliveries WHERE state='pending' AND due_at_ms<=? AND attempts<3 ORDER BY due_at_ms,id LIMIT 100",
      )
      .all(now);
    for (const row of rows) {
      const r = map.get(String(row.route_id));
      if (!r || !payload(db, r, row, now)) {
        db.prepare(
          "UPDATE arr_notification_deliveries SET state='cancelled',reason='permission-ended',updated_at_ms=max(updated_at_ms,?) WHERE id=? AND state='pending'",
        ).run(now, String(row.id));
        continue;
      }
      const updated = db
        .prepare(
          "UPDATE arr_notification_deliveries SET state='reserved',claim_digest=?,updated_at_ms=max(updated_at_ms,?) WHERE id=? AND state='pending'",
        )
        .run(digest, now, String(row.id));
      if (updated.changes === 1)
        return { id: String(row.id), routeId: r.id, routeDigest: r.digest };
    }
    return null;
  });
}
export function admitNotificationDeliveryUnderLease(
  file: string,
  r: DeliveryRouteBinding,
  id: string,
  digest: Uint8Array,
): DeliveryPayload | null {
  if (!routeValid(r) || !idPattern.test(id) || !digestValid(digest))
    return null;
  const now = Date.now();
  return write(file, (db) => {
    const row = db
      .prepare(
        "SELECT * FROM arr_notification_deliveries WHERE id=? AND state='reserved' AND claim_digest=?",
      )
      .get(id, digest);
    if (!row) return null;
    const p = payload(db, r, row, now);
    if (!p) {
      db.prepare(
        "UPDATE arr_notification_deliveries SET state='cancelled',reason='permission-ended',claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE id=?",
      ).run(now, id);
      return null;
    }
    const result = db
      .prepare(
        "UPDATE arr_notification_deliveries SET state='dispatching',attempts=attempts+1,updated_at_ms=max(updated_at_ms,?) WHERE id=? AND state='reserved' AND claim_digest=? AND attempts<3",
      )
      .run(now, id, digest);
    return result.changes === 1 ? p : null;
  });
}
export function checkNotificationDispatchUnderLease(
  file: string,
  r: DeliveryRouteBinding,
  id: string,
  digest: Uint8Array,
): boolean {
  if (!routeValid(r) || !idPattern.test(id) || !digestValid(digest))
    return false;
  return read(file, (db) => {
    const row = db
      .prepare(
        "SELECT * FROM arr_notification_deliveries WHERE id=? AND state='dispatching' AND claim_digest=?",
      )
      .get(id, digest);
    return !!row && !!payload(db, r, row, Date.now());
  });
}
export function finishNotificationDeliveryUnderLease(
  file: string,
  id: string,
  digest: Uint8Array,
  result: DeliveryResult,
): boolean {
  if (
    !idPattern.test(id) ||
    !digestValid(digest) ||
    !result ||
    !["accepted", "rejected", "unavailable", "unknown", "cancelled"].includes(
      result.outcome,
    ) ||
    ((result.outcome === "rejected" || result.outcome === "unavailable") &&
      typeof result.retryable !== "boolean")
  )
    return false;
  const now = Date.now();
  return write(file, (db) => {
    const row = db
      .prepare(
        "SELECT attempts,window_key FROM arr_notification_deliveries WHERE id=? AND state='dispatching' AND claim_digest=?",
      )
      .get(id, digest);
    if (!row) return false;
    const attempts = Number(row.attempts);
    const retry =
      (result.outcome === "rejected" || result.outcome === "unavailable") &&
      result.retryable &&
      row.window_key !== "test:" + id &&
      attempts < 3;
    const state = retry
      ? "pending"
      : result.outcome === "accepted"
        ? "accepted"
        : result.outcome === "unknown"
          ? "unknown"
          : result.outcome === "cancelled"
            ? "cancelled"
            : "failed";
    const reason =
      result.outcome === "accepted"
        ? "transport-accepted"
        : result.outcome === "unknown"
          ? "transport-unknown"
          : result.outcome === "cancelled"
            ? "permission-ended"
            : result.outcome === "rejected"
              ? "transport-rejected"
              : "transport-unavailable";
    const due = now + (retry ? (attempts === 1 ? 60000 : 300000) : 0);
    return (
      db
        .prepare(
          "UPDATE arr_notification_deliveries SET state=?,reason=?,claim_digest=NULL,due_at_ms=?,updated_at_ms=max(updated_at_ms,?) WHERE id=? AND state='dispatching' AND claim_digest=?",
        )
        .run(state, reason, due, now, id, digest).changes === 1
    );
  });
}
/** A process exit before admission can safely retry; after admission no
 * delivery success can be inferred and no automatic replay is permitted. */
export function recoverNotificationDeliveriesUnderLease(file: string) {
  // A clean startup must remain observational even for an offline fixture
  // with no WAL. Only recover actual stranded claims under the write lease.
  const interrupted = read(file, (db) =>
    db
      .prepare(
        "SELECT 1 FROM arr_notification_deliveries WHERE state IN ('reserved','dispatching') LIMIT 1",
      )
      .get(),
  );
  if (!interrupted) return;
  const now = Date.now();
  return write(file, (db) => {
    db.prepare(
      "UPDATE arr_notification_deliveries SET state='pending',claim_digest=NULL,reason='interrupted',updated_at_ms=max(updated_at_ms,?) WHERE state='reserved'",
    ).run(now);
    db.prepare(
      "UPDATE arr_notification_deliveries SET state='unknown',claim_digest=NULL,reason='interrupted',updated_at_ms=max(updated_at_ms,?) WHERE state='dispatching'",
    ).run(now);
  });
}
export function readDeliveryStatistics(db: DatabaseSync): DeliveryStatistics {
  const stats = {
    pending: 0,
    reserved: 0,
    dispatching: 0,
    accepted: 0,
    failed: 0,
    unknown: 0,
    cancelled: 0,
  };
  for (const r of db
    .prepare(
      "SELECT state,count(*) AS n FROM arr_notification_deliveries GROUP BY state",
    )
    .all()) {
    if (typeof r.state === "string" && Object.hasOwn(stats, r.state))
      stats[r.state as keyof DeliveryStatistics] = Number(r.n);
  }
  return stats;
}
