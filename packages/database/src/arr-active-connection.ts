import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import type { SecretEnvelopeContext } from "@arrpilot/security";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import type {
  PrivateArrDraftBinding,
  ActiveArrSource,
} from "./startup-check.mjs";

type Open = (encoded: string, context: SecretEnvelopeContext) => Buffer | null;
const idPattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const revisionPattern = /^[0-9a-f]{64}$/u;
const versionPattern = /^(?:\d{1,5}\.){3}\d{1,5}$/u;
const maxAge = 5 * 60_000;
const day = 86_400_000;
const hash = (fields: unknown[]) =>
  createHash("sha256").update(JSON.stringify(fields)).digest("hex");

function write<T>(canonical: string, work: (db: DatabaseSync) => T): T {
  const uri = pathToFileURL(canonical);
  uri.searchParams.set("mode", "rw");
  const db = new DatabaseSync(uri.href, {
    allowExtension: false,
    timeout: 500,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
    if (
      !isSupportedWalEngine(
        db.prepare("SELECT sqlite_version() AS version").get()?.version,
      ) ||
      db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal"
    )
      throw Error("ARR_CONNECTION_WAL");
    db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE");
    const result = work(db);
    db.exec("COMMIT");
    return result;
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  } finally {
    db.close();
  }
}
function read<T>(canonical: string, work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(canonical, {
    readOnly: true,
    allowExtension: false,
    timeout: 500,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF; BEGIN");
    return work(db);
  } finally {
    db.close();
  }
}
function signedInAdministrator(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  const row = db
    .prepare(
      `SELECT s.created_at_ms AS created,s.last_activity_at_ms AS last,s.absolute_expires_at_ms AS expiry
    FROM web_sessions s JOIN user_accounts u ON u.id=s.user_id JOIN roles r ON r.key=u.role_key
    JOIN totp_factors f ON f.user_id=u.id AND f.confirmed_at_ms IS NOT NULL
    WHERE s.token_digest=? AND s.user_id=? AND s.revoked_at_ms IS NULL AND u.is_active=1
    AND r.key='administrator' AND r.is_builtin=1 LIMIT 1`,
    )
    .get(digest, actor);
  if (!row) return false;
  const { created, last, expiry } = row;
  return (
    typeof created === "number" &&
    typeof last === "number" &&
    typeof expiry === "number" &&
    created > 0 &&
    last >= created &&
    last <= now &&
    expiry > now &&
    expiry - created <= 30 * day &&
    now - last < day
  );
}

/** Atomic local activation: signed-in administrator, exact tested draft,
 * mounted approval proof verified by application. No network inside transaction. */
export function activateArrConnectionUnderLease(
  canonical: string,
  actor: string,
  input: unknown,
  sessionDigest: Uint8Array,
): boolean {
  if (
    typeof input !== "object" ||
    input === null ||
    !(sessionDigest instanceof Uint8Array) ||
    sessionDigest.length !== 32
  )
    return false;
  const { id, revision, address, version, testedAt } = input as Record<
    string,
    unknown
  >;
  if (
    typeof id !== "string" ||
    !idPattern.test(id) ||
    typeof revision !== "string" ||
    !revisionPattern.test(revision) ||
    typeof address !== "string" ||
    !isIP(address) ||
    typeof version !== "string" ||
    !versionPattern.test(version) ||
    typeof testedAt !== "number" ||
    !Number.isSafeInteger(testedAt)
  )
    return false;
  return write(canonical, (db) => {
    const now = Date.now();
    if (
      now < testedAt ||
      now - testedAt >= maxAge ||
      !signedInAdministrator(db, actor, sessionDigest, now)
    )
      return false;
    const draft = db
      .prepare(
        `SELECT i.kind,d.base_url AS url,d.api_key_envelope AS envelope
      FROM arr_instance_drafts d JOIN arr_instances i ON i.id=d.instance_id
      WHERE i.id=? AND i.is_enabled=0 AND NOT EXISTS(SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=i.id)`,
      )
      .get(id);
    if (
      !draft ||
      (draft.kind !== "sonarr" && draft.kind !== "radarr") ||
      typeof draft.url !== "string" ||
      !draft.url.startsWith("https://") ||
      typeof draft.envelope !== "string" ||
      hash([id, draft.kind, draft.url, draft.envelope]) !== revision
    )
      return false;
    db.prepare("DELETE FROM arr_instance_grants WHERE instance_id=?").run(id);
    db.prepare("DELETE FROM arr_instance_drafts WHERE instance_id=?").run(id);
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES (?,?,?,?,?,?,?)",
    ).run(id, draft.url, draft.envelope, address, version, now, randomUUID());
    db.prepare("UPDATE arr_instances SET is_enabled=1 WHERE id=?").run(id);
    db.prepare("INSERT INTO arr_instance_grants VALUES (?,?,'read')").run(
      actor,
      id,
    );
    return true;
  });
}
export function disableArrConnectionUnderLease(
  canonical: string,
  actor: string,
  id: string,
  digest: Uint8Array,
): boolean {
  if (
    !idPattern.test(id) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return false;
  return write(canonical, (db) => {
    if (!signedInAdministrator(db, actor, digest, Date.now())) return false;
    const row = db
      .prepare(
        "SELECT base_url AS url,api_key_envelope AS envelope FROM arr_instance_connections WHERE instance_id=?",
      )
      .get(id);
    if (!row || typeof row.url !== "string" || typeof row.envelope !== "string")
      return false;
    db.prepare("DELETE FROM arr_instance_grants WHERE instance_id=?").run(id);
    db.prepare("UPDATE arr_instances SET is_enabled=0 WHERE id=?").run(id);
    db.prepare("DELETE FROM arr_instance_connections WHERE instance_id=?").run(
      id,
    );
    db.prepare(
      "INSERT INTO arr_instance_drafts (instance_id,base_url,api_key_envelope) VALUES (?,?,?)",
    ).run(id, row.url, row.envelope);
    return true;
  });
}
export function readActiveArrMaterialUnderLease(
  canonical: string,
  actor: string,
  id: string,
  url: string,
  address: string,
  digest: Uint8Array,
  open: Open,
  revision?: string,
  requireWrite = false,
): PrivateArrDraftBinding | Buffer | null {
  if (
    typeof id !== "string" ||
    !idPattern.test(id) ||
    !isIP(address) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32 ||
    typeof open !== "function"
  )
    return null;
  let handed: Buffer | null = null;
  try {
    return read(canonical, (db) => {
      const row = db
        .prepare(
          `
      SELECT i.id, i.kind, c.base_url AS baseUrl, c.api_key_envelope AS envelope,
        c.activated_at_ms AS activated, c.version,c.activation_id AS activationId, g.level AS level, r.key AS role
      FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id
      JOIN arr_instance_grants g ON g.instance_id=i.id
      JOIN user_accounts u ON u.id=g.user_id JOIN roles r ON r.key=u.role_key
      WHERE i.id=? AND i.is_enabled=1 AND c.base_url=? AND c.address=?
        AND u.id=? AND u.is_active=1 AND r.is_builtin=1
        AND r.key IN ('administrator','user','observer') AND g.level IN ('read','write')
        AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)
      LIMIT 1`,
        )
        .get(id, url, address, actor);
      if (
        !row ||
        (row.kind !== "sonarr" && row.kind !== "radarr") ||
        (requireWrite && (row.level !== "write" || row.role === "observer")) ||
        typeof row.baseUrl !== "string" ||
        typeof row.envelope !== "string"
      )
        return null;
      const stamp = hash([
        id,
        row.kind,
        row.baseUrl,
        row.envelope,
        address,
        String(row.activated),
        row.version,
        row.activationId,
      ]);
      if (revision !== undefined && stamp !== revision) return null;
      const key = open(row.envelope, {
        purpose: "arr-api-key",
        ownerId: "arrpilot-instance",
        recordId: id,
      });
      if (key === null) return null;
      try {
        if (
          key.length < 1 ||
          key.length > 256 ||
          !key.every((b) => b >= 33 && b <= 126) ||
          !timingSafeEqual(createHash("sha256").update(key).digest(), digest)
        )
          return null;
        if (revision !== undefined) {
          handed = key;
          return key;
        }
        return Object.freeze({
          id,
          kind: row.kind,
          baseUrl: row.baseUrl,
          revision: stamp,
        });
      } finally {
        if (!handed) key.fill(0);
      }
    });
  } catch (error) {
    (handed as Buffer | null)?.fill(0);
    throw error;
  }
}
export function listActiveArrSourcesUnderLease(
  canonical: string,
  actor: string,
): readonly ActiveArrSource[] {
  return read(canonical, (db) =>
    db
      .prepare(
        `
      SELECT i.id,i.kind,i.name,c.version FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id
      JOIN arr_instance_grants g ON g.instance_id=i.id JOIN user_accounts u ON u.id=g.user_id JOIN roles r ON r.key=u.role_key
      WHERE i.is_enabled=1 AND u.id=? AND u.is_active=1 AND r.is_builtin=1
      AND r.key IN ('administrator','user','observer') AND g.level IN ('read','write')
      AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)
      ORDER BY i.name COLLATE NOCASE,i.id LIMIT 101`,
      )
      .all(actor)
      .flatMap((r) =>
        (r.kind === "sonarr" || r.kind === "radarr") &&
        typeof r.id === "string" &&
        typeof r.name === "string" &&
        typeof r.version === "string"
          ? [
              {
                id: r.id,
                kind: r.kind,
                name: r.name,
                version: r.version,
                state: "active-read-only" as const,
              },
            ]
          : [],
      ),
  );
}
