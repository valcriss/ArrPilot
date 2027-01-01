import type { ProductionReadGrant } from "@arrpilot/database";

/** Stored observations must not outlive the source pin or the originating
 * OAuth grant's current exact activation. No native request is made. */
export function createProductionPinnedConsentReader(
  readConsent: (
    id: string,
    client?: string,
  ) => Promise<ProductionReadGrant | null>,
  revision: (
    actor: string,
    source: string,
    grant?: ProductionReadGrant,
  ) => Promise<string | null>,
) {
  return async (
    id: string,
    client?: string,
  ): Promise<ProductionReadGrant | null> => {
    try {
      if (!client) return null;
      const grant = await readConsent(id, client);
      if (
        !grant ||
        grant.id !== id ||
        grant.clientId !== client ||
        grant.sources.length < 1 ||
        grant.sources.length > 2 ||
        new Set(grant.sources).size !== grant.sources.length
      )
        return null;
      const sources: string[] = [];
      for (const source of grant.sources)
        if (
          grant.customRole
            ? await revision(grant.accountId, source, grant)
            : await revision(grant.accountId, source)
        )
          sources.push(source);
      if (!sources.length) return null;
      const fresh = await readConsent(id, client);
      if (
        !fresh ||
        fresh.id !== grant.id ||
        fresh.clientId !== grant.clientId ||
        fresh.accountId !== grant.accountId ||
        fresh.scope !== grant.scope ||
        fresh.expiresAtMs !== grant.expiresAtMs ||
        JSON.stringify(fresh.additionalScopes ?? []) !==
          JSON.stringify(grant.additionalScopes ?? []) ||
        JSON.stringify(fresh.sources) !== JSON.stringify(grant.sources) ||
        JSON.stringify(fresh.customRole ?? null) !==
          JSON.stringify(grant.customRole ?? null)
      )
        return null;
      return { ...fresh, sources };
    } catch {
      return null;
    }
  };
}
