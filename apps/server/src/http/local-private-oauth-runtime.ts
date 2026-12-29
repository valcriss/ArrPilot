import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { OAuthTokenVerifier } from "@modelcontextprotocol/server";
import {
  createLocalPrivateOAuthProviderConfig,
  createLocalPrivateOAuthTokenReader,
  localPrivateAuthorizationPath,
  localPrivateInteractionPath,
} from "../application/local-private-oauth-provider.js";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
import { startLocalMcpPrivateCatalogueListener } from "./local-mcp-private-catalogue-listener.js";
import { createLocalPrivateOAuthInteraction } from "./local-private-oauth-interaction.js";
import type { ProxyMcpRehearsal } from "./proxy-mcp-rehearsal.js";

type Provider = Parameters<
  typeof createLocalPrivateOAuthInteraction
>[0]["provider"] & {
  callback: () => (req: IncomingMessage, res: ServerResponse) => unknown;
  AccessToken: {
    find: Parameters<typeof createLocalPrivateOAuthTokenReader>[0]["findToken"];
  };
};
type Configuration = ReturnType<
  typeof createLocalPrivateOAuthProviderConfig
>["configuration"];
type Interaction = Omit<
  Parameters<typeof createLocalPrivateOAuthInteraction>[0],
  "provider" | "resource" | "now"
>;
type Endpoint = Parameters<typeof createLocalMcpPrivateCatalogueEndpoint>[0];

const host = "127.0.0.1";
const handlePattern = /^[A-Za-z0-9_-]{1,128}$/u;

function allowsIssuerRequest(request: IncomingMessage, issuer: URL) {
  if (
    request.socket.localAddress !== host ||
    request.socket.remoteAddress !== host ||
    request.socket.localPort !== Number(issuer.port)
  )
    return false;
  const seen = new Set<string>();
  for (let i = 0; i < request.rawHeaders.length; i += 2) {
    const name = request.rawHeaders[i]!.toLowerCase();
    const value = request.rawHeaders[i + 1]!;
    if (
      seen.has(name) ||
      name === "forwarded" ||
      name === "via" ||
      name === "x-real-ip" ||
      name.startsWith("x-forwarded-") ||
      (name === "host" && value !== issuer.host) ||
      (name === "origin" && value !== issuer.origin)
    )
      return false;
    seen.add(name);
  }
  return seen.has("host");
}

export type LocalPrivateOAuthRuntimeOptions = Interaction & {
  isKnownAccount: (id: string) => Promise<boolean>;
  invalidResource: () => Error;
  invalidToken: () => Error;
  createProvider: (issuer: string, configuration: Configuration) => Provider;
  readPage: Endpoint["readPage"];
  readEpisodes?: NonNullable<Endpoint["readEpisodes"]>;
  readMonitoringSummary?: NonNullable<Endpoint["readMonitoringSummary"]>;
  readMixedAgenda?: NonNullable<Endpoint["readMixedAgenda"]>;
  readPersonalCalendar?: NonNullable<Endpoint["readPersonalCalendar"]>;
  readGroupedCalendar?: NonNullable<Endpoint["readGroupedCalendar"]>;
  readWatchCalendar?: NonNullable<Endpoint["readWatchCalendar"]>;
  readMixedCatalogue?: NonNullable<Endpoint["readMixedCatalogue"]>;
  readWorkCatalogue?: NonNullable<Endpoint["readWorkCatalogue"]>;
  readSonarrCalendar?: NonNullable<Endpoint["readSonarrCalendar"]>;
  readSeasonCalendar?: NonNullable<Endpoint["readSeasonCalendar"]>;
  readDestination?: NonNullable<Endpoint["readDestination"]>;
  readQueue?: NonNullable<Endpoint["readQueue"]>;
  readHistory?: NonNullable<Endpoint["readHistory"]>;
  readDownloadDiagnostics?: NonNullable<Endpoint["readDownloadDiagnostics"]>;
  readWanted?: NonNullable<Endpoint["readWanted"]>;
  readQualityProfiles?: NonNullable<Endpoint["readQualityProfiles"]>;
  readHealthHistory?: NonNullable<Endpoint["readHealthHistory"]>;
  readSystemHealth?: NonNullable<Endpoint["readSystemHealth"]>;
  readMcpStatistics?: NonNullable<Endpoint["readMcpStatistics"]>;
  recordToolObservation?: NonNullable<Endpoint["recordToolObservation"]>;
  readDownloadObservations?: NonNullable<Endpoint["readDownloadObservations"]>;
  readLibraryGrowth?: NonNullable<Endpoint["readLibraryGrowth"]>;
  readSourceDiagnostics?: NonNullable<Endpoint["readSourceDiagnostics"]>;
  readDiagnosticReport?: NonNullable<Endpoint["readDiagnosticReport"]>;
  readSourceDiagnosticsGroup?: NonNullable<
    Endpoint["readSourceDiagnosticsGroup"]
  >;
  readSourceIncidents?: NonNullable<Endpoint["readSourceIncidents"]>;
  readSchedulerInventory?: NonNullable<Endpoint["readSchedulerInventory"]>;
  readCommandJournal?: NonNullable<Endpoint["readCommandJournal"]>;
  readCommandStatus?: NonNullable<Endpoint["readCommandStatus"]>;
  readMediaEvidence?: NonNullable<Endpoint["readMediaEvidence"]>;
  readReleases?: NonNullable<Endpoint["readReleases"]>;
  executeReleaseGrab?: NonNullable<Endpoint["executeReleaseGrab"]>;
  readRadarrLookup?: NonNullable<Endpoint["readRadarrLookup"]>;
  readRadarrCollections?: NonNullable<Endpoint["readRadarrCollections"]>;
  readSonarrLookup?: NonNullable<Endpoint["readSonarrLookup"]>;
  readRadarrMoviePreparation?: NonNullable<
    Endpoint["readRadarrMoviePreparation"]
  >;
  readSonarrSeriesPreparation?: NonNullable<
    Endpoint["readSonarrSeriesPreparation"]
  >;
  prepareMovieAddition?: NonNullable<Endpoint["prepareMovieAddition"]>;
  executeMovieAddition?: NonNullable<Endpoint["executeMovieAddition"]>;
  prepareMovieAdditionBatch?: NonNullable<
    Endpoint["prepareMovieAdditionBatch"]
  >;
  executeMovieAdditionBatch?: NonNullable<
    Endpoint["executeMovieAdditionBatch"]
  >;
  readMovieAdditionBatchReceipts?: NonNullable<
    Endpoint["readMovieAdditionBatchReceipts"]
  >;
  readMovieAdditionReceipt?: NonNullable<Endpoint["readMovieAdditionReceipt"]>;
  reconcileMovieAdditionReceipt?: NonNullable<
    Endpoint["reconcileMovieAdditionReceipt"]
  >;
  prepareSeriesAddition?: NonNullable<Endpoint["prepareSeriesAddition"]>;
  prepareSeriesAdditionBatch?: NonNullable<
    Endpoint["prepareSeriesAdditionBatch"]
  >;
  executeSeriesAdditionBatch?: NonNullable<
    Endpoint["executeSeriesAdditionBatch"]
  >;
  readSeriesAdditionBatchReceipts?: NonNullable<
    Endpoint["readSeriesAdditionBatchReceipts"]
  >;
  executeSeriesAddition?: NonNullable<Endpoint["executeSeriesAddition"]>;
  readSeriesAdditionReceipt?: NonNullable<
    Endpoint["readSeriesAdditionReceipt"]
  >;
  reconcileSeriesAdditionReceipt?: NonNullable<
    Endpoint["reconcileSeriesAdditionReceipt"]
  >;
  inspectEpisodeMonitoring?: NonNullable<Endpoint["inspectEpisodeMonitoring"]>;
  readEpisodeMonitoringHistory?: NonNullable<
    Endpoint["readEpisodeMonitoringHistory"]
  >;
  prepareEpisodeMonitoringUndo?: NonNullable<
    Endpoint["prepareEpisodeMonitoringUndo"]
  >;
  executeEpisodeMonitoringUndo?: NonNullable<
    Endpoint["executeEpisodeMonitoringUndo"]
  >;
  prepareEpisodeMonitoring?: NonNullable<Endpoint["prepareEpisodeMonitoring"]>;
  executeEpisodeMonitoring?: NonNullable<Endpoint["executeEpisodeMonitoring"]>;
  readEpisodeMonitoringReceipt?: NonNullable<
    Endpoint["readEpisodeMonitoringReceipt"]
  >;
  reconcileEpisodeMonitoringReceipt?: NonNullable<
    Endpoint["reconcileEpisodeMonitoringReceipt"]
  >;
  inspectSeriesMonitoringPolicy?: NonNullable<
    Endpoint["inspectSeriesMonitoringPolicy"]
  >;
  readSeriesMonitoringPolicyHistory?: NonNullable<
    Endpoint["readSeriesMonitoringPolicyHistory"]
  >;
  prepareSeriesMonitoringPolicyUndo?: NonNullable<
    Endpoint["prepareSeriesMonitoringPolicyUndo"]
  >;
  executeSeriesMonitoringPolicyUndo?: NonNullable<
    Endpoint["executeSeriesMonitoringPolicyUndo"]
  >;
  prepareSeriesMonitoringPolicy?: NonNullable<
    Endpoint["prepareSeriesMonitoringPolicy"]
  >;
  executeSeriesMonitoringPolicy?: NonNullable<
    Endpoint["executeSeriesMonitoringPolicy"]
  >;
  readSeriesMonitoringPolicyReceipt?: NonNullable<
    Endpoint["readSeriesMonitoringPolicyReceipt"]
  >;
  reconcileSeriesMonitoringPolicyReceipt?: NonNullable<
    Endpoint["reconcileSeriesMonitoringPolicyReceipt"]
  >;
  inspectSeasonMonitoringPolicy?: NonNullable<
    Endpoint["inspectSeasonMonitoringPolicy"]
  >;
  readSeasonMonitoringPolicyHistory?: NonNullable<
    Endpoint["readSeasonMonitoringPolicyHistory"]
  >;
  prepareSeasonMonitoringPolicyUndo?: NonNullable<
    Endpoint["prepareSeasonMonitoringPolicyUndo"]
  >;
  executeSeasonMonitoringPolicyUndo?: NonNullable<
    Endpoint["executeSeasonMonitoringPolicyUndo"]
  >;
  prepareSeasonMonitoringPolicy?: NonNullable<
    Endpoint["prepareSeasonMonitoringPolicy"]
  >;
  executeSeasonMonitoringPolicy?: NonNullable<
    Endpoint["executeSeasonMonitoringPolicy"]
  >;
  readSeasonMonitoringPolicyReceipt?: NonNullable<
    Endpoint["readSeasonMonitoringPolicyReceipt"]
  >;
  reconcileSeasonMonitoringPolicyReceipt?: NonNullable<
    Endpoint["reconcileSeasonMonitoringPolicyReceipt"]
  >;
  inspectMovieMonitoring?: NonNullable<Endpoint["inspectMovieMonitoring"]>;
  monitoringRule?: NonNullable<Endpoint["monitoringRule"]>;
  prepareEpisodeMode?: NonNullable<Endpoint["prepareEpisodeMode"]>;
  executeEpisodeMode?: NonNullable<Endpoint["executeEpisodeMode"]>;
  cancelEpisodeMode?: NonNullable<Endpoint["cancelEpisodeMode"]>;
  prepareEpisodeMonitoringBatch?: NonNullable<
    Endpoint["prepareEpisodeMonitoringBatch"]
  >;
  executeEpisodeMonitoringBatch?: NonNullable<
    Endpoint["executeEpisodeMonitoringBatch"]
  >;
  readEpisodeMonitoringBatchReceipts?: NonNullable<
    Endpoint["readEpisodeMonitoringBatchReceipts"]
  >;
  cancelEpisodeMonitoringBatch?: NonNullable<
    Endpoint["cancelEpisodeMonitoringBatch"]
  >;
  prepareMovieMonitoringBatch?: NonNullable<
    Endpoint["prepareMovieMonitoringBatch"]
  >;
  executeMovieMonitoringBatch?: NonNullable<
    Endpoint["executeMovieMonitoringBatch"]
  >;
  readMovieMonitoringBatchReceipts?: NonNullable<
    Endpoint["readMovieMonitoringBatchReceipts"]
  >;
  cancelMovieMonitoringBatch?: NonNullable<
    Endpoint["cancelMovieMonitoringBatch"]
  >;

  readMovieMonitoringHistory?: NonNullable<
    Endpoint["readMovieMonitoringHistory"]
  >;
  prepareMovieMonitoringUndo?: NonNullable<
    Endpoint["prepareMovieMonitoringUndo"]
  >;
  prepareMovieMonitoring?: NonNullable<Endpoint["prepareMovieMonitoring"]>;
  executeMovieMonitoring?: NonNullable<Endpoint["executeMovieMonitoring"]>;
  readMovieMonitoringReceipt?: NonNullable<
    Endpoint["readMovieMonitoringReceipt"]
  >;
  reconcileMovieMonitoringReceipt?: NonNullable<
    Endpoint["reconcileMovieMonitoringReceipt"]
  >;
  readQueuePair?: NonNullable<Endpoint["readQueuePair"]>;
  libraryTaste?: NonNullable<Endpoint["libraryTaste"]>;
  libraryLists?: NonNullable<Endpoint["libraryLists"]>;
  libraryWatch?: NonNullable<Endpoint["libraryWatch"]>;
  libraryQualityGoals?: NonNullable<Endpoint["libraryQualityGoals"]>;
  calendarSubscriptions?: NonNullable<Endpoint["calendarSubscriptions"]>;
  libraryOverview?: NonNullable<Endpoint["libraryOverview"]>;
  mediaVersions?: NonNullable<Endpoint["mediaVersions"]>;
  librarySearch?: NonNullable<Endpoint["librarySearch"]>;
  recentlyAdded?: NonNullable<Endpoint["recentlyAdded"]>;
  readPersonalPreference?: NonNullable<Endpoint["readPersonalPreference"]>;
  writePersonalPreference?: NonNullable<Endpoint["writePersonalPreference"]>;
  executeTargetedSearch?: NonNullable<Endpoint["executeTargetedSearch"]>;
  executeTargetedBatch?: NonNullable<Endpoint["executeTargetedBatch"]>;
  reconcileCommandReceipt?: NonNullable<Endpoint["reconcileCommandReceipt"]>;
};

type ResourceLifetime = { close: () => Promise<void> };
type ProxiedRehearsalResource = Readonly<{
  origin: string;
  // The caller starts the existing trusted-proxy MCP adapter and owns the edge.
  start: (capabilities: ProxyMcpRehearsal) => Promise<ResourceLifetime>;
}>;

/** Exact loopback issuer and read-only resource; no provider route registered
 * in the installation's shared server. The caller owns consent and leases. */
export async function startLocalPrivateOAuthRuntime(
  options: LocalPrivateOAuthRuntimeOptions,
  proxy?: ProxiedRehearsalResource,
) {
  const enableReleaseGrab =
    options.enableReleaseGrab === true &&
    !!options.executeReleaseGrab &&
    !!options.readReleases &&
    !!options.readCommandJournal;
  if (
    (options.enableReleaseGrab || options.executeReleaseGrab) &&
    !enableReleaseGrab
  )
    throw Error(
      "Release grab requires explicit local opt-in, consultative search and command journal",
    );
  if (proxy && enableReleaseGrab)
    throw Error("Release grab qualification is local only");
  if (
    (options.writePersonalPreference || options.executeTargetedSearch) &&
    !options.readPersonalPreference
  )
    throw new Error("Personal write requires read consent");
  if (
    (options.reconcileCommandReceipt || options.executeTargetedBatch) &&
    !options.executeTargetedSearch
  )
    throw new Error(
      "Targeted reconciliation requires the local targeted-search scope",
    );
  if (
    proxy &&
    (options.readRadarrCollections ||
      options.readRadarrLookup ||
      options.readSonarrLookup ||
      options.readRadarrMoviePreparation ||
      options.readSonarrSeriesPreparation ||
      options.prepareMovieAddition ||
      options.executeMovieAddition ||
      options.prepareMovieAdditionBatch ||
      options.executeMovieAdditionBatch ||
      options.readMovieAdditionBatchReceipts ||
      options.readMovieAdditionReceipt ||
      options.reconcileMovieAdditionReceipt ||
      options.prepareSeriesAdditionBatch ||
      options.executeSeriesAdditionBatch ||
      options.readSeriesAdditionBatchReceipts ||
      options.prepareSeriesAddition ||
      options.executeSeriesAddition ||
      options.readSeriesAdditionReceipt ||
      options.reconcileSeriesAdditionReceipt ||
      options.inspectEpisodeMonitoring ||
      options.readEpisodeMonitoringHistory ||
      options.prepareEpisodeMonitoringUndo ||
      options.executeEpisodeMonitoringUndo ||
      options.prepareEpisodeMonitoring ||
      options.executeEpisodeMonitoring ||
      options.readEpisodeMonitoringReceipt ||
      options.reconcileEpisodeMonitoringReceipt ||
      options.inspectSeriesMonitoringPolicy ||
      options.readSeriesMonitoringPolicyHistory ||
      options.prepareSeriesMonitoringPolicyUndo ||
      options.executeSeriesMonitoringPolicyUndo ||
      options.prepareSeriesMonitoringPolicy ||
      options.executeSeriesMonitoringPolicy ||
      options.readSeriesMonitoringPolicyReceipt ||
      options.reconcileSeriesMonitoringPolicyReceipt ||
      options.inspectSeasonMonitoringPolicy ||
      options.readSeasonMonitoringPolicyHistory ||
      options.prepareSeasonMonitoringPolicyUndo ||
      options.executeSeasonMonitoringPolicyUndo ||
      options.prepareSeasonMonitoringPolicy ||
      options.executeSeasonMonitoringPolicy ||
      options.readSeasonMonitoringPolicyReceipt ||
      options.reconcileSeasonMonitoringPolicyReceipt ||
      options.inspectMovieMonitoring ||
      options.monitoringRule ||
      options.prepareEpisodeMode ||
      options.executeEpisodeMode ||
      options.cancelEpisodeMode ||
      options.prepareEpisodeMonitoringBatch ||
      options.executeEpisodeMonitoringBatch ||
      options.readEpisodeMonitoringBatchReceipts ||
      options.cancelEpisodeMonitoringBatch ||
      options.prepareMovieMonitoringBatch ||
      options.executeMovieMonitoringBatch ||
      options.readMovieMonitoringBatchReceipts ||
      options.cancelMovieMonitoringBatch ||
      options.readMovieMonitoringHistory ||
      options.prepareMovieMonitoringUndo ||
      options.prepareMovieMonitoring ||
      options.executeMovieMonitoring ||
      options.readMovieMonitoringReceipt ||
      options.reconcileMovieMonitoringReceipt ||
      options.readSystemHealth ||
      options.readMcpStatistics ||
      options.recordToolObservation ||
      options.libraryTaste ||
      options.libraryLists ||
      options.libraryWatch ||
      options.libraryQualityGoals ||
      options.calendarSubscriptions ||
      options.readPersonalCalendar ||
      options.readGroupedCalendar ||
      options.readWatchCalendar ||
      options.libraryOverview ||
      options.mediaVersions ||
      options.librarySearch ||
      options.recentlyAdded ||
      options.readPersonalPreference ||
      options.writePersonalPreference ||
      options.executeTargetedSearch ||
      options.reconcileCommandReceipt ||
      options.executeTargetedBatch)
  )
    throw new Error("Personal preference scope is local only");
  if (
    (options.libraryTaste ||
      options.libraryLists ||
      options.libraryWatch ||
      options.libraryQualityGoals ||
      options.calendarSubscriptions ||
      options.readPersonalCalendar ||
      options.readWatchCalendar) &&
    !options.readPersonalPreference
  )
    throw new Error(
      "Personal taste requires explicit local preference consent",
    );
  const enablePreferences = options.readPersonalPreference !== undefined;
  const enablePreferenceWrite = options.writePersonalPreference !== undefined;
  const enableTargetedSearch = options.executeTargetedSearch !== undefined;
  const enableSupervision = options.readSystemHealth !== undefined;
  const enableMediaSearch =
    options.readRadarrLookup !== undefined ||
    options.readSonarrLookup !== undefined;
  const enableMediaAdd = !!(
    options.prepareMovieAddition &&
    options.executeMovieAddition &&
    options.readMovieAdditionReceipt &&
    options.reconcileMovieAdditionReceipt
  );
  if (
    (options.prepareMovieAddition ||
      options.executeMovieAddition ||
      options.readMovieAdditionReceipt ||
      options.reconcileMovieAdditionReceipt) &&
    (!enableMediaAdd ||
      !options.readRadarrLookup ||
      !options.readRadarrMoviePreparation)
  )
    throw Error(
      "Movie addition requires complete independent capability and metadata scope",
    );
  const enableMovieBatch = !!(
    options.prepareMovieAdditionBatch &&
    options.executeMovieAdditionBatch &&
    options.readMovieAdditionBatchReceipts
  );
  if (
    (options.prepareMovieAdditionBatch ||
      options.executeMovieAdditionBatch ||
      options.readMovieAdditionBatchReceipts) &&
    (!enableMovieBatch || !enableMediaAdd)
  )
    throw Error(
      "Movie addition batch requires complete existing movie addition capability",
    );
  const enableSeriesAdd = !!(
    options.prepareSeriesAddition &&
    options.executeSeriesAddition &&
    options.readSeriesAdditionReceipt &&
    options.reconcileSeriesAdditionReceipt
  );
  if (
    (options.prepareSeriesAddition ||
      options.executeSeriesAddition ||
      options.readSeriesAdditionReceipt ||
      options.reconcileSeriesAdditionReceipt) &&
    (!enableSeriesAdd ||
      !options.readSonarrLookup ||
      !options.readSonarrSeriesPreparation)
  )
    throw Error(
      "Series addition requires complete independent capability and metadata scope",
    );
  const enableSeriesBatch = !!(
    options.prepareSeriesAdditionBatch &&
    options.executeSeriesAdditionBatch &&
    options.readSeriesAdditionBatchReceipts
  );
  if (
    (options.prepareSeriesAdditionBatch ||
      options.executeSeriesAdditionBatch ||
      options.readSeriesAdditionBatchReceipts) &&
    (!enableSeriesBatch || !enableSeriesAdd)
  )
    throw Error(
      "Series addition batch requires complete existing series addition capability",
    );
  const enableSeriesMonitor = !!(
    options.inspectEpisodeMonitoring &&
    options.prepareEpisodeMonitoring &&
    options.executeEpisodeMonitoring &&
    options.readEpisodeMonitoringReceipt &&
    options.reconcileEpisodeMonitoringReceipt
  );
  if (
    (options.inspectEpisodeMonitoring ||
      options.prepareEpisodeMonitoring ||
      options.executeEpisodeMonitoring ||
      options.readEpisodeMonitoringReceipt ||
      options.reconcileEpisodeMonitoringReceipt) &&
    !enableSeriesMonitor
  )
    throw Error(
      "Episode monitoring requires a complete independent capability",
    );
  const enableEpisodeHistory = !!(
    options.readEpisodeMonitoringHistory &&
    options.prepareEpisodeMonitoringUndo &&
    options.executeEpisodeMonitoringUndo
  );
  if (
    (options.readEpisodeMonitoringHistory ||
      options.prepareEpisodeMonitoringUndo ||
      options.executeEpisodeMonitoringUndo) &&
    (!enableEpisodeHistory || !enableSeriesMonitor)
  )
    throw Error(
      "Episode history and undo require the complete independent monitoring capability",
    );
  const seriesPolicyCapabilities = [
    options.inspectSeriesMonitoringPolicy,
    options.prepareSeriesMonitoringPolicy,
    options.executeSeriesMonitoringPolicy,
    options.readSeriesMonitoringPolicyReceipt,
    options.reconcileSeriesMonitoringPolicyReceipt,
    options.readSeriesMonitoringPolicyHistory,
    options.prepareSeriesMonitoringPolicyUndo,
    options.executeSeriesMonitoringPolicyUndo,
  ];
  const enableSeriesPolicy = seriesPolicyCapabilities.every(Boolean);
  if (seriesPolicyCapabilities.some(Boolean) && !enableSeriesPolicy)
    throw Error("Series policy requires a complete independent capability");
  const seasonPolicyCapabilities = [
    options.inspectSeasonMonitoringPolicy,
    options.prepareSeasonMonitoringPolicy,
    options.executeSeasonMonitoringPolicy,
    options.readSeasonMonitoringPolicyReceipt,
    options.reconcileSeasonMonitoringPolicyReceipt,
    options.readSeasonMonitoringPolicyHistory,
    options.prepareSeasonMonitoringPolicyUndo,
    options.executeSeasonMonitoringPolicyUndo,
  ];
  const enableSeasonPolicy = seasonPolicyCapabilities.every(Boolean);
  if (seasonPolicyCapabilities.some(Boolean) && !enableSeasonPolicy)
    throw Error("Season policy requires a complete independent capability");
  const enableMovieMonitor = !!(
    options.inspectMovieMonitoring &&
    options.prepareMovieMonitoring &&
    options.executeMovieMonitoring &&
    options.readMovieMonitoringReceipt &&
    options.reconcileMovieMonitoringReceipt
  );
  if (
    (options.inspectMovieMonitoring ||
      options.prepareMovieMonitoring ||
      options.executeMovieMonitoring ||
      options.readMovieMonitoringReceipt ||
      options.reconcileMovieMonitoringReceipt) &&
    !enableMovieMonitor
  )
    throw Error("Movie monitoring requires a complete independent capability");
  if (options.monitoringRule && !enableMovieMonitor && !enableSeriesPolicy)
    throw Error(
      "Monitoring automation requires independent movie and series policy capabilities",
    );
  const enableEpisodeMode = !!(
    options.prepareEpisodeMode &&
    options.executeEpisodeMode &&
    options.cancelEpisodeMode
  );
  if (
    (options.prepareEpisodeMode ||
      options.executeEpisodeMode ||
      options.cancelEpisodeMode) &&
    (!enableEpisodeMode || !enableSeriesMonitor)
  )
    throw Error(
      "Episode mode requires complete standalone episode monitoring capability",
    );
  const enableSeriesMonitorBatch = !!(
    options.prepareEpisodeMonitoringBatch &&
    options.executeEpisodeMonitoringBatch &&
    options.readEpisodeMonitoringBatchReceipts &&
    options.cancelEpisodeMonitoringBatch
  );
  if (
    (options.prepareEpisodeMonitoringBatch ||
      options.executeEpisodeMonitoringBatch ||
      options.readEpisodeMonitoringBatchReceipts ||
      options.cancelEpisodeMonitoringBatch) &&
    (!enableSeriesMonitorBatch || !enableSeriesMonitor)
  )
    throw Error(
      "Episode monitoring batch requires complete standalone monitoring capability",
    );
  const enableMovieMonitorBatch = !!(
    options.prepareMovieMonitoringBatch &&
    options.executeMovieMonitoringBatch &&
    options.readMovieMonitoringBatchReceipts &&
    options.cancelMovieMonitoringBatch
  );
  if (
    (options.prepareMovieMonitoringBatch ||
      options.executeMovieMonitoringBatch ||
      options.readMovieMonitoringBatchReceipts ||
      options.cancelMovieMonitoringBatch) &&
    (!enableMovieMonitorBatch || !enableMovieMonitor)
  )
    throw Error(
      "Movie monitoring batch requires complete standalone monitoring capability",
    );
  const enableMovieHistory = !!(
    options.readMovieMonitoringHistory && options.prepareMovieMonitoringUndo
  );
  if (
    (options.readMovieMonitoringHistory ||
      options.prepareMovieMonitoringUndo) &&
    (!enableMovieHistory || !enableMovieMonitor)
  )
    throw Error(
      "Movie history and undo require the complete independent monitoring capability",
    );
  if (options.readSonarrSeriesPreparation && !options.readSonarrLookup)
    throw Error("Series preparation requires separate metadata search scope");
  if (options.readRadarrMoviePreparation && !options.readRadarrLookup)
    throw Error("Movie preparation requires separate media search scope");
  if (options.readMcpStatistics && !enableSupervision)
    throw Error("MCP statistics require separate supervision scope");
  const edgeOrigin = proxy?.origin;
  if (edgeOrigin !== undefined) {
    const edge = new URL(edgeOrigin);
    if (
      edgeOrigin !== edge.origin ||
      edge.protocol !== "https:" ||
      edge.hostname !== host ||
      !edge.port
    )
      throw new Error(
        "The proxy OAuth rehearsal requires exact loopback HTTPS.",
      );
  }
  let dispatch: ReturnType<Provider["callback"]>;
  let interaction: ReturnType<typeof createLocalPrivateOAuthInteraction>;
  let issuer: URL | undefined;
  let resourceListener: ResourceLifetime | undefined;
  let state:
    ReturnType<typeof createLocalPrivateOAuthProviderConfig> | undefined;
  let readToken:
    ReturnType<typeof createLocalPrivateOAuthTokenReader> | undefined;

  const server = createServer(
    {
      requestTimeout: 10_000,
      headersTimeout: 5_000,
      connectionsCheckingInterval: 1000,
    },
    (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      if (!issuer || !readToken) return res.writeHead(503).end();
      if (!allowsIssuerRequest(req, issuer)) return res.writeHead(403).end();
      const url = req.url ?? "";
      if (
        req.method === "GET" &&
        url.startsWith(localPrivateInteractionPath) &&
        handlePattern.test(url.slice(localPrivateInteractionPath.length))
      ) {
        void interaction(req, res).catch(() => {
          if (!res.headersSent && !res.destroyed) res.writeHead(403).end();
        });
        return;
      }
      const resumePrefix = localPrivateAuthorizationPath + "/";
      if (
        (req.method === "GET" &&
          (url === "/.well-known/oauth-authorization-server" ||
            url === "/.well-known/openid-configuration" ||
            url === "/jwks" ||
            url.startsWith(localPrivateAuthorizationPath + "?") ||
            (url.startsWith(resumePrefix) &&
              handlePattern.test(url.slice(resumePrefix.length))))) ||
        (req.method === "POST" && url === "/token")
      ) {
        void dispatch(req, res);
        return;
      }
      res.writeHead(404).end();
    },
  );
  server.maxConnections = 16;
  server.setTimeout(8000, (socket) => socket.destroy());

  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      readToken = undefined;
      options.approvals.close();
      state?.close();
      await Promise.all([
        new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        }),
        resourceListener?.close(),
      ]);
    })());
  try {
    const listening = once(server, "listening");
    server.listen(0, host);
    await listening;
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing local issuer address");
    issuer = new URL("http://" + host + ":" + String(address.port));
    const issuerOrigin = issuer.origin;
    const verifier: OAuthTokenVerifier = {
      async verifyAccessToken(token) {
        const auth = await readToken?.(token);
        if (!auth) throw options.invalidToken();
        return auth;
      },
    };
    const capabilities = {
      issuer: issuerOrigin,
      verifier,
      readPage: options.readPage,
      ...(options.readMonitoringSummary
        ? { readMonitoringSummary: options.readMonitoringSummary }
        : {}),
      ...(options.readEpisodes ? { readEpisodes: options.readEpisodes } : {}),
      ...(options.readSeasonCalendar
        ? { readSeasonCalendar: options.readSeasonCalendar }
        : {}),
      ...(options.readMixedCatalogue
        ? { readMixedCatalogue: options.readMixedCatalogue }
        : {}),
      ...(options.readWorkCatalogue
        ? { readWorkCatalogue: options.readWorkCatalogue }
        : {}),
      ...(options.readMixedAgenda
        ? { readMixedAgenda: options.readMixedAgenda }
        : {}),
      ...(options.readSonarrCalendar
        ? { readSonarrCalendar: options.readSonarrCalendar }
        : {}),
      ...(options.readQueue ? { readQueue: options.readQueue } : {}),
      ...(options.readHistory ? { readHistory: options.readHistory } : {}),
      ...(options.readDownloadDiagnostics
        ? { readDownloadDiagnostics: options.readDownloadDiagnostics }
        : {}),
      ...(options.readWanted ? { readWanted: options.readWanted } : {}),
      ...(options.readQualityProfiles
        ? { readQualityProfiles: options.readQualityProfiles }
        : {}),
      ...(options.readSourceIncidents
        ? { readSourceIncidents: options.readSourceIncidents }
        : {}),
      ...(options.readDiagnosticReport
        ? { readDiagnosticReport: options.readDiagnosticReport }
        : {}),
      ...(options.readSourceDiagnosticsGroup
        ? { readSourceDiagnosticsGroup: options.readSourceDiagnosticsGroup }
        : {}),
      ...(options.readSourceDiagnostics
        ? { readSourceDiagnostics: options.readSourceDiagnostics }
        : {}),
      ...(options.readDownloadObservations
        ? { readDownloadObservations: options.readDownloadObservations }
        : {}),
      ...(options.readLibraryGrowth
        ? { readLibraryGrowth: options.readLibraryGrowth }
        : {}),
      ...(options.readHealthHistory
        ? { readHealthHistory: options.readHealthHistory }
        : {}),
      ...(options.readSchedulerInventory
        ? { readSchedulerInventory: options.readSchedulerInventory }
        : {}),
      ...(options.readCommandJournal
        ? { readCommandJournal: options.readCommandJournal }
        : {}),
      ...(options.readCommandStatus
        ? { readCommandStatus: options.readCommandStatus }
        : {}),
      ...(options.readMediaEvidence
        ? { readMediaEvidence: options.readMediaEvidence }
        : {}),
      ...(options.readReleases ? { readReleases: options.readReleases } : {}),
      ...(options.readQueuePair
        ? { readQueuePair: options.readQueuePair }
        : {}),
      ...(options.readDestination
        ? { readDestination: options.readDestination }
        : {}),
    } satisfies ProxyMcpRehearsal;
    let resource: URL;
    if (proxy && edgeOrigin) {
      resource = new URL("/mcp", edgeOrigin);
      resourceListener = await proxy.start(capabilities);
    } else {
      const listener = await startLocalMcpPrivateCatalogueListener(
        (resourceOrigin) =>
          createLocalMcpPrivateCatalogueEndpoint({
            ...capabilities,
            ...(enableReleaseGrab
              ? { executeReleaseGrab: options.executeReleaseGrab! }
              : {}),
            ...(options.readRadarrCollections
              ? { readRadarrCollections: options.readRadarrCollections }
              : {}),
            ...(options.readRadarrLookup
              ? { readRadarrLookup: options.readRadarrLookup }
              : {}),
            ...(options.readSonarrLookup
              ? { readSonarrLookup: options.readSonarrLookup }
              : {}),
            ...(options.readRadarrMoviePreparation
              ? {
                  readRadarrMoviePreparation:
                    options.readRadarrMoviePreparation,
                }
              : {}),
            ...(options.readSonarrSeriesPreparation
              ? {
                  readSonarrSeriesPreparation:
                    options.readSonarrSeriesPreparation,
                }
              : {}),
            ...(enableMediaAdd
              ? {
                  prepareMovieAddition: options.prepareMovieAddition!,
                  executeMovieAddition: options.executeMovieAddition!,
                  readMovieAdditionReceipt: options.readMovieAdditionReceipt!,
                  reconcileMovieAdditionReceipt:
                    options.reconcileMovieAdditionReceipt!,
                }
              : {}),
            ...(enableMovieBatch
              ? {
                  prepareMovieAdditionBatch: options.prepareMovieAdditionBatch!,
                  executeMovieAdditionBatch: options.executeMovieAdditionBatch!,
                  readMovieAdditionBatchReceipts:
                    options.readMovieAdditionBatchReceipts!,
                }
              : {}),
            ...(enableSeriesBatch
              ? {
                  prepareSeriesAdditionBatch:
                    options.prepareSeriesAdditionBatch!,
                  executeSeriesAdditionBatch:
                    options.executeSeriesAdditionBatch!,
                  readSeriesAdditionBatchReceipts:
                    options.readSeriesAdditionBatchReceipts!,
                }
              : {}),
            ...(enableSeriesAdd
              ? {
                  prepareSeriesAddition: options.prepareSeriesAddition!,
                  executeSeriesAddition: options.executeSeriesAddition!,
                  readSeriesAdditionReceipt: options.readSeriesAdditionReceipt!,
                  reconcileSeriesAdditionReceipt:
                    options.reconcileSeriesAdditionReceipt!,
                }
              : {}),
            ...(enableEpisodeHistory
              ? {
                  readEpisodeMonitoringHistory:
                    options.readEpisodeMonitoringHistory!,
                  prepareEpisodeMonitoringUndo:
                    options.prepareEpisodeMonitoringUndo!,
                  executeEpisodeMonitoringUndo:
                    options.executeEpisodeMonitoringUndo!,
                }
              : {}),
            ...(enableSeriesMonitor
              ? {
                  inspectEpisodeMonitoring: options.inspectEpisodeMonitoring!,
                  prepareEpisodeMonitoring: options.prepareEpisodeMonitoring!,
                  executeEpisodeMonitoring: options.executeEpisodeMonitoring!,
                  readEpisodeMonitoringReceipt:
                    options.readEpisodeMonitoringReceipt!,
                  reconcileEpisodeMonitoringReceipt:
                    options.reconcileEpisodeMonitoringReceipt!,
                }
              : {}),
            ...(enableSeriesPolicy
              ? {
                  readSeriesMonitoringPolicyHistory:
                    options.readSeriesMonitoringPolicyHistory!,
                  prepareSeriesMonitoringPolicyUndo:
                    options.prepareSeriesMonitoringPolicyUndo!,
                  executeSeriesMonitoringPolicyUndo:
                    options.executeSeriesMonitoringPolicyUndo!,
                }
              : {}),
            ...(enableSeriesPolicy
              ? {
                  inspectSeriesMonitoringPolicy:
                    options.inspectSeriesMonitoringPolicy!,
                  prepareSeriesMonitoringPolicy:
                    options.prepareSeriesMonitoringPolicy!,
                  executeSeriesMonitoringPolicy:
                    options.executeSeriesMonitoringPolicy!,
                  readSeriesMonitoringPolicyReceipt:
                    options.readSeriesMonitoringPolicyReceipt!,
                  reconcileSeriesMonitoringPolicyReceipt:
                    options.reconcileSeriesMonitoringPolicyReceipt!,
                }
              : {}),
            ...(enableSeasonPolicy
              ? {
                  readSeasonMonitoringPolicyHistory:
                    options.readSeasonMonitoringPolicyHistory!,
                  prepareSeasonMonitoringPolicyUndo:
                    options.prepareSeasonMonitoringPolicyUndo!,
                  executeSeasonMonitoringPolicyUndo:
                    options.executeSeasonMonitoringPolicyUndo!,
                }
              : {}),
            ...(enableSeasonPolicy
              ? {
                  inspectSeasonMonitoringPolicy:
                    options.inspectSeasonMonitoringPolicy!,
                  prepareSeasonMonitoringPolicy:
                    options.prepareSeasonMonitoringPolicy!,
                  executeSeasonMonitoringPolicy:
                    options.executeSeasonMonitoringPolicy!,
                  readSeasonMonitoringPolicyReceipt:
                    options.readSeasonMonitoringPolicyReceipt!,
                  reconcileSeasonMonitoringPolicyReceipt:
                    options.reconcileSeasonMonitoringPolicyReceipt!,
                }
              : {}),
            ...(enableMovieHistory
              ? {
                  readMovieMonitoringHistory:
                    options.readMovieMonitoringHistory!,
                  prepareMovieMonitoringUndo:
                    options.prepareMovieMonitoringUndo!,
                }
              : {}),
            ...(options.monitoringRule
              ? { monitoringRule: options.monitoringRule }
              : {}),
            ...(enableEpisodeMode
              ? {
                  prepareEpisodeMode: options.prepareEpisodeMode!,
                  executeEpisodeMode: options.executeEpisodeMode!,
                  cancelEpisodeMode: options.cancelEpisodeMode!,
                }
              : {}),
            ...(enableSeriesMonitorBatch
              ? {
                  prepareEpisodeMonitoringBatch:
                    options.prepareEpisodeMonitoringBatch!,
                  executeEpisodeMonitoringBatch:
                    options.executeEpisodeMonitoringBatch!,
                  readEpisodeMonitoringBatchReceipts:
                    options.readEpisodeMonitoringBatchReceipts!,
                  cancelEpisodeMonitoringBatch:
                    options.cancelEpisodeMonitoringBatch!,
                }
              : {}),
            ...(enableMovieMonitorBatch
              ? {
                  prepareMovieMonitoringBatch:
                    options.prepareMovieMonitoringBatch!,
                  executeMovieMonitoringBatch:
                    options.executeMovieMonitoringBatch!,
                  readMovieMonitoringBatchReceipts:
                    options.readMovieMonitoringBatchReceipts!,
                  cancelMovieMonitoringBatch:
                    options.cancelMovieMonitoringBatch!,
                }
              : {}),
            ...(enableMovieMonitor
              ? {
                  inspectMovieMonitoring: options.inspectMovieMonitoring!,
                  prepareMovieMonitoring: options.prepareMovieMonitoring!,
                  executeMovieMonitoring: options.executeMovieMonitoring!,
                  readMovieMonitoringReceipt:
                    options.readMovieMonitoringReceipt!,
                  reconcileMovieMonitoringReceipt:
                    options.reconcileMovieMonitoringReceipt!,
                }
              : {}),
            ...(options.readMcpStatistics
              ? { readMcpStatistics: options.readMcpStatistics }
              : {}),
            ...(options.recordToolObservation
              ? { recordToolObservation: options.recordToolObservation }
              : {}),
            ...(options.readSystemHealth
              ? { readSystemHealth: options.readSystemHealth }
              : {}),
            ...(options.recentlyAdded
              ? { recentlyAdded: options.recentlyAdded }
              : {}),
            ...(options.librarySearch
              ? { librarySearch: options.librarySearch }
              : {}),
            ...(options.mediaVersions
              ? { mediaVersions: options.mediaVersions }
              : {}),
            ...(options.libraryOverview
              ? { libraryOverview: options.libraryOverview }
              : {}),
            ...(options.readWatchCalendar
              ? { readWatchCalendar: options.readWatchCalendar }
              : {}),
            ...(options.readGroupedCalendar
              ? { readGroupedCalendar: options.readGroupedCalendar }
              : {}),
            ...(options.readPersonalCalendar
              ? { readPersonalCalendar: options.readPersonalCalendar }
              : {}),
            ...(options.libraryWatch
              ? { libraryWatch: options.libraryWatch }
              : {}),
            ...(options.libraryQualityGoals
              ? { libraryQualityGoals: options.libraryQualityGoals }
              : {}),
            ...(options.calendarSubscriptions
              ? { calendarSubscriptions: options.calendarSubscriptions }
              : {}),
            ...(options.libraryLists
              ? { libraryLists: options.libraryLists }
              : {}),
            ...(options.libraryTaste
              ? { libraryTaste: options.libraryTaste }
              : {}),
            ...(options.readPersonalPreference
              ? { readPersonalPreference: options.readPersonalPreference }
              : {}),
            ...(options.writePersonalPreference
              ? { writePersonalPreference: options.writePersonalPreference }
              : {}),
            ...(options.executeTargetedSearch
              ? { executeTargetedSearch: options.executeTargetedSearch }
              : {}),
            ...(options.executeTargetedBatch
              ? { executeTargetedBatch: options.executeTargetedBatch }
              : {}),
            ...(options.reconcileCommandReceipt
              ? { reconcileCommandReceipt: options.reconcileCommandReceipt }
              : {}),
            resourceOrigin,
          }),
      );
      resourceListener = listener;
      resource = new URL("/mcp", listener.origin);
    }
    state = createLocalPrivateOAuthProviderConfig(
      {
        ...options,
        issuer: issuerOrigin,
        resource,
        enablePreferences,
        enablePreferenceWrite,
        enableTargetedSearch,
        enableSupervision,
        enableMediaSearch,
        enableMediaAdd,
        enableSeriesAdd,
        enableSeriesMonitor,
        enableSeriesPolicy,
        enableSeasonPolicy,
        enableMovieMonitor,
        enableReleaseGrab,
      },
      proxy ? "https:" : "http:",
    );
    const provider = options.createProvider(issuerOrigin, state.configuration);
    dispatch = provider.callback();
    interaction = createLocalPrivateOAuthInteraction({
      ...options,
      provider,
      resource,
      enablePreferences,
      enablePreferenceWrite,
      enableTargetedSearch,
      enableSupervision,
      enableMediaSearch,
      enableMediaAdd,
      enableSeriesAdd,
      enableSeriesMonitor,
      enableSeriesPolicy,
      enableSeasonPolicy,
      enableMovieMonitor,
      enableReleaseGrab,
    });
    readToken = createLocalPrivateOAuthTokenReader({
      resource,
      clientId: options.clientId,
      findToken: (token) => provider.AccessToken.find(token),
      readConsent: options.approvals.read,
      enablePreferences,
      enablePreferenceWrite,
      enableTargetedSearch,
      enableSupervision,
      enableMediaSearch,
      enableMediaAdd,
      enableSeriesAdd,
      enableSeriesMonitor,
      enableSeriesPolicy,
      enableSeasonPolicy,
      enableMovieMonitor,
      enableReleaseGrab,
    });
    return Object.freeze({
      issuer: issuerOrigin,
      resource,
      close,
      revalidate: (token: string) =>
        readToken?.(token) ?? Promise.resolve(null),
    });
  } catch {
    await close();
    throw new Error("Unable to start private local OAuth services");
  }
}
