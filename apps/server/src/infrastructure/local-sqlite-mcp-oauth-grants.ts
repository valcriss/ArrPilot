import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { demoSourceIdPattern } from "@arrpilot/core";
import type { LocalFixtureReadConsent } from "../application/local-mcp-oauth-account-library.js";

import type {
  LocalFixtureOAuthGrantStore,
  LocalFixtureStoredGrant,
} from "../application/local-mcp-oauth-grants.js";

const publicHandle = /^[a-f0-9]{32}$/u;
const digest = (id: string) => createHash("sha256").update(id).digest("hex");

function readSourceColumn(column: unknown): string[] {
  if (typeof column !== "string" || column.length > 1400)
    throw new Error("Invalid fixture grant row");
  const parsed: unknown = JSON.parse(column);
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    parsed.length > 32 ||
    !parsed.every(
      (source: unknown): source is string =>
        typeof source === "string" && demoSourceIdPattern.test(source),
    ) ||
    new Set(parsed).size !== parsed.length
  )
    throw new Error("Invalid fixture grant sources");
  return parsed;
}

/** A caller-owned, disposable fixture database. Never takes a user path,
 * stores access or refresh tokens, or mounts a normal application route. */
export function createLocalSqliteMcpOAuthGrantStore(
  db: DatabaseSync,
): LocalFixtureOAuthGrantStore {
  db.exec(`
    CREATE TABLE IF NOT EXISTS fixture_mcp_consent_v1 (
      grant_digest TEXT PRIMARY KEY NOT NULL CHECK(length(grant_digest) = 64),
      public_id TEXT UNIQUE NOT NULL CHECK(length(public_id) = 32),
      account_id TEXT NOT NULL CHECK(length(account_id) BETWEEN 1 AND 128),
      client_id TEXT NOT NULL CHECK(length(client_id) BETWEEN 1 AND 128),
      client_name TEXT NOT NULL CHECK(length(client_name) BETWEEN 1 AND 60),
      sources TEXT NOT NULL CHECK(length(sources) BETWEEN 1 AND 1400),
      renew INTEGER NOT NULL DEFAULT 0 CHECK(renew IN (0, 1)),
      revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0, 1))
    ) STRICT
  `);
  const insert = db.prepare(`
    INSERT INTO fixture_mcp_consent_v1
      (grant_digest, public_id, account_id, client_id, client_name, sources, renew)
    SELECT ?, ?, ?, ?, ?, ?, ?
    WHERE (SELECT COUNT(*) FROM fixture_mcp_consent_v1) < 64
  `);
  const read = db.prepare(`
    SELECT account_id, client_id, sources, renew FROM fixture_mcp_consent_v1
    WHERE grant_digest = ? AND revoked = 0
  `);
  const list = db.prepare(`
    SELECT public_id, client_name, sources FROM fixture_mcp_consent_v1
    WHERE account_id = ? AND revoked = 0 ORDER BY public_id
  `);
  const revoke = db.prepare(`
    UPDATE fixture_mcp_consent_v1 SET revoked = 1
    WHERE account_id = ? AND public_id = ? AND revoked = 0
  `);
  const revokeProvider = db.prepare(`
    UPDATE fixture_mcp_consent_v1 SET revoked = 1
    WHERE grant_digest = ? AND revoked = 0
  `);
  return {
    add({ publicId, client, consent }: LocalFixtureStoredGrant) {
      if (
        !publicHandle.test(publicId) ||
        !consent.id ||
        consent.id.length > 128 ||
        !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,59}$/u.test(client)
      )
        throw new Error("Invalid fixture grant");
      const sources = JSON.stringify(consent.sources);
      readSourceColumn(sources);
      if (
        insert.run(
          digest(consent.id),
          publicId,
          consent.accountId,
          consent.clientId,
          client,
          sources,
          consent.renew === true ? 1 : 0,
        ).changes !== 1
      )
        throw new Error("Fixture grant limit reached");
    },
    read(id: string): LocalFixtureReadConsent | null {
      if (!id || id.length > 128) return null;
      const row = read.get(digest(id));
      return row &&
        typeof row.account_id === "string" &&
        typeof row.client_id === "string"
        ? {
            id,
            accountId: row.account_id,
            clientId: row.client_id,
            ...(row.renew === 1 ? { renew: true as const } : {}),
            sources: readSourceColumn(row.sources),
          }
        : null;
    },
    list(accountId: string) {
      return list.all(accountId).map((row) => {
        if (
          typeof row.public_id !== "string" ||
          !publicHandle.test(row.public_id) ||
          typeof row.client_name !== "string"
        )
          throw new Error("Invalid fixture grant projection");
        return {
          publicId: row.public_id,
          client: row.client_name,
          sources: readSourceColumn(row.sources),
        };
      });
    },
    revokeProviderGrant(id) {
      return (
        !!id && id.length <= 128 && revokeProvider.run(digest(id)).changes === 1
      );
    },
    revoke(accountId: string, publicId: string) {
      return (
        publicHandle.test(publicId) &&
        revoke.run(accountId, publicId).changes === 1
      );
    },
  };
}
