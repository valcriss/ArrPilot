import { readProductionOrigin } from "../network/production-origin.js";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { interactionPolicy } from "oidc-provider";
import type { createDurableOAuthFixtureMaterial } from "../infrastructure/durable-oauth-fixture-material.js";
import {
  createLocalPrivateOAuthState,
  generateLocalPrivateOAuthKeys,
} from "../infrastructure/local-private-oauth-state.js";

export const localPrivateOAuthScope = "library:read";
export const localPrivatePreferencesScope = "preferences:read";
export const localPrivateCombinedScope = "library:read preferences:read";
export const localPrivatePreferenceWriteScope =
  "library:read preferences:read preferences:write";
export const localPrivateSupervisionScope = "library:read supervision:read";
export const localPrivateMediaSearchScope = "library:read media:search";
export const localPrivateMediaAddScope = "library:read media:add media:search";
export const localPrivateSeriesAddScope =
  "library:read media:search series:add";
export const localPrivateSeriesMonitorScope = "library:read series:monitor";
export const localPrivateSeriesPolicyScope = "library:read series:policy";
export const localPrivateSeasonPolicyScope = "library:read season:policy";
export const localPrivateMovieMonitorScope = "library:read movie:monitor";
export const localPrivateReleaseGrabScope = "library:read release:grab";
export const localPrivateTargetedSearchScope =
  "downloads:write library:read preferences:read releases:search";
export function parsePrivateOAuthScope(
  value: unknown,
  enablePreferences = false,
  enablePreferenceWrite = false,
  enableTargetedSearch = false,
  enableSupervision = false,
  enableMediaSearch = false,
  enableMediaAdd = false,
  enableSeriesAdd = false,
  enableSeriesMonitor = false,
  enableMovieMonitor = false,
  enableSeriesPolicy = false,
  enableSeasonPolicy = false,
  enableReleaseGrab = false,
) {
  if (value === localPrivateOAuthScope) return localPrivateOAuthScope;
  if (typeof value !== "string") return null;
  const values = value.split(" ");
  if (new Set(values).size !== values.length) return null;
  const canonical = [...values].sort().join(" ");
  if (
    enableMediaSearch &&
    enableMediaAdd &&
    canonical === localPrivateMediaAddScope
  )
    return localPrivateMediaAddScope;
  if (
    enableMediaSearch &&
    enableSeriesAdd &&
    canonical === localPrivateSeriesAddScope
  )
    return localPrivateSeriesAddScope;
  if (enableSeriesMonitor && canonical === localPrivateSeriesMonitorScope)
    return localPrivateSeriesMonitorScope;
  if (enableSeriesPolicy && canonical === localPrivateSeriesPolicyScope)
    return localPrivateSeriesPolicyScope;
  if (enableSeasonPolicy && canonical === localPrivateSeasonPolicyScope)
    return localPrivateSeasonPolicyScope;
  if (enableReleaseGrab && canonical === localPrivateReleaseGrabScope)
    return localPrivateReleaseGrabScope;
  if (enableMovieMonitor && canonical === localPrivateMovieMonitorScope)
    return localPrivateMovieMonitorScope;
  if (enableMediaSearch && canonical === localPrivateMediaSearchScope)
    return localPrivateMediaSearchScope;
  if (enableSupervision && canonical === localPrivateSupervisionScope)
    return localPrivateSupervisionScope;
  if (!enablePreferences) return null;
  if (enableTargetedSearch && canonical === localPrivateTargetedSearchScope)
    return localPrivateTargetedSearchScope;
  if (canonical === localPrivateCombinedScope) return localPrivateCombinedScope;
  if (enablePreferenceWrite && canonical === localPrivatePreferenceWriteScope)
    return localPrivatePreferenceWriteScope;
  return null;
}
export const localPrivateInteractionPath = "/private-interaction/";
export const localPrivateAuthorizationPath = "/auth";

function loopback(value: string, protocol: "http:" | "https:" = "http:") {
  const url = new URL(value);
  if (
    url.protocol !== protocol ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Expected an exact local OAuth address");
  return url;
}

/** Provider configuration only. No listener, browser login, consent, or
 * authentication is created without a separate verified interaction. */
export function createLocalPrivateOAuthProviderConfig(
  {
    issuer,
    resource,
    clientId,
    redirectUri,
    isKnownAccount,
    invalidResource,
    enablePreferences = false,
    enablePreferenceWrite = false,
    enableTargetedSearch = false,
    enableSupervision = false,
    enableMediaSearch = false,
    enableMediaAdd = false,
    enableSeriesAdd = false,
    enableSeriesMonitor = false,
    enableMovieMonitor = false,
    enableSeriesPolicy = false,
    enableSeasonPolicy = false,
    enableReleaseGrab = false,
  }: {
    issuer: string;
    resource: URL;
    clientId: string;
    redirectUri: string;
    isKnownAccount: (id: string) => Promise<boolean>;
    invalidResource: () => Error;
    enablePreferences?: boolean;
    enablePreferenceWrite?: boolean;
    enableTargetedSearch?: boolean;
    enableSupervision?: boolean;
    enableMediaSearch?: boolean;
    enableMediaAdd?: boolean;
    enableSeriesAdd?: boolean;
    enableSeriesMonitor?: boolean;
    enableMovieMonitor?: boolean;
    enableSeriesPolicy?: boolean;
    enableSeasonPolicy?: boolean;
    enableReleaseGrab?: boolean;
  },
  resourceProtocol: "http:" | "https:" = "http:",
  originMode: "loopback-fixture" | "trusted-https-edge" = "loopback-fixture",
  material?: Awaited<ReturnType<typeof createDurableOAuthFixtureMaterial>>,
) {
  const external = originMode === "trusted-https-edge";
  if (
    material &&
    (!external ||
      material.issuer !== issuer ||
      !/\.(?:test|invalid)$/u.test(new URL(issuer).hostname))
  )
    throw new Error("Durable OAuth state is limited to the explicit fixture");

  let target: URL;
  if (external) {
    const origin = readProductionOrigin(issuer);
    let redirect: URL;
    try {
      redirect = new URL(redirectUri);
    } catch {
      throw new Error("Invalid HTTPS OAuth fixture registration");
    }
    const callbackOrigin = readProductionOrigin(redirect.origin);
    if (
      !origin ||
      resource.href !== new URL("/mcp", origin).href ||
      !callbackOrigin ||
      callbackOrigin.origin === origin.origin ||
      redirect.href !== redirectUri ||
      redirectUri !== redirect.origin + redirect.pathname ||
      redirect.username ||
      redirect.password ||
      redirect.search ||
      redirect.hash ||
      !/^\/[A-Za-z0-9._~/-]+$/u.test(redirect.pathname) ||
      redirect.pathname.includes("//") ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{2,59}$/u.test(clientId) ||
      enablePreferences ||
      enablePreferenceWrite ||
      enableTargetedSearch ||
      enableSupervision ||
      enableMediaSearch ||
      enableMediaAdd ||
      enableSeriesAdd ||
      enableSeriesMonitor ||
      enableMovieMonitor ||
      enableSeriesPolicy ||
      enableSeasonPolicy ||
      enableReleaseGrab
    )
      throw new Error("Invalid HTTPS OAuth fixture registration");
    target = new URL(resource.href);
  } else {
    if (originMode !== "loopback-fixture")
      throw new Error("Invalid OAuth origin mode");
    const issuerUrl = loopback(issuer);
    target = loopback(resource.href, resourceProtocol);
    const redirect = loopback(redirectUri);
    if (
      issuer !== issuerUrl.origin ||
      target.pathname !== "/mcp" ||
      issuerUrl.port === target.port ||
      redirect.port === issuerUrl.port ||
      redirect.port === target.port ||
      redirect.href !== redirectUri ||
      !/^\/[A-Za-z0-9_/-]+$/u.test(redirect.pathname) ||
      [
        localPrivateAuthorizationPath,
        localPrivateInteractionPath.slice(0, -1),
      ].some(
        (path) =>
          redirect.pathname === path ||
          redirect.pathname.startsWith(path + "/"),
      ) ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{2,59}$/u.test(clientId)
    )
      throw new Error("Invalid local OAuth registration");
  }
  const state = material ?? createLocalPrivateOAuthState();
  const keys = material?.keys ?? generateLocalPrivateOAuthKeys();
  const policy = interactionPolicy.base();
  const login = policy.get("login");
  if (!login) throw new Error("Missing local interaction policy");
  // A prior provider browser session is not consent for a new OAuth request.
  login.checks.add(
    new interactionPolicy.Check(
      "local_source_choice",
      "Approve the sources for this request",
      ({ oidc }) =>
        !oidc.result?.login || typeof oidc.result.consent?.grantId !== "string",
    ),
  );
  const configuration = {
    clients: [
      {
        client_id: clientId,
        application_type: external ? "web" : "native",
        grant_types: ["authorization_code"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        redirect_uris: [redirectUri],
      },
    ],
    responseTypes: ["code"],
    pkce: { required: () => true },
    issueRefreshToken: () => false,
    // Access is checked against its exact ArrPilot Web session per grant.
    // The provider cookie may now represent a different, freshly approved grant.
    expiresWithSession: () => false,
    ttl: {
      AccessToken: 90,
      AuthorizationCode: 60,
      Grant: 120,
      Interaction: 120,
      Session: 120,
    },
    ...keys,
    cookies: {
      ...keys.cookies,
      names: {
        session: external
          ? "arrpilot_edge_oauth_session"
          : "arrpilot_local_oauth_session",
        interaction: external
          ? "arrpilot_edge_oauth_interaction"
          : "arrpilot_local_oauth_interaction",
        resume: external
          ? "arrpilot_edge_oauth_resume"
          : "arrpilot_local_oauth_resume",
      },
      long: {
        path: localPrivateAuthorizationPath,
        httpOnly: true,
        sameSite: "lax",
        ...(external ? { secure: true } : {}),
      },
      ...(external
        ? { short: { secure: true, httpOnly: true, sameSite: "lax" } }
        : {}),
    },
    adapter: state.adapter,
    features: {
      devInteractions: { enabled: false },
      resourceIndicators: {
        enabled: true,
        async getResourceServerInfo(_context: unknown, requested: string) {
          if (requested !== target.href) throw invalidResource();
          return {
            scope: [
              localPrivateOAuthScope,
              ...(enableSupervision ? ["supervision:read"] : []),
              ...(enableMediaSearch ? ["media:search"] : []),
              ...(enableMediaSearch && enableMediaAdd ? ["media:add"] : []),
              ...(enableMediaSearch && enableSeriesAdd ? ["series:add"] : []),
              ...(enableSeriesMonitor ? ["series:monitor"] : []),
              ...(enableSeriesPolicy ? ["series:policy"] : []),
              ...(enableSeasonPolicy ? ["season:policy"] : []),
              ...(enableMovieMonitor ? ["movie:monitor"] : []),
              ...(enableReleaseGrab ? ["release:grab"] : []),
              ...(enablePreferences ? [localPrivatePreferencesScope] : []),
              ...(enablePreferences && enablePreferenceWrite
                ? ["preferences:write"]
                : []),
              ...(enablePreferences && enableTargetedSearch
                ? ["releases:search", "downloads:write"]
                : []),
            ].join(" "),
            audience: target.href,
            accessTokenFormat: "opaque",
            accessTokenTTL: 90,
          };
        },
      },
    },
    interactions: {
      policy,
      url(_context: unknown, interaction: { uid: string }) {
        return localPrivateInteractionPath + interaction.uid;
      },
    },
    async loadExistingGrant({
      oidc,
    }: {
      oidc: {
        result?: { consent?: { grantId?: string } };
        provider: { Grant: { find: (id: string) => Promise<unknown> } };
      };
    }) {
      // Only a freshly resolved interaction may load a grant.
      const id = oidc.result?.consent?.grantId;
      return id ? oidc.provider.Grant.find(id) : undefined;
    },
    async findAccount(_context: unknown, id: string) {
      return (await isKnownAccount(id))
        ? { accountId: id, claims: async () => ({ sub: id }) }
        : undefined;
    },
  };
  return { configuration, close: state.close };
}

type AccessToken = Readonly<{
  isValid: boolean;
  clientId: string;
  accountId: string;
  aud: string;
  exp: number;
  scope: string;
  grantId: string;
}>;

/** Always asks the authority and live consent, never trusts the token alone. */
export function createLocalPrivateOAuthTokenReader({
  resource,
  clientId,
  findToken,
  readConsent,
  now = Date.now,
  enablePreferences = false,
  enablePreferenceWrite = false,
  enableTargetedSearch = false,
  enableSupervision = false,
  enableMediaSearch = false,
  enableMediaAdd = false,
  enableSeriesAdd = false,
  enableSeriesMonitor = false,
  enableMovieMonitor = false,
  enableSeriesPolicy = false,
  enableSeasonPolicy = false,
  enableReleaseGrab = false,
}: {
  resource: URL;
  clientId: string;
  findToken: (token: string) => Promise<AccessToken | undefined>;
  readConsent: (id: string) => Promise<{
    id: string;
    accountId: string;
    clientId: string;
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
  } | null>;
  now?: () => number;
  enablePreferences?: boolean;
  enablePreferenceWrite?: boolean;
  enableTargetedSearch?: boolean;
  enableSupervision?: boolean;
  enableMediaSearch?: boolean;
  enableMediaAdd?: boolean;
  enableSeriesAdd?: boolean;
  enableSeriesMonitor?: boolean;
  enableMovieMonitor?: boolean;
  enableSeriesPolicy?: boolean;
  enableSeasonPolicy?: boolean;
  enableReleaseGrab?: boolean;
}) {
  const audience = resource.href;
  return async (token: string): Promise<AuthInfo | null> => {
    try {
      if (!/^[A-Za-z0-9_-]{16,256}$/u.test(token)) return null;
      const record = await findToken(token);
      const scope = parsePrivateOAuthScope(
        record?.scope,
        enablePreferences,
        enablePreferenceWrite,
        enableTargetedSearch,
        enableSupervision,
        enableMediaSearch,
        enableMediaAdd,
        enableSeriesAdd,
        enableSeriesMonitor,
        enableMovieMonitor,
        enableSeriesPolicy,
        enableSeasonPolicy,
        enableReleaseGrab,
      );
      if (
        !record?.isValid ||
        record.clientId !== clientId ||
        record.aud !== audience ||
        scope === null ||
        !Number.isSafeInteger(record.exp) ||
        !record.accountId ||
        !record.grantId
      )
        return null;
      const consent = await readConsent(record.grantId);
      const time = now();
      if (
        consent?.id !== record.grantId ||
        consent.accountId !== record.accountId ||
        consent.clientId !== record.clientId ||
        (consent.preferencesRead === true) !==
          (scope !== localPrivateOAuthScope &&
            scope !== localPrivateSupervisionScope &&
            scope !== localPrivateMediaSearchScope &&
            scope !== localPrivateMediaAddScope &&
            scope !== localPrivateSeriesAddScope &&
            scope !== localPrivateSeriesMonitorScope &&
            scope !== localPrivateSeriesPolicyScope &&
            scope !== localPrivateSeasonPolicyScope &&
            scope !== localPrivateMovieMonitorScope &&
            scope !== localPrivateReleaseGrabScope) ||
        (consent.preferencesWrite === true) !==
          (scope === localPrivatePreferenceWriteScope) ||
        (consent.targetedSearch === true) !==
          (scope === localPrivateTargetedSearchScope) ||
        (consent.supervisionRead === true) !==
          (scope === localPrivateSupervisionScope) ||
        (consent.mediaSearch === true) !==
          (scope === localPrivateMediaSearchScope ||
            scope === localPrivateMediaAddScope ||
            scope === localPrivateSeriesAddScope) ||
        (consent.mediaAdd === true) !== (scope === localPrivateMediaAddScope) ||
        (consent.seriesAdd === true) !==
          (scope === localPrivateSeriesAddScope) ||
        (consent.seriesMonitor === true) !==
          (scope === localPrivateSeriesMonitorScope) ||
        (consent.seriesPolicy === true) !==
          (scope === localPrivateSeriesPolicyScope) ||
        (consent.seasonPolicy === true) !==
          (scope === localPrivateSeasonPolicyScope) ||
        (consent.movieMonitor === true) !==
          (scope === localPrivateMovieMonitorScope) ||
        (consent.releaseGrab === true) !==
          (scope === localPrivateReleaseGrabScope) ||
        !Number.isSafeInteger(time) ||
        record.exp <= Math.floor(time / 1000)
      )
        return null;
      return {
        token,
        clientId,
        resource: new URL(audience),
        expiresAt: record.exp,
        scopes: scope.split(" "),
        extra: { accountId: record.accountId, consentId: record.grantId },
      };
    } catch {
      return null;
    }
  };
}
