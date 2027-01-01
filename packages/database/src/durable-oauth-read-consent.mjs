import { readLiveSessionAssurance } from "./mfa-policy-store.mjs";
import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { URL } from "node:url";

const idleMs = 24 * 60 * 60 * 1000;
const maxSessionMs = 30 * idleMs;
const maxConsentMs = 5 * 60 * 1000;
// Retain tombstones for the maximum planned provider refresh lifetime.
const retainMs = 90 * idleMs;
const maxClock = 253370764800000;
const maxRecords = 4096;
const maxSources = 2;
const unavailable = () => new Error("OAuth read consent unavailable");

function identifier(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(value);
}
function fixtureClientIdentifier(value) {
  if (identifier(value)) return true;
  if (typeof value !== "string" || value.length > 512) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.href === value &&
      value === url.origin + url.pathname &&
      url.port !== "" &&
      /\.(?:test|invalid)$/u.test(url.hostname) &&
      url.hostname
        .split(".")
        .every((label) =>
          /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label),
        ) &&
      /^\/[A-Za-z0-9._~/-]+$/u.test(url.pathname) &&
      !url.pathname.includes("//")
    );
  } catch {
    return false;
  }
}
function sourceId(value) {
  return (
    typeof value === "string" &&
    /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(value)
  );
}
const currentSession = `
  session.revoked_at_ms IS NULL AND session.created_at_ms>0
  AND session.last_activity_at_ms>=session.created_at_ms
  AND session.last_activity_at_ms<=?
  AND session.absolute_expires_at_ms<=${Number.MAX_SAFE_INTEGER}
  AND session.absolute_expires_at_ms-session.created_at_ms<=${maxSessionMs}
  AND session.absolute_expires_at_ms>?
  AND ?-session.last_activity_at_ms<${idleMs}
  AND account.is_active=1
  AND role.is_builtin=1 AND role.key IN ('administrator','user','observer')
`;
const currentSource = `
  grant_row.level IN ('read','write') AND source.is_enabled=1
  AND source.kind IN ('sonarr','radarr')
  AND NOT EXISTS (SELECT 1 FROM arr_instance_drafts AS draft WHERE draft.instance_id=source.id)
`;

/** Internal primitive for a fictional, read-only OAuth fixture. The caller
 * owns the exact installation lease and a separately domain-derived key.
 * Grant IDs and client/issuer values are represented only by keyed digests.
 * All admission, source selection, revocation and expiry are checked inside
 * transactions; no browser session or source grant can be restored by a
 * later regrant or a changed source activation. */
export function createDurableOAuthReadConsent(
  databasePath,
  { issuer, clientId, consentKey, clock = Date.now },
) {
  let url;
  try {
    url = new URL(issuer);
  } catch {
    throw unavailable();
  }
  if (
    url.protocol !== "https:" ||
    url.origin !== issuer ||
    !/\.(?:test|invalid)$/u.test(url.hostname) ||
    !fixtureClientIdentifier(clientId) ||
    consentKey?.type !== "secret" ||
    consentKey.symmetricKeySize !== 32 ||
    typeof clock !== "function"
  )
    throw unavailable();
  const digest = (label, value) =>
    createHmac("sha256", consentKey)
      .update(
        JSON.stringify([
          "arrpilot-oauth-read-consent-v1",
          issuer,
          clientId,
          label,
          value,
        ]),
      )
      .digest("hex");
  const issuerDigest = digest("issuer", issuer);
  const clientDigest = digest("client", clientId);
  let closed = false;
  function operate(operation) {
    if (closed) throw unavailable();
    let db;
    try {
      if (
        !lstatSync(databasePath).isFile() ||
        realpathSync(databasePath) !== databasePath
      )
        throw unavailable();
      db = new DatabaseSync(databasePath, {
        allowExtension: false,
        allowBareNamedParameters: false,
      });
      db.exec(
        "PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=1000; BEGIN IMMEDIATE",
      );
      const time = clock();
      if (
        !Number.isSafeInteger(time) ||
        time <= 0 ||
        time > maxClock - maxConsentMs
      )
        throw unavailable();
      const stored = db
        .prepare(
          "SELECT high_water_ms AS t FROM oauth_read_consent_clock WHERE singleton=1",
        )
        .get()?.t;
      if (
        !Number.isSafeInteger(stored) ||
        stored < 0 ||
        stored > maxClock - maxConsentMs
      )
        throw unavailable();
      const now = Math.max(time, stored);
      db.prepare(
        "UPDATE oauth_read_consent_clock SET high_water_ms=? WHERE singleton=1",
      ).run(now);
      db.prepare(
        "UPDATE oauth_read_consents SET revoked=1 WHERE revoked=0 AND expires_at_ms<=?",
      ).run(now);
      db.exec(
        "DELETE FROM oauth_read_consent_sources WHERE grant_digest IN (SELECT grant_digest FROM oauth_read_consents WHERE revoked=1)",
      );
      db.prepare(
        "DELETE FROM oauth_read_consents WHERE revoked=1 AND created_at_ms<?",
      ).run(now - retainMs);
      db.exec("SAVEPOINT oauth_consent_operation");
      let result,
        failed = false;
      try {
        result = operation(db, now);
        db.exec("RELEASE oauth_consent_operation");
      } catch {
        db.exec(
          "ROLLBACK TO oauth_consent_operation; RELEASE oauth_consent_operation",
        );
        failed = true;
      }
      db.exec("COMMIT");
      if (failed) throw unavailable();
      return result;
    } catch {
      try {
        db?.exec("ROLLBACK");
      } catch {
        /* transaction unavailable */
      }
      throw unavailable();
    } finally {
      db?.close();
    }
  }
  function grantDigest(grantId) {
    if (!identifier(grantId)) throw unavailable();
    return digest("grant", grantId);
  }
  const exact = (db, id) =>
    db
      .prepare(
        "SELECT * FROM oauth_read_consents WHERE grant_digest=? AND issuer_digest=? AND client_digest=?",
      )
      .get(id, issuerDigest, clientDigest);

  return Object.freeze({
    issuer,
    clientId,
    async activate({ grantId, accountId, sessionDigest, sources } = {}) {
      if (
        !identifier(grantId) ||
        !identifier(accountId) ||
        !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32 ||
        !Array.isArray(sources) ||
        sources.length < 1 ||
        sources.length > maxSources ||
        new Set(sources).size !== sources.length ||
        !sources.every(sourceId)
      )
        return false;
      const secret = Buffer.from(sessionDigest);
      try {
        return operate((db, now) => {
          const id = grantDigest(grantId);
          if (
            db
              .prepare("SELECT 1 FROM oauth_read_consents WHERE grant_digest=?")
              .get(id) ||
            db.prepare("SELECT count(*) AS n FROM oauth_read_consents").get()
              .n >= maxRecords
          )
            return false;
          const session = db
            .prepare(
              `SELECT session.id AS id FROM web_sessions AS session
            JOIN user_accounts AS account ON account.id=session.user_id
            JOIN roles AS role ON role.key=account.role_key
            WHERE session.user_id=? AND session.token_digest=? AND ${currentSession}`,
            )
            .get(accountId, secret, now, now, now);
          if (
            !session ||
            readLiveSessionAssurance(db, session.id, accountId, now) === null
          )
            return false;
          const permitted =
            db.prepare(`SELECT 1 FROM arr_instance_grants AS grant_row
            JOIN arr_instances AS source ON source.id=grant_row.instance_id
            WHERE grant_row.user_id=? AND grant_row.instance_id=? AND ${currentSource}`);
          if (sources.some((source) => !permitted.get(accountId, source)))
            return false;
          db.prepare(
            `INSERT INTO oauth_read_consents
            (grant_digest,issuer_digest,client_digest,session_id,user_id,created_at_ms,expires_at_ms)
            VALUES (?,?,?,?,?,?,?)`,
          ).run(
            id,
            issuerDigest,
            clientDigest,
            session.id,
            accountId,
            now,
            now + maxConsentMs,
          );
          const insert = db.prepare(
            "INSERT INTO oauth_read_consent_sources VALUES(?,?,?)",
          );
          for (const source of sources) insert.run(id, accountId, source);
          return true;
        });
      } finally {
        secret.fill(0);
      }
    },
    async read(grantId) {
      if (!identifier(grantId)) return null;
      return operate((db, now) => {
        const id = grantDigest(grantId);
        const row = exact(db, id);
        if (!row || row.revoked !== 0 || row.expires_at_ms <= now) return null;
        const session = db
          .prepare(
            `SELECT 1 FROM web_sessions AS session
          JOIN user_accounts AS account ON account.id=session.user_id
          JOIN roles AS role ON role.key=account.role_key
          WHERE session.id=? AND session.user_id=? AND ${currentSession}`,
          )
          .get(row.session_id, row.user_id, now, now, now);
        if (
          !session ||
          readLiveSessionAssurance(db, row.session_id, row.user_id, now) ===
            null
        ) {
          db.prepare(
            "UPDATE oauth_read_consents SET revoked=1 WHERE grant_digest=?",
          ).run(id);
          db.prepare(
            "DELETE FROM oauth_read_consent_sources WHERE grant_digest=?",
          ).run(id);
          return null;
        }
        // Re-evaluate the exact stored subset; never derive grants from the
        // account's current complete list. If a source is missing, erase its
        // association so subsequent regrant cannot reauthorize it.
        const sources = db
          .prepare(
            `SELECT selected.source_id AS id
           FROM oauth_read_consent_sources AS selected
           JOIN arr_instance_grants AS grant_row ON grant_row.user_id=selected.user_id AND grant_row.instance_id=selected.source_id
           JOIN arr_instances AS source ON source.id=selected.source_id
           WHERE selected.grant_digest=? AND selected.user_id=? AND ${currentSource}
           ORDER BY selected.source_id`,
          )
          .all(id, row.user_id)
          .map((s) => s.id);
        const valid = new Set(sources);
        for (const selected of db
          .prepare(
            "SELECT source_id AS id FROM oauth_read_consent_sources WHERE grant_digest=?",
          )
          .all(id))
          if (!valid.has(selected.id))
            db.prepare(
              "DELETE FROM oauth_read_consent_sources WHERE grant_digest=? AND source_id=?",
            ).run(id, selected.id);
        if (sources.length === 0 || sources.length > maxSources) {
          db.prepare(
            "UPDATE oauth_read_consents SET revoked=1 WHERE grant_digest=?",
          ).run(id);
          db.prepare(
            "DELETE FROM oauth_read_consent_sources WHERE grant_digest=?",
          ).run(id);
          return null;
        }
        return Object.freeze({
          id: grantId,
          accountId: row.user_id,
          clientId,
          sources: Object.freeze(sources),
        });
      });
    },
    async revokeSource(accountId, grantId, source) {
      if (!identifier(accountId) || !identifier(grantId) || !sourceId(source))
        return false;
      return operate((db) => {
        const id = grantDigest(grantId);
        const row = exact(db, id);
        if (!row || row.revoked !== 0 || row.user_id !== accountId)
          return false;
        const changed = db
          .prepare(
            "DELETE FROM oauth_read_consent_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
          )
          .run(id, accountId, source);
        if (
          !db
            .prepare(
              "SELECT 1 FROM oauth_read_consent_sources WHERE grant_digest=? LIMIT 1",
            )
            .get(id)
        )
          db.prepare(
            "UPDATE oauth_read_consents SET revoked=1 WHERE grant_digest=?",
          ).run(id);
        return changed.changes === 1;
      });
    },
    async revokeGrant(accountId, grantId) {
      if (!identifier(accountId) || !identifier(grantId)) return false;
      return operate((db) => {
        const id = grantDigest(grantId);
        const row = exact(db, id);
        if (!row || row.revoked !== 0 || row.user_id !== accountId)
          return false;
        db.prepare(
          "DELETE FROM oauth_read_consent_sources WHERE grant_digest=?",
        ).run(id);
        db.prepare(
          "UPDATE oauth_read_consents SET revoked=1 WHERE grant_digest=?",
        ).run(id);
        return true;
      });
    },
    close() {
      closed = true;
    },
  });
}
