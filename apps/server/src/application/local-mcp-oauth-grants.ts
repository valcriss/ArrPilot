import { randomBytes } from "node:crypto";
import { demoSourceIdPattern } from "@arrpilot/core";
import type { LocalFixtureReadConsent } from "./local-mcp-oauth-account-library.js";

export type LocalFixtureGrantRow = Readonly<{
  id: string;
  client: string;
  scope: "library:read";
  sources: readonly string[];
}>;
export type LocalFixtureStoredGrant = Readonly<{
  publicId: string;
  client: string;
  consent: LocalFixtureReadConsent;
}>;
export type LocalFixtureOAuthGrantStore = Readonly<{
  add: (record: LocalFixtureStoredGrant) => void;
  read: (id: string) => LocalFixtureReadConsent | null;
  list: (accountId: string) => readonly Readonly<{
    publicId: string;
    client: string;
    sources: readonly string[];
  }>[];
  revoke: (accountId: string, publicId: string) => boolean;
  revokeProviderGrant: (id: string) => boolean;
}>;

function createMemoryStore(): LocalFixtureOAuthGrantStore {
  const grants = new Map<
    string,
    { record: LocalFixtureStoredGrant; revoked: boolean }
  >();
  return {
    add(record) {
      if (grants.size >= 64 || grants.has(record.consent.id))
        throw new Error("Duplicate or too many fixture grants");
      grants.set(record.consent.id, { record, revoked: false });
    },
    read(id) {
      const row = grants.get(id);
      return row && !row.revoked ? row.record.consent : null;
    },
    list(accountId) {
      return [...grants.values()].flatMap(({ record, revoked }) =>
        !revoked && record.consent.accountId === accountId
          ? [
              {
                publicId: record.publicId,
                client: record.client,
                sources: record.consent.sources,
              },
            ]
          : [],
      );
    },
    revokeProviderGrant(id) {
      const row = grants.get(id);
      if (!row || row.revoked) return false;
      row.revoked = true;
      return true;
    },
    revoke(accountId, publicId) {
      for (const row of grants.values()) {
        if (
          !row.revoked &&
          row.record.publicId === publicId &&
          row.record.consent.accountId === accountId
        ) {
          row.revoked = true;
          return true;
        }
      }
      return false;
    },
  };
}

/** Grants for an explicitly enabled local test harness only.
 * Public management handles are never token, session or provider grant IDs. */
export function createLocalFixtureOAuthGrants(
  getScope: (accountId: string) => Promise<ReadonlySet<string> | null>,
  store: LocalFixtureOAuthGrantStore = createMemoryStore(),
) {
  function add(consent: LocalFixtureReadConsent, client: string): void {
    if (
      !consent.id ||
      consent.id.length > 128 ||
      !consent.accountId ||
      consent.accountId.length > 128 ||
      !consent.clientId ||
      consent.clientId.length > 128 ||
      !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,59}$/u.test(client) ||
      !consent.sources.length ||
      consent.sources.length > 32 ||
      !consent.sources.every((id) => demoSourceIdPattern.test(id)) ||
      new Set(consent.sources).size !== consent.sources.length
    )
      throw new Error("Invalid local fixture consent");
    store.add({
      publicId: randomBytes(16).toString("hex"),
      client,
      consent: Object.freeze({
        ...consent,
        sources: Object.freeze([...consent.sources]),
      }),
    });
  }

  async function list(
    accountId: string,
  ): Promise<LocalFixtureGrantRow[] | null> {
    const current = await getScope(accountId);
    if (current === null) return null;
    return store.list(accountId).map(({ publicId, client, sources }) => ({
      id: publicId,
      client,
      scope: "library:read",
      sources: sources.filter((id) => current.has(id)).sort(),
    }));
  }

  function revoke(accountId: string, publicId: string): boolean {
    return (
      /^[a-f0-9]{32}$/u.test(publicId) && store.revoke(accountId, publicId)
    );
  }
  return {
    add,
    list,
    revoke,
    read: store.read,
    revokeProviderGrant: store.revokeProviderGrant,
  };
}
