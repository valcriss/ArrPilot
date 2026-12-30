import { URL } from "node:url";
import { Buffer } from "node:buffer";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { isIP } from "node:net";
import { lstatSync, realpathSync } from "node:fs";

const models = new Set([
  "AccessToken",
  "AuthorizationCode",
  "Client",
  "Grant",
  "Interaction",
  "ProviderKeySet",
  "RefreshToken",
  "Session",
]);
const revocable = ["AccessToken", "AuthorizationCode", "RefreshToken"];
const maxLifetimeSeconds = 90 * 24 * 60 * 60;
const maxRecords = 4096;
const maxClientRecords = 32;
const maxClientLifetimeSeconds = 600;
const maxRevocations = 4096;
const maxPayloadBytes = 32 * 1024;
const invalid = () => new Error("OAuth provider state unavailable");
// Only definitive credential conflicts carry this code. Storage, lease,
// encryption and capacity failures remain infrastructure errors.
const grantUnavailable = () =>
  Object.assign(invalid(), { code: "ARRPILOT_OAUTH_GRANT_UNAVAILABLE" });

function token(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 512 &&
    /^[A-Za-z0-9._~:/@+-]+$/u.test(value)
  );
}
function key32(key) {
  return key?.type === "secret" && key.symmetricKeySize === 32;
}
function equal(left, right) {
  if (
    typeof left !== "string" ||
    typeof right !== "string" ||
    !/^[a-f0-9]{64}$/u.test(left) ||
    !/^[a-f0-9]{64}$/u.test(right)
  )
    return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}
function exactBase64(value, bytes) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/u.test(value))
    throw invalid();
  const data = Buffer.from(value, "base64url");
  if (
    data.toString("base64url") !== value ||
    (bytes !== undefined && data.length !== bytes)
  )
    throw invalid();
  return data;
}

/** Internal state-store primitive for use under an exclusive startup lease.
 * No HTTP route or OIDC provider is enabled by this module. The caller must
 * supply independent, domain-derived keys and an already verified database.
 * Clock and binding changes fail closed. No payload, identifier, or key is
 * passed in errors. */
export function createDurableOAuthProviderState(
  databasePath,
  { issuer, indexKey, encryptionKey, clock = Date.now, mode = "fixture" },
) {
  let url;
  try {
    url = new URL(issuer);
  } catch {
    throw invalid();
  }
  if (
    url.protocol !== "https:" ||
    url.origin !== issuer ||
    !key32(indexKey) ||
    !key32(encryptionKey) ||
    typeof clock !== "function" ||
    (mode !== "fixture" && mode !== "production") ||
    (mode === "production" &&
      (issuer.length > 512 ||
        url.port === "0" ||
        isIP(url.hostname) ||
        !url.hostname.includes(".") ||
        /\.(?:test|invalid|localhost)$/u.test(url.hostname) ||
        !url.hostname
          .split(".")
          .every((label) =>
            /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label),
          )))
  )
    throw invalid();

  const mac = (key, parts) =>
    createHmac("sha256", key)
      .update(
        JSON.stringify([
          mode === "production"
            ? "arrpilot-oauth-state-production-v1"
            : "arrpilot-oauth-state-v1",
          issuer,
          ...parts,
        ]),
      )
      .digest("hex");
  // A distinct binding both detects either key changing and binds storage to
  // the exact issuer. A mismatched key cannot silently open a fresh namespace.
  if (equal(mac(indexKey, ["probe"]), mac(encryptionKey, ["probe"])))
    throw invalid();
  const binding = mac(indexKey, ["binding", mac(encryptionKey, ["binding"])]);
  let closed = false;
  const digest = (kind, value, model = "") => {
    if (!token(value)) throw invalid();
    return mac(indexKey, [kind, model, value]);
  };
  const id = (model, value) => digest("record", value, model);
  const optional = (kind, value, model = "") =>
    value === undefined ? null : digest(kind, value, model);

  function aad(row) {
    return Buffer.from(
      JSON.stringify([
        "arrpilot-oauth-state-envelope-v1",
        binding,
        row.model,
        row.id_digest,
        row.uid_digest,
        row.grant_digest,
        row.expires_at_ms,
      ]),
      "utf8",
    );
  }
  function seal(row, object) {
    const data = Buffer.from(JSON.stringify(object), "utf8");
    try {
      if (data.length < 2 || data.length > maxPayloadBytes) throw invalid();
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", encryptionKey, iv, {
        authTagLength: 16,
      });
      cipher.setAAD(aad(row));
      const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
      return [iv, cipher.getAuthTag(), encrypted]
        .map((x) => x.toString("base64url"))
        .join(".");
    } finally {
      data.fill(0);
    }
  }
  function open(row) {
    if (!row) return undefined;
    let pending, tail, clear;
    try {
      if (typeof row.envelope !== "string" || row.envelope.length > 45000)
        throw invalid();
      const parts = row.envelope.split(".");
      if (parts.length !== 3) throw invalid();
      const iv = exactBase64(parts[0], 12);
      const tag = exactBase64(parts[1], 16);
      const encrypted = exactBase64(parts[2]);
      if (encrypted.length < 2 || encrypted.length > maxPayloadBytes)
        throw invalid();
      const decipher = createDecipheriv("aes-256-gcm", encryptionKey, iv, {
        authTagLength: 16,
      });
      decipher.setAAD(aad(row));
      decipher.setAuthTag(tag);
      pending = decipher.update(encrypted);
      tail = decipher.final();
      clear = Buffer.concat([pending, tail]);
      const value = JSON.parse(clear.toString("utf8"));
      if (
        !value ||
        Array.isArray(value) ||
        typeof value !== "object" ||
        optional("uid", value.uid, row.model) !== row.uid_digest ||
        optional("grant", value.grantId) !== row.grant_digest ||
        (value.consumed !== undefined &&
          (!Number.isSafeInteger(value.consumed) || value.consumed < 0))
      )
        throw invalid();
      return value;
    } catch {
      throw invalid();
    } finally {
      pending?.fill(0);
      tail?.fill(0);
      clear?.fill(0);
    }
  }
  function operate(operation) {
    if (closed) throw invalid();
    let db;
    try {
      // The runtime has already acquired the installation lease. Never create
      // or follow a replaced/symlinked database path here.
      if (
        !lstatSync(databasePath).isFile() ||
        realpathSync(databasePath) !== databasePath
      )
        throw invalid();
      db = new DatabaseSync(databasePath, {
        allowExtension: false,
        allowBareNamedParameters: false,
      });
      db.exec(
        "PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1000; BEGIN IMMEDIATE",
      );
      const current = clock();
      if (
        !Number.isSafeInteger(current) ||
        current < 0 ||
        current > Number.MAX_SAFE_INTEGER - maxLifetimeSeconds * 1000
      )
        throw invalid();
      const meta = db
        .prepare(
          "SELECT binding_digest, high_water_ms, revocation_hold FROM oauth_provider_binding WHERE id=1",
        )
        .get();
      if (
        meta &&
        (!equal(meta.binding_digest, binding) || meta.revocation_hold !== 0)
      )
        throw invalid();
      // Never create a new binding over orphaned credential records.
      if (
        !meta &&
        (db.prepare("SELECT 1 FROM oauth_provider_state LIMIT 1").get() ||
          db.prepare("SELECT 1 FROM oauth_provider_revocations LIMIT 1").get())
      )
        throw invalid();
      const now = Math.max(current, meta?.high_water_ms ?? 0);
      db.prepare(
        `INSERT INTO oauth_provider_binding (id,binding_digest,high_water_ms)
        VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET high_water_ms=excluded.high_water_ms`,
      ).run(binding, now);
      db.prepare("DELETE FROM oauth_provider_state WHERE expires_at_ms<=?").run(
        now,
      );
      db.prepare(
        "DELETE FROM oauth_provider_revocations WHERE expires_at_ms<=?",
      ).run(now);
      // Advance the persisted clock and sweep even when the requested
      // operation is rejected, but discard all of that operation's writes.
      db.exec("SAVEPOINT oauth_provider_operation");
      let result;
      let failed = false;
      try {
        result = operation(db, now);
        db.exec("RELEASE oauth_provider_operation");
      } catch {
        db.exec(
          "ROLLBACK TO oauth_provider_operation; RELEASE oauth_provider_operation",
        );
        failed = true;
      }
      db.exec("COMMIT");
      if (failed) throw invalid();
      return result;
    } catch {
      try {
        db?.exec("ROLLBACK");
      } catch {
        /* transaction never started */
      }
      throw invalid();
    } finally {
      db?.close();
    }
  }
  function fenced(db, grant) {
    return (
      grant !== null &&
      !!db
        .prepare(
          "SELECT 1 FROM oauth_provider_revocations WHERE grant_digest=?",
        )
        .get(grant)
    );
  }
  function revokeFamily(db, now, grantId, reason) {
    const grant = digest("grant", grantId);
    // Keep replay tombstones at least as long as any token could live. If
    // bounded storage is exhausted, commit a fail-closed installation hold
    // rather than permit an unrecorded revocation.
    if (
      !fenced(db, grant) &&
      db.prepare("SELECT count(*) AS n FROM oauth_provider_revocations").get()
        .n >= maxRevocations
    ) {
      db.exec("UPDATE oauth_provider_binding SET revocation_hold=1 WHERE id=1");
      db.exec(
        "DELETE FROM oauth_provider_state WHERE model NOT IN ('ProviderKeySet','Client')",
      );
      return;
    }
    db.prepare(
      `INSERT INTO oauth_provider_revocations(grant_digest,expires_at_ms,reason)
      VALUES (?,?,?) ON CONFLICT(grant_digest) DO UPDATE SET
      expires_at_ms=max(expires_at_ms,excluded.expires_at_ms),
      reason=CASE WHEN reason='refresh-replay' OR excluded.reason='refresh-replay' THEN 'refresh-replay' ELSE 'revoked' END`,
    ).run(grant, now + maxLifetimeSeconds * 1000, reason);
    db.prepare(
      "DELETE FROM oauth_provider_state WHERE grant_digest=? AND model IN (?,?,?)",
    ).run(grant, ...revocable);
    db.prepare(
      "DELETE FROM oauth_provider_state WHERE model='Grant' AND id_digest=?",
    ).run(id("Grant", grantId));
  }
  function read(db, model, value) {
    if (model === "Grant" && fenced(db, digest("grant", value)))
      return undefined;
    const row = db
      .prepare(
        "SELECT * FROM oauth_provider_state WHERE model=? AND id_digest=?",
      )
      .get(model, id(model, value));
    return row &&
      (!revocable.includes(model) ||
        (row.grant_digest !== null && !fenced(db, row.grant_digest)))
      ? row
      : undefined;
  }

  return Object.freeze({
    issuer,
    mode,
    async admit() {
      return operate(() => true);
    },
    async revokeRefreshFamily(grantId) {
      operate((db, now) => revokeFamily(db, now, grantId, "refresh-replay"));
    },
    async renewProductionRegistration(clientId) {
      if (
        mode !== "production" ||
        typeof clientId !== "string" ||
        !/^aprod-[A-Za-z0-9_-]{32}$/u.test(clientId)
      )
        return false;
      return operate((db, now) => {
        const previous = read(db, "Client", clientId),
          payload = open(previous);
        if (!previous || !payload) return false;
        const row = {
          ...previous,
          expires_at_ms: now + maxLifetimeSeconds * 1000,
        };
        const envelope = seal(row, payload);
        return (
          db
            .prepare(
              "UPDATE oauth_provider_state SET expires_at_ms=?,envelope=? WHERE model='Client' AND id_digest=?",
            )
            .run(row.expires_at_ms, envelope, row.id_digest).changes === 1
        );
      });
    },
    adapter(model) {
      if (!models.has(model)) throw invalid();
      return Object.freeze({
        async upsert(value, payload, expiresIn, createOnly = false) {
          if (
            !Number.isSafeInteger(expiresIn) ||
            expiresIn < 1 ||
            expiresIn > maxLifetimeSeconds ||
            (model === "Client" &&
              expiresIn >
                (mode === "production"
                  ? maxLifetimeSeconds
                  : maxClientLifetimeSeconds)) ||
            !payload ||
            Array.isArray(payload) ||
            typeof payload !== "object"
          )
            throw invalid();
          const saved = operate((db, now) => {
            const old = read(db, model, value);
            if (createOnly && old) throw invalid();
            // Registration is immutable, bounded separately from tokens. Only
            // explicit production admission may use the longer client lifetime
            // and larger capacity; the historical synthetic limits remain.
            if (
              model === "Client" &&
              (old ||
                db
                  .prepare(
                    "SELECT count(*) AS n FROM oauth_provider_state WHERE model='Client'",
                  )
                  .get().n >= (mode === "production" ? 128 : maxClientRecords))
            )
              throw invalid();
            const previous = open(old);
            if (
              !old &&
              db.prepare("SELECT count(*) AS n FROM oauth_provider_state").get()
                .n >= maxRecords
            )
              throw invalid();
            const snapshot = JSON.parse(JSON.stringify(payload));
            if (
              !snapshot ||
              Array.isArray(snapshot) ||
              typeof snapshot !== "object"
            )
              throw invalid();
            if (previous?.consumed !== undefined)
              snapshot.consumed = previous.consumed;
            else if (snapshot.consumed !== undefined) throw invalid();
            const row = {
              model,
              id_digest: id(model, value),
              uid_digest: optional("uid", snapshot.uid, model),
              grant_digest: optional("grant", snapshot.grantId),
              expires_at_ms: now + expiresIn * 1000,
            };
            if (
              (model === "Grant" || revocable.includes(model)) &&
              fenced(
                db,
                model === "Grant" ? digest("grant", value) : row.grant_digest,
              )
            )
              return false;
            if (
              revocable.includes(model) &&
              (row.grant_digest === null ||
                (old && old.grant_digest !== row.grant_digest))
            )
              throw invalid();
            // A consumed code/ticket's deadline is never extended. Rewriting
            // it cannot clear its consumption marker.
            if (previous?.consumed !== undefined)
              row.expires_at_ms = Math.min(
                row.expires_at_ms,
                old.expires_at_ms,
              );
            const envelope = seal(row, snapshot);
            db.prepare(
              `INSERT INTO oauth_provider_state
              (model,id_digest,uid_digest,grant_digest,expires_at_ms,envelope)
              VALUES (?,?,?,?,?,?) ON CONFLICT(model,id_digest) DO UPDATE SET
              uid_digest=excluded.uid_digest,grant_digest=excluded.grant_digest,
              expires_at_ms=excluded.expires_at_ms,envelope=excluded.envelope`,
            ).run(
              model,
              row.id_digest,
              row.uid_digest,
              row.grant_digest,
              row.expires_at_ms,
              envelope,
            );
            return true;
          });
          if (!saved) throw grantUnavailable();
        },
        async find(value) {
          return operate((db) => open(read(db, model, value)));
        },
        async findByUid(uid) {
          return operate((db) => {
            const row = db
              .prepare(
                "SELECT * FROM oauth_provider_state WHERE model=? AND uid_digest=?",
              )
              .get(model, digest("uid", uid, model));
            return row &&
              (!revocable.includes(model) ||
                (row.grant_digest !== null && !fenced(db, row.grant_digest)))
              ? open(row)
              : undefined;
          });
        },
        async consume(value) {
          const success = operate((db, now) => {
            const row = read(db, model, value);
            const payload = open(row);
            if (!payload) {
              if (model === "RefreshToken") return false;
              throw invalid();
            }
            if (payload.consumed !== undefined) {
              // Two concurrent refresh requests can both see an unconsumed
              // record in the provider before either calls consume. The
              // atomic second consumer MUST fence the whole family, including
              // future saves from the first request. Commit before rejecting.
              if (model === "RefreshToken" && token(payload.grantId)) {
                revokeFamily(db, now, payload.grantId, "refresh-replay");
                return false;
              }
              throw invalid();
            }
            payload.consumed = Math.floor(now / 1000);
            db.prepare(
              "UPDATE oauth_provider_state SET envelope=? WHERE model=? AND id_digest=?",
            ).run(seal(row, payload), model, row.id_digest);
            return true;
          });
          if (!success) throw grantUnavailable();
        },
        async destroy(value) {
          operate((db, now) => {
            if (model === "Grant") {
              revokeFamily(db, now, value, "revoked");
              return;
            }
            db.prepare(
              "DELETE FROM oauth_provider_state WHERE model=? AND id_digest=?",
            ).run(model, id(model, value));
          });
        },
        async revokeByGrantId(grantId) {
          operate((db, now) => revokeFamily(db, now, grantId, "revoked"));
        },
      });
    },
    close() {
      closed = true;
    },
  });
}

/** The provider can issue concurrent adapter calls (e.g. code+grant lookup).
 * Serialize a bounded number through the same actual startup lease. Other
 * installation operations may be busy: fail closed rather than bypass it.
 * A closing lease refuses queued work before it can touch the database. */
export function createLeasedDurableOAuthProviderState(
  databasePath,
  options,
  runUnderLease,
) {
  if (typeof runUnderLease !== "function") throw invalid();
  const state = createDurableOAuthProviderState(databasePath, options);
  let pending = 0;
  let closed = false;
  let last = Promise.resolve();
  function enqueue(operation) {
    if (closed || pending >= 64) return Promise.reject(invalid());
    pending++;
    const result = last.then(() => {
      if (closed) throw invalid();
      return runUnderLease(operation);
    });
    last = result.then(
      () => undefined,
      () => undefined,
    );
    return result.finally(() => {
      pending--;
    });
  }
  return Object.freeze({
    issuer: state.issuer,
    mode: state.mode,
    admit: () => enqueue(() => state.admit()),
    revokeRefreshFamily: (grantId) =>
      enqueue(() => state.revokeRefreshFamily(grantId)),
    renewProductionRegistration: (clientId) =>
      enqueue(() => state.renewProductionRegistration(clientId)),
    adapter(model) {
      const adapter = state.adapter(model);
      return Object.freeze({
        upsert: (...args) => enqueue(() => adapter.upsert(...args)),
        find: (...args) => enqueue(() => adapter.find(...args)),
        findByUid: (...args) => enqueue(() => adapter.findByUid(...args)),
        consume: (...args) => enqueue(() => adapter.consume(...args)),
        destroy: (...args) => enqueue(() => adapter.destroy(...args)),
        revokeByGrantId: (...args) =>
          enqueue(() => adapter.revokeByGrantId(...args)),
      });
    },
    close() {
      closed = true;
      state.close();
    },
  });
}
