import {
  createActiveMovieMonitoringBatch,
  type MovieMonitoringBatchAccess,
} from "./active-movie-monitoring-batch.js";
import {
  createActiveEpisodeMonitoringBatch,
  type EpisodeMonitoringBatchAccess,
} from "./active-episode-monitoring-batch.js";
import {
  createActiveMovieAdditionBatch,
  type MovieAdditionBatchAccess,
} from "./active-movie-addition-batch.js";
import {
  createActiveSeriesAdditionBatch,
  type SeriesAdditionBatchAccess,
} from "./active-series-addition-batch.js";
import {
  productionGroupInput,
  productionGroupScopes,
  type ProductionGroupOperation,
  type ProductionGroupAction,
} from "./production-native-group-contract.js";
import type { NativeGroupChildBinding } from "@arrpilot/database";
import { createProductionTargetedBatchService } from "./production-targeted-batch-service.js";
import {
  productionTargetedBatchInput,
  productionTargetedBatchScopes,
} from "./production-targeted-batch-contract.js";
import { targetedBatchChildId } from "./active-arr-targeted-batch-execution.js";
import {
  productionNativeTargetedBatchStamp,
  type NativeTargetedBatchContext,
} from "@arrpilot/database";
import type { ProductionTargetedBatch } from "../http/production-targeted-batch-tools.js";
import { createProductionReleaseGroupService } from "./production-release-group-service.js";
import {
  productionReleaseGroupInput,
  productionReleaseGroupScopes,
  releaseGroupReceiptInput,
} from "./production-release-group-contract.js";
import {
  productionNativeReleaseGroupStamp,
  type NativeReleaseGroupContext,
} from "@arrpilot/database";
import type { ProductionReleaseGroup } from "../http/production-release-group-tools.js";
import { createProductionNativeCommandService } from "./production-native-command-service.js";
import {
  productionCommandScopes,
  productionCommandInput,
  productionCommandMutates,
} from "./production-native-command-contract.js";
import {
  productionNativeCommandStamp,
  type NativeCommandOperation,
  type NativePolicyOperation,
} from "@arrpilot/database";
import type { ProductionNativeCommands } from "../http/production-native-command-tools.js";
import { createActiveMovieAdditionExecution } from "./active-movie-addition-execution.js";
import { createActiveSeriesAdditionExecution } from "./active-series-addition-execution.js";
import {
  productionAdditionInput,
  productionAdditionMutates,
  productionAdditionScopes,
} from "./production-native-addition-contract.js";
import type { ProductionNativeAddition } from "../http/production-native-addition-tools.js";
import {
  productionNativeAdditionStamp,
  type NativeAdditionOperation,
} from "@arrpilot/database";
import type { ProductionNativeAdditionCapability } from "./native-addition-credential.js";
import { createProductionEpisodeModeService } from "./production-episode-mode-service.js";
import {
  productionEpisodeModeInput,
  productionEpisodeModeScopes,
} from "./production-episode-mode-contract.js";
import { sonarrModeChildId } from "./sonarr-episode-mode-execution.js";
import {
  productionNativeEpisodeModeStamp,
  type NativeEpisodeModeContext,
} from "@arrpilot/database";
import type { ProductionEpisodeMode } from "../http/production-episode-mode-tools.js";
import { createActiveSeriesMonitoringPolicyExecution } from "./active-series-monitoring-policy-execution.js";
import { createActiveSeasonMonitoringPolicyExecution } from "./active-season-monitoring-policy-execution.js";
import {
  productionPolicyInput,
  productionPolicyMutates,
  productionPolicyScopes,
  type ProductionPolicyAction,
} from "./production-native-policy-contract.js";
import type { ProductionNativePolicy } from "../http/production-native-policy-tools.js";
import { productionNativePolicyStamp } from "@arrpilot/database";
import type { ProductionNativePolicyCapability } from "./native-policy-credential.js";
import { createActiveMovieMonitoringExecution } from "./active-movie-monitoring-execution.js";
import { createActiveEpisodeMonitoringExecution } from "./active-episode-monitoring-execution.js";
import {
  productionMonitoringInput,
  productionMonitoringMutates,
  productionMonitoringScopes,
  type ProductionMonitoringAction,
} from "./production-native-monitoring-contract.js";
import type { ProductionNativeMonitoring } from "../http/production-native-monitoring-tools.js";
import { productionNativeMonitoringStamp } from "@arrpilot/database";
import type { ProductionNativeMonitoringCapability } from "./native-monitoring-credential.js";
import {
  createPrivatePersonalMediaPreference,
  productionPersonalMediaPreferenceWriteInput,
} from "./private-personal-media-preference.js";
import type { CustomSourceReadAuthorization } from "@arrpilot/database";
import {
  customMcpReadFromFreshToken,
  customMcpReadFromGrant,
  customMcpReadFromBoundAuth,
} from "./custom-mcp-role-proof.js";
import { customWebRoleAllows } from "./custom-web-action-policy.js";
import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  readWebSessionDigest,
  parseProductionOAuthGlobalSupervisionScopes,
  parseProductionOAuthMcpStatisticsScopes,
} from "@arrpilot/security";
import {
  createPrivateLibraryQualityGoals,
  qualityGoalCreateInput,
  qualityGoalRefreshInput,
  qualityGoalManageInput,
  qualityGoalCreatedOutput,
  qualityGoalVisibleOutput,
  qualityGoalManagedOutput,
  qualityGoalListedOutput,
  qualityGoalListInput,
  qualityGoalReadInput,
  qualityGoalView,
} from "./private-library-quality-goals.js";
import { createPrivateArrDraftInspection } from "./private-arr-draft-inspection.js";
import {
  createProductionQualityUpgradeDraftReview,
  productionUpgradeDraftPrepareInput,
  productionUpgradeDraftSaveInput,
  productionUpgradeDraftListInput,
  productionUpgradeDraftReadInput,
} from "./production-quality-upgrade-draft.js";
import type { createPrivateSystemHealth } from "./private-system-health.js";
import {
  createBoundedProductionMcpRecorder,
  createProductionMcpIdentityProjection,
} from "./production-mcp-telemetry.js";
import {
  privateMcpStatisticsInput,
  privateMcpStatisticsOutput,
  matchesMcpStatistics,
} from "./private-mcp-statistics.js";
import { z } from "zod";
import { readBoundedLocalJson } from "../http/local-bootstrap-json.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { acquireStartupDatabase } from "@arrpilot/database";
import {
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
} from "@modelcontextprotocol/server";
import { Provider } from "oidc-provider";
import type { admitProductionInstallation } from "../cli/production-installation-preflight.js";
import type { readPrivateArrApprovalFile } from "../infrastructure/private-arr-approval-file.js";
import { createProductionOAuthMaterial } from "../infrastructure/production-oauth-material.js";
import { createProductionOAuthInteraction } from "../http/production-oauth-interaction.js";
import { createTrustedProxyTransportPolicy } from "../http/web-auth-origin.js";
import { createWebBrowserAdmission } from "../http/web-browser-admission.js";
import { createLocalMcpPrivateCatalogueEndpoint } from "../http/local-mcp-private-catalogue-endpoint.js";
import { serveLocalMcpResource } from "../http/local-mcp-resource-bridge.js";
import { activeArrBindingStore } from "./active-arr-connection.js";
import {
  createLocalMcpApprovedCataloguePage,
  createLocalMcpLibrarySearch,
  createLocalMcpLibraryOverview,
  createLocalMcpMediaVersions,
  createLocalMcpRecentlyAdded,
  createLocalMcpLibraryLists,
  createLocalMcpLibraryWatch,
  createLocalMcpLibraryTaste,
  createLocalMcpPersonalPreferenceReader,
  createLocalMcpGroupedCalendar,
  createLocalMcpWatchCalendar,
  createLocalMcpPersonalCalendar,
} from "./local-mcp-private-arr.js";
import { createProductionOAuthTokenReader } from "./production-oauth-token-reader.js";
import { createProductionPinnedConsentReader } from "./production-pinned-consent-reader.js";
import {
  asProductionPreferenceRead,
  createProductionPreferenceOAuthProjection,
  productionPreferenceScope,
} from "./production-preference-oauth-projection.js";
import {
  asProductionMediaSearch,
  createProductionMediaSearchOAuthProjection,
  productionMediaSearchScope,
} from "./production-media-search-oauth-projection.js";
import { createProductionQualityGoalReads } from "./production-quality-goal-read.js";
import { createPrivateCommandObservation } from "./private-command-observation.js";
import { createPrivateCommandJournal } from "./private-command-journal.js";
import { createPrivateSchedulerInventory } from "./private-scheduler-inventory.js";
import { productionReleaseSearchInput } from "./private-arr-release-search.js";
import { privateWantedInput } from "./private-arr-wanted.js";
import { privateMonitoringSummaryInput } from "./private-monitoring-summary.js";
import { createPrivateHealthHistory } from "./private-health-history.js";
import { createPrivateSourceDiagnostics } from "./private-source-diagnostics.js";
import { createPrivateSourceDiagnosticsGroup } from "./private-source-diagnostics-group.js";
import { createPrivateDiagnosticReport } from "./private-diagnostic-report.js";
import { createPrivateSourceIncidents } from "./private-source-incidents.js";
import { createPrivateDownloadObservations } from "./private-download-observations.js";
import { createPrivateLibraryGrowth } from "./private-library-growth.js";
import type { ProductionAdmittedReadScope } from "./production-oauth-read-scope-policy.js";
import { createPrivateReadAdmission } from "./private-read-admission.js";
import { createProductionMcpInstanceList } from "./production-mcp-instance-list.js";
import {
  localPrivateInteractionPath,
  localPrivateAuthorizationPath,
} from "./local-private-oauth-provider.js";
import { createProductionOAuthProviderConfig } from "./production-oauth-provider.js";
import type { createProductionClientMetadataReader } from "../network/production-client-metadata-transport.js";
type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Admission = NonNullable<
  Awaited<ReturnType<typeof admitProductionInstallation>>
>;
type Approval = Awaited<ReturnType<typeof readPrivateArrApprovalFile>>;
const handle = /^[A-Za-z0-9_-]{1,128}$/u;
const denied = (response: ServerResponse, status: number) => {
  if (!response.destroyed && !response.headersSent)
    response
      .writeHead(status, {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        Connection: "close",
      })
      .end();
};

/** Explicit production read-only OAuth composition under the same admitted
 * installation lease and browser authentication. No real source or client
 * is contacted until that client requests an authorized tool. No listener. */
export async function assembleProductionOAuthRuntime({
  admission,
  lease,
  approval,
  vault,
  resolveSession,
  manualClient,
  metadata,
  enablePreferenceWrite = false,
  enableGoalWrite = false,
  enableUpgradeDraft = false,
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
  projectGlobalSystemHealth,
  nativeTargetedConnect,
  nativeReleaseGrabConnect,
  nativeMovieAdditionConnect,
  nativeSeriesAdditionConnect,
  nativeMovieConnect,
  nativeEpisodeConnect,
  nativeReadConnect,
  nativeSeriesPolicyConnect,
  nativeSeasonPolicyConnect,
}: Readonly<{
  admission: Admission;
  lease: Lease;
  approval: Approval;
  vault: ReturnType<Admission["createVault"]>;
  resolveSession: (token: string) => Promise<{ userId: string } | null>;
  manualClient?: Readonly<{ id: string; redirectUri: string }>;
  metadata?: ReturnType<typeof createProductionClientMetadataReader>;
  enablePreferenceWrite?: boolean;
  enableGoalWrite?: boolean;
  enableUpgradeDraft?: boolean;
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
  projectGlobalSystemHealth?: ReturnType<
    typeof createPrivateSystemHealth
  >["projectAuthorizedSnapshot"];
  nativeTargetedConnect?: NonNullable<
    Parameters<
      typeof createProductionNativeCommandService
    >[0]["targetedConnect"]
  >;
  nativeReleaseGrabConnect?: NonNullable<
    Parameters<typeof createProductionNativeCommandService>[0]["releaseConnect"]
  >;
  nativeMovieAdditionConnect?: NonNullable<
    Parameters<typeof createActiveMovieAdditionExecution>[0]["movieConnect"]
  >;
  nativeSeriesAdditionConnect?: NonNullable<
    Parameters<typeof createActiveSeriesAdditionExecution>[0]["seriesConnect"]
  >;
  nativeMovieConnect?: NonNullable<
    Parameters<typeof createActiveMovieMonitoringExecution>[0]["monitorConnect"]
  >;
  nativeEpisodeConnect?: NonNullable<
    Parameters<
      typeof createActiveEpisodeMonitoringExecution
    >[0]["monitorConnect"]
  >;
  nativeSeriesPolicyConnect?: NonNullable<
    Parameters<
      typeof createActiveSeriesMonitoringPolicyExecution
    >[0]["monitorConnect"]
  >;
  nativeSeasonPolicyConnect?: NonNullable<
    Parameters<
      typeof createActiveSeasonMonitoringPolicyExecution
    >[0]["monitorConnect"]
  >;
  nativeReadConnect?: NonNullable<
    Parameters<typeof createActiveMovieMonitoringExecution>[0]["connect"]
  >;
}>) {
  if (
    (enableMonitoringBulk && !enableMonitoringWrite) ||
    (enableAdditionBulk && !enableAdditionWrite) ||
    (enableModeWrite && !enableMonitoringWrite) ||
    (enableTargetedSearchBulk && !enableTargetedSearchWrite) ||
    (enableReleaseGrabBulk && !enableReleaseGrabWrite)
  )
    throw new Error("Production native grouped/mode prerequisites unavailable");
  const origin = new URL(admission.origin),
    proxyAddresses = admission.proxyAddresses;
  const admitsTransport = createTrustedProxyTransportPolicy({
    origin: origin.origin,
    proxyAddresses,
  });
  const browser = createWebBrowserAdmission({
    kind: "trusted-https-edge",
    origin: origin.origin,
    proxyAddresses,
    cookieBindingKey: admission.browserCookieKey(),
  });
  const state = await lease.openDurableOAuthProviderState({
    issuer: origin.origin,
    ...admission.oauthProviderKeys(),
    mode: "production",
  });
  const enableGlobalSupervision =
    typeof projectGlobalSystemHealth === "function";
  const enableMcpStatistics =
    typeof admission.mcpStatisticsKey === "function" &&
    typeof lease.recordProductionMcpToolObservation === "function";
  let grants:
    Awaited<ReturnType<Lease["openProductionOAuthReadGrants"]>> | undefined;
  let closing = false;
  let refreshTimer: ReturnType<typeof setInterval> | undefined;
  try {
    const material = await createProductionOAuthMaterial(state, origin.origin);
    grants = await lease.openProductionOAuthReadGrants({
      issuer: origin.origin,
      grantKey: admission.oauthReadConsentKey(),
      ...(enablePreferenceWrite ? { enablePreferenceWrite: true } : {}),
      ...(enableMonitoringWrite ? { enableMonitoringWrite: true } : {}),
      ...(enableAdditionWrite ? { enableAdditionWrite: true } : {}),
      ...(enableTargetedSearchWrite ? { enableTargetedSearchWrite: true } : {}),
      ...(enableReleaseGrabWrite ? { enableReleaseGrabWrite: true } : {}),
      ...(enableMonitoringBulk ? { enableMonitoringBulk: true } : {}),
      ...(enableAdditionBulk ? { enableAdditionBulk: true } : {}),
      ...(enablePolicyWrite ? { enablePolicyWrite: true } : {}),
      ...(enableModeWrite ? { enableModeWrite: true } : {}),
      ...(enableTargetedSearchBulk ? { enableTargetedSearchBulk: true } : {}),
      ...(enableReleaseGrabBulk ? { enableReleaseGrabBulk: true } : {}),
      ...(enableGlobalSupervision ? { enableGlobalSupervision: true } : {}),
      ...(enableMcpStatistics ? { enableMcpStatistics: true } : {}),
      ...(enableGoalWrite ? { enableGoalWrite: true } : {}),
      ...(enableUpgradeDraft ? { enableUpgradeDraft: true } : {}),
    });
    const consent = grants;
    const policy = createProductionOAuthProviderConfig({
      issuer: origin.origin,
      material,
      grants: consent,
      ...(enablePreferenceWrite ? { enablePreferenceWrite: true } : {}),
      ...(enableMonitoringWrite ? { enableMonitoringWrite: true } : {}),
      ...(enableAdditionWrite ? { enableAdditionWrite: true } : {}),
      ...(enableTargetedSearchWrite ? { enableTargetedSearchWrite: true } : {}),
      ...(enableReleaseGrabWrite ? { enableReleaseGrabWrite: true } : {}),
      ...(enableMonitoringBulk ? { enableMonitoringBulk: true } : {}),
      ...(enableAdditionBulk ? { enableAdditionBulk: true } : {}),
      ...(enablePolicyWrite ? { enablePolicyWrite: true } : {}),
      ...(enableModeWrite ? { enableModeWrite: true } : {}),
      ...(enableTargetedSearchBulk ? { enableTargetedSearchBulk: true } : {}),
      ...(enableReleaseGrabBulk ? { enableReleaseGrabBulk: true } : {}),
      ...(enableGlobalSupervision ? { enableGlobalSupervision: true } : {}),
      ...(enableMcpStatistics ? { enableMcpStatistics: true } : {}),
      ...(enableGoalWrite ? { enableGoalWrite: true } : {}),
      ...(enableUpgradeDraft ? { enableUpgradeDraft: true } : {}),
      isKnownAccount: async (actor) => (await consent.list(actor)) !== null,
      ...(manualClient ? { manualClient } : {}),
      ...(metadata ? { metadata } : {}),
    });
    const provider = new Provider(origin.origin, policy.configuration);
    provider.proxy = true;
    const dispatch = provider.callback();
    const readRevision = async (
      actor: string,
      id: string,
      customRead?: CustomSourceReadAuthorization,
    ) => {
      const pin = approval.find(id);
      if (!pin) return null;
      const digest = Buffer.from(pin.keySha256, "hex");
      try {
        return (
          (
            await lease.readActiveArrBinding(
              actor,
              id,
              pin.baseUrl,
              pin.address,
              digest,
              vault.open,
              ...(customRead ? ([customRead] as const) : []),
            )
          )?.revision ?? null
        );
      } finally {
        digest.fill(0);
      }
    };
    const pinnedRevision = (
      actor: string,
      id: string,
      grant?: import("@arrpilot/database").ProductionReadGrant,
    ) =>
      readRevision(
        actor,
        id,
        grant ? (customMcpReadFromGrant(grant) ?? undefined) : undefined,
      );
    const interaction = createProductionOAuthInteraction({
      provider,
      browser,
      resource: policy.resource,
      transportAdmitted: admitsTransport,
      callbackFor: policy.callbackFor,
      resolveSession,
      csrfKey: admission.consentCsrfKey(),
      grants: consent,
      ...(enablePreferenceWrite ? { enablePreferenceWrite: true } : {}),
      ...(enableMonitoringWrite ? { enableMonitoringWrite: true } : {}),
      ...(enableAdditionWrite ? { enableAdditionWrite: true } : {}),
      ...(enableTargetedSearchWrite ? { enableTargetedSearchWrite: true } : {}),
      ...(enableReleaseGrabWrite ? { enableReleaseGrabWrite: true } : {}),
      ...(enableMonitoringBulk ? { enableMonitoringBulk: true } : {}),
      ...(enableAdditionBulk ? { enableAdditionBulk: true } : {}),
      ...(enablePolicyWrite ? { enablePolicyWrite: true } : {}),
      ...(enableModeWrite ? { enableModeWrite: true } : {}),
      ...(enableTargetedSearchBulk ? { enableTargetedSearchBulk: true } : {}),
      ...(enableReleaseGrabBulk ? { enableReleaseGrabBulk: true } : {}),
      ...(enableGlobalSupervision ? { enableGlobalSupervision: true } : {}),
      ...(enableMcpStatistics ? { enableMcpStatistics: true } : {}),
      ...(enableGoalWrite ? { enableGoalWrite: true } : {}),
      ...(enableUpgradeDraft ? { enableUpgradeDraft: true } : {}),
      async readSources(actor, sessionDigest, requestedScopes) {
        const identity = await lease.readWebBusinessRoleProof(
          actor,
          sessionDigest,
        );
        const addition =
          requestedScopes.includes("media:add") ||
          requestedScopes.includes("series:add");
        const commands: NativeCommandOperation[] = [
          ...(requestedScopes.includes("downloads:write")
            ? ["targeted-search" as const]
            : []),
          ...(requestedScopes.includes("release:grab")
            ? ["release-grab" as const]
            : []),
        ];
        const policies: NativePolicyOperation[] = [
          ...(requestedScopes.includes("series:policy")
            ? ["series-policy" as const]
            : []),
          ...(requestedScopes.includes("season:policy")
            ? ["season-policy" as const]
            : []),
        ];
        if (
          !identity ||
          (requestedScopes.includes("supervision:global") &&
            (!enableGlobalSupervision ||
              identity.kind !== "builtin" ||
              identity.roleKey !== "administrator")) ||
          (requestedScopes.includes("supervision:statistics") &&
            (!enableMcpStatistics ||
              identity.kind !== "builtin" ||
              identity.roleKey !== "administrator")) ||
          (policies.length > 0 &&
            (!enablePolicyWrite ||
              identity.kind !== "builtin" ||
              identity.roleKey !== "administrator")) ||
          (commands.length > 0 &&
            (identity.kind !== "builtin" ||
              identity.roleKey !== "administrator" ||
              commands.some(
                (op) =>
                  !(op === "targeted-search"
                    ? enableTargetedSearchWrite
                    : enableReleaseGrabWrite),
              ))) ||
          (addition &&
            (!enableAdditionWrite ||
              identity.kind !== "builtin" ||
              identity.roleKey !== "administrator")) ||
          (requestedScopes.includes("quality:rules:write") &&
            (!enableUpgradeDraft ||
              identity.kind !== "builtin" ||
              identity.roleKey !== "administrator")) ||
          (requestedScopes.includes("quality:goals:write") &&
            (!enableGoalWrite ||
              identity.kind !== "builtin" ||
              identity.roleKey === "observer")) ||
          (requestedScopes.includes("preferences:write") &&
            (!enablePreferenceWrite ||
              identity.kind !== "builtin" ||
              identity.roleKey === "observer")) ||
          (requestedScopes.includes("monitoring:write") &&
            (!enableMonitoringWrite ||
              identity.kind !== "builtin" ||
              identity.roleKey !== "administrator"))
        )
          return null;
        let customRead: CustomSourceReadAuthorization | undefined;
        if (identity.kind === "custom") {
          const required =
            requestedScopes as import("@arrpilot/security").BusinessPermission[];
          if (!customWebRoleAllows(identity.permissions, required)) return null;
          customRead = {
            sessionDigest,
            roleKey: identity.roleKey,
            roleRevision: identity.roleRevision,
            assignmentRevision: identity.assignmentRevision,
            permissions: ["library:read"],
          };
        }
        const rows = await lease.listActiveArrSources(actor);
        if (!rows) return null;
        const allowed = [];
        for (const row of rows.slice(0, 100)) {
          if (
            requestedScopes.includes("monitoring:mode") &&
            (!enableModeWrite || row.kind !== "sonarr")
          )
            continue;
          if (
            (requestedScopes.includes("quality:goals:write") ||
              requestedScopes.includes("quality:rules:write")) &&
            row.kind !== "radarr"
          )
            continue;
          const pin = approval.find(row.id);
          if (
            (requestedScopes.includes("quality:rules:write") ||
              requestedScopes.includes("quality:goals:write") ||
              requestedScopes.includes("preferences:write") ||
              requestedScopes.includes("monitoring:write") ||
              addition ||
              commands.length > 0 ||
              policies.length > 0) &&
            (!pin ||
              pin.allowPlainHttp === true ||
              !pin.baseUrl.startsWith("https://"))
          )
            continue;
          const baseRevision = await readRevision(actor, row.id, customRead);
          if (!baseRevision) continue;
          const revision = requestedScopes.includes("quality:rules:write")
            ? await consent.qualityUpgradeDraftConsentRevision(
                actor,
                row.id,
                sessionDigest,
              )
            : requestedScopes.includes("quality:goals:write")
              ? await consent.qualityGoalConsentRevision(
                  actor,
                  row.id,
                  sessionDigest,
                )
              : baseRevision;
          if (!revision) continue;
          const monitoringRevision = requestedScopes.includes(
            "monitoring:write",
          )
            ? await consent.monitoringConsentRevision(
                actor,
                row.id,
                sessionDigest,
              )
            : undefined;
          if (
            requestedScopes.includes("monitoring:write") &&
            !monitoringRevision
          )
            continue;
          const operation =
            row.kind === "radarr" ? "movie-addition" : "series-addition";
          if (
            addition &&
            !productionAdditionScopes(operation).every((s) =>
              requestedScopes.includes(s),
            )
          )
            continue;
          const additionRevision = addition
            ? await consent.additionConsentRevision(
                actor,
                row.id,
                operation,
                sessionDigest,
              )
            : undefined;
          if (addition && !additionRevision) continue;
          const commandRevisions: Partial<
            Record<NativeCommandOperation, string>
          > = {};
          for (const op of commands) {
            const r = await consent.commandConsentRevision(
              actor,
              row.id,
              op,
              sessionDigest,
            );
            if (r) commandRevisions[op] = r;
          }
          if (commands.some((op) => !commandRevisions[op])) continue;
          const policyRevisions: Partial<
            Record<NativePolicyOperation, string>
          > = {};
          for (const op of policies) {
            const r = await consent.policyConsentRevision(
              actor,
              row.id,
              op,
              sessionDigest,
            );
            if (r) policyRevisions[op] = r;
          }
          if (policies.some((op) => !policyRevisions[op])) continue;
          allowed.push({
            id: row.id,
            name: row.name,
            revision,
            ...(monitoringRevision ? { monitoringRevision } : {}),
            ...(additionRevision ? { additionRevision } : {}),
            ...(commands.length ? { commandRevisions } : {}),
            ...(policies.length ? { policyRevisions } : {}),
          });
        }
        return allowed.length <= 16 ? allowed : null;
      },
    });
    const readConsent = (id: string, client?: string) =>
      client ? consent.read(client, id) : Promise.resolve(null);
    const readToken = createProductionOAuthTokenReader({
      resource: policy.resource,
      admitsClient: policy.admitsClient,
      findToken: (token) => provider.AccessToken.find(token),
      readConsent,
      ...(enablePreferenceWrite ? { enablePreferenceWrite: true } : {}),
      ...(enableMonitoringWrite ? { enableMonitoringWrite: true } : {}),
      ...(enableAdditionWrite ? { enableAdditionWrite: true } : {}),
      ...(enableTargetedSearchWrite ? { enableTargetedSearchWrite: true } : {}),
      ...(enableReleaseGrabWrite ? { enableReleaseGrabWrite: true } : {}),
      ...(enableMonitoringBulk ? { enableMonitoringBulk: true } : {}),
      ...(enableAdditionBulk ? { enableAdditionBulk: true } : {}),
      ...(enablePolicyWrite ? { enablePolicyWrite: true } : {}),
      ...(enableModeWrite ? { enableModeWrite: true } : {}),
      ...(enableTargetedSearchBulk ? { enableTargetedSearchBulk: true } : {}),
      ...(enableReleaseGrabBulk ? { enableReleaseGrabBulk: true } : {}),
      ...(enableGlobalSupervision ? { enableGlobalSupervision: true } : {}),
      ...(enableMcpStatistics ? { enableMcpStatistics: true } : {}),
      ...(enableGoalWrite ? { enableGoalWrite: true } : {}),
      ...(enableUpgradeDraft ? { enableUpgradeDraft: true } : {}),
    });
    const sourceOptions = {
      approval,
      productionPlainHttpRead: true as const,
      store: activeArrBindingStore({ store: lease, approval }),
      openEnvelope: vault.open,
    };
    // Existing library projection code receives only the normalized library
    // view. The exact production token and required scope set are revalidated
    // before every read/result, never converted into broader fixture grants.
    const asLibrary = (auth: AuthInfo): AuthInfo => ({
      ...auth,
      scopes: ["library:read"],
    });
    const allows = (
      auth: AuthInfo,
      required: readonly ProductionAdmittedReadScope[],
    ) => required.every((scope) => auth.scopes.includes(scope));
    const oauthFor = (
      required: readonly ProductionAdmittedReadScope[],
      stored = false,
    ) => ({
      readConsent: stored
        ? createProductionPinnedConsentReader(readConsent, pinnedRevision)
        : readConsent,
      async revalidate(auth: AuthInfo) {
        const fresh = await readToken(auth.token);
        return fresh && allows(fresh, required) ? asLibrary(fresh) : null;
      },
    });
    const productionRequests = createPrivateReadAdmission();
    const gate =
      <I, T>(
        required: readonly ProductionAdmittedReadScope[],
        reader: (
          auth: AuthInfo,
          input: I,
          signal: AbortSignal,
        ) => Promise<T | null>,
        project: (auth: AuthInfo) => AuthInfo = asLibrary,
      ) =>
      async (
        auth: AuthInfo,
        input: I,
        signal: AbortSignal,
      ): Promise<T | null> => {
        const actor = auth.extra?.["accountId"];
        if (
          typeof actor !== "string" ||
          signal.aborted ||
          !allows(auth, required) ||
          !(await productionRequests.acquire(actor, signal))
        )
          return null;
        try {
          const fresh = await readToken(auth.token);
          if (
            !fresh ||
            fresh.extra?.["accountId"] !== actor ||
            fresh.extra?.["consentId"] !== auth.extra?.["consentId"] ||
            fresh.clientId !== auth.clientId ||
            fresh.resource?.href !== auth.resource?.href ||
            !allows(fresh, required) ||
            signal.aborted
          )
            return null;
          const customRead = customMcpReadFromFreshToken(fresh, required);
          if (fresh.extra?.["customRole"] && !customRead) return null;
          const projected = project(fresh);
          return await reader(
            customRead
              ? { ...projected, extra: { ...projected.extra, customRead } }
              : projected,
            input,
            signal,
          );
        } finally {
          productionRequests.delete(actor);
        }
      };
    const libraryScope = ["library:read"] as const,
      calendarScope = ["library:read", "calendar:read"] as const,
      calendarPreferenceScope = [
        ...productionPreferenceScope,
        "calendar:read",
      ] as const,
      monitoringPreferenceScope = [
        ...productionPreferenceScope,
        "supervision:read",
      ] as const,
      statisticsScope = ["library:read", "statistics:read"] as const,
      statsCalendarScope = [
        "library:read",
        "calendar:read",
        "statistics:read",
      ] as const,
      downloadsScope = ["library:read", "downloads:read"] as const,
      historyScope = ["library:read", "history:read"] as const,
      healthScope = ["library:read", "health:read"] as const,
      diagnosticsScope = ["library:read", "diagnostics:read"] as const,
      supervisionScope = ["library:read", "supervision:read"] as const,
      commandObservationScope = [
        "library:read",
        "supervision:read",
        "history:read",
        "downloads:read",
      ] as const,
      qualityScope = ["library:read", "quality:read"] as const,
      releaseScope = ["library:read", "releases:search"] as const,
      qualityDownloadsScope = [
        "library:read",
        "quality:read",
        "downloads:read",
      ] as const,
      historyDownloadsScope = [
        "library:read",
        "history:read",
        "downloads:read",
      ] as const;
    const oauth = oauthFor(libraryScope);
    const preferenceOAuthFor = (
      required: readonly ProductionAdmittedReadScope[],
    ) =>
      createProductionPreferenceOAuthProjection({
        async readToken(token) {
          const fresh = await readToken(token);
          return fresh && allows(fresh, required) ? fresh : null;
        },
        readConsent: createProductionPinnedConsentReader(
          readConsent,
          pinnedRevision,
        ),
      });
    const preferencesOAuth = preferenceOAuthFor(productionPreferenceScope);
    const calendarPreferencesOAuth = preferenceOAuthFor(
      calendarPreferenceScope,
    );
    const groupedCalendar = createLocalMcpGroupedCalendar(
      sourceOptions,
      oauthFor(calendarScope, true),
    );
    const watchCalendar = createLocalMcpWatchCalendar(
      sourceOptions,
      calendarPreferencesOAuth,
    );
    const personalCalendar = createLocalMcpPersonalCalendar(
      sourceOptions,
      calendarPreferencesOAuth,
    );
    const monitoringPreferencePage = createLocalMcpApprovedCataloguePage({
      ...sourceOptions,
      oauth: preferenceOAuthFor(monitoringPreferenceScope),
      enableBoundedRadarrCatalogue: true,
      enableEpisodePages: true,
    });
    const preferenceLists = createLocalMcpLibraryLists(
      sourceOptions,
      preferencesOAuth,
    );
    const preferenceWatch = createLocalMcpLibraryWatch(
      sourceOptions,
      preferencesOAuth,
    );
    const preferenceTaste = createLocalMcpLibraryTaste(
      sourceOptions,
      preferencesOAuth,
    );
    const preferenceRead = createLocalMcpPersonalPreferenceReader(
      sourceOptions,
      preferencesOAuth,
    );
    // Do not mount any production save callback or implicit consent.
    const writeService = enablePreferenceWrite
      ? createPrivatePersonalMediaPreference(sourceOptions)
      : null;
    const writeTimes = new Map<string, number[]>();
    const admitWrite = (actor: string) => {
      const now = Date.now();
      for (const [id, times] of writeTimes)
        if (times.every((t) => now - t >= 60000)) writeTimes.delete(id);
      const stamps = (writeTimes.get(actor) ?? []).filter(
        (t) => now - t < 60000,
      );
      if (
        stamps.length >= 20 ||
        (!writeTimes.has(actor) && writeTimes.size >= 1024)
      )
        return false;
      writeTimes.set(actor, [...stamps, now]);
      return true;
    };
    const exactWriteToken = async (
      auth: AuthInfo,
      source: string,
      signal: AbortSignal,
    ) => {
      if (
        !enablePreferenceWrite ||
        signal.aborted ||
        auth.extra?.["customRole"] ||
        !["library:read", "preferences:read", "preferences:write"].every((s) =>
          auth.scopes.includes(s),
        )
      )
        return null;
      const pin = approval.find(source);
      if (
        !pin ||
        pin.allowPlainHttp === true ||
        !pin.baseUrl.startsWith("https://")
      )
        return null;
      const fresh = await readToken(auth.token);
      if (
        !fresh ||
        fresh.extra?.["customRole"] ||
        fresh.token !== auth.token ||
        fresh.clientId !== auth.clientId ||
        fresh.resource?.href !== auth.resource?.href ||
        fresh.expiresAt !== auth.expiresAt ||
        fresh.extra?.["accountId"] !== auth.extra?.["accountId"] ||
        fresh.extra?.["consentId"] !== auth.extra?.["consentId"] ||
        !["library:read", "preferences:read", "preferences:write"].every((s) =>
          fresh.scopes.includes(s),
        ) ||
        signal.aborted
      )
        return null;
      const actor = fresh.extra?.["accountId"],
        id = fresh.extra?.["consentId"],
        expiry = fresh.expiresAt;
      if (
        typeof actor !== "string" ||
        typeof id !== "string" ||
        typeof expiry !== "number"
      )
        return null;
      const grant = await readConsent(id, fresh.clientId);
      return grant?.accountId === actor &&
        grant.sources.includes(source) &&
        grant.additionalScopes?.includes("preferences:write") &&
        !grant.customRole &&
        !signal.aborted
        ? { actor, id, expiry, client: fresh.clientId }
        : null;
    };
    const writePersonalPreference = async (
      auth: AuthInfo,
      input: unknown,
      signal: AbortSignal,
    ) => {
      if (!writeService) return null;
      const query =
        productionPersonalMediaPreferenceWriteInput.safeParse(input);
      if (!query.success) return null;
      const { confirmedByUser: confirmation, ...value } = query.data;
      if (confirmation !== true) return null;
      const initial = await exactWriteToken(auth, value.source, signal);
      if (
        !initial ||
        !admitWrite(initial.actor) ||
        !(await productionRequests.acquire(initial.actor, signal))
      )
        return null;
      try {
        const permitted = async () =>
          !signal.aborted &&
          !!(await exactWriteToken(auth, value.source, signal));
        if (!(await permitted())) return null;
        const authority = consent.preferenceWriteAuthority(
          initial.client,
          initial.id,
          initial.actor,
          value.source,
          initial.expiry,
          signal,
        );
        if (!authority) return null;
        const result = await writeService.writeProductionOAuth(
          initial.actor,
          value,
          { signal, stillSignedIn: permitted },
          authority,
        );
        return (await permitted()) ? result : null;
      } finally {
        productionRequests.delete(initial.actor);
      }
    };
    const goalWriteService = enableGoalWrite
      ? createPrivateLibraryQualityGoals({
          ...sourceOptions,
          ...(nativeReadConnect ? { connect: nativeReadConnect } : {}),
          productionSingleFilmGoals: true,
        })
      : null;
    const goalWriteScopes = [
      "library:read",
      "preferences:read",
      "quality:read",
      "quality:goals:write",
    ] as const;
    const exactGoalWriteToken = async (
      auth: AuthInfo,
      source: string,
      signal: AbortSignal,
    ) => {
      const match = (a: AuthInfo) =>
        a.scopes.length === goalWriteScopes.length &&
        goalWriteScopes.every((s) => a.scopes.includes(s)) &&
        !a.extra?.["customRole"];
      const pin = approval.find(source);
      if (
        !goalWriteService ||
        closing ||
        signal.aborted ||
        !match(auth) ||
        !pin ||
        pin.allowPlainHttp === true ||
        !pin.baseUrl.startsWith("https://")
      )
        return null;
      const fresh = await readToken(auth.token);
      if (
        !fresh ||
        !match(fresh) ||
        fresh.token !== auth.token ||
        fresh.clientId !== auth.clientId ||
        fresh.resource?.href !== auth.resource?.href ||
        fresh.expiresAt !== auth.expiresAt ||
        fresh.extra?.["accountId"] !== auth.extra?.["accountId"] ||
        fresh.extra?.["consentId"] !== auth.extra?.["consentId"] ||
        signal.aborted
      )
        return null;
      const actor = fresh.extra?.["accountId"],
        id = fresh.extra?.["consentId"],
        expiry = fresh.expiresAt;
      if (
        typeof actor !== "string" ||
        typeof id !== "string" ||
        typeof expiry !== "number"
      )
        return null;
      const grant = await readConsent(id, fresh.clientId);
      return grant?.accountId === actor &&
        grant.sources.includes(source) &&
        grant.additionalScopes?.includes("quality:goals:write") &&
        !grant.customRole &&
        !signal.aborted
        ? { actor, id, expiry, client: fresh.clientId }
        : null;
    };
    const mutateGoal = async (
      auth: AuthInfo,
      raw: unknown,
      signal: AbortSignal,
      action: "create" | "refresh" | "manage",
    ) => {
      if (!goalWriteService) return null;
      const create =
        action === "create" ? qualityGoalCreateInput.safeParse(raw) : null;
      const existing =
        action === "refresh"
          ? qualityGoalRefreshInput.safeParse(raw)
          : action === "manage"
            ? qualityGoalManageInput.safeParse(raw)
            : null;
      const source =
        create?.success &&
        !create.data.group &&
        create.data.targets.length === 1 &&
        create.data.targets[0]?.target.kind === "film"
          ? create.data.targets[0].source
          : existing?.success && existing.data.sources.length === 1
            ? existing.data.sources[0]
            : undefined;
      if (!source) return null;
      const initial = await exactGoalWriteToken(auth, source, signal);
      if (
        !initial ||
        !admitWrite(initial.actor) ||
        !(await productionRequests.acquire(initial.actor, signal))
      )
        return null;
      try {
        const permitted = async () =>
          !signal.aborted &&
          !!(await exactGoalWriteToken(auth, source, signal));
        if (!(await permitted())) return null;
        const authority = consent.qualityGoalWriteAuthority(
          initial.client,
          initial.id,
          initial.actor,
          source,
          initial.expiry,
          signal,
        );
        if (!authority) return null;
        const permission = { signal, stillSignedIn: permitted };
        const authz = { productionGoalWrite: authority };
        const result = await goalWriteService[action](
          initial.actor,
          raw,
          permission,
          authz,
        );
        return (await permitted()) ? result : null;
      } finally {
        productionRequests.delete(initial.actor);
      }
    };
    /** A write tool being mounted is not itself proof that a particular
     * historical goal can be edited. Check the same transaction authority
     * and unscheduled-singleton condition used by mutations. */
    const projectGoalEditability = async (
      auth: AuthInfo,
      sources: string[],
      goals: z.infer<typeof qualityGoalView>[],
      signal: AbortSignal,
    ) => {
      const editable = new Set<string>();
      const actor = auth.extra?.["accountId"];
      if (
        !goalWriteService ||
        typeof actor !== "string" ||
        !auth.scopes.includes("quality:goals:write") ||
        signal.aborted ||
        !(await productionRequests.acquire(actor, signal))
      )
        return { editable, canEdit: false };
      try {
        const admitted = new Map<
          string,
          NonNullable<Awaited<ReturnType<typeof exactGoalWriteToken>>>
        >();
        for (const source of sources) {
          const token = await exactGoalWriteToken(auth, source, signal);
          if (token) admitted.set(source, token);
        }
        for (const goal of goals) {
          if (signal.aborted) break;
          const source =
            !goal.group &&
            goal.targets.length === 1 &&
            goal.targets[0]?.target.kind === "film"
              ? goal.targets[0].source
              : null;
          const t = source ? admitted.get(source) : undefined;
          if (!t || !source) continue;
          const proof = consent.qualityGoalWriteAuthority(
            t.client,
            t.id,
            t.actor,
            source,
            t.expiry,
            signal,
          );
          if (!proof) continue;
          const found = await lease.loadLibraryQualityGoal(actor, goal.id, {
            productionGoalWrite: proof,
          });
          if (
            found.state === "loaded" &&
            found.definition.version === goal.version &&
            found.definition.canEdit
          )
            editable.add(goal.id);
        }
        for (const source of admitted.keys()) {
          if (!(await exactGoalWriteToken(auth, source, signal))) {
            admitted.delete(source);
            for (const goal of goals)
              if (goal.targets.some((t) => t.source === source))
                editable.delete(goal.id);
          }
        }
        return signal.aborted
          ? { editable: new Set<string>(), canEdit: false }
          : { editable, canEdit: admitted.size > 0 };
      } finally {
        productionRequests.delete(actor);
      }
    };
    const upgradeDraftService = enableUpgradeDraft
      ? createProductionQualityUpgradeDraftReview(
          lease,
          createPrivateArrDraftInspection(
            {
              ...sourceOptions,
              ...(nativeReadConnect ? { connect: nativeReadConnect } : {}),
            },
            "private-web",
          ).inspectQualityProfiles,
          readRevision,
        )
      : null;
    const exactUpgradeDraftToken = async (
      auth: AuthInfo,
      source: string,
      signal: AbortSignal,
    ) => {
      const expected = [
        "library:read",
        "quality:read",
        "supervision:read",
        "quality:rules:write",
      ];
      const matches = (a: AuthInfo) =>
        a.scopes.length === expected.length &&
        expected.every((s) => a.scopes.includes(s)) &&
        !a.extra?.["customRole"];
      const pin = approval.find(source);
      if (
        !upgradeDraftService ||
        closing ||
        signal.aborted ||
        !matches(auth) ||
        !pin ||
        pin.allowPlainHttp === true ||
        !pin.baseUrl.startsWith("https://")
      )
        return null;
      const fresh = await readToken(auth.token);
      if (
        !fresh ||
        !matches(fresh) ||
        fresh.token !== auth.token ||
        fresh.clientId !== auth.clientId ||
        fresh.resource?.href !== auth.resource?.href ||
        fresh.expiresAt !== auth.expiresAt ||
        fresh.extra?.["accountId"] !== auth.extra?.["accountId"] ||
        fresh.extra?.["consentId"] !== auth.extra?.["consentId"] ||
        signal.aborted
      )
        return null;
      const actor = fresh.extra?.["accountId"],
        id = fresh.extra?.["consentId"],
        expiry = fresh.expiresAt;
      if (
        typeof actor !== "string" ||
        typeof id !== "string" ||
        typeof expiry !== "number"
      )
        return null;
      const grant = await readConsent(id, fresh.clientId);
      return grant?.accountId === actor &&
        grant.sources.length === 1 &&
        grant.sources[0] === source &&
        grant.additionalScopes?.includes("quality:rules:write") &&
        !grant.customRole &&
        !signal.aborted
        ? { actor, id, expiry, client: fresh.clientId }
        : null;
    };
    const useUpgradeDraft = async (
      auth: AuthInfo,
      raw: unknown,
      signal: AbortSignal,
      action: "prepare" | "save" | "list" | "read",
    ) => {
      if (!upgradeDraftService) return null;
      const schema =
        action === "prepare"
          ? productionUpgradeDraftPrepareInput
          : action === "save"
            ? productionUpgradeDraftSaveInput
            : action === "list"
              ? productionUpgradeDraftListInput
              : productionUpgradeDraftReadInput;
      const q = schema.safeParse(raw);
      if (!q.success) return null;
      const source = q.data.source,
        initial = await exactUpgradeDraftToken(auth, source, signal);
      if (
        !initial ||
        ((action === "prepare" || action === "save") &&
          !admitWrite(initial.actor)) ||
        !(await productionRequests.acquire(initial.actor, signal))
      )
        return null;
      try {
        const permitted = async () =>
          !signal.aborted &&
          !!(await exactUpgradeDraftToken(auth, source, signal));
        if (!(await permitted())) return null;
        const proof = consent.qualityUpgradeDraftAuthority(
          initial.client,
          initial.id,
          initial.actor,
          source,
          initial.expiry,
          signal,
        );
        if (!proof) return null;
        const result = await upgradeDraftService[action](
          { actor: initial.actor, client: initial.client, consent: initial.id },
          q.data,
          { signal, stillSignedIn: permitted },
          proof,
        );
        return (await permitted()) ? result : null;
      } finally {
        productionRequests.delete(initial.actor);
      }
    };
    const nativeMovie = enableMonitoringWrite
      ? createActiveMovieMonitoringExecution({
          store: lease,
          approval,
          openEnvelope: vault.open,
          nativeQualified: () => !closing && enableMonitoringWrite,
          ...(nativeMovieConnect ? { monitorConnect: nativeMovieConnect } : {}),
          ...(nativeReadConnect ? { connect: nativeReadConnect } : {}),
        })
      : null;
    const nativeEpisode = enableMonitoringWrite
      ? createActiveEpisodeMonitoringExecution({
          store: lease,
          approval,
          openEnvelope: vault.open,
          nativeQualified: () => !closing && enableMonitoringWrite,
          ...(nativeEpisodeConnect
            ? { monitorConnect: nativeEpisodeConnect }
            : {}),
          ...(nativeReadConnect ? { connect: nativeReadConnect } : {}),
        })
      : null;
    const exactMonitoringToken = async (
      auth: AuthInfo,
      source: string,
      signal: AbortSignal,
    ) => {
      if (
        !enableMonitoringWrite ||
        closing ||
        signal.aborted ||
        auth.extra?.["customRole"] ||
        !productionMonitoringScopes.every((scope) =>
          auth.scopes.includes(scope),
        )
      )
        return null;
      const pin = approval.find(source);
      if (
        !pin ||
        pin.allowPlainHttp === true ||
        !pin.baseUrl.startsWith("https://")
      )
        return null;
      const fresh = await readToken(auth.token);
      if (
        !fresh ||
        fresh.extra?.["customRole"] ||
        fresh.token !== auth.token ||
        fresh.clientId !== auth.clientId ||
        fresh.resource?.href !== auth.resource?.href ||
        fresh.expiresAt !== auth.expiresAt ||
        fresh.extra?.["accountId"] !== auth.extra?.["accountId"] ||
        fresh.extra?.["consentId"] !== auth.extra?.["consentId"] ||
        !productionMonitoringScopes.every((scope) =>
          fresh.scopes.includes(scope),
        ) ||
        [...fresh.scopes].sort().join(" ") !==
          [...auth.scopes].sort().join(" ") ||
        signal.aborted
      )
        return null;
      const actor = fresh.extra?.["accountId"],
        id = fresh.extra?.["consentId"],
        expiry = fresh.expiresAt;
      if (
        typeof actor !== "string" ||
        typeof id !== "string" ||
        typeof expiry !== "number"
      )
        return null;
      const grant = await readConsent(id, fresh.clientId);
      return grant?.accountId === actor &&
        grant.sources.includes(source) &&
        grant.additionalScopes?.includes("monitoring:write") &&
        !grant.customRole &&
        !signal.aborted
        ? {
            actor,
            id,
            expiry,
            client: fresh.clientId,
            scope: [...fresh.scopes].sort().join(" "),
          }
        : null;
    };
    const nativeSeriesPolicy = enablePolicyWrite
      ? createActiveSeriesMonitoringPolicyExecution({
          store: lease,
          approval,
          openEnvelope: vault.open,
          nativeQualified: () => !closing && enablePolicyWrite,
          ...(nativeSeriesPolicyConnect
            ? { monitorConnect: nativeSeriesPolicyConnect }
            : {}),
          ...(nativeReadConnect ? { connect: nativeReadConnect } : {}),
        })
      : null;
    const nativeSeasonPolicy = enablePolicyWrite
      ? createActiveSeasonMonitoringPolicyExecution({
          store: lease,
          approval,
          openEnvelope: vault.open,
          nativeQualified: () => !closing && enablePolicyWrite,
          ...(nativeSeasonPolicyConnect
            ? { monitorConnect: nativeSeasonPolicyConnect }
            : {}),
          ...(nativeReadConnect ? { connect: nativeReadConnect } : {}),
        })
      : null;
    const exactPolicyToken = async (
      auth: AuthInfo,
      operation: NativePolicyOperation,
      source: string,
      signal: AbortSignal,
    ) => {
      if (
        !enablePolicyWrite ||
        closing ||
        signal.aborted ||
        auth.extra?.["customRole"] ||
        !productionPolicyScopes(operation).every((scope) =>
          auth.scopes.includes(scope),
        )
      )
        return null;
      const pin = approval.find(source);
      if (
        !pin ||
        pin.allowPlainHttp === true ||
        !pin.baseUrl.startsWith("https://")
      )
        return null;
      const fresh = await readToken(auth.token);
      if (
        !fresh ||
        fresh.extra?.["customRole"] ||
        fresh.token !== auth.token ||
        fresh.clientId !== auth.clientId ||
        fresh.resource?.href !== auth.resource?.href ||
        fresh.expiresAt !== auth.expiresAt ||
        fresh.extra?.["accountId"] !== auth.extra?.["accountId"] ||
        fresh.extra?.["consentId"] !== auth.extra?.["consentId"] ||
        !productionPolicyScopes(operation).every((scope) =>
          fresh.scopes.includes(scope),
        ) ||
        [...fresh.scopes].sort().join(" ") !==
          [...auth.scopes].sort().join(" ") ||
        signal.aborted
      )
        return null;
      const actor = fresh.extra?.["accountId"],
        id = fresh.extra?.["consentId"],
        expiry = fresh.expiresAt;
      if (
        typeof actor !== "string" ||
        typeof id !== "string" ||
        typeof expiry !== "number"
      )
        return null;
      const grant = await readConsent(id, fresh.clientId);
      return grant?.accountId === actor &&
        grant.sources.includes(source) &&
        grant.additionalScopes?.includes(
          operation === "series-policy" ? "series:policy" : "season:policy",
        ) &&
        !grant.customRole &&
        !signal.aborted
        ? {
            actor,
            id,
            expiry,
            client: fresh.clientId,
            scope: [...fresh.scopes].sort().join(" "),
          }
        : null;
    };
    const commandService =
      enableTargetedSearchWrite || enableReleaseGrabWrite
        ? createProductionNativeCommandService({
            store: lease,
            approval,
            openEnvelope: vault.open,
            fingerprints: vault.releaseEvidenceFingerprints,
            ...(nativeReadConnect ? { readConnect: nativeReadConnect } : {}),
            ...(nativeTargetedConnect
              ? { targetedConnect: nativeTargetedConnect }
              : {}),
            ...(nativeReleaseGrabConnect
              ? { releaseConnect: nativeReleaseGrabConnect }
              : {}),
          })
        : null;
    const exactCommandToken = async (
      auth: AuthInfo,
      operation: NativeCommandOperation,
      source: string,
      signal: AbortSignal,
    ) => {
      if (
        !(operation === "targeted-search"
          ? enableTargetedSearchWrite
          : enableReleaseGrabWrite) ||
        closing ||
        signal.aborted ||
        auth.extra?.["customRole"] ||
        !productionCommandScopes(operation).every((s) =>
          auth.scopes.includes(s),
        )
      )
        return null;
      const pin = approval.find(source);
      if (
        !pin ||
        pin.allowPlainHttp === true ||
        !pin.baseUrl.startsWith("https://")
      )
        return null;
      const fresh = await readToken(auth.token);
      if (
        !fresh ||
        fresh.extra?.["customRole"] ||
        fresh.clientId !== auth.clientId ||
        fresh.resource?.href !== auth.resource?.href ||
        fresh.expiresAt !== auth.expiresAt ||
        fresh.extra?.["accountId"] !== auth.extra?.["accountId"] ||
        fresh.extra?.["consentId"] !== auth.extra?.["consentId"] ||
        !productionCommandScopes(operation).every((s) =>
          fresh.scopes.includes(s),
        ) ||
        [...fresh.scopes].sort().join(" ") !==
          [...auth.scopes].sort().join(" ") ||
        signal.aborted
      )
        return null;
      const actor = fresh.extra?.["accountId"],
        id = fresh.extra?.["consentId"],
        expiry = fresh.expiresAt;
      if (
        typeof actor !== "string" ||
        typeof id !== "string" ||
        typeof expiry !== "number"
      )
        return null;
      const grant = await readConsent(id, fresh.clientId);
      return grant?.accountId === actor &&
        grant.sources.includes(source) &&
        !grant.customRole &&
        grant.additionalScopes?.includes(
          operation === "targeted-search" ? "downloads:write" : "release:grab",
        ) &&
        !signal.aborted
        ? { actor, id, expiry, client: fresh.clientId }
        : null;
    };
    const productionNativeCommands: ProductionNativeCommands = {
      targeted: enableTargetedSearchWrite,
      releaseGrab: enableReleaseGrabWrite,
      async run(auth, operation, action, input, signal) {
        if (!commandService) return null;
        const q = productionCommandInput(operation, action, input);
        if (!q) return null;
        const first = await exactCommandToken(
          auth,
          operation,
          q.source,
          signal,
        );
        if (
          !first ||
          (productionCommandMutates(action) && !admitWrite(first.actor)) ||
          !(await productionRequests.acquire(first.actor, signal))
        )
          return null;
        try {
          const permitted = async () =>
            !signal.aborted &&
            !!(await exactCommandToken(auth, operation, q.source, signal));
          if (!(await permitted())) return null;
          const authority = await consent.nativeCommandAuthority(
            first.client,
            first.id,
            first.actor,
            q.source,
            operation,
            first.expiry,
            signal,
          );
          if (!authority) return null;
          const result = await commandService(
            {
              actor: first.actor,
              authority,
              signal,
              stillAuthorized: permitted,
            },
            operation,
            action,
            q,
          );
          if (!(await permitted())) return null;
          const final = await consent.nativeCommandAuthority(
            first.client,
            first.id,
            first.actor,
            q.source,
            operation,
            first.expiry,
            signal,
          );
          return final &&
            productionNativeCommandStamp(final) ===
              productionNativeCommandStamp(authority)
            ? result
            : null;
        } finally {
          productionRequests.delete(first.actor);
        }
      },
    };

    const targetedBatchService =
      enableTargetedSearchBulk && enableTargetedSearchWrite
        ? createProductionTargetedBatchService({
            store: lease,
            approval,
            openEnvelope: vault.open,
            ...(nativeReadConnect ? { readConnect: nativeReadConnect } : {}),
            ...(nativeTargetedConnect
              ? { targetedConnect: nativeTargetedConnect }
              : {}),
          })
        : null;
    const exactTargetedBatchToken = async (
      auth: AuthInfo,
      source: string,
      signal: AbortSignal,
    ) => {
      if (
        !enableTargetedSearchBulk ||
        !productionTargetedBatchScopes.every((s) => auth.scopes.includes(s))
      )
        return null;
      const token = await exactCommandToken(
        auth,
        "targeted-search",
        source,
        signal,
      );
      if (!token) return null;
      const grant = await readConsent(token.id, token.client);
      return grant?.accountId === token.actor &&
        grant.sources.includes(source) &&
        !grant.customRole &&
        grant.additionalScopes?.includes("downloads:bulk") &&
        !signal.aborted
        ? token
        : null;
    };
    const productionTargetedBatch: ProductionTargetedBatch = async (
      auth,
      action,
      input,
      signal,
    ) => {
      if (!targetedBatchService) return null;
      const q = productionTargetedBatchInput(action, input);
      if (!q) return null;
      const first = await exactTargetedBatchToken(auth, q.source, signal);
      if (
        !first ||
        (action === "reconcile" && !admitWrite(first.actor)) ||
        !(await productionRequests.acquire(first.actor, signal))
      )
        return null;
      try {
        const permitted = async () =>
          !signal.aborted &&
          !!(await exactTargetedBatchToken(auth, q.source, signal));
        if (!(await permitted())) return null;
        const context: NativeTargetedBatchContext =
          "batchRef" in q
            ? {
                stage: "receipt",
                batchRef: q.batchRef,
                planDigest: q.planDigest,
                childId: targetedBatchChildId(
                  q.batchRef,
                  q.source,
                  q.position - 1,
                  q.target,
                ),
                position: q.position,
                size: q.size,
                target: q.target,
              }
            : { stage: "review" };
        const mint = (value: NativeTargetedBatchContext) =>
          consent.nativeTargetedBatchAuthority(
            first.client,
            first.id,
            first.actor,
            q.source,
            first.expiry,
            signal,
            value,
          );
        const authority = await mint(context);
        if (!authority) return null;
        const result = await targetedBatchService(
          {
            actor: first.actor,
            authority,
            signal,
            stillAuthorized: permitted,
            mintChild: async (c) => {
              if (
                action !== "execute" ||
                c.stage !== "child" ||
                !(await permitted()) ||
                !admitWrite(first.actor)
              )
                return null;
              return mint(c);
            },
          },
          action,
          q,
        );
        if (!(await permitted())) return null;
        const final = await mint(context);
        return final &&
          productionNativeTargetedBatchStamp(final) ===
            productionNativeTargetedBatchStamp(authority)
          ? result
          : null;
      } finally {
        productionRequests.delete(first.actor);
      }
    };
    const releaseGroupService =
      enableReleaseGrabBulk && enableReleaseGrabWrite
        ? createProductionReleaseGroupService({
            store: lease,
            approval,
            openEnvelope: vault.open,
            fingerprints: vault.releaseEvidenceFingerprints,
            ...(nativeReadConnect ? { readConnect: nativeReadConnect } : {}),
            ...(nativeReleaseGrabConnect
              ? { releaseConnect: nativeReleaseGrabConnect }
              : {}),
          })
        : null;
    const exactReleaseGroupToken = async (
      auth: AuthInfo,
      source: string,
      signal: AbortSignal,
    ) => {
      if (
        !enableReleaseGrabBulk ||
        !productionReleaseGroupScopes.every((s) => auth.scopes.includes(s))
      )
        return null;
      const token = await exactCommandToken(
        auth,
        "release-grab",
        source,
        signal,
      );
      if (!token) return null;
      const grant = await readConsent(token.id, token.client);
      return grant?.accountId === token.actor &&
        grant.sources.includes(source) &&
        !grant.customRole &&
        grant.additionalScopes?.includes("release:bulk") &&
        !signal.aborted
        ? token
        : null;
    };
    const productionReleaseGroup: ProductionReleaseGroup = async (
      auth,
      action,
      input,
      signal,
    ) => {
      if (!releaseGroupService) return null;
      const q = productionReleaseGroupInput(action, input);
      if (!q) return null;
      const first = await exactReleaseGroupToken(auth, q.source, signal);
      if (!first || !(await productionRequests.acquire(first.actor, signal)))
        return null;
      try {
        const permitted = async () =>
          !signal.aborted &&
          !!(await exactReleaseGroupToken(auth, q.source, signal));
        if (!(await permitted())) return null;
        let context: NativeReleaseGroupContext = { stage: "review" };
        if (action === "receipt" || action === "observe") {
          const receipt = releaseGroupReceiptInput.safeParse(q);
          if (!receipt.success) return null;
          context = {
            stage: "receipt",
            groupRef: receipt.data.groupRef,
            planDigest: receipt.data.planDigest,
            childId: receipt.data.operationId,
            position: receipt.data.position,
            size: receipt.data.size,
            selection: receipt.data.selection,
          };
        }
        const mint = (value: NativeReleaseGroupContext) =>
          consent.nativeReleaseGroupAuthority(
            first.client,
            first.id,
            first.actor,
            q.source,
            first.expiry,
            signal,
            value,
          );
        const authority = await mint(context);
        if (!authority) return null;
        const result = await releaseGroupService(
          {
            actor: first.actor,
            authority,
            signal,
            stillAuthorized: permitted,
            mintChild: async (c) =>
              action === "execute" && c.stage === "child" && (await permitted())
                ? mint(c)
                : null,
            admitChildWrite: () =>
              action === "execute" &&
              !signal.aborted &&
              admitWrite(first.actor),
          },
          action,
          q,
        );
        if (!(await permitted())) return null;
        const final = await mint(context);
        return final &&
          productionNativeReleaseGroupStamp(final) ===
            productionNativeReleaseGroupStamp(authority)
          ? result
          : null;
      } finally {
        productionRequests.delete(first.actor);
      }
    };
    const episodeModeService =
      enableModeWrite && enableMonitoringWrite
        ? createProductionEpisodeModeService({
            store: lease,
            approval,
            openEnvelope: vault.open,
            nativeQualified: () => !closing && enableModeWrite,
            ...(nativeReadConnect ? { connect: nativeReadConnect } : {}),
            ...(nativeEpisodeConnect
              ? { monitorConnect: nativeEpisodeConnect }
              : {}),
          })
        : null;
    const exactModeToken = async (
      auth: AuthInfo,
      source: string,
      signal: AbortSignal,
    ) => {
      if (
        !enableModeWrite ||
        !productionEpisodeModeScopes.every((s) => auth.scopes.includes(s))
      )
        return null;
      const token = await exactMonitoringToken(auth, source, signal);
      if (!token) return null;
      const grant = await readConsent(token.id, token.client);
      return grant?.accountId === token.actor &&
        grant.sources.includes(source) &&
        grant.additionalScopes?.includes("monitoring:mode") &&
        !signal.aborted
        ? token
        : null;
    };
    const productionEpisodeMode: ProductionEpisodeMode = async (
      auth,
      action,
      input,
      signal,
    ) => {
      if (!episodeModeService) return null;
      const q = productionEpisodeModeInput(action, input);
      if (!q) return null;
      const first = await exactModeToken(auth, q.source, signal);
      if (
        !first ||
        (action === "reconcile" && !admitWrite(first.actor)) ||
        !(await productionRequests.acquire(first.actor, signal))
      )
        return null;
      try {
        const permitted = async () =>
          !signal.aborted && !!(await exactModeToken(auth, q.source, signal));
        if (!(await permitted())) return null;
        let context: NativeEpisodeModeContext = {
          stage: "review",
          seriesId: q.seriesId,
          tvdbId: q.tvdbId,
        };
        if (action === "receipt" || action === "reconcile") {
          if (
            !("step" in q) ||
            (q.step !== 1 && q.step !== 2) ||
            !("reviewId" in q) ||
            !("planDigest" in q)
          )
            return null;
          const childId = sonarrModeChildId(
            q.reviewId,
            q.planDigest,
            q.step - 1,
          );
          if (!childId) return null;
          context = {
            stage: "receipt",
            seriesId: q.seriesId,
            tvdbId: q.tvdbId,
            reviewId: q.reviewId,
            planDigest: q.planDigest,
            step: q.step,
            childId,
          };
        }
        const mint = (value: NativeEpisodeModeContext) =>
          consent.nativeEpisodeModeAuthority(
            first.client,
            first.id,
            first.actor,
            q.source,
            first.expiry,
            signal,
            value,
          );
        const authority = await mint(context);
        if (!authority) return null;
        const cap = {
          actor: first.actor,
          scope: first.scope,
          authority,
          signal,
          stillAuthorized: permitted,
          mintChild: async (c: NativeEpisodeModeContext) => {
            // Every actual native child command is counted against the same
            // actor quota; the outer review never grants a free second child.
            if (
              action !== "execute" ||
              c.stage !== "child" ||
              !(await permitted()) ||
              !admitWrite(first.actor)
            )
              return null;
            return mint(c);
          },
        };
        const result = await episodeModeService[action](cap, q);
        if (!(await permitted())) return null;
        const final = await mint(context);
        return final &&
          productionNativeEpisodeModeStamp(final) ===
            productionNativeEpisodeModeStamp(authority)
          ? result
          : null;
      } finally {
        productionRequests.delete(first.actor);
      }
    };
    const nativeMovieAddition = enableAdditionWrite
      ? createActiveMovieAdditionExecution({
          store: lease,
          approval,
          openEnvelope: vault.open,
          ...(nativeMovieAdditionConnect
            ? { movieConnect: nativeMovieAdditionConnect }
            : {}),
          ...(nativeReadConnect ? { connect: nativeReadConnect } : {}),
        })
      : null;
    const nativeSeriesAddition = enableAdditionWrite
      ? createActiveSeriesAdditionExecution({
          store: lease,
          approval,
          openEnvelope: vault.open,
          nativeQualified: () => !closing && enableAdditionWrite,
          ...(nativeSeriesAdditionConnect
            ? { seriesConnect: nativeSeriesAdditionConnect }
            : {}),
          ...(nativeReadConnect ? { connect: nativeReadConnect } : {}),
        })
      : null;
    const exactAdditionToken = async (
      auth: AuthInfo,
      operation: NativeAdditionOperation,
      source: string,
      signal: AbortSignal,
    ) => {
      if (
        !enableAdditionWrite ||
        closing ||
        signal.aborted ||
        auth.extra?.["customRole"] ||
        !productionAdditionScopes(operation).every((scope) =>
          auth.scopes.includes(scope),
        )
      )
        return null;
      const pin = approval.find(source);
      if (
        !pin ||
        pin.allowPlainHttp === true ||
        !pin.baseUrl.startsWith("https://")
      )
        return null;
      const fresh = await readToken(auth.token);
      if (
        !fresh ||
        fresh.extra?.["customRole"] ||
        fresh.token !== auth.token ||
        fresh.clientId !== auth.clientId ||
        fresh.resource?.href !== auth.resource?.href ||
        fresh.expiresAt !== auth.expiresAt ||
        fresh.extra?.["accountId"] !== auth.extra?.["accountId"] ||
        fresh.extra?.["consentId"] !== auth.extra?.["consentId"] ||
        !productionAdditionScopes(operation).every((scope) =>
          fresh.scopes.includes(scope),
        ) ||
        [...fresh.scopes].sort().join(" ") !==
          [...auth.scopes].sort().join(" ") ||
        signal.aborted
      )
        return null;
      const actor = fresh.extra?.["accountId"],
        id = fresh.extra?.["consentId"],
        expiry = fresh.expiresAt;
      if (
        typeof actor !== "string" ||
        typeof id !== "string" ||
        typeof expiry !== "number"
      )
        return null;
      const grant = await readConsent(id, fresh.clientId);
      return grant?.accountId === actor &&
        grant.sources.includes(source) &&
        grant.additionalScopes?.includes(
          operation === "movie-addition" ? "media:add" : "series:add",
        ) &&
        !grant.customRole &&
        !signal.aborted
        ? {
            actor,
            id,
            expiry,
            client: fresh.clientId,
            scope: [...fresh.scopes].sort().join(" "),
          }
        : null;
    };
    const productionNativeAddition: ProductionNativeAddition = async (
      auth,
      operation,
      action,
      input,
      signal,
    ) => {
      if (!nativeMovieAddition || !nativeSeriesAddition) return null;
      const query = productionAdditionInput(operation, action, input);
      if (!query) return null;
      const initial = await exactAdditionToken(
        auth,
        operation,
        query.source,
        signal,
      );
      if (
        !initial ||
        (productionAdditionMutates(action) && !admitWrite(initial.actor)) ||
        !(await productionRequests.acquire(initial.actor, signal))
      )
        return null;
      try {
        const permitted = async () =>
          !signal.aborted &&
          !!(await exactAdditionToken(auth, operation, query.source, signal));
        if (!(await permitted())) return null;
        const authority = await consent.nativeAdditionAuthority(
          initial.client,
          initial.id,
          initial.actor,
          query.source,
          operation,
          initial.expiry,
          signal,
        );
        if (!authority) return null;
        const cap: ProductionNativeAdditionCapability = {
          actor: initial.actor,
          scope: initial.scope,
          channel: "mcp",
          productionAuthority: authority,
          permission: { signal, stillSignedIn: permitted },
        };
        const execution =
          operation === "movie-addition"
            ? nativeMovieAddition
            : nativeSeriesAddition;
        let result: unknown;
        switch (action) {
          case "prepare":
            result = await execution.prepare(cap, query);
            break;
          case "receipt":
            result = await execution.readReceipt(cap, query);
            break;
          case "reconcile":
            result = await execution.reconcileReceipt(cap, query);
            break;
          case "execute":
            if (
              !("confirmedByUser" in query) ||
              query.confirmedByUser !== true ||
              !("proof" in query)
            )
              return null;
            result = await execution.execute(cap, {
              source: query.source,
              proof: query.proof,
            });
            break;
        }
        if (!(await permitted())) return null;
        const final = await consent.nativeAdditionAuthority(
          initial.client,
          initial.id,
          initial.actor,
          query.source,
          operation,
          initial.expiry,
          signal,
        );
        return final &&
          productionNativeAdditionStamp(final) ===
            productionNativeAdditionStamp(authority)
          ? result
          : null;
      } finally {
        productionRequests.delete(initial.actor);
      }
    };
    const productionNativeMonitoring: ProductionNativeMonitoring = async (
      auth,
      operation,
      action,
      input,
      signal,
    ) => {
      if (!nativeMovie || !nativeEpisode) return null;
      const query = productionMonitoringInput(operation, action, input);
      if (!query) return null;
      const initial = await exactMonitoringToken(auth, query.source, signal);
      if (
        !initial ||
        (productionMonitoringMutates(action) && !admitWrite(initial.actor)) ||
        !(await productionRequests.acquire(initial.actor, signal))
      )
        return null;
      try {
        const permitted = async () =>
          !signal.aborted &&
          !!(await exactMonitoringToken(auth, query.source, signal));
        if (!(await permitted())) return null;
        const authority = await consent.nativeMonitoringAuthority(
          initial.client,
          initial.id,
          initial.actor,
          query.source,
          operation,
          initial.expiry,
          signal,
        );
        if (!authority) return null;
        const cap: ProductionNativeMonitoringCapability = {
          actor: initial.actor,
          scope: initial.scope,
          channel: "mcp",
          productionAuthority: authority,
          permission: { signal, stillSignedIn: permitted },
        };
        const execution =
          operation === "movie-monitoring" ? nativeMovie : nativeEpisode;
        const execute = async (action: ProductionMonitoringAction) => {
          switch (action) {
            case "inspect":
              return execution.inspect(cap, query);
            case "prepare":
              return execution.prepare(cap, query);
            case "receipt":
              return execution.readReceipt(cap, query);
            case "reconcile":
              return execution.reconcileReceipt(cap, query);
            case "prepareUndo":
              return execution.prepareUndo(cap, query);
            case "execute":
            case "executeUndo": {
              if (
                !("confirmedByUser" in query) ||
                query.confirmedByUser !== true ||
                !("proof" in query)
              )
                return null;
              const value = { source: query.source, proof: query.proof };
              if (action === "executeUndo")
                return operation === "episode-monitoring"
                  ? nativeEpisode.executeUndo(cap, value)
                  : nativeMovie.executeUndo(cap, value);
              return execution.execute(cap, value);
            }
          }
        };
        const result = await execute(action);
        if (!(await permitted())) return null;
        const final = await consent.nativeMonitoringAuthority(
          initial.client,
          initial.id,
          initial.actor,
          query.source,
          operation,
          initial.expiry,
          signal,
        );
        return final &&
          productionNativeMonitoringStamp(final) ===
            productionNativeMonitoringStamp(authority)
          ? result
          : null;
      } finally {
        productionRequests.delete(initial.actor);
      }
    };
    const productionNativePolicy: ProductionNativePolicy = async (
      auth,
      operation,
      action,
      input,
      signal,
    ) => {
      if (!nativeSeriesPolicy || !nativeSeasonPolicy) return null;
      const query = productionPolicyInput(operation, action, input);
      if (!query) return null;
      const initial = await exactPolicyToken(
        auth,
        operation,
        query.source,
        signal,
      );
      if (
        !initial ||
        (productionPolicyMutates(action) && !admitWrite(initial.actor)) ||
        !(await productionRequests.acquire(initial.actor, signal))
      )
        return null;
      try {
        const permitted = async () =>
          !signal.aborted &&
          !!(await exactPolicyToken(auth, operation, query.source, signal));
        if (!(await permitted())) return null;
        const authority = await consent.nativePolicyAuthority(
          initial.client,
          initial.id,
          initial.actor,
          query.source,
          operation,
          initial.expiry,
          signal,
        );
        if (!authority) return null;
        const cap: ProductionNativePolicyCapability = {
          actor: initial.actor,
          scope: initial.scope,
          channel: "mcp",
          productionAuthority: authority,
          permission: { signal, stillSignedIn: permitted },
        };
        const execution =
          operation === "series-policy"
            ? nativeSeriesPolicy
            : nativeSeasonPolicy;
        const execute = async (action: ProductionPolicyAction) => {
          switch (action) {
            case "inspect":
              return execution.inspect(cap, query);
            case "prepare":
              return execution.prepare(cap, query);
            case "receipt":
              return execution.readReceipt(cap, query);
            case "reconcile":
              return execution.reconcileReceipt(cap, query);
            case "prepareUndo":
              return execution.prepareUndo(cap, query);
            case "execute":
            case "executeUndo": {
              if (
                !("confirmedByUser" in query) ||
                query.confirmedByUser !== true ||
                !("proof" in query)
              )
                return null;
              const value = { source: query.source, proof: query.proof };
              if (action === "executeUndo")
                return operation === "season-policy"
                  ? nativeSeasonPolicy.executeUndo(cap, value)
                  : nativeSeriesPolicy.executeUndo(cap, value);
              return execution.execute(cap, value);
            }
          }
        };
        const result = await execute(action);
        if (!(await permitted())) return null;
        const final = await consent.nativePolicyAuthority(
          initial.client,
          initial.id,
          initial.actor,
          query.source,
          operation,
          initial.expiry,
          signal,
        );
        return final &&
          productionNativePolicyStamp(final) ===
            productionNativePolicyStamp(authority)
          ? result
          : null;
      } finally {
        productionRequests.delete(initial.actor);
      }
    };
    const movieMonitoringGroup =
      enableMonitoringWrite && enableMonitoringBulk && nativeMovie
        ? createActiveMovieMonitoringBatch(nativeMovie)
        : null;
    const episodeMonitoringGroup =
      enableMonitoringWrite && enableMonitoringBulk && nativeEpisode
        ? createActiveEpisodeMonitoringBatch(nativeEpisode)
        : null;
    const movieAdditionGroup =
      enableAdditionWrite && enableAdditionBulk && nativeMovieAddition
        ? createActiveMovieAdditionBatch(nativeMovieAddition)
        : null;
    const seriesAdditionGroup =
      enableAdditionWrite && enableAdditionBulk && nativeSeriesAddition
        ? createActiveSeriesAdditionBatch(nativeSeriesAddition)
        : null;
    // The principal is deliberately independent of the access token and its
    // expiration, but not of the issuer, client, actor, exact grant, resource,
    // family or current scope subset. Legitimate refresh can read the original
    // receipt; a different grant/client/scope/family cannot replay a plan.
    async function exactGroupToken(
      auth: AuthInfo,
      operation: ProductionGroupOperation,
      signal: AbortSignal,
    ) {
      const enabled =
        operation === "movie-monitoring" || operation === "episode-monitoring"
          ? !!movieMonitoringGroup && !!episodeMonitoringGroup
          : !!movieAdditionGroup && !!seriesAdditionGroup;
      const required = productionGroupScopes(operation);
      if (
        !enabled ||
        closing ||
        signal.aborted ||
        auth.extra?.["customRole"] ||
        !required.every((scope) => auth.scopes.includes(scope))
      )
        return null;
      const fresh = await readToken(auth.token);
      if (
        !fresh ||
        fresh.extra?.["customRole"] ||
        fresh.token !== auth.token ||
        fresh.clientId !== auth.clientId ||
        fresh.resource?.href !== auth.resource?.href ||
        fresh.expiresAt !== auth.expiresAt ||
        fresh.extra?.["accountId"] !== auth.extra?.["accountId"] ||
        fresh.extra?.["consentId"] !== auth.extra?.["consentId"] ||
        !required.every((scope) => fresh.scopes.includes(scope)) ||
        [...fresh.scopes].sort().join(" ") !==
          [...auth.scopes].sort().join(" ") ||
        signal.aborted
      )
        return null;
      const actor = fresh.extra?.["accountId"],
        id = fresh.extra?.["consentId"],
        expiry = fresh.expiresAt;
      if (
        typeof actor !== "string" ||
        typeof id !== "string" ||
        typeof expiry !== "number"
      )
        return null;
      const grant = await readConsent(id, fresh.clientId);
      if (
        !grant ||
        grant.accountId !== actor ||
        grant.customRole ||
        !required.every((scope) =>
          scope === "library:read"
            ? grant.scope === scope
            : grant.additionalScopes?.includes(
                scope as NonNullable<typeof grant.additionalScopes>[number],
              ),
        ) ||
        signal.aborted
      )
        return null;
      const scope = createHmac("sha256", admission.oauthReadConsentKey())
        .update(
          JSON.stringify([
            "arrpilot-production-native-group-principal-v1",
            origin.origin,
            fresh.resource?.href,
            fresh.clientId,
            actor,
            id,
            operation,
            [...fresh.scopes].sort(),
          ]),
        )
        .digest("hex");
      return { actor, id, expiry, client: fresh.clientId, scope };
    }
    const productionNativeGroup = {
      monitoring: !!movieMonitoringGroup && !!episodeMonitoringGroup,
      addition: !!movieAdditionGroup && !!seriesAdditionGroup,
      async run(
        auth: AuthInfo,
        operation: ProductionGroupOperation,
        action: ProductionGroupAction,
        raw: unknown,
        signal: AbortSignal,
      ): Promise<unknown> {
        const input = productionGroupInput(operation, action, raw);
        if (!input) return null;
        const initial = await exactGroupToken(auth, operation, signal);
        if (
          !initial ||
          !(await productionRequests.acquire(initial.actor, signal))
        )
          return null;
        try {
          const principal = {
            actor: initial.actor,
            scope: initial.scope,
            channel: "mcp" as const,
          };
          const liveGroup = async () => {
            const fresh = await exactGroupToken(auth, operation, signal);
            return (
              fresh !== null &&
              fresh.scope === initial.scope &&
              fresh.actor === initial.actor &&
              fresh.id === initial.id &&
              !signal.aborted
            );
          };
          const monitoringAccess: MovieMonitoringBatchAccess &
            EpisodeMonitoringBatchAccess = async <T>(
            source: string,
            work: (cap: ProductionNativeMonitoringCapability) => Promise<T>,
            child: NativeGroupChildBinding,
          ): Promise<T | null> => {
            if (
              !(await liveGroup()) ||
              !(await exactMonitoringToken(auth, source, signal))
            )
              return null;
            if (action === "execute" && !admitWrite(initial.actor)) return null;
            const op =
              operation === "movie-monitoring"
                ? "movie-monitoring"
                : "episode-monitoring";
            const authority = await consent.nativeMonitoringAuthority(
              initial.client,
              initial.id,
              initial.actor,
              source,
              op,
              initial.expiry,
              signal,
              child,
            );
            if (!authority) return null;
            const stillSignedIn = async () => {
              if (
                !(await liveGroup()) ||
                !(await exactMonitoringToken(auth, source, signal))
              )
                return false;
              const fresh = await consent.nativeMonitoringAuthority(
                initial.client,
                initial.id,
                initial.actor,
                source,
                op,
                initial.expiry,
                signal,
                child,
              );
              return (
                !!fresh &&
                productionNativeMonitoringStamp(fresh) ===
                  productionNativeMonitoringStamp(authority)
              );
            };
            const result = await work({
              ...principal,
              productionAuthority: authority,
              permission: { signal, stillSignedIn },
            });
            return (await stillSignedIn()) ? result : null;
          };
          const additionAccess: MovieAdditionBatchAccess &
            SeriesAdditionBatchAccess = async <T>(
            source: string,
            work: (cap: ProductionNativeAdditionCapability) => Promise<T>,
            child: NativeGroupChildBinding,
          ): Promise<T | null> => {
            const op =
              operation === "movie-addition"
                ? "movie-addition"
                : "series-addition";
            if (
              !(await liveGroup()) ||
              !(await exactAdditionToken(auth, op, source, signal))
            )
              return null;
            if (action === "execute" && !admitWrite(initial.actor)) return null;
            const authority = await consent.nativeAdditionAuthority(
              initial.client,
              initial.id,
              initial.actor,
              source,
              op,
              initial.expiry,
              signal,
              child,
            );
            if (!authority) return null;
            const stillSignedIn = async () => {
              if (
                !(await liveGroup()) ||
                !(await exactAdditionToken(auth, op, source, signal))
              )
                return false;
              const fresh = await consent.nativeAdditionAuthority(
                initial.client,
                initial.id,
                initial.actor,
                source,
                op,
                initial.expiry,
                signal,
                child,
              );
              return (
                !!fresh &&
                productionNativeAdditionStamp(fresh) ===
                  productionNativeAdditionStamp(authority)
              );
            };
            const result = await work({
              ...principal,
              productionAuthority: authority,
              permission: { signal, stillSignedIn },
            });
            return (await stillSignedIn()) ? result : null;
          };
          const proof = z
            .strictObject({
              batchRef: z.uuidv4(),
              planDigest: z.string().regex(/^[0-9a-f]{64}$/u),
              confirmedByUser: z.literal(true),
            })
            .safeParse(input);
          const confirmed = proof.success
            ? {
                batchRef: proof.data.batchRef,
                planDigest: proof.data.planDigest,
              }
            : null;
          if (action === "execute" && !confirmed) return null;
          let result: unknown;
          switch (operation) {
            case "movie-monitoring":
              if (!movieMonitoringGroup) return null;
              result =
                action === "prepare"
                  ? await movieMonitoringGroup.prepare(
                      principal,
                      input,
                      monitoringAccess,
                    )
                  : action === "execute"
                    ? await movieMonitoringGroup.execute(
                        principal,
                        confirmed,
                        monitoringAccess,
                      )
                    : action === "receipt"
                      ? await movieMonitoringGroup.readReceipts(
                          principal,
                          input,
                          monitoringAccess,
                        )
                      : movieMonitoringGroup.cancel(principal, input);
              break;
            case "episode-monitoring":
              if (!episodeMonitoringGroup) return null;
              result =
                action === "prepare"
                  ? await episodeMonitoringGroup.prepare(
                      principal,
                      input,
                      monitoringAccess,
                    )
                  : action === "execute"
                    ? await episodeMonitoringGroup.execute(
                        principal,
                        confirmed,
                        monitoringAccess,
                      )
                    : action === "receipt"
                      ? await episodeMonitoringGroup.readReceipts(
                          principal,
                          input,
                          monitoringAccess,
                        )
                      : episodeMonitoringGroup.cancel(principal, input);
              break;
            case "movie-addition":
              if (!movieAdditionGroup) return null;
              result =
                action === "prepare"
                  ? await movieAdditionGroup.prepare(
                      principal,
                      input,
                      additionAccess,
                    )
                  : action === "execute"
                    ? await movieAdditionGroup.execute(
                        principal,
                        confirmed,
                        additionAccess,
                      )
                    : action === "receipt"
                      ? await movieAdditionGroup.readReceipts(
                          principal,
                          input,
                          additionAccess,
                        )
                      : movieAdditionGroup.cancel(principal, input);
              break;
            case "series-addition":
              if (!seriesAdditionGroup) return null;
              result =
                action === "prepare"
                  ? await seriesAdditionGroup.prepare(
                      principal,
                      input,
                      additionAccess,
                    )
                  : action === "execute"
                    ? await seriesAdditionGroup.execute(
                        principal,
                        confirmed,
                        additionAccess,
                      )
                    : action === "receipt"
                      ? await seriesAdditionGroup.readReceipts(
                          principal,
                          input,
                          additionAccess,
                        )
                      : seriesAdditionGroup.cancel(principal, input);
              break;
          }
          return (await liveGroup()) ? result : null;
        } finally {
          productionRequests.delete(initial.actor);
        }
      },
    };
    const gatePreference = <I, T>(
      reader: (
        auth: AuthInfo,
        input: I,
        signal: AbortSignal,
      ) => Promise<T | null>,
    ) => gate(productionPreferenceScope, reader, asProductionPreferenceRead);
    const gateQualityPreference =
      <I, T>(
        reader: (
          auth: AuthInfo,
          input: I,
          signal: AbortSignal,
        ) => Promise<T | null>,
      ) =>
      (auth: AuthInfo, input: I, signal: AbortSignal) =>
        gate(
          auth.extra?.["customRole"]
            ? ([...productionPreferenceScope, "quality:read"] as const)
            : productionPreferenceScope,
          reader,
          asProductionPreferenceRead,
        )(auth, input, signal);
    const qualityPreferencesOAuth = createProductionPreferenceOAuthProjection({
      async readToken(token) {
        const fresh = await readToken(token);
        return fresh &&
          allows(fresh, productionPreferenceScope) &&
          (!fresh.extra?.["customRole"] ||
            fresh.scopes.includes("quality:read"))
          ? fresh
          : null;
      },
      readConsent: createProductionPinnedConsentReader(
        readConsent,
        pinnedRevision,
      ),
    });
    const qualityGoalReads = createProductionQualityGoalReads(sourceOptions, {
      ...qualityPreferencesOAuth,
      readRevision,
    });
    const mediaOAuth = createProductionMediaSearchOAuthProjection({
      readToken,
      readConsent: createProductionPinnedConsentReader(
        readConsent,
        pinnedRevision,
      ),
    });
    const mediaPage = createLocalMcpApprovedCataloguePage({
      ...sourceOptions,
      oauth: mediaOAuth,
      mediaSearchAuthorized: async (actor) =>
        (await lease.listActiveArrSources(actor)) !== null,
    });
    const gateMediaSearch = <I, T>(
      reader: (
        auth: AuthInfo,
        input: I,
        signal: AbortSignal,
      ) => Promise<T | null>,
    ) => gate(productionMediaSearchScope, reader, asProductionMediaSearch);
    const pageFor = (required: readonly ProductionAdmittedReadScope[]) =>
      createLocalMcpApprovedCataloguePage({
        ...sourceOptions,
        oauth: oauthFor(required),
        enableBoundedRadarrCatalogue: true,
        enableEpisodePages: true,
      });
    const observationPage = (
      required: readonly ProductionAdmittedReadScope[],
    ) =>
      createLocalMcpApprovedCataloguePage({
        ...sourceOptions,
        oauth: oauthFor(required, true),
        healthHistory: createPrivateHealthHistory(lease),
        commandJournal: createPrivateCommandJournal(lease),
        commandObservation: createPrivateCommandObservation(
          sourceOptions,
          lease,
          vault.releaseEvidenceFingerprints,
        ),
        schedulerInventory: createPrivateSchedulerInventory(lease),
        sourceDiagnostics: createPrivateSourceDiagnostics(lease),
        sourceDiagnosticsGroup: createPrivateSourceDiagnosticsGroup(lease),
        diagnosticReport: createPrivateDiagnosticReport(lease),
        sourceIncidents: createPrivateSourceIncidents(lease),
        downloadObservations: createPrivateDownloadObservations(lease),
        libraryGrowth: createPrivateLibraryGrowth(lease),
      });
    const readPage = pageFor(libraryScope),
      calendar = pageFor(calendarScope),
      stats = pageFor(statisticsScope),
      statsCalendar = pageFor(statsCalendarScope),
      downloads = pageFor(downloadsScope),
      history = pageFor(historyScope),
      historyDownloads = pageFor(historyDownloadsScope),
      health = observationPage(healthScope),
      diagnostics = observationPage(diagnosticsScope),
      supervision = observationPage(supervisionScope),
      commandObservationPage = observationPage(commandObservationScope),
      quality = observationPage(qualityScope),
      qualityDownloads = observationPage(qualityDownloadsScope),
      downloadObservations = observationPage(downloadsScope),
      growth = observationPage(statisticsScope),
      releases = createLocalMcpApprovedCataloguePage({
        ...sourceOptions,
        oauth: oauthFor(releaseScope, true),
      });
    const libraryPage = gate(libraryScope, readPage),
      calendarPage = gate(calendarScope, calendar),
      statsPage = gate(statisticsScope, stats),
      statsCalendarPage = gate(statsCalendarScope, statsCalendar);
    const gatedPage: typeof libraryPage = (auth, input, signal) => {
      const query =
        input && typeof input === "object" && !Array.isArray(input)
          ? (input as Record<string, unknown>)
          : {};
      const wantsStats =
        query.includeStatistics === true || query.includeFileCounts === true;
      const wantsCalendar =
        query.includeReleaseDates === true ||
        query.releaseWindow !== undefined ||
        query.includeReleaseCoverage === true;
      return (
        wantsStats && wantsCalendar
          ? statsCalendarPage
          : wantsStats
            ? statsPage
            : wantsCalendar
              ? calendarPage
              : libraryPage
      )(auth, input, signal);
    };
    const historyRead = gate(historyScope, history.readHistory),
      historyRelatedRead = gate(
        historyDownloadsScope,
        historyDownloads.readHistory,
      );
    const readReleasePage = gate(releaseScope, releases.readReleases);
    const readGlobalSystemHealth = projectGlobalSystemHealth
      ? async (auth: AuthInfo, signal: AbortSignal) => {
          if (
            closing ||
            signal.aborted ||
            !parseProductionOAuthGlobalSupervisionScopes(auth.scopes.join(" "))
          )
            return null;
          const actor = auth.extra?.["accountId"],
            id = auth.extra?.["consentId"];
          if (
            typeof actor !== "string" ||
            typeof id !== "string" ||
            !(await productionRequests.acquire(actor, signal))
          )
            return null;
          try {
            const fresh = async () => {
              const candidate = await readToken(auth.token);
              return candidate &&
                !closing &&
                !signal.aborted &&
                !candidate.extra?.["customRole"] &&
                candidate.token === auth.token &&
                candidate.clientId === auth.clientId &&
                candidate.resource?.href === policy.resource.href &&
                candidate.resource?.href === auth.resource?.href &&
                candidate.expiresAt === auth.expiresAt &&
                candidate.extra?.["accountId"] === actor &&
                candidate.extra?.["consentId"] === id &&
                parseProductionOAuthGlobalSupervisionScopes(
                  candidate.scopes.join(" "),
                )
                ? candidate
                : null;
            };
            const current = await fresh();
            if (!current || typeof current.expiresAt !== "number") return null;
            const snapshot = await consent.readGlobalSystemHealth(
              current.clientId,
              id,
              actor,
              current.scopes.join(" "),
              current.expiresAt,
              signal,
            );
            if (!snapshot || !(await fresh()) || signal.aborted) return null;
            return projectGlobalSystemHealth(snapshot);
          } catch {
            return null;
          } finally {
            productionRequests.delete(actor);
          }
        }
      : undefined;
    const readProductionMcpStatistics = enableMcpStatistics
      ? async (auth: AuthInfo, input: unknown, signal: AbortSignal) => {
          const query = privateMcpStatisticsInput.safeParse(input);
          if (
            !query.success ||
            closing ||
            signal.aborted ||
            !parseProductionOAuthMcpStatisticsScopes(auth.scopes.join(" "))
          )
            return null;
          const actor = auth.extra?.["accountId"],
            id = auth.extra?.["consentId"];
          if (
            typeof actor !== "string" ||
            typeof id !== "string" ||
            !(await productionRequests.acquire(actor, signal))
          )
            return null;
          try {
            const fresh = async () => {
              const candidate = await readToken(auth.token);
              return candidate &&
                !closing &&
                !signal.aborted &&
                !candidate.extra?.["customRole"] &&
                candidate.token === auth.token &&
                candidate.clientId === auth.clientId &&
                candidate.resource?.href === policy.resource.href &&
                candidate.resource?.href === auth.resource?.href &&
                candidate.expiresAt === auth.expiresAt &&
                candidate.extra?.["accountId"] === actor &&
                candidate.extra?.["consentId"] === id &&
                parseProductionOAuthMcpStatisticsScopes(
                  candidate.scopes.join(" "),
                )
                ? candidate
                : null;
            };
            const current = await fresh();
            if (!current || typeof current.expiresAt !== "number") return null;
            const out = privateMcpStatisticsOutput.safeParse(
              await consent.readProductionMcpStatistics(
                current.clientId,
                id,
                actor,
                current.scopes.join(" "),
                current.expiresAt,
                signal,
                query.data.days,
              ),
            );
            if (
              !out.success ||
              !matchesMcpStatistics(out.data, query.data.days) ||
              !out.data.actors.every((group) =>
                /^(?:unknown|actor-[0-9a-f]{64})$/u.test(group.key),
              ) ||
              !out.data.clients.every((group) =>
                /^(?:unknown|client-[0-9a-f]{64})$/u.test(group.key),
              ) ||
              !(await fresh()) ||
              signal.aborted
            )
              return null;
            return out.data;
          } catch {
            return null;
          } finally {
            productionRequests.delete(actor);
          }
        }
      : undefined;
    const productionStatisticsRecording = enableMcpStatistics
      ? {
          record: createBoundedProductionMcpRecorder(
            (observation) =>
              lease.recordProductionMcpToolObservation(observation),
            () => closing,
          ),
          projectIdentity: createProductionMcpIdentityProjection(
            admission.mcpStatisticsKey(),
          ),
        }
      : undefined;
    const endpoint = createLocalMcpPrivateCatalogueEndpoint({
      resourceOrigin: origin.origin,
      issuer: origin.origin,
      originMode: "trusted-https-edge",
      verifier: {
        async verifyAccessToken(token) {
          const auth = await readToken(token);
          if (!auth)
            throw new OAuthError(
              OAuthErrorCode.InvalidToken,
              "Invalid access token",
            );
          return auth;
        },
      },
      productionScopeGating: true,
      ...(readGlobalSystemHealth
        ? { readSystemHealth: readGlobalSystemHealth }
        : {}),
      ...(readProductionMcpStatistics
        ? { readMcpStatistics: readProductionMcpStatistics }
        : {}),
      ...(productionStatisticsRecording
        ? { productionStatisticsRecording }
        : {}),
      readPage: gatedPage,
      readCalendarPage: calendarPage,
      listInstances: (() => {
        const read = createProductionMcpInstanceList({
          oauth,
          list: (actor) => lease.listActiveArrSources(actor),
          revision: (actor, id, auth) =>
            readRevision(
              actor,
              id,
              auth ? customMcpReadFromBoundAuth(auth) : undefined,
            ),
        });
        return (auth, signal) =>
          gate(libraryScope, (current, _input, permit) =>
            read(current, permit),
          )(auth, null, signal);
      })(),
      // Season references are bound to the same calendar-aware reader which
      // issued them. Tokens without calendar consent keep the library-only view.
      readEpisodes: (auth, input, signal) =>
        allows(auth, calendarScope)
          ? gate(calendarScope, calendar.readEpisodes)(auth, input, signal)
          : gate(libraryScope, readPage.readEpisodes)(auth, input, signal),
      readMixedCatalogue: gate(libraryScope, readPage.readMixedCatalogue),
      readWorkCatalogue: gate(libraryScope, readPage.readWorkCatalogue),
      librarySearch: gate(
        libraryScope,
        createLocalMcpLibrarySearch(sourceOptions, oauth),
      ),
      mediaVersions: gate(
        libraryScope,
        createLocalMcpMediaVersions(sourceOptions, oauth),
      ),
      recentlyAdded: gate(
        libraryScope,
        createLocalMcpRecentlyAdded(sourceOptions, oauth),
      ),
      readSeasonCalendar: gate(calendarScope, calendar.readSeasonCalendar),
      readSonarrCalendar: gate(calendarScope, calendar.readSonarrCalendar),
      readMixedAgenda: gate(calendarScope, calendar.readMixedAgenda),
      readGroupedCalendar: gate(calendarScope, groupedCalendar),
      readWatchCalendar: gate(
        calendarPreferenceScope,
        watchCalendar,
        asProductionPreferenceRead,
      ),
      readPersonalCalendar: gate(
        calendarPreferenceScope,
        personalCalendar,
        asProductionPreferenceRead,
      ),
      readMonitoringSummary: (auth, input, signal) => {
        const q = privateMonitoringSummaryInput.safeParse(input);
        if (!q.success) return Promise.resolve(null);
        return q.data.recommendations
          ? gate(
              monitoringPreferenceScope,
              monitoringPreferencePage.readMonitoringSummary,
              asProductionPreferenceRead,
            )(auth, q.data, signal)
          : gate(supervisionScope, supervision.readMonitoringSummary)(
              auth,
              q.data,
              signal,
            );
      },
      libraryOverview: gate(
        statisticsScope,
        createLocalMcpLibraryOverview(sourceOptions, oauthFor(statisticsScope)),
      ),
      readQueue: gate(downloadsScope, downloads.readQueue),
      libraryLists: {
        read: gatePreference(preferenceLists.read),
        presence: gatePreference(preferenceLists.presence),
      },
      libraryWatch: {
        read: gatePreference(preferenceWatch.read),
        series: gatePreference(preferenceWatch.series),
      },
      libraryTaste: {
        read: gatePreference(preferenceTaste.read),
        candidates: gatePreference(preferenceTaste.candidates),
      },
      readPersonalPreference: async (auth, input, signal) => {
        const result = await gatePreference(preferenceRead)(
          auth,
          input,
          signal,
        );
        if (!result || result.state !== "visible" || !enablePreferenceWrite)
          return result;
        const initial = await exactWriteToken(auth, result.source, signal);
        if (!initial) return result;
        const revision = await readRevision(initial.actor, result.source);
        if (!revision || signal.aborted) return result;
        const editable = await consent.preferenceWriteAllowed(
          initial.client,
          initial.id,
          initial.actor,
          result.source,
          revision,
          initial.expiry,
          signal,
        );
        return editable &&
          !!(await exactWriteToken(auth, result.source, signal))
          ? { ...result, canEdit: true }
          : result;
      },
      ...(enablePreferenceWrite
        ? { productionPreferenceWrite: true as const, writePersonalPreference }
        : {}),
      ...(enableMonitoringWrite ? { productionNativeMonitoring } : {}),
      ...(enablePolicyWrite ? { productionNativePolicy } : {}),
      ...(episodeModeService ? { productionEpisodeMode } : {}),
      ...(targetedBatchService ? { productionTargetedBatch } : {}),
      ...(releaseGroupService ? { productionReleaseGroup } : {}),
      ...(enableAdditionWrite ? { productionNativeAddition } : {}),
      ...(commandService ? { productionNativeCommands } : {}),
      ...(productionNativeGroup.monitoring || productionNativeGroup.addition
        ? { productionNativeGroup }
        : {}),
      readRadarrCollections: gate(libraryScope, readPage.readRadarrCollections),
      readReleases: async (auth, input, signal) => {
        const query = productionReleaseSearchInput.safeParse(input);
        if (!query.success) return null;
        const result = await readReleasePage(auth, query.data, signal);
        if (
          !result ||
          ("preparation" in result && result.preparation !== undefined) ||
          ("confirmation" in result && result.confirmation !== undefined)
        )
          return null;
        return result;
      },
      readRadarrLookup: gateMediaSearch(mediaPage.readRadarrLookup),
      readSonarrLookup: gateMediaSearch(mediaPage.readSonarrLookup),
      readRadarrMoviePreparation: gateMediaSearch(
        mediaPage.readRadarrMoviePreparation,
      ),
      readSonarrSeriesPreparation: gateMediaSearch(
        mediaPage.readSonarrSeriesPreparation,
      ),
      ...(goalWriteService
        ? {
            productionGoalWrites: {
              create: async (auth, input, signal) => {
                const out = qualityGoalCreatedOutput.safeParse(
                  await mutateGoal(auth, input, signal, "create"),
                );
                return out.success ? out.data : null;
              },
              refresh: async (auth, input, signal) => {
                const out = qualityGoalVisibleOutput.safeParse(
                  await mutateGoal(auth, input, signal, "refresh"),
                );
                return out.success ? out.data : null;
              },
              manage: async (auth, input, signal) => {
                const out = qualityGoalManagedOutput.safeParse(
                  await mutateGoal(auth, input, signal, "manage"),
                );
                return out.success ? out.data : null;
              },
            },
          }
        : {}),
      ...(upgradeDraftService
        ? {
            productionUpgradeDrafts: {
              prepare: (auth, input, signal) =>
                useUpgradeDraft(auth, input, signal, "prepare"),
              save: (auth, input, signal) =>
                useUpgradeDraft(auth, input, signal, "save"),
              list: (auth, input, signal) =>
                useUpgradeDraft(auth, input, signal, "list"),
              read: (auth, input, signal) =>
                useUpgradeDraft(auth, input, signal, "read"),
            },
          }
        : {}),
      libraryQualityGoalReads: {
        previewGroup: gateQualityPreference(qualityGoalReads.previewGroup),
        list: async (auth, input, signal) => {
          const result = await gateQualityPreference(qualityGoalReads.list)(
            auth,
            input,
            signal,
          );
          if (!goalWriteService || !auth.scopes.includes("quality:goals:write"))
            return result;
          const query = qualityGoalListInput.safeParse(input),
            out = qualityGoalListedOutput.safeParse(result);
          if (!query.success || !out.success || signal.aborted) return null;
          const edit = await projectGoalEditability(
            auth,
            query.data.sources,
            out.data.goals,
            signal,
          );
          return signal.aborted
            ? null
            : {
                ...out.data,
                canEdit: edit.canEdit,
                goals: out.data.goals.map((g) => ({
                  ...g,
                  canEdit: edit.editable.has(g.id),
                })),
              };
        },
        read: async (auth, input, signal) => {
          const result = await gateQualityPreference(qualityGoalReads.read)(
            auth,
            input,
            signal,
          );
          if (!goalWriteService || !auth.scopes.includes("quality:goals:write"))
            return result;
          const query = qualityGoalReadInput.safeParse(input),
            out = qualityGoalVisibleOutput.safeParse(result);
          if (!query.success || !out.success || signal.aborted) return null;
          const edit = await projectGoalEditability(
            auth,
            query.data.sources,
            [out.data.goal],
            signal,
          );
          return signal.aborted
            ? null
            : {
                ...out.data,
                goal: {
                  ...out.data.goal,
                  canEdit: edit.editable.has(out.data.goal.id),
                },
              };
        },
        schedule: gateQualityPreference(qualityGoalReads.schedule),
        noticePreference: gateQualityPreference(
          qualityGoalReads.noticePreference,
        ),
        notices: gateQualityPreference(qualityGoalReads.notices),
        notificationOverview: gatePreference(
          qualityGoalReads.notificationOverview,
        ),
      },
      readHealthHistory: gate(healthScope, health.readHealthHistory),
      readCommandStatus: gate(
        commandObservationScope,
        commandObservationPage.readCommandStatus,
      ),
      readDownloadDiagnostics: gate(
        historyDownloadsScope,
        historyDownloads.readDownloadDiagnostics,
      ),
      readMediaEvidence: gate(
        historyDownloadsScope,
        historyDownloads.readMediaEvidence,
      ),
      readQualityProfiles: gate(qualityScope, quality.readQualityProfiles),
      readWanted: (auth, input, signal) => {
        const q = privateWantedInput.safeParse(input);
        if (!q.success || q.data.targetedSearch !== undefined)
          return Promise.resolve(null);
        // Triage/selection reads the native queue, not merely wanted rows.
        const base =
          q.data.triage === true ? qualityDownloadsScope : qualityScope;
        const required: readonly ProductionAdmittedReadScope[] =
          auth.scopes.includes("preferences:read")
            ? [...base, "preferences:read"]
            : base;
        return gate(
          required,
          (q.data.triage === true ? qualityDownloads : quality).readWanted,
        )(auth, q.data, signal);
      },
      readCommandJournal: gate(
        supervisionScope,
        supervision.readCommandJournal,
      ),
      readSchedulerInventory: gate(
        supervisionScope,
        supervision.readSchedulerInventory,
      ),
      readSourceDiagnostics: gate(
        diagnosticsScope,
        diagnostics.readSourceDiagnostics,
      ),
      readSourceDiagnosticsGroup: gate(
        diagnosticsScope,
        diagnostics.readSourceDiagnosticsGroup,
      ),
      readDiagnosticReport: gate(
        diagnosticsScope,
        diagnostics.readDiagnosticReport,
      ),
      readSourceIncidents: gate(
        diagnosticsScope,
        diagnostics.readSourceIncidents,
      ),
      readDownloadObservations: gate(
        downloadsScope,
        downloadObservations.readDownloadObservations,
      ),
      readLibraryGrowth: gate(statisticsScope, growth.readLibraryGrowth),
      readHistory: (auth, input, signal) => {
        const query =
          input && typeof input === "object" && "relatedTo" in input
            ? input.relatedTo
            : null;
        return (
          query && typeof query === "object" && "queueId" in query
            ? historyRelatedRead
            : historyRead
        )(auth, input, signal);
      },
    });
    // Renew only the same durable key material, never generate replacement in
    // a running process if the installation has lost its binding.
    refreshTimer = setInterval(() => {
      void material.renewSameKeys().catch(() => {
        closing = true;
      });
    }, 14 * 86400000);
    refreshTimer.unref();
    const grantCsrf = (digest: Uint8Array) =>
      createHmac("sha256", admission.consentCsrfKey())
        .update("arrpilot-production-oauth-grant-management-v1\0")
        .update(digest)
        .digest("hex");
    async function manageGrants(
      request: IncomingMessage,
      response: ServerResponse,
    ) {
      if (!browser.admitsRequest(request)) {
        denied(response, 403);
        return;
      }
      const token = browser.cookies.read("session", request.rawHeaders);
      const session = token === null ? null : await resolveSession(token);
      if (!token || !session) {
        denied(response, 401);
        return;
      }
      const digest = readWebSessionDigest(token);
      if (!digest) {
        denied(response, 401);
        return;
      }
      try {
        if (
          request.url === "/api/v1/session/oauth-grants" &&
          request.method === "GET"
        ) {
          const items = await consent.list(session.userId);
          if (
            !items ||
            (await resolveSession(token))?.userId !== session.userId
          ) {
            denied(response, 403);
            return;
          }
          response
            .writeHead(200, {
              "Cache-Control": "no-store",
              "Referrer-Policy": "no-referrer",
              "Content-Type": "application/json",
            })
            .end(JSON.stringify({ ...items, csrf: grantCsrf(digest) }));
          return;
        }
        if (
          request.url !== "/api/v1/session/oauth-grants/revoke" ||
          request.method !== "POST" ||
          browser.mutationClient(request) === null
        ) {
          denied(response, 403);
          return;
        }
        const input = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          512,
          z.strictObject({
            id: z.string().regex(/^[a-f0-9]{64}$/u),
            csrf: z.string().regex(/^[a-f0-9]{64}$/u),
          }),
        );
        if (
          input.kind !== "ok" ||
          !timingSafeEqual(
            Buffer.from(input.value.csrf),
            Buffer.from(grantCsrf(digest)),
          ) ||
          (await resolveSession(token))?.userId !== session.userId
        ) {
          denied(response, 403);
          return;
        }
        if (
          !(await consent.revokeReference(
            session.userId,
            input.value.id,
            digest,
          ))
        ) {
          denied(response, 409);
          return;
        }
        response
          .writeHead(204, {
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
          })
          .end();
      } finally {
        digest.fill(0);
      }
    }
    async function handleRequest(
      request: IncomingMessage,
      response: ServerResponse,
    ): Promise<boolean> {
      const target = request.url ?? "",
        method = request.method ?? "";
      const grantManagement =
        target === "/api/v1/session/oauth-grants" ||
        target === "/api/v1/session/oauth-grants/revoke";
      const isResource =
        target === "/mcp" ||
        target === "/.well-known/oauth-protected-resource/mcp";
      const isInteraction =
        target.startsWith(localPrivateInteractionPath) &&
        handle.test(target.slice(localPrivateInteractionPath.length));
      const authResume = localPrivateAuthorizationPath + "/";
      const issuerRoute =
        [
          "/.well-known/oauth-authorization-server",
          "/.well-known/openid-configuration",
          "/jwks",
          "/token",
          "/reg",
          localPrivateAuthorizationPath,
        ].includes(target) ||
        target.startsWith(localPrivateAuthorizationPath + "?") ||
        (target.startsWith(authResume) &&
          handle.test(target.slice(authResume.length)));
      if (!isResource && !isInteraction && !issuerRoute && !grantManagement)
        return false;
      if (closing || !admitsTransport(request)) {
        denied(response, closing ? 503 : 403);
        return true;
      }
      if (grantManagement) {
        await manageGrants(request, response);
        return true;
      }
      if (isResource) {
        await serveLocalMcpResource(request, response, origin, endpoint, {
          kind: "trusted-https-edge",
          proxyAddresses,
        });
        return true;
      }
      const origins = request.rawHeaders.flatMap((name, index) =>
        index % 2 === 0 && name.toLowerCase() === "origin"
          ? [request.rawHeaders[index + 1]]
          : [],
      );
      if (
        origins.length > 1 ||
        (origins.length === 1 && origins[0] !== origin.origin)
      ) {
        denied(response, 403);
        return true;
      }
      if (isInteraction) {
        if (!["GET", "POST"].includes(method)) {
          denied(response, 405);
          return true;
        }
        try {
          await interaction.handle(request, response);
        } catch {
          denied(response, 403);
        }
        return true;
      }
      const get = method === "GET" && target !== "/token" && target !== "/reg",
        post = method === "POST" && (target === "/token" || target === "/reg");
      if (!get && !post) {
        denied(response, 405);
        return true;
      }
      if (post) {
        const length = request.headers["content-length"],
          type = request.headers["content-type"];
        if (target === "/reg" && !policy.reserveRegistrationAttempt()) {
          denied(response, 429);
          return true;
        }
        if (
          request.headers["transfer-encoding"] !== undefined ||
          typeof length !== "string" ||
          !/^\d{1,4}$/u.test(length) ||
          Number(length) < 1 ||
          Number(length) > 4096 ||
          typeof type !== "string" ||
          !(
            target === "/reg"
              ? /^application\/json(?:;\s*charset=utf-8)?$/iu
              : /^application\/x-www-form-urlencoded(?:;\s*charset=utf-8)?$/iu
          ).test(type)
        ) {
          denied(response, 400);
          return true;
        }
      }
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Referrer-Policy", "no-referrer");
      try {
        await dispatch(request, response);
      } catch {
        denied(response, 503);
      }
      return true;
    }
    let closed = false;
    return Object.freeze({
      handleRequest,
      close() {
        if (closed) return;
        closed = true;
        closing = true;
        if (refreshTimer) clearInterval(refreshTimer);
        endpoint.close();
        upgradeDraftService?.close();
        interaction.close();
        consent.close();
        material.close();
      },
    });
  } catch (error) {
    closing = true;
    if (refreshTimer) clearInterval(refreshTimer);
    grants?.close();
    state.close();
    throw error;
  }
}
