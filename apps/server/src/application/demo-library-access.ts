import type { DemoRadarrCollection } from "./demo-radarr-collections.js";
import {
  summarizeDemoWorks,
  summarizeDemoMonitoring,
  projectDemoMonitoringEvidence,
  projectDemoMonitoringHistory,
  projectDemoMonitoringUndo,
  type DemoMonitoringHistoryEvent,
  type DemoMonitoringUndoRequest,
  projectDemoSeriesPause,
  projectDemoSeriesMonitoringBatch,
  projectDemoMixedMonitoringBatch,
  type DemoMixedMonitoringBatchRequest,
  type DemoSeriesMonitoringBatchRequest,
  projectDemoSeriesActivation,
  type DemoSeriesActivationRequest,
  type DemoSeriesPauseRequest,
  projectDemoSeriesSeasons,
  projectDemoSeriesEpisodes,
  type DemoEpisodePosition,
  type DemoSeriesSelection,
  type DemoLibraryResult,
  type DemoMoviesResult,
  type DemoSeriesResult,
  type DemoSourceResult,
  type DemoWorkCopy,
} from "@arrpilot/core";

type SourceReader = (scope: ReadonlySet<string>) => readonly DemoSourceResult[];
type EvidenceReader = (scope: ReadonlySet<string>) => readonly DemoWorkCopy[];

/** Applies to local, trusted fixtures only. The caller must pass the subject
 * from a verified Web session or MCP credential, never from tool inputs. */
export function createDemoLibraryAccess({
  getScope,
  readSources,
  readEvidence,
  monitoringAsOf,
  monitoringHistory,
  readQueues = () => new Map(),
  readCollections = () => new Map(),
}: {
  getScope: (
    userId: string,
  ) => ReadonlySet<string> | null | Promise<ReadonlySet<string> | null>;
  readSources: SourceReader;
  readEvidence: EvidenceReader;
  monitoringAsOf?: string;
  monitoringHistory?: {
    asOf: string;
    journal: readonly DemoMonitoringHistoryEvent[];
  };
  readQueues?: (
    scope: ReadonlySet<string>,
  ) => ReadonlyMap<string, ReadonlySet<string>>;
  readCollections?: (
    scope: ReadonlySet<string>,
  ) => ReadonlyMap<string, readonly DemoRadarrCollection[]>;
}) {
  function libraryForScope(grant: ReadonlySet<string>): DemoLibraryResult {
    if (grant.size === 0) return { sources: [] };
    const scope = new Set(grant);
    return {
      sources: readSources(scope).filter(({ id }) => grant.has(id)),
    };
  }

  async function libraryFor(userId: string): Promise<DemoLibraryResult | null> {
    const grant = await getScope(userId);
    return grant === null ? null : libraryForScope(grant);
  }

  async function observationFor(userId: string) {
    const grant = await getScope(userId);
    if (grant === null) return null;
    // The synchronous readers see the same committed demo snapshot.
    const library = libraryForScope(grant);
    const available = new Map(
      library.sources
        .filter(({ status }) => status === "available")
        .map(({ id, kind }) => [id, kind]),
    );
    const copies =
      available.size === 0
        ? []
        : readEvidence(new Set(available.keys())).filter(
            ({ source, kind }) => available.get(source) === kind,
          );
    const queues =
      available.size === 0
        ? new Map<string, ReadonlySet<string>>()
        : new Map(
            [...readQueues(new Set(available.keys()))].filter(([source]) =>
              available.has(source),
            ),
          );
    const radarr = new Set(
      [...available]
        .filter(([, kind]) => kind === "radarr")
        .map(([source]) => source),
    );
    const collections =
      radarr.size === 0
        ? new Map<string, readonly DemoRadarrCollection[]>()
        : new Map(
            [...readCollections(new Set(radarr))].filter(([source]) =>
              radarr.has(source),
            ),
          );
    return { library, copies, queues, collections };
  }

  return {
    libraryFor,
    observationFor,
    async monitoringHistoryFor(userId: string) {
      if (!monitoringHistory) return null;
      const observation = await observationFor(userId);
      return observation === null
        ? null
        : projectDemoMonitoringHistory(
            observation,
            monitoringHistory.journal,
            monitoringHistory.asOf,
          );
    },
    async monitoringUndoFor(
      userId: string,
      request: DemoMonitoringUndoRequest,
    ) {
      if (!monitoringHistory) return null;
      const observation = await observationFor(userId);
      return observation === null
        ? null
        : projectDemoMonitoringUndo(
            observation,
            monitoringHistory.journal,
            monitoringHistory.asOf,
            request,
          );
    },
    async mixedMonitoringBatchFor(
      userId: string,
      request: DemoMixedMonitoringBatchRequest,
    ) {
      const observation = await observationFor(userId);
      return observation === null
        ? null
        : projectDemoMixedMonitoringBatch(observation, request);
    },
    async seriesMonitoringBatchFor(
      userId: string,
      request: DemoSeriesMonitoringBatchRequest,
    ) {
      const observation = await observationFor(userId);
      return observation === null
        ? null
        : projectDemoSeriesMonitoringBatch(observation, request);
    },
    async seriesActivationFor(
      userId: string,
      request: DemoSeriesActivationRequest,
    ) {
      const observation = await observationFor(userId);
      return observation === null
        ? null
        : projectDemoSeriesActivation(observation, request);
    },
    async seriesPauseFor(userId: string, request: DemoSeriesPauseRequest) {
      const observation = await observationFor(userId);
      return observation === null
        ? null
        : projectDemoSeriesPause(observation, request);
    },
    async monitoringEvidenceFor(userId: string, source: string) {
      const observation = await observationFor(userId);
      return observation === null
        ? null
        : projectDemoMonitoringEvidence(
            observation,
            source,
            monitoringAsOf === undefined
              ? undefined
              : { asOf: monitoringAsOf, queue: observation.queues.get(source) },
          );
    },
    async monitoringSummaryFor(userId: string) {
      const observation = await observationFor(userId);
      return observation === null ? null : summarizeDemoMonitoring(observation);
    },
    async seriesSeasonsFor(userId: string, selection: DemoSeriesSelection) {
      const observation = await observationFor(userId);
      return observation === null
        ? null
        : projectDemoSeriesSeasons(observation, selection);
    },
    async seriesEpisodesFor(
      userId: string,
      selection: DemoSeriesSelection,
      positions?: readonly DemoEpisodePosition[],
    ) {
      const observation = await observationFor(userId);
      return observation === null
        ? null
        : projectDemoSeriesEpisodes(observation, selection, positions);
    },
    async seriesFor(userId: string): Promise<DemoSeriesResult | null> {
      const row = (await libraryFor(userId))?.sources.find(
        ({ id }) => id === "sonarr-main",
      );
      return row?.status === "available" && row.kind === "sonarr"
        ? row.library
        : null;
    },
    async moviesFor(userId: string): Promise<DemoMoviesResult | null> {
      const row = (await libraryFor(userId))?.sources.find(
        ({ id }) => id === "radarr-main",
      );
      return row?.status === "available" && row.kind === "radarr"
        ? row.library
        : null;
    },
    async worksFor(userId: string) {
      const observation = await observationFor(userId);
      return observation === null
        ? null
        : summarizeDemoWorks(observation.copies, observation.library.sources);
    },
  };
}
