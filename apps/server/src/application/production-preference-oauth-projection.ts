import type { AuthInfo } from "@modelcontextprotocol/server";
import type { ProductionReadGrant } from "@arrpilot/database";
import type { LocalFixtureReadConsent } from "./local-mcp-oauth-account-library.js";

/** Project an already verified production token to the narrower read capability.
 * Never propagate write scopes or local fixture grant flags. */
export const productionPreferenceScope = [
  "library:read",
  "preferences:read",
] as const;
export function asProductionPreferenceRead(auth: AuthInfo): AuthInfo {
  return { ...auth, scopes: [...productionPreferenceScope] };
}
export function createProductionPreferenceOAuthProjection({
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
          !grant.additionalScopes?.includes("preferences:read") ||
          !grant.sources.length ||
          new Set(grant.sources).size !== grant.sources.length ||
          grant.sources.length > 2
        )
          return null;
        return {
          id: grant.id,
          accountId: grant.accountId,
          clientId: grant.clientId,
          sources: grant.sources,
          preferencesRead: true,
        };
      } catch {
        return null;
      }
    },
    async revalidate(auth: AuthInfo): Promise<AuthInfo | null> {
      try {
        if (
          !productionPreferenceScope.every((scope) =>
            auth.scopes.includes(scope),
          )
        )
          return null;
        const fresh = await readToken(auth.token);
        if (
          !fresh ||
          !productionPreferenceScope.every((scope) =>
            fresh.scopes.includes(scope),
          ) ||
          fresh.token !== auth.token ||
          fresh.clientId !== auth.clientId ||
          fresh.resource?.href !== auth.resource?.href ||
          fresh.expiresAt !== auth.expiresAt ||
          fresh.extra?.["accountId"] !== auth.extra?.["accountId"] ||
          fresh.extra?.["consentId"] !== auth.extra?.["consentId"]
        )
          return null;
        return asProductionPreferenceRead(fresh);
      } catch {
        return null;
      }
    },
  };
}
