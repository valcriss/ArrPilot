import { demoSourceIdPattern } from "@arrpilot/core";
import type { AuthInfo } from "@modelcontextprotocol/server";
import type { createLocalDualArrLibrary } from "./local-dual-arr-library.js";

export type LocalFixtureReadConsent = Readonly<{
  id: string;
  accountId: string;
  clientId: string;
  renew?: true;
  preferencesRead?: true;
  sources: readonly string[];
}>;

function verifiedBinding(auth: AuthInfo) {
  const accountId = auth.extra?.["accountId"];
  const consentId = auth.extra?.["consentId"];
  if (
    typeof accountId !== "string" ||
    accountId.length < 1 ||
    accountId.length > 128 ||
    typeof consentId !== "string" ||
    consentId.length < 1 ||
    consentId.length > 128 ||
    !auth.scopes.includes("library:read") ||
    auth.scopes.length !== (auth.scopes.includes("preferences:read") ? 2 : 1)
  )
    return null;
  return {
    accountId,
    consentId,
    clientId: auth.clientId,
    preferencesRead: auth.scopes.includes("preferences:read"),
  };
}

type ConsentBindingOptions = {
  readConsent: (id: string) => Promise<LocalFixtureReadConsent | null>;
  revalidate: (auth: AuthInfo) => Promise<AuthInfo | null>;
};

type AuthorizedViewOptions = ConsentBindingOptions & {
  readLibrary: ReturnType<typeof createLocalDualArrLibrary>;
};

/** Bind a request once, but require a fresh verification whenever its
 * fixture reader admits a source or publishes a result. */
export function createLocalMcpOAuthReadBinding({
  readConsent,
  revalidate,
}: ConsentBindingOptions) {
  return (auth: AuthInfo) => {
    const binding = verifiedBinding(auth);
    if (binding === null) return null;
    return {
      accountId: binding.accountId,
      readRestriction: async () => {
        const fresh = await revalidate(auth);
        const current = fresh === null ? null : verifiedBinding(fresh);
        if (
          current?.accountId !== binding.accountId ||
          current.clientId !== binding.clientId ||
          current.consentId !== binding.consentId ||
          current.preferencesRead !== binding.preferencesRead ||
          fresh?.token !== auth.token ||
          fresh.resource?.href !== auth.resource?.href
        )
          return null;
        const consent = await readConsent(binding.consentId);
        if (
          consent?.id !== binding.consentId ||
          consent.accountId !== binding.accountId ||
          consent.clientId !== binding.clientId ||
          (consent.preferencesRead === true) !== binding.preferencesRead ||
          consent.sources.length > 32 ||
          !consent.sources.every((id) => demoSourceIdPattern.test(id))
        )
          return null;
        return new Set(consent.sources);
      },
    };
  };
}

/** The local harness supplies verified OAuth identities and a fresh consent
 * lookup. All projections must come from this same freshly authorized view. */
export function createLocalMcpOAuthAccountView({
  readLibrary,
  ...consent
}: AuthorizedViewOptions) {
  const bind = createLocalMcpOAuthReadBinding(consent);
  return async (auth: AuthInfo, onlySource?: string) => {
    const grant = bind(auth);
    if (grant === null) return null;
    return readLibrary(grant.accountId, async () => {
      const current = await grant.readRestriction();
      if (current === null || onlySource === undefined) return current;
      return new Set(current.has(onlySource) ? [onlySource] : []);
    });
  };
}

export function createLocalMcpOAuthAccountLibrary(
  options: AuthorizedViewOptions,
) {
  const view = createLocalMcpOAuthAccountView(options);
  return async (auth: AuthInfo) => (await view(auth))?.library ?? null;
}
