import type { DurableOAuthReadConsent } from "@arrpilot/database";
import type { LocalPrivateOAuthApprovals } from "../http/local-private-oauth-interaction.js";
import { invalidatePrivateCatalogueObservations } from "./private-catalogue-observation-cache.js";

const extraScopes = [
  "preferencesRead",
  "preferencesWrite",
  "targetedSearch",
  "supervisionRead",
  "mediaSearch",
  "mediaAdd",
  "seriesAdd",
  "seriesMonitor",
  "seriesPolicy",
  "seasonPolicy",
  "movieMonitor",
  "releaseGrab",
] as const;

/** Only the explicit synthetic fixture may bind a read consent to an exact
 * persisted session and a selected, durable grant subset. The provider's
 * access token is still independently revalidated; this is not an issuer or
 * a general authorization service. */
export function createDurableOAuthFixtureReadConsent({
  store,
  issuer,
  accountId,
  clientId,
  sources,
  administratorReady,
}: Readonly<{
  store: DurableOAuthReadConsent;
  issuer: string;
  accountId: string;
  clientId: string;
  sources: readonly string[];
  administratorReady: () => Promise<boolean>;
}>): LocalPrivateOAuthApprovals {
  if (
    store.issuer !== issuer ||
    store.clientId !== clientId ||
    sources.length < 1 ||
    sources.length > 2 ||
    new Set(sources).size !== sources.length
  )
    throw new Error("Invalid durable OAuth fixture consent");
  const admitted = new Set(sources);
  let closed = false;
  return Object.freeze({
    async activate(input) {
      if (
        closed ||
        input.accountId !== accountId ||
        input.clientId !== clientId ||
        extraScopes.some((scope) => input[scope] === true) ||
        input.sources.length < 1 ||
        input.sources.length > 2 ||
        new Set(input.sources).size !== input.sources.length ||
        !input.sources.every((source) => admitted.has(source)) ||
        !input.sessionDigest
      )
        return false;
      let activated = false;
      let digest: Uint8Array | null = null;
      try {
        if (!(await administratorReady()) || !(await input.stillSignedIn()))
          return false;
        digest = input.sessionDigest();
        if (!digest || digest.length !== 32 || closed) return false;
        activated = await store.activate({
          grantId: input.id,
          accountId,
          sessionDigest: digest,
          sources: input.sources,
        });
        if (!activated) return false;
        if (
          !closed &&
          (await administratorReady()) &&
          (await input.stillSignedIn())
        )
          return true;
      } catch {
        // A missing active session, lease conflict or policy failure denies.
      } finally {
        digest?.fill(0);
      }
      if (activated) {
        try {
          await store.revokeGrant(accountId, input.id);
        } catch {
          /* live reads still fail closed */
        }
      }
      return false;
    },
    async read(id) {
      try {
        if (closed || !(await administratorReady())) return null;
        const value = await store.read(id);
        if (
          !value ||
          value.id !== id ||
          value.accountId !== accountId ||
          value.clientId !== clientId ||
          value.sources.length < 1 ||
          !value.sources.every((source) => admitted.has(source)) ||
          closed ||
          !(await administratorReady())
        )
          return null;
        return value;
      } catch {
        return null;
      }
    },
    async revokeSource(actor, id, source) {
      try {
        if (closed || actor !== accountId || !admitted.has(source))
          return false;
        const changed = await store.revokeSource(actor, id, source);
        if (changed) invalidatePrivateCatalogueObservations();
        return changed;
      } catch {
        return false;
      }
    },
    async revokeGrant(actor, id) {
      try {
        if (closed || actor !== accountId) return false;
        const changed = await store.revokeGrant(actor, id);
        if (changed) invalidatePrivateCatalogueObservations();
        return changed;
      } catch {
        return false;
      }
    },
    close() {
      closed = true;
      store.close();
      invalidatePrivateCatalogueObservations();
    },
  });
}
