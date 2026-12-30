import type { AuthInfo } from "@modelcontextprotocol/server";
import type { ProductionReadGrant } from "@arrpilot/database";
import type { LocalFixtureReadConsent } from "./local-mcp-oauth-account-library.js";

export const productionMediaSearchScope = [
  "library:read",
  "media:search",
] as const;
export const asProductionMediaSearch = (auth: AuthInfo): AuthInfo => ({
  ...auth,
  scopes: [...productionMediaSearchScope],
});

/** On-demand metadata and consultative preparation are a separate consent.
 * Do not pass through add, monitoring, download, release or preference authority.
 * The supplied consent reader verifies current operator pins and durable grants. */
export function createProductionMediaSearchOAuthProjection({
  readToken,
  readConsent,
}: Readonly<{
  readToken: (token: string) => Promise<AuthInfo | null>;
  readConsent: (
    id: string,
    client?: string,
  ) => Promise<ProductionReadGrant | null>;
}>) {
  return {
    async readConsent(
      id: string,
      client?: string,
    ): Promise<LocalFixtureReadConsent | null> {
      try {
        if (!client) return null;
        const grant = await readConsent(id, client);
        if (
          !grant ||
          grant.id !== id ||
          grant.clientId !== client ||
          grant.scope !== "library:read" ||
          !grant.additionalScopes?.includes("media:search") ||
          grant.sources.length < 1 ||
          grant.sources.length > 2 ||
          new Set(grant.sources).size !== grant.sources.length
        )
          return null;
        return {
          id: grant.id,
          accountId: grant.accountId,
          clientId: grant.clientId,
          sources: grant.sources,
          mediaSearch: true,
        };
      } catch {
        return null;
      }
    },
    async revalidate(auth: AuthInfo): Promise<AuthInfo | null> {
      try {
        if (
          auth.scopes.length !== productionMediaSearchScope.length ||
          !productionMediaSearchScope.every((s) => auth.scopes.includes(s))
        )
          return null;
        const fresh = await readToken(auth.token);
        if (
          !fresh ||
          !productionMediaSearchScope.every((s) => fresh.scopes.includes(s)) ||
          fresh.token !== auth.token ||
          fresh.clientId !== auth.clientId ||
          fresh.resource?.href !== auth.resource?.href ||
          fresh.expiresAt !== auth.expiresAt ||
          fresh.extra?.["accountId"] !== auth.extra?.["accountId"] ||
          fresh.extra?.["consentId"] !== auth.extra?.["consentId"]
        )
          return null;
        return asProductionMediaSearch(fresh);
      } catch {
        return null;
      }
    },
  };
}
