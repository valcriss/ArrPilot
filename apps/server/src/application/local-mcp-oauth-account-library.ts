import { demoSourceIdPattern } from "@arrpilot/core";
import type { AuthInfo } from "@modelcontextprotocol/server";
import type { createLocalDualArrLibrary } from "./local-dual-arr-library.js";

export type LocalFixtureReadConsent = Readonly<{
  id: string;
  accountId: string;
  clientId: string;
  renew?: true;
  preferencesRead?: true;
  preferencesWrite?: true;
  targetedSearch?: true;
  supervisionRead?: true;
  mediaSearch?: true;
  mediaAdd?: true;
  seriesAdd?: true;
  seriesMonitor?: true;
  seriesPolicy?: true;
  seasonPolicy?: true;
  movieMonitor?: true;
  releaseGrab?: true;
  sources: readonly string[];
}>;

function verifiedBinding(auth: AuthInfo) {
  const accountId = auth.extra?.["accountId"];
  const consentId = auth.extra?.["consentId"];
  const supervision = auth.scopes.includes("supervision:read");
  const mediaSearch = auth.scopes.includes("media:search");
  const mediaAdd = auth.scopes.includes("media:add");
  const seriesAdd = auth.scopes.includes("series:add");
  const seriesMonitor = auth.scopes.includes("series:monitor");
  const seriesPolicy = auth.scopes.includes("series:policy");
  const seasonPolicy = auth.scopes.includes("season:policy");
  const movieMonitor = auth.scopes.includes("movie:monitor");
  const releaseGrab = auth.scopes.includes("release:grab");
  const targeted =
    auth.scopes.includes("releases:search") &&
    auth.scopes.includes("downloads:write");
  if (
    typeof accountId !== "string" ||
    accountId.length < 1 ||
    accountId.length > 128 ||
    typeof consentId !== "string" ||
    consentId.length < 1 ||
    consentId.length > 128 ||
    !auth.scopes.includes("library:read") ||
    auth.scopes.includes("releases:search") !==
      auth.scopes.includes("downloads:write") ||
    ((mediaAdd || seriesAdd) && !mediaSearch) ||
    (mediaAdd && seriesAdd) ||
    ((seriesMonitor ||
      movieMonitor ||
      seriesPolicy ||
      seasonPolicy ||
      releaseGrab) &&
      auth.scopes.length !== 2) ||
    (mediaSearch &&
      (supervision ||
        targeted ||
        auth.scopes.includes("preferences:read") ||
        auth.scopes.includes("preferences:write"))) ||
    (supervision &&
      (targeted ||
        auth.scopes.includes("preferences:read") ||
        auth.scopes.includes("preferences:write"))) ||
    (targeted &&
      (!auth.scopes.includes("preferences:read") ||
        auth.scopes.includes("preferences:write"))) ||
    (auth.scopes.includes("preferences:write") &&
      !auth.scopes.includes("preferences:read")) ||
    new Set(auth.scopes).size !== auth.scopes.length ||
    auth.scopes.length !==
      1 +
        Number(auth.scopes.includes("preferences:read")) +
        Number(auth.scopes.includes("preferences:write")) +
        (targeted ? 2 : 0) +
        Number(supervision) +
        Number(mediaSearch) +
        Number(mediaAdd) +
        Number(seriesAdd) +
        Number(seriesMonitor) +
        Number(seriesPolicy) +
        Number(seasonPolicy) +
        Number(movieMonitor) +
        Number(releaseGrab)
  )
    return null;
  return {
    accountId,
    consentId,
    clientId: auth.clientId,
    preferencesRead: auth.scopes.includes("preferences:read"),
    preferencesWrite: auth.scopes.includes("preferences:write"),
    targetedSearch: targeted,
    supervisionRead: supervision,
    mediaSearch,
    mediaAdd,
    seriesAdd,
    seriesMonitor,
    seriesPolicy,
    seasonPolicy,
    movieMonitor,
    releaseGrab,
  };
}

type ConsentBindingOptions = {
  readConsent: (
    id: string,
    clientId?: string,
  ) => Promise<LocalFixtureReadConsent | null>;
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
          current.preferencesWrite !== binding.preferencesWrite ||
          current.targetedSearch !== binding.targetedSearch ||
          current.supervisionRead !== binding.supervisionRead ||
          current.mediaSearch !== binding.mediaSearch ||
          current.mediaAdd !== binding.mediaAdd ||
          current.seriesAdd !== binding.seriesAdd ||
          current.seriesMonitor !== binding.seriesMonitor ||
          current.seriesPolicy !== binding.seriesPolicy ||
          current.seasonPolicy !== binding.seasonPolicy ||
          current.movieMonitor !== binding.movieMonitor ||
          current.releaseGrab !== binding.releaseGrab ||
          fresh?.token !== auth.token ||
          fresh.expiresAt !== auth.expiresAt ||
          fresh.resource?.href !== auth.resource?.href
        )
          return null;
        const consent = await readConsent(binding.consentId, binding.clientId);
        if (
          consent?.id !== binding.consentId ||
          consent.accountId !== binding.accountId ||
          consent.clientId !== binding.clientId ||
          (consent.preferencesRead === true) !== binding.preferencesRead ||
          (consent.preferencesWrite === true) !== binding.preferencesWrite ||
          (consent.targetedSearch === true) !== binding.targetedSearch ||
          (consent.supervisionRead === true) !== binding.supervisionRead ||
          (consent.mediaSearch === true) !== binding.mediaSearch ||
          (consent.mediaAdd === true) !== binding.mediaAdd ||
          (consent.seriesAdd === true) !== binding.seriesAdd ||
          (consent.seriesMonitor === true) !== binding.seriesMonitor ||
          (consent.seriesPolicy === true) !== binding.seriesPolicy ||
          (consent.seasonPolicy === true) !== binding.seasonPolicy ||
          (consent.movieMonitor === true) !== binding.movieMonitor ||
          (consent.releaseGrab === true) !== binding.releaseGrab ||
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
