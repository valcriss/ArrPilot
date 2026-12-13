import { demoSourceIdPattern } from "@arrpilot/core";
import type { AuthInfo } from "@modelcontextprotocol/server";
import type { createLocalDualArrLibrary } from "./local-dual-arr-library.js";

export type LocalFixtureReadConsent = Readonly<{
  id: string;
  accountId: string;
  clientId: string;
  renew?: true;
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
    !auth.scopes.includes("library:read")
  )
    return null;
  return { accountId, consentId, clientId: auth.clientId };
}

type AuthorizedViewOptions = {
  readConsent: (id: string) => Promise<LocalFixtureReadConsent | null>;
  revalidate: (auth: AuthInfo) => Promise<AuthInfo | null>;
  readLibrary: ReturnType<typeof createLocalDualArrLibrary>;
};

/** The local harness supplies verified OAuth identities and a fresh consent
 * lookup. All projections must come from this same freshly authorized view. */
export function createLocalMcpOAuthAccountView({
  readConsent,
  revalidate,
  readLibrary,
}: AuthorizedViewOptions) {
  return async (auth: AuthInfo) => {
    const binding = verifiedBinding(auth);
    if (binding === null) return null;
    return readLibrary(binding.accountId, async () => {
      const fresh = await revalidate(auth);
      const current = fresh === null ? null : verifiedBinding(fresh);
      if (
        current?.accountId !== binding.accountId ||
        current.clientId !== binding.clientId ||
        current.consentId !== binding.consentId ||
        fresh?.token !== auth.token ||
        fresh.resource?.href !== auth.resource?.href
      )
        return null;
      const consent = await readConsent(binding.consentId);
      if (
        consent?.id !== binding.consentId ||
        consent.accountId !== binding.accountId ||
        consent.clientId !== binding.clientId ||
        consent.sources.length > 32 ||
        !consent.sources.every((id) => demoSourceIdPattern.test(id))
      )
        return null;
      return new Set(consent.sources);
    });
  };
}

export function createLocalMcpOAuthAccountLibrary(
  options: AuthorizedViewOptions,
) {
  const view = createLocalMcpOAuthAccountView(options);
  return async (auth: AuthInfo) => (await view(auth))?.library ?? null;
}
