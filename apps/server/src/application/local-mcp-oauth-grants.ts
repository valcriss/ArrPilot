import { randomBytes } from "node:crypto";
import { demoSourceIdPattern } from "@arrpilot/core";
import type { LocalFixtureReadConsent } from "./local-mcp-oauth-account-library.js";

export type LocalFixtureGrantRow = Readonly<{
  id: string;
  client: string;
  scope: "library:read";
  sources: readonly string[];
}>;

type ConsentEntry = {
  publicId: string;
  client: string;
  consent: LocalFixtureReadConsent | null;
};

/** In-memory grants for an explicitly enabled local test harness only.
 * Public management handles are never token, session or provider grant IDs. */
export function createLocalFixtureOAuthGrants(
  getScope: (accountId: string) => Promise<ReadonlySet<string> | null>,
) {
  const grants = new Map<string, ConsentEntry>();

  function add(consent: LocalFixtureReadConsent, client: string): void {
    if (
      grants.size >= 64 ||
      grants.has(consent.id) ||
      !consent.id ||
      !consent.accountId ||
      !consent.clientId ||
      !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,59}$/u.test(client) ||
      !consent.sources.length ||
      consent.sources.length > 32 ||
      !consent.sources.every((id) => demoSourceIdPattern.test(id)) ||
      new Set(consent.sources).size !== consent.sources.length
    )
      throw new Error("Invalid local fixture consent");
    grants.set(consent.id, {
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
    return [...grants.values()].flatMap(({ publicId, client, consent }) =>
      consent?.accountId === accountId
        ? [
            {
              id: publicId,
              client,
              scope: "library:read" as const,
              sources: consent.sources.filter((id) => current.has(id)).sort(),
            },
          ]
        : [],
    );
  }

  function revoke(accountId: string, publicId: string): boolean {
    if (!/^[a-f0-9]{32}$/u.test(publicId)) return false;
    for (const entry of grants.values()) {
      if (
        entry.publicId === publicId &&
        entry.consent?.accountId === accountId
      ) {
        entry.consent = null;
        return true;
      }
    }
    return false;
  }

  return {
    add,
    list,
    revoke,
    read: (id: string) => grants.get(id)?.consent ?? null,
  };
}
