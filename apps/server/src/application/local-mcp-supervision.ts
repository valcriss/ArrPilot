import type { AuthInfo } from "@modelcontextprotocol/server";
import { createLocalMcpOAuthReadBinding } from "./local-mcp-oauth-account-library.js";
import type { createLocalMcpPrivateConsent } from "./local-mcp-private-consent.js";
import type { createPrivateSystemHealth } from "./private-system-health.js";

/** Global runtime data is never derived from library:read. It requires a
 * separately approved exact supervision grant, the live provider token and
 * the originating administrator MFA session, checked again by SQLite. */
type Consent = ReturnType<typeof createLocalMcpPrivateConsent>;
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
export function createLocalMcpSupervisionAccess({
  consent,
  revalidate,
}: {
  consent: Consent;
  revalidate: (auth: AuthInfo) => Promise<AuthInfo | null>;
}) {
  const bind = createLocalMcpOAuthReadBinding({
    readConsent: consent.read,
    revalidate,
  });
  return async <T>(
    auth: AuthInfo,
    signal: AbortSignal,
    read: (
      actor: string,
      digest: Uint8Array,
      p: Permission,
    ) => Promise<T | null>,
  ): Promise<T | null> => {
    if (
      signal.aborted ||
      auth.scopes.length !== 2 ||
      !auth.scopes.includes("library:read") ||
      !auth.scopes.includes("supervision:read")
    )
      return null;
    try {
      const current = bind(auth);
      if (!current) return null;
      const permitted = async () =>
        !signal.aborted &&
        ((await current.readRestriction())?.size ?? 0) > 0 &&
        !signal.aborted;
      if (!(await permitted())) return null;
      const digest = consent.supervisionDigest(auth, signal);
      if (!digest) return null;
      try {
        const result = await read(current.accountId, digest, {
          signal,
          stillSignedIn: permitted,
        });
        return !signal.aborted && (await permitted()) && !signal.aborted
          ? result
          : null;
      } finally {
        digest.fill(0);
      }
    } catch {
      return null;
    }
  };
}
export function createLocalMcpSupervisionReader({
  consent,
  revalidate,
  system,
}: {
  consent: Consent;
  revalidate: (auth: AuthInfo) => Promise<AuthInfo | null>;
  system: ReturnType<typeof createPrivateSystemHealth>;
}) {
  const access = createLocalMcpSupervisionAccess({ consent, revalidate });
  return (auth: AuthInfo, signal: AbortSignal) =>
    access(auth, signal, system.readWithDigest);
}
