import type { LocalFixtureReadConsent } from "./local-mcp-oauth-account-library.js";

type Binding = Readonly<{
  grantId: string;
  accountId: string;
  clientId: string;
  requestedScopes: readonly string[];
}>;

/** Gate for the opt-in test provider's own renewal lifecycle. It grants no
 * refresh capability by itself, issues no token, and stores no credential. */
export function createLocalFixtureRenewalGuard({
  readConsent,
  approvedRenewal,
  readScope,
}: {
  readConsent: (id: string) => LocalFixtureReadConsent | null;
  approvedRenewal: (id: string) => boolean;
  readScope: (owner: string) => Promise<ReadonlySet<string> | null>;
}) {
  function exactConsent(binding: Binding) {
    const current = readConsent(binding.grantId);
    return current?.id === binding.grantId &&
      current.accountId === binding.accountId &&
      current.clientId === binding.clientId &&
      approvedRenewal(binding.grantId)
      ? current
      : null;
  }
  return async (binding: Binding): Promise<boolean> => {
    if (
      binding.requestedScopes.length !== 1 ||
      binding.requestedScopes[0] !== "library:read"
    )
      return false;
    try {
      if (!exactConsent(binding)) return false;
      const scope = await readScope(binding.accountId);
      const current = exactConsent(binding);
      return (
        current !== null &&
        scope !== null &&
        current.sources.some((source) => scope.has(source))
      );
    } catch {
      return false;
    }
  };
}
