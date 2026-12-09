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
}: {
  getScope: (userId: string) => ReadonlySet<string> | null;
  readSources: SourceReader;
  readEvidence: EvidenceReader;
}) {
  function libraryFor(userId: string): DemoLibraryResult | null {
    const grant = getScope(userId);
    if (grant === null) return null;
    if (grant.size === 0) return { sources: [] };
    const scope = new Set(grant);
    return {
      sources: readSources(scope).filter(({ id }) => grant.has(id)),
    };
  }

  return {
    libraryFor,
    seriesFor(userId: string): DemoSeriesResult | null {
      const row = libraryFor(userId)?.sources.find(
        ({ id }) => id === "sonarr-main",
      );
      return row?.status === "available" && row.kind === "sonarr"
        ? row.library
        : null;
    },
    moviesFor(userId: string): DemoMoviesResult | null {
      const row = libraryFor(userId)?.sources.find(
        ({ id }) => id === "radarr-main",
      );
      return row?.status === "available" && row.kind === "radarr"
        ? row.library
        : null;
    },
    worksFor(userId: string) {
      const library = libraryFor(userId);
      if (library === null) return null;
      const scope = new Set(
        library.sources
          .filter(({ status }) => status === "available")
          .map(({ id }) => id),
      );
      return summarizeDemoWorks(
        scope.size === 0 ? [] : readEvidence(scope),
        library.sources,
      );
    },
  };
}
