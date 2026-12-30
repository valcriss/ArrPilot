import type { createFixtureClientMetadataReader } from "./durable-oauth-fixture-client-metadata.js";
import {
  fixtureRegistrationClientLifetime,
  isFixtureRegistrationClientId,
  type createDurableOAuthFixtureRegistrationPolicy,
} from "./durable-oauth-fixture-registration.js";
import { readProductionOrigin } from "../network/production-origin.js";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { errors, interactionPolicy } from "oidc-provider";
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
export type RefreshFixturePolicy = Readonly<{
  readConsent: (
    id: string,
    clientId?: string,
  ) => Promise<Readonly<{
    id: string;
    accountId: string;
    clientId: string;
    sources: readonly string[];
  }> | null>;
  revokeConsent: (
    accountId: string,
    id: string,
    clientId?: string,
  ) => boolean | Promise<boolean>;
}>;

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
  refreshFixture?: RefreshFixturePolicy,
  registrationFixture?: ReturnType<
    typeof createDurableOAuthFixtureRegistrationPolicy
  >,
  metadataFixture?: ReturnType<typeof createFixtureClientMetadataReader>,
) {
  const external = originMode === "trusted-https-edge";
  if (
    metadataFixture &&
    (!registrationFixture || metadataFixture.callback !== redirectUri)
  )
    throw new Error(
      "Client metadata requires the explicit dynamic registration fixture",
    );
  if (
    registrationFixture &&
    (!refreshFixture ||
      !material ||
      registrationFixture.callback !== redirectUri ||
      isFixtureRegistrationClientId(clientId))
  )
    throw new Error(
      "Dynamic registration requires the explicit refresh fixture",
    );
  if (refreshFixture && (!external || !material))
    throw new Error(
      "Refresh rotation is limited to the explicit durable fixture",
    );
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
  async function admitsClient(value: unknown): Promise<boolean> {
    if (value === clientId) return true;
    if (metadataFixture && value === metadataFixture.document) {
      try {
        await metadataFixture.fetchDocument(value, { method: "GET" });
        return true;
      } catch {
        return false;
      }
    }
    if (
      !registrationFixture ||
      !material ||
      !isFixtureRegistrationClientId(value)
    )
      return false;
    try {
      return registrationFixture.acceptsStored(
        value,
        await material.adapter("Client").find(value),
      );
    } catch {
      return false;
    }
  }
  type SourceToken = Readonly<{
    kind?: unknown;
    grantId?: unknown;
    accountId?: unknown;
    clientId?: unknown;
    consumed?: unknown;
  }>;
  async function liveRefreshConsent(source: unknown, account?: string) {
    if (!refreshFixture || !source || typeof source !== "object") return false;
    const token = source as SourceToken;
    if (
      (token.kind !== "AuthorizationCode" && token.kind !== "RefreshToken") ||
      typeof token.grantId !== "string" ||
      typeof token.accountId !== "string" ||
      typeof token.clientId !== "string" ||
      !(await admitsClient(token.clientId)) ||
      (account !== undefined && token.accountId !== account)
    )
      return false;
    try {
      const current = await refreshFixture.readConsent(
        token.grantId,
        token.clientId,
      );
      return (
        current?.id === token.grantId &&
        current.accountId === token.accountId &&
        current.clientId === token.clientId &&
        current.sources.length > 0
      );
    } catch {
      return false;
    }
  }
  const state = material ?? createLocalPrivateOAuthState();
  const credentialConflict = (error: unknown) =>
    error instanceof Error &&
    (error as Error & { code?: string }).code ===
      "ARRPILOT_OAUTH_GRANT_UNAVAILABLE";
  const adapter = (model: string) => {
    const underlying = state.adapter(model);
    if (!refreshFixture || !material) return underlying;
    const durable = material.adapter(model);
    // A racing refresh can fail on the second consume or on a late token
    // save. Only definitive grant conflicts become invalid_grant; storage
    // errors must not masquerade as an ordinary OAuth denial.
    return {
      ...durable,
      async upsert(id: string, payload: Record<string, unknown>, ttl: number) {
        try {
          if (model === "Client" && registrationFixture) {
            if (!registrationFixture.acceptsStored(id, payload))
              throw new errors.InvalidClientMetadata("Invalid client metadata");
            await durable.upsert(
              id,
              payload,
              fixtureRegistrationClientLifetime,
              true,
            );
          } else await durable.upsert(id, payload, ttl);
        } catch (error) {
          if (!credentialConflict(error)) throw error;
          throw new errors.InvalidGrant("Credential no longer valid");
        }
      },
      async consume(id: string) {
        const previous =
          model === "RefreshToken" ? await durable.find(id) : undefined;
        try {
          await durable.consume(id);
        } catch (error) {
          if (!credentialConflict(error)) throw error;
          // The database committed the fence before rejecting a replay.
          // Revoke the corresponding consent (if still present) as well.
          if (
            previous?.kind === "RefreshToken" &&
            typeof previous.grantId === "string" &&
            typeof previous.accountId === "string" &&
            typeof previous.clientId === "string" &&
            (await admitsClient(previous.clientId))
          )
            await refreshFixture.revokeConsent(
              previous.accountId,
              previous.grantId,
              previous.clientId,
            );
          throw new errors.InvalidGrant("Credential no longer valid");
        }
      },
    };
  };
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
        grant_types: refreshFixture
          ? ["authorization_code", "refresh_token"]
          : ["authorization_code"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        redirect_uris: [redirectUri],
      },
    ],
    responseTypes: ["code"],
    pkce: { required: () => true },
    issueRefreshToken: refreshFixture
      ? async (_context?: unknown, _client?: unknown, source?: unknown) =>
          liveRefreshConsent(source)
      : () => false,
    ...(refreshFixture
      ? {
          rotateRefreshToken: true,
          async revokeGrantPolicy(context: unknown) {
            const source = (
              context as {
                oidc?: { entities?: { RefreshToken?: SourceToken } };
              }
            )?.oidc?.entities?.RefreshToken;
            if (
              source?.consumed !== undefined &&
              source?.kind === "RefreshToken" &&
              typeof source.grantId === "string" &&
              typeof source.accountId === "string" &&
              typeof source.clientId === "string" &&
              (await admitsClient(source.clientId))
            ) {
              await material!.revokeRefreshFamily(source.grantId);
              await refreshFixture.revokeConsent(
                source.accountId,
                source.grantId,
                source.clientId,
              );
            }
            return true;
          },
        }
      : {}),
    // Access is checked against its exact ArrPilot Web session per grant.
    // The provider cookie may now represent a different, freshly approved grant.
    expiresWithSession: () => false,
    ttl: {
      AccessToken: 90,
      AuthorizationCode: 60,
      Grant: refreshFixture ? 300 : 120,
      ...(refreshFixture ? { RefreshToken: 120 } : {}),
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
    adapter,
    ...(metadataFixture ? { fetch: metadataFixture.fetchDocument } : {}),
    features: {
      devInteractions: { enabled: false },
      ...(metadataFixture
        ? {
            clientIdMetadataDocument: {
              enabled: true,
              ack: "draft-03",
              cacheDuration: { min: 30, max: 30 },
              async allowFetch(_context: unknown, document: unknown) {
                return document === metadataFixture.document;
              },
              async allowClient(_context: unknown, client: unknown) {
                const value = client as {
                  clientId?: unknown;
                  redirectUris?: unknown;
                  grantTypes?: unknown;
                  responseTypes?: unknown;
                  clientAuthMethod?: unknown;
                };
                return (
                  value?.clientId === metadataFixture.document &&
                  Array.isArray(value.redirectUris) &&
                  value.redirectUris.length === 1 &&
                  value.redirectUris[0] === redirectUri &&
                  Array.isArray(value.grantTypes) &&
                  value.grantTypes.length === 2 &&
                  value.grantTypes.includes("authorization_code") &&
                  value.grantTypes.includes("refresh_token") &&
                  Array.isArray(value.responseTypes) &&
                  value.responseTypes.length === 1 &&
                  value.responseTypes[0] === "code" &&
                  value.clientAuthMethod === "none"
                );
              },
            },
          }
        : {}),
      ...(registrationFixture
        ? {
            registration: {
              enabled: true,
              issueRegistrationAccessToken: false,
              idFactory(context: unknown) {
                const body = (context as { oidc?: { body?: unknown } })?.oidc
                  ?.body;
                if (!registrationFixture.accepts(body))
                  throw new errors.InvalidClientMetadata(
                    "Invalid client metadata",
                  );
                return registrationFixture.createId();
              },
            },
            registrationManagement: { enabled: false },
          }
        : {}),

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
    async findAccount(_context: unknown, id: string, source?: unknown) {
      if (
        refreshFixture &&
        source !== undefined &&
        !(await liveRefreshConsent(source, id))
      )
        return undefined;
      return (await isKnownAccount(id))
        ? { accountId: id, claims: async () => ({ sub: id }) }
        : undefined;
    },
  };
  return { configuration, close: state.close, admitsClient };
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
  admitsClient,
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
  clientId?: string;
  findToken: (token: string) => Promise<AccessToken | undefined>;
  admitsClient?: (clientId: string) => Promise<boolean>;
  readConsent: (
    id: string,
    clientId?: string,
  ) => Promise<{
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
        (record.clientId !== clientId &&
          (!admitsClient || !(await admitsClient(record.clientId)))) ||
        record.aud !== audience ||
        scope === null ||
        !Number.isSafeInteger(record.exp) ||
        !record.accountId ||
        !record.grantId
      )
        return null;
      const consent = await readConsent(record.grantId, record.clientId);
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
        clientId: record.clientId,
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
