import { productionOAuthGrantScopeSubset } from "@arrpilot/security";
import {
  parseAdmittedProductionScopes,
  productionAdmittedScopes,
} from "./production-oauth-read-scope-policy.js";
import { errors, interactionPolicy } from "oidc-provider";
import type { ProductionOAuthReadGrantStore } from "@arrpilot/database";
import type { createProductionOAuthMaterial } from "../infrastructure/production-oauth-material.js";
import { readProductionOrigin } from "../network/production-origin.js";
import { createProductionClientMetadataReader } from "../network/production-client-metadata-transport.js";
import {
  chatgptMetadataDocument,
  chatgptRedirect,
  claudeManualRedirect,
} from "./production-oauth-client-policy.js";
import {
  createProductionOAuthRegistrationPolicy,
  isProductionRegistrationClientId,
  productionRegistrationLifetimeSeconds,
} from "./production-oauth-registration-policy.js";
import {
  localPrivateAuthorizationPath,
  localPrivateInteractionPath,
  localPrivateOAuthScope,
} from "./local-private-oauth-provider.js";
const accessLifetime = 15 * 60;
const refreshLifetime = 90 * 86400;
const unavailable = () => new errors.InvalidGrant("Credential no longer valid");
type Material = Awaited<ReturnType<typeof createProductionOAuthMaterial>>;
type Meta = ReturnType<typeof createProductionClientMetadataReader>;
type Consent = Pick<
  ProductionOAuthReadGrantStore,
  "read" | "revokeGrant" | "revokeReplay" | "renewVerifiedRefresh"
>;
type Credential = Readonly<{
  kind?: unknown;
  grantId?: unknown;
  accountId?: unknown;
  clientId?: unknown;
  consumed?: unknown;
  rotations?: unknown;
  gty?: unknown;
  scope?: unknown;
}>;
const conflict = (error: unknown) =>
  error instanceof Error &&
  (error as Error & { code?: string }).code ===
    "ARRPILOT_OAUTH_GRANT_UNAVAILABLE";

/** Production-specific library-read provider. No fixture material, synthetic
 * principal, arbitrary callback or unverified remote credential authority.
 * Runtime must supply exact verified account and grant capabilities, trusted
 * edge admission, browser consent and replay notification separately. */
export function createProductionOAuthProviderConfig({
  issuer,
  material,
  grants,
  isKnownAccount,
  metadata = createProductionClientMetadataReader(),
  manualClient,
  enablePreferenceWrite = false,
  enableMonitoringWrite = false,
  enableAdditionWrite = false,
  enableTargetedSearchWrite = false,
  enableReleaseGrabWrite = false,
  enableMonitoringBulk = false,
  enableAdditionBulk = false,
  enablePolicyWrite = false,
  enableModeWrite = false,
  enableTargetedSearchBulk = false,
  enableReleaseGrabBulk = false,
  enableGlobalSupervision = false,
  enableMcpStatistics = false,
  enableGoalWrite = false,
  enableUpgradeDraft = false,
  now = Date.now,
}: Readonly<{
  issuer: string;
  material: Material;
  grants: Consent;
  isKnownAccount: (id: string) => Promise<boolean>;
  metadata?: Meta;
  manualClient?: Readonly<{ id: string; redirectUri: string }>;
  enablePreferenceWrite?: boolean;
  enableMonitoringWrite?: boolean;
  enableAdditionWrite?: boolean;
  enableTargetedSearchWrite?: boolean;
  enableReleaseGrabWrite?: boolean;
  enableMonitoringBulk?: boolean;
  enableAdditionBulk?: boolean;
  enablePolicyWrite?: boolean;
  enableModeWrite?: boolean;
  enableTargetedSearchBulk?: boolean;
  enableReleaseGrabBulk?: boolean;
  enableGlobalSupervision?: boolean;
  enableMcpStatistics?: boolean;
  enableGoalWrite?: boolean;
  enableUpgradeDraft?: boolean;
  now?: () => number;
}>) {
  const origin = readProductionOrigin(issuer);
  if (
    !origin ||
    /\.(?:test|invalid)$/u.test(origin.hostname) ||
    material.issuer !== issuer ||
    (manualClient &&
      (!/^arrpilot-manual-[A-Za-z0-9_-]{8,96}$/u.test(manualClient.id) ||
        ![chatgptRedirect, claudeManualRedirect].includes(
          manualClient.redirectUri,
        )))
  )
    throw new Error("Production OAuth configuration blocked");
  const resource = new URL("/mcp", origin);
  const registration = createProductionOAuthRegistrationPolicy(
    now,
    enablePreferenceWrite,
    enableMonitoringWrite,
    enableAdditionWrite,
    enableTargetedSearchWrite,
    enableReleaseGrabWrite,
    enableMonitoringBulk,
    enableAdditionBulk,
    enablePolicyWrite,
    enableModeWrite,
    enableTargetedSearchBulk,
    enableReleaseGrabBulk,
    enableGlobalSupervision,
    enableMcpStatistics,
    enableGoalWrite,
    enableUpgradeDraft,
  );
  async function callbackFor(value: unknown): Promise<string | null> {
    if (manualClient && value === manualClient.id)
      return manualClient.redirectUri;
    if (value === chatgptMetadataDocument) {
      try {
        await metadata.fetch(value, { method: "GET" });
        return chatgptRedirect;
      } catch {
        return null;
      }
    }
    if (!isProductionRegistrationClientId(value)) return null;
    try {
      const saved = await material.adapter("Client").find(value);
      if (!registration.acceptsStored(value, saved)) return null;
      return (saved!.redirect_uris as string[])[0]!;
    } catch {
      return null;
    }
  }
  async function admitsClient(value: unknown) {
    return (await callbackFor(value)) !== null;
  }
  async function live(source: unknown, actor?: string) {
    if (!source || typeof source !== "object") return false;
    const value = source as Credential;
    if (
      (value.kind !== "AuthorizationCode" &&
        value.kind !== "RefreshToken" &&
        value.kind !== "AccessToken") ||
      typeof value.grantId !== "string" ||
      typeof value.accountId !== "string" ||
      typeof value.clientId !== "string" ||
      (actor !== undefined && actor !== value.accountId) ||
      !(await admitsClient(value.clientId))
    )
      return false;
    try {
      const consent = await grants.read(value.clientId, value.grantId);
      return (
        consent?.accountId === value.accountId &&
        consent.clientId === value.clientId &&
        consent.scope === localPrivateOAuthScope &&
        consent.sources.length > 0 &&
        parseAdmittedProductionScopes(
          value.scope ?? localPrivateOAuthScope,
          enablePreferenceWrite,
          enableMonitoringWrite,
          enableAdditionWrite,
          enableTargetedSearchWrite,
          enableReleaseGrabWrite,
          enableMonitoringBulk,
          enableAdditionBulk,
          enablePolicyWrite,
          enableModeWrite,
          enableTargetedSearchBulk,
          enableReleaseGrabBulk,
          enableGlobalSupervision,
          enableMcpStatistics,
          enableGoalWrite,
          enableUpgradeDraft,
        ) !== null &&
        productionOAuthGrantScopeSubset(
          value.scope ?? localPrivateOAuthScope,
          [consent.scope, ...(consent.additionalScopes ?? [])].join(" "),
          enablePreferenceWrite,
          enableMonitoringWrite,
          enableAdditionWrite,
          enableTargetedSearchWrite,
          enableReleaseGrabWrite,
          enableMonitoringBulk,
          enableAdditionBulk,
          enablePolicyWrite,
          enableModeWrite,
          enableTargetedSearchBulk,
          enableReleaseGrabBulk,
          enableGlobalSupervision,
          enableMcpStatistics,
          enableGoalWrite,
          enableUpgradeDraft,
        ) &&
        (await isKnownAccount(value.accountId))
      );
    } catch {
      return false;
    }
  }
  async function revoke(source: Credential, replay: boolean) {
    if (
      typeof source.grantId !== "string" ||
      typeof source.accountId !== "string" ||
      typeof source.clientId !== "string"
    )
      return;
    await material.revokeRefreshFamily(source.grantId);
    if (replay)
      await grants.revokeReplay(
        source.clientId,
        source.grantId,
        source.accountId,
      );
    else
      await grants.revokeGrant(
        source.clientId,
        source.grantId,
        source.accountId,
      );
  }
  function adapter(model: string) {
    const durable = material.adapter(model);
    return {
      ...durable,
      async upsert(id: string, payload: Record<string, unknown>, ttl: number) {
        const source = payload as Credential;
        try {
          if (model === "Client") {
            if (!registration.acceptsStored(id, payload))
              throw new errors.InvalidClientMetadata("Invalid client metadata");
            await durable.upsert(
              id,
              payload,
              productionRegistrationLifetimeSeconds,
              true,
            );
            return;
          }
          if (
            ["AuthorizationCode", "RefreshToken", "AccessToken"].includes(
              model,
            ) &&
            !(await live(source))
          )
            throw unavailable();
          await durable.upsert(id, payload, ttl);
          if (
            model === "RefreshToken" &&
            source.kind === "RefreshToken" &&
            typeof source.rotations === "number" &&
            source.rotations > 0
          ) {
            if (
              typeof source.grantId !== "string" ||
              typeof source.accountId !== "string" ||
              typeof source.clientId !== "string" ||
              !Number.isSafeInteger(source.rotations) ||
              typeof source.gty !== "string" ||
              !source.gty.split(" ").includes("refresh_token")
            )
              throw unavailable();
            try {
              const grantAdapter = material.adapter("Grant"),
                grant = await grantAdapter.find(source.grantId);
              if (
                !grant ||
                grant.accountId !== source.accountId ||
                grant.clientId !== source.clientId ||
                !(await grants.renewVerifiedRefresh(
                  source.clientId,
                  source.grantId,
                  source.accountId,
                ))
              )
                throw unavailable();
              await grantAdapter.upsert(
                source.grantId,
                { ...grant, exp: Math.floor(now() / 1000) + refreshLifetime },
                refreshLifetime,
              );
              if (
                isProductionRegistrationClientId(source.clientId) &&
                !(await material.renewRegistration(source.clientId))
              )
                throw unavailable();
            } catch (error) {
              await revoke(source, false);
              throw error;
            }
          }
        } catch (error) {
          if (conflict(error)) throw unavailable();
          throw error;
        }
      },
      async consume(id: string) {
        const previous =
          model === "RefreshToken" ? await durable.find(id) : undefined;
        try {
          await durable.consume(id);
        } catch (error) {
          if (!conflict(error)) throw error;
          if (previous?.kind === "RefreshToken") await revoke(previous, true);
          throw unavailable();
        }
      },
    };
  }
  const policy = interactionPolicy.base(),
    login = policy.get("login");
  if (!login)
    throw new Error("Production OAuth interaction policy unavailable");
  login.checks.add(
    new interactionPolicy.Check(
      "arrpilot_source_choice",
      "Approve exact sources for this request",
      ({ oidc }) =>
        !oidc.result?.login || typeof oidc.result.consent?.grantId !== "string",
    ),
  );
  const configuration = {
    clients: manualClient
      ? [
          {
            client_id: manualClient.id,
            application_type: "web",
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            token_endpoint_auth_method: "none",
            redirect_uris: [manualClient.redirectUri],
          },
        ]
      : [],
    responseTypes: ["code"],
    scopes: [
      ...productionAdmittedScopes(
        enablePreferenceWrite,
        enableMonitoringWrite,
        enableAdditionWrite,
        enableTargetedSearchWrite,
        enableReleaseGrabWrite,
        enableMonitoringBulk,
        enableAdditionBulk,
        enablePolicyWrite,
        enableModeWrite,
        enableTargetedSearchBulk,
        enableReleaseGrabBulk,
        enableGlobalSupervision,
        enableMcpStatistics,
        enableGoalWrite,
        enableUpgradeDraft,
      ),
    ],
    pkce: { required: () => true },
    issueRefreshToken: async (
      _context?: unknown,
      _client?: unknown,
      source?: unknown,
    ) => live(source),
    rotateRefreshToken: true,
    async revokeGrantPolicy(context: unknown) {
      const source = (
        context as { oidc?: { entities?: { RefreshToken?: Credential } } }
      )?.oidc?.entities?.RefreshToken;
      if (source?.consumed !== undefined && source.kind === "RefreshToken")
        await revoke(source, true);
      return true;
    },
    expiresWithSession: () => false,
    ttl: {
      AccessToken: accessLifetime,
      AuthorizationCode: 60,
      Grant: refreshLifetime,
      RefreshToken: refreshLifetime,
      Interaction: 120,
      Session: 120,
    },
    ...material.keys,
    cookies: {
      ...material.keys.cookies,
      names: {
        session: "arrpilot_production_oauth_session",
        interaction: "arrpilot_production_oauth_interaction",
        resume: "arrpilot_production_oauth_resume",
      },
      long: {
        path: localPrivateAuthorizationPath,
        httpOnly: true,
        sameSite: "lax",
        secure: true,
      },
      short: { secure: true, httpOnly: true, sameSite: "lax" },
    },
    adapter,
    fetch: metadata.fetch,
    features: {
      devInteractions: { enabled: false },
      registration: {
        enabled: true,
        issueRegistrationAccessToken: false,
        idFactory(context: unknown) {
          const body = (context as { oidc?: { body?: unknown } })?.oidc?.body;
          if (!registration.accepts(body))
            throw new errors.InvalidClientMetadata("Invalid client metadata");
          return registration.createId();
        },
      },
      registrationManagement: { enabled: false },
      clientIdMetadataDocument: {
        enabled: true,
        ack: "draft-03",
        cacheDuration: { min: 30, max: 30 },
        async allowFetch(_context: unknown, document: unknown) {
          return document === chatgptMetadataDocument;
        },
        async allowClient(_context: unknown, client: unknown) {
          const c = client as {
            clientId?: unknown;
            redirectUris?: unknown;
            grantTypes?: unknown;
            responseTypes?: unknown;
            clientAuthMethod?: unknown;
          };
          return (
            c?.clientId === chatgptMetadataDocument &&
            Array.isArray(c.redirectUris) &&
            c.redirectUris.length === 1 &&
            c.redirectUris[0] === chatgptRedirect &&
            Array.isArray(c.grantTypes) &&
            c.grantTypes.length === 2 &&
            c.grantTypes.includes("authorization_code") &&
            c.grantTypes.includes("refresh_token") &&
            Array.isArray(c.responseTypes) &&
            c.responseTypes.length === 1 &&
            c.responseTypes[0] === "code" &&
            c.clientAuthMethod === "none"
          );
        },
      },
      resourceIndicators: {
        enabled: true,
        async getResourceServerInfo(_context: unknown, requested: string) {
          if (requested !== resource.href)
            throw new errors.InvalidTarget("Unknown resource");
          return {
            scope: productionAdmittedScopes(
              enablePreferenceWrite,
              enableMonitoringWrite,
              enableAdditionWrite,
              enableTargetedSearchWrite,
              enableReleaseGrabWrite,
              enableMonitoringBulk,
              enableAdditionBulk,
              enablePolicyWrite,
              enableModeWrite,
              enableTargetedSearchBulk,
              enableReleaseGrabBulk,
              enableGlobalSupervision,
              enableMcpStatistics,
              enableGoalWrite,
              enableUpgradeDraft,
            ).join(" "),
            audience: resource.href,
            accessTokenFormat: "opaque",
            accessTokenTTL: accessLifetime,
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
      const id = oidc.result?.consent?.grantId;
      return id ? oidc.provider.Grant.find(id) : undefined;
    },
    async findAccount(_context: unknown, id: string, source?: unknown) {
      if (source !== undefined && !(await live(source, id))) return undefined;
      return (await isKnownAccount(id))
        ? { accountId: id, claims: async () => ({ sub: id }) }
        : undefined;
    },
  };
  return Object.freeze({
    configuration,
    resource,
    admitsClient,
    callbackFor,
    reserveRegistrationAttempt: registration.reserveAttempt,
    close: material.close,
  });
}
