import { createLocalMcpCalendarSubscriptions } from "../application/local-mcp-calendar-subscriptions.js";
import { createPrivateLibraryGrowth } from "../application/private-library-growth.js";
import { createPrivateDiagnosticReport } from "../application/private-diagnostic-report.js";
import { createPrivateSourceDiagnosticsGroup } from "../application/private-source-diagnostics-group.js";
import { createPrivateSourceIncidents } from "../application/private-source-incidents.js";
import { createPrivateSourceDiagnostics } from "../application/private-source-diagnostics.js";
import type { createActiveReleaseGrabWorkflow } from "../application/active-release-grab-workflow.js";
import type { VerifiedArrConnect } from "../application/verified-arr-status.js";
import { createPrivateMcpStatistics } from "../application/private-mcp-statistics.js";
import {
  createLocalMcpSupervisionReader,
  createLocalMcpSupervisionAccess,
} from "../application/local-mcp-supervision.js";
import { createPrivateSystemHealth } from "../application/private-system-health.js";
import { createPrivateDownloadObservations } from "../application/private-download-observations.js";
import { createPrivateHealthHistory } from "../application/private-health-history.js";
import { createPrivateSchedulerInventory } from "../application/private-scheduler-inventory.js";
import { createPrivateCommandObservation } from "../application/private-command-observation.js";
import { createPrivateCommandJournal } from "../application/private-command-journal.js";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ServerResponse } from "node:http";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { Provider, errors } from "oidc-provider";
import {
  createLocalMcpLibraryTaste,
  createLocalMcpLibraryLists,
  createLocalMcpPersonalCalendar,
  createLocalMcpGroupedCalendar,
  createLocalMcpWatchCalendar,
  createLocalMcpLibraryWatch,
  createLocalMcpLibraryQualityGoals,
  createLocalMcpLibraryOverview,
  createLocalMcpMediaVersions,
  createLocalMcpLibrarySearch,
  createLocalMcpRecentlyAdded,
  createLocalMcpPersonalPreferenceReader,
  createLocalMcpPersonalPreferenceWriter,
  createLocalMcpAdminConsentCatalogue,
} from "../application/local-mcp-private-arr.js";
import { createLocalPrivateWebConsentRequests } from "../application/local-mcp-oauth-consent-requests.js";
import { startLocalPrivateOAuthRuntime } from "../http/local-private-oauth-runtime.js";

const trialConfig = z.strictObject({
  accountId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u),
  clientId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,59}$/u),
  redirectUri: z
    .string()
    .regex(/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/[A-Za-z0-9_/-]+$/u)
    .max(256),
  sourceIds: z
    .array(
      z.string().regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
    )
    .min(1)
    .max(2),
});
type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;

export function privateMcpTrialConfig(
  env: Readonly<Record<string, string | undefined>>,
) {
  const sources = env.ARRPILOT_PRIVATE_MCP_DRAFTS;
  if (!sources || sources.length > 90) return null;
  const parsed = trialConfig.safeParse({
    accountId: env.ARRPILOT_PRIVATE_MCP_ACCOUNT,
    clientId: env.ARRPILOT_PRIVATE_MCP_CLIENT,
    redirectUri: env.ARRPILOT_PRIVATE_MCP_CALLBACK,
    sourceIds: sources.split(","),
  });
  return parsed.success ? parsed.data : null;
}

type Catalogue = Parameters<typeof createLocalMcpAdminConsentCatalogue>[0];
type Trial = NonNullable<ReturnType<typeof privateMcpTrialConfig>>;

/** Trusted in-process qualification only. There is deliberately no
 * environment/CLI switch that would self-qualify a personal source. */
export type LocalReleaseGrabQualification = {
  available: () => boolean;
  readConnect?: VerifiedArrConnect;
  writeConnect?: NonNullable<
    Parameters<typeof createActiveReleaseGrabWorkflow>[0]["connect"]
  >;
};

/** Workshop only: selected drafts with a matching owner, address and key
 * are read by the existing verified channel. No configuration is persisted. */
export async function startLocalPrivateMcpTrial(
  trial: Trial,
  inspection: Catalogue & { store: Lease },
  webOrigin: string,
  activeSources = false,
  systemRuntime?: Parameters<typeof createPrivateSystemHealth>[1],
  monitoringAutomationAvailable?: () => boolean,
  releaseGrabQualification?: LocalReleaseGrabQualification,
  releaseGrabFingerprints?: NonNullable<
    Parameters<typeof createActiveReleaseGrabWorkflow>[0]["fingerprints"]
  >,
  qualityGoalSchedulerAvailable?: () => boolean,
) {
  async function isKnownAccount(id: string) {
    if (id !== trial.accountId) return false;
    const result = await inspection.store.readAdministratorInstallation(id);
    return (
      result.state === "available" &&
      result.report.administrator === "configured" &&
      result.report.secondFactor === "confirmed"
    );
  }
  if (!(await isKnownAccount(trial.accountId)))
    throw new Error("The trial requires a configured local administrator");
  const releaseGrabEnabled =
    activeSources && releaseGrabQualification?.available() === true;
  let runtime:
    Awaited<ReturnType<typeof startLocalPrivateOAuthRuntime>> | undefined;
  const catalogue = createLocalMcpAdminConsentCatalogue(
    inspection,
    trial.sourceIds,
    ({ token }) => runtime?.revalidate(token) ?? Promise.resolve(null),
    true,
    activeSources ? createPrivateCommandJournal(inspection.store) : undefined,
    activeSources
      ? createPrivateCommandObservation(
          inspection,
          inspection.store,
          releaseGrabFingerprints,
        )
      : undefined,
    activeSources ? inspection.store : undefined,
    undefined,
    activeSources
      ? createPrivateSchedulerInventory(inspection.store)
      : undefined,
    activeSources ? createPrivateHealthHistory(inspection.store) : undefined,
    activeSources ? isKnownAccount : undefined,
    activeSources ? inspection.store : undefined,
    undefined,
    activeSources ? inspection.store : undefined,
    undefined,
    activeSources ? inspection.store : undefined,
    undefined,
    activeSources ? inspection.store : undefined,
    undefined,
    activeSources ? inspection.store : undefined,
    undefined,
    activeSources ? inspection.store : undefined,
    undefined,
    monitoringAutomationAvailable && activeSources
      ? {
          store: inspection.store,
          available: monitoringAutomationAvailable,
          qualityCutoffAvailable: monitoringAutomationAvailable,
        }
      : undefined,
    releaseGrabEnabled && releaseGrabQualification
      ? {
          store: inspection.store,
          available: releaseGrabQualification.available,
          ...(releaseGrabFingerprints
            ? { fingerprints: releaseGrabFingerprints }
            : {}),
          ...(releaseGrabQualification.writeConnect
            ? { connect: releaseGrabQualification.writeConnect }
            : {}),
        }
      : undefined,
    activeSources
      ? createPrivateDownloadObservations(inspection.store)
      : undefined,
    activeSources
      ? createPrivateSourceDiagnostics(inspection.store)
      : undefined,
    activeSources ? createPrivateSourceIncidents(inspection.store) : undefined,
    activeSources
      ? createPrivateSourceDiagnosticsGroup(inspection.store)
      : undefined,
    activeSources ? createPrivateDiagnosticReport(inspection.store) : undefined,
    activeSources ? createPrivateLibraryGrowth(inspection.store) : undefined,
  );
  try {
    const readScope = async (id: string) =>
      (await isKnownAccount(id)) ? catalogue.readScope(id) : null;
    const observed = await readScope(trial.accountId);
    if (!observed || observed.size !== trial.sourceIds.length)
      throw new Error(
        "The trial requires exact approved sources for this mode",
      );
    const readSystemHealth =
      activeSources && systemRuntime
        ? createLocalMcpSupervisionReader({
            consent: catalogue.consent,
            revalidate: ({ token }) =>
              runtime?.revalidate(token) ?? Promise.resolve(null),
            system: createPrivateSystemHealth(inspection.store, systemRuntime),
          })
        : undefined;
    const supervisionAccess = readSystemHealth
      ? createLocalMcpSupervisionAccess({
          consent: catalogue.consent,
          revalidate: ({ token }) =>
            runtime?.revalidate(token) ?? Promise.resolve(null),
        })
      : undefined;
    const statistics = createPrivateMcpStatistics(inspection.store);
    const pending = createLocalPrivateWebConsentRequests({
      readScope,
      enablePreferences: activeSources,
      enablePreferenceWrite: activeSources,
      enableTargetedSearch: activeSources,
      enableSupervision: readSystemHealth !== undefined,
      enableMediaSearch: activeSources,
      enableMediaAdd: activeSources,
      enableSeriesAdd: activeSources,
      enableSeriesMonitor: activeSources,
      enableSeriesPolicy: activeSources,
      enableSeasonPolicy: activeSources,
      enableMovieMonitor: activeSources,
      enableReleaseGrab: releaseGrabEnabled,
      readReleaseGrabScope: async (id) =>
        (await isKnownAccount(id)) ? catalogue.readReleaseGrabScope(id) : null,
      readMovieMonitoringScope: async (id) =>
        (await isKnownAccount(id))
          ? catalogue.readMovieMonitoringScope(id)
          : null,
      readEpisodeMonitoringScope: async (id) =>
        (await isKnownAccount(id))
          ? catalogue.readEpisodeMonitoringScope(id)
          : null,
      readSeriesMonitoringPolicyScope: async (id) =>
        (await isKnownAccount(id))
          ? catalogue.readSeriesMonitoringPolicyScope(id)
          : null,
      readSeasonMonitoringPolicyScope: async (id) =>
        (await isKnownAccount(id))
          ? catalogue.readSeasonMonitoringPolicyScope(id)
          : null,
      readSeriesAdditionScope: async (id) =>
        (await isKnownAccount(id))
          ? catalogue.readSeriesAdditionScope(id)
          : null,
      readMediaAdditionScope: async (id) =>
        (await isKnownAccount(id))
          ? catalogue.readMediaAdditionScope(id)
          : null,
      readMediaSearchScope: async (id) =>
        (await isKnownAccount(id)) ? catalogue.readMediaSearchScope(id) : null,
      readTargetedScope: async (id) =>
        (await isKnownAccount(id)) ? catalogue.readTargetedScope(id) : null,
    });
    runtime = await startLocalPrivateOAuthRuntime({
      ...trial,
      pending,
      approvals: catalogue.consent,
      isKnownAccount,
      createProvider: (authority, configuration) =>
        new Provider(authority, configuration),
      invalidResource: () =>
        new errors.InvalidTarget("Unknown private resource"),
      invalidToken: () =>
        new OAuthError(OAuthErrorCode.InvalidToken, "Invalid access token"),
      readPage: catalogue.readPage,
      readEpisodes: catalogue.readPage.readEpisodes,
      readSeasonCalendar: catalogue.readPage.readSeasonCalendar,
      readMixedAgenda: catalogue.readPage.readMixedAgenda,
      readMixedCatalogue: catalogue.readPage.readMixedCatalogue,
      readWorkCatalogue: catalogue.readPage.readWorkCatalogue,
      readSonarrCalendar: catalogue.readPage.readSonarrCalendar,
      readDestination: catalogue.readPage.readDestination,
      readQueue: catalogue.readPage.readQueue,
      readHistory: catalogue.readPage.readHistory,
      readWanted: catalogue.readPage.readWanted,
      readQualityProfiles: catalogue.readPage.readQualityProfiles,
      ...(activeSources
        ? {
            readMonitoringSummary: catalogue.readPage.readMonitoringSummary,
            readDownloadDiagnostics: catalogue.readPage.readDownloadDiagnostics,
            readRadarrCollections: catalogue.readPage.readRadarrCollections,
            readRadarrLookup: catalogue.readPage.readRadarrLookup,
            readSonarrLookup: catalogue.readPage.readSonarrLookup,
            readRadarrMoviePreparation:
              catalogue.readPage.readRadarrMoviePreparation,
            readSonarrSeriesPreparation:
              catalogue.readPage.readSonarrSeriesPreparation,
            prepareMovieAddition: catalogue.readPage.prepareMovieAddition,
            executeMovieAddition: catalogue.readPage.executeMovieAddition,
            prepareMovieAdditionBatch:
              catalogue.readPage.prepareMovieAdditionBatch,
            executeMovieAdditionBatch:
              catalogue.readPage.executeMovieAdditionBatch,
            readMovieAdditionBatchReceipts:
              catalogue.readPage.readMovieAdditionBatchReceipts,
            readMovieAdditionReceipt:
              catalogue.readPage.readMovieAdditionReceipt,
            reconcileMovieAdditionReceipt:
              catalogue.readPage.reconcileMovieAdditionReceipt,
            prepareSeriesAddition: catalogue.readPage.prepareSeriesAddition,
            prepareSeriesAdditionBatch:
              catalogue.readPage.prepareSeriesAdditionBatch,
            executeSeriesAdditionBatch:
              catalogue.readPage.executeSeriesAdditionBatch,
            readSeriesAdditionBatchReceipts:
              catalogue.readPage.readSeriesAdditionBatchReceipts,
            executeSeriesAddition: catalogue.readPage.executeSeriesAddition,
            readSeriesAdditionReceipt:
              catalogue.readPage.readSeriesAdditionReceipt,
            reconcileSeriesAdditionReceipt:
              catalogue.readPage.reconcileSeriesAdditionReceipt,
            inspectEpisodeMonitoring:
              catalogue.readPage.inspectEpisodeMonitoring,
            readEpisodeMonitoringHistory:
              catalogue.readPage.readEpisodeMonitoringHistory,
            prepareEpisodeMonitoringUndo:
              catalogue.readPage.prepareEpisodeMonitoringUndo,
            executeEpisodeMonitoringUndo:
              catalogue.readPage.executeEpisodeMonitoringUndo,
            prepareEpisodeMonitoring:
              catalogue.readPage.prepareEpisodeMonitoring,
            executeEpisodeMonitoring:
              catalogue.readPage.executeEpisodeMonitoring,
            readEpisodeMonitoringReceipt:
              catalogue.readPage.readEpisodeMonitoringReceipt,
            reconcileEpisodeMonitoringReceipt:
              catalogue.readPage.reconcileEpisodeMonitoringReceipt,
            inspectSeriesMonitoringPolicy:
              catalogue.readPage.inspectSeriesMonitoringPolicy,
            readSeriesMonitoringPolicyHistory:
              catalogue.readPage.readSeriesMonitoringPolicyHistory,
            prepareSeriesMonitoringPolicyUndo:
              catalogue.readPage.prepareSeriesMonitoringPolicyUndo,
            executeSeriesMonitoringPolicyUndo:
              catalogue.readPage.executeSeriesMonitoringPolicyUndo,
            prepareSeriesMonitoringPolicy:
              catalogue.readPage.prepareSeriesMonitoringPolicy,
            executeSeriesMonitoringPolicy:
              catalogue.readPage.executeSeriesMonitoringPolicy,
            readSeriesMonitoringPolicyReceipt:
              catalogue.readPage.readSeriesMonitoringPolicyReceipt,
            reconcileSeriesMonitoringPolicyReceipt:
              catalogue.readPage.reconcileSeriesMonitoringPolicyReceipt,
            inspectSeasonMonitoringPolicy:
              catalogue.readPage.inspectSeasonMonitoringPolicy,
            readSeasonMonitoringPolicyHistory:
              catalogue.readPage.readSeasonMonitoringPolicyHistory,
            prepareSeasonMonitoringPolicyUndo:
              catalogue.readPage.prepareSeasonMonitoringPolicyUndo,
            executeSeasonMonitoringPolicyUndo:
              catalogue.readPage.executeSeasonMonitoringPolicyUndo,
            prepareSeasonMonitoringPolicy:
              catalogue.readPage.prepareSeasonMonitoringPolicy,
            executeSeasonMonitoringPolicy:
              catalogue.readPage.executeSeasonMonitoringPolicy,
            readSeasonMonitoringPolicyReceipt:
              catalogue.readPage.readSeasonMonitoringPolicyReceipt,
            reconcileSeasonMonitoringPolicyReceipt:
              catalogue.readPage.reconcileSeasonMonitoringPolicyReceipt,
            inspectMovieMonitoring: catalogue.readPage.inspectMovieMonitoring,
            ...(monitoringAutomationAvailable
              ? { monitoringRule: catalogue.readPage.monitoringRule }
              : {}),
            prepareEpisodeMode: catalogue.readPage.prepareEpisodeMode,
            executeEpisodeMode: catalogue.readPage.executeEpisodeMode,
            cancelEpisodeMode: catalogue.readPage.cancelEpisodeMode,
            prepareEpisodeMonitoringBatch:
              catalogue.readPage.prepareEpisodeMonitoringBatch,
            executeEpisodeMonitoringBatch:
              catalogue.readPage.executeEpisodeMonitoringBatch,
            readEpisodeMonitoringBatchReceipts:
              catalogue.readPage.readEpisodeMonitoringBatchReceipts,
            cancelEpisodeMonitoringBatch:
              catalogue.readPage.cancelEpisodeMonitoringBatch,
            prepareMovieMonitoringBatch:
              catalogue.readPage.prepareMovieMonitoringBatch,
            executeMovieMonitoringBatch:
              catalogue.readPage.executeMovieMonitoringBatch,
            readMovieMonitoringBatchReceipts:
              catalogue.readPage.readMovieMonitoringBatchReceipts,
            cancelMovieMonitoringBatch:
              catalogue.readPage.cancelMovieMonitoringBatch,

            readMovieMonitoringHistory:
              catalogue.readPage.readMovieMonitoringHistory,
            prepareMovieMonitoringUndo:
              catalogue.readPage.prepareMovieMonitoringUndo,
            prepareMovieMonitoring: catalogue.readPage.prepareMovieMonitoring,
            executeMovieMonitoring: catalogue.readPage.executeMovieMonitoring,
            readMovieMonitoringReceipt:
              catalogue.readPage.readMovieMonitoringReceipt,
            reconcileMovieMonitoringReceipt:
              catalogue.readPage.reconcileMovieMonitoringReceipt,
            libraryTaste: createLocalMcpLibraryTaste(
              inspection,
              {
                readConsent: catalogue.consent.read,
                revalidate: ({ token }) =>
                  runtime?.revalidate(token) ?? Promise.resolve(null),
              },
              catalogue.consent,
            ),
            libraryLists: createLocalMcpLibraryLists(
              inspection,
              {
                readConsent: catalogue.consent.read,
                revalidate: ({ token }) =>
                  runtime?.revalidate(token) ?? Promise.resolve(null),
              },
              catalogue.consent,
            ),
            recentlyAdded: createLocalMcpRecentlyAdded(inspection, {
              readConsent: catalogue.consent.read,
              revalidate: ({ token }) =>
                runtime?.revalidate(token) ?? Promise.resolve(null),
            }),
            librarySearch: createLocalMcpLibrarySearch(inspection, {
              readConsent: catalogue.consent.read,
              revalidate: ({ token }) =>
                runtime?.revalidate(token) ?? Promise.resolve(null),
            }),
            mediaVersions: createLocalMcpMediaVersions(inspection, {
              readConsent: catalogue.consent.read,
              revalidate: ({ token }) =>
                runtime?.revalidate(token) ?? Promise.resolve(null),
            }),
            libraryOverview: createLocalMcpLibraryOverview(inspection, {
              readConsent: catalogue.consent.read,
              revalidate: ({ token }) =>
                runtime?.revalidate(token) ?? Promise.resolve(null),
            }),
            calendarSubscriptions: createLocalMcpCalendarSubscriptions(
              inspection,
              {
                readConsent: catalogue.consent.read,
                revalidate: ({ token }) =>
                  runtime?.revalidate(token) ?? Promise.resolve(null),
              },
              catalogue.consent,
            ),
            readWatchCalendar: createLocalMcpWatchCalendar(inspection, {
              readConsent: catalogue.consent.read,
              revalidate: ({ token }) =>
                runtime?.revalidate(token) ?? Promise.resolve(null),
            }),
            readGroupedCalendar: createLocalMcpGroupedCalendar(inspection, {
              readConsent: catalogue.consent.read,
              revalidate: ({ token }) =>
                runtime?.revalidate(token) ?? Promise.resolve(null),
            }),
            readPersonalCalendar: createLocalMcpPersonalCalendar(inspection, {
              readConsent: catalogue.consent.read,
              revalidate: ({ token }) =>
                runtime?.revalidate(token) ?? Promise.resolve(null),
            }),
            libraryQualityGoals: createLocalMcpLibraryQualityGoals(
              {
                ...inspection,
                ...(qualityGoalSchedulerAvailable
                  ? { qualityGoalSchedulerAvailable }
                  : {}),
              },
              {
                readConsent: catalogue.consent.read,
                revalidate: ({ token }) =>
                  runtime?.revalidate(token) ?? Promise.resolve(null),
              },
              catalogue.consent,
            ),
            libraryWatch: createLocalMcpLibraryWatch(
              inspection,
              {
                readConsent: catalogue.consent.read,
                revalidate: ({ token }) =>
                  runtime?.revalidate(token) ?? Promise.resolve(null),
              },
              catalogue.consent,
            ),
            readPersonalPreference: createLocalMcpPersonalPreferenceReader(
              inspection,
              {
                readConsent: catalogue.consent.read,
                revalidate: ({ token }) =>
                  runtime?.revalidate(token) ?? Promise.resolve(null),
              },
            ),
            writePersonalPreference: createLocalMcpPersonalPreferenceWriter(
              inspection,
              {
                readConsent: catalogue.consent.read,
                revalidate: ({ token }) =>
                  runtime?.revalidate(token) ?? Promise.resolve(null),
              },
              catalogue.consent,
            ),
            readCommandJournal: catalogue.readPage.readCommandJournal,
            readSchedulerInventory: catalogue.readPage.readSchedulerInventory,
            readHealthHistory: catalogue.readPage.readHealthHistory,
            readSourceDiagnostics: catalogue.readPage.readSourceDiagnostics,
            readSourceDiagnosticsGroup:
              catalogue.readPage.readSourceDiagnosticsGroup,
            readDiagnosticReport: catalogue.readPage.readDiagnosticReport,
            readSourceIncidents: catalogue.readPage.readSourceIncidents,
            readDownloadObservations:
              catalogue.readPage.readDownloadObservations,
            readLibraryGrowth: catalogue.readPage.readLibraryGrowth,
            readCommandStatus: catalogue.readPage.readCommandStatus,
            reconcileCommandReceipt: catalogue.readPage.reconcileCommandReceipt,
            executeTargetedSearch: catalogue.readPage.executeTargetedSearch,
            executeTargetedBatch: catalogue.readPage.executeTargetedBatch,
          }
        : {}),
      readMediaEvidence: catalogue.readPage.readMediaEvidence,
      readReleases: catalogue.readPage.readReleases,
      ...(releaseGrabEnabled
        ? {
            enableReleaseGrab: true,
            executeReleaseGrab: catalogue.readPage.executeReleaseGrab,
          }
        : {}),
      readQueuePair: catalogue.readPage.readQueuePair,
      ...(readSystemHealth ? { readSystemHealth } : {}),
      ...(supervisionAccess
        ? {
            readMcpStatistics: (auth, input, signal) =>
              supervisionAccess(auth, signal, (actor, digest, permission) =>
                statistics(actor, digest, input, permission),
              ),
            recordToolObservation: inspection.store.recordMcpToolObservation,
          }
        : {}),
      onPending(handle, response) {
        showConsentLink(webOrigin, handle, response);
      },
    });
    return { ...runtime, pending };
  } catch (error) {
    catalogue.consent.close();
    throw error;
  }
}

function showConsentLink(
  webOrigin: string,
  handle: string,
  response: ServerResponse,
) {
  const web = new URL(webOrigin);
  if (
    web.hostname !== "localhost" ||
    web.origin !== webOrigin ||
    web.protocol !== "http:" ||
    !web.port ||
    !/^[a-f0-9]{32}$/u.test(handle)
  )
    throw new Error("Invalid private Web consent address");
  const link = web.origin + "/login#oauth-consent=" + handle;
  response
    .writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy":
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    })
    .end(
      '<!doctype html><html lang="fr"><meta charset="utf-8"><title>Accès MCP local</title>' +
        "<h1>Autoriser la lecture locale</h1>" +
        '<p><a target="_blank" rel="noopener noreferrer" href="' +
        link +
        '">Ouvrir la demande dans ArrPilot</a></p>' +
        "<p>Après avoir accepté ou refusé dans le nouvel onglet, reviens ici et recharge cette page.</p></html>",
    );
}
