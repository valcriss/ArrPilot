import {
  summarizeDemoWorks,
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
  readQueues = () => new Map(),
}: {
  getScope: (
    userId: string,
  ) => ReadonlySet<string> | null | Promise<ReadonlySet<string> | null>;
  readSources: SourceReader;
  readEvidence: EvidenceReader;
  readQueues?: (
    scope: ReadonlySet<string>,
  ) => ReadonlyMap<string, ReadonlySet<string>>;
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
    // Both synchronous readers see the same committed demo snapshot.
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
    return { library, copies, queues };
  }

  return {
    libraryFor,
    observationFor,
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
