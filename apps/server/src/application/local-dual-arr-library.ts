import {
  localArrFailure,
  projectLocalArrDiagnostics,
} from "./local-arr-source-diagnostics.js";
import { projectLocalArrCalendar } from "./local-arr-calendar.js";
import {
  demoSourceIdPattern,
  isDay,
  readDemoMoviesResult,
  readDemoSeriesResult,
  summarizeDemoMissingEpisodes,
  summarizeDemoMissingFilms,
  type DemoEpisodeFacts,
  type DemoFilmReleaseEvidence,
  type DemoLibraryResult,
  type DemoMoviesResult,
  type DemoQueueObservation,
  type DemoSeriesResult,
  type DemoSourceResult,
} from "@arrpilot/core";

export type LocalDualArrAdmission = {
  signal: AbortSignal;
  /** Check again just before reading ancillary evidence after the catalogue. */
  canContinue: () => Promise<boolean>;
};

type Fixture<T> = Readonly<{
  id: string;
  read: (admission: LocalDualArrAdmission) => Promise<T>;
}>;

type SonarrEvidence = {
  catalogue: DemoSeriesResult;
  episodes: ReadonlyMap<number, readonly DemoEpisodeFacts[]>;
  queue?: DemoQueueObservation;
  observedVersion?: string;
};

type RadarrEvidence = {
  catalogue: DemoMoviesResult;
  films: ReadonlyMap<
    number,
    DemoFilmReleaseEvidence & { inProgress?: boolean }
  >;
  queue?: DemoQueueObservation;
  observedVersion?: string;
};

type SonarrResult = {
  source: DemoSourceResult & { kind: "sonarr" };
  facts?: SonarrEvidence;
  failure?: ReturnType<typeof localArrFailure>;
};

type RadarrResult = {
  source: DemoSourceResult & { kind: "radarr" };
  facts?: RadarrEvidence;
  failure?: ReturnType<typeof localArrFailure>;
};

/**
 * The two readers are configured by the isolated harness and must honor the
 * deadline. The caller supplies a Web session or MCP subject already verified
 * on its own surface. No host, port, credential, source ID or day is accepted
 * from the request. This is not a production connector.
 */
export function createLocalDualArrLibrary({
  sonarr,
  radarr,
  getScope,
  asOf,
  clock = () => new Date().toISOString(),
}: {
  sonarr: Fixture<SonarrEvidence>;
  radarr: Fixture<RadarrEvidence>;
  getScope: (
    userId: string,
  ) => ReadonlySet<string> | null | Promise<ReadonlySet<string> | null>;
  asOf: string;
  clock?: () => string;
}) {
  if (
    !demoSourceIdPattern.test(sonarr.id) ||
    !demoSourceIdPattern.test(radarr.id) ||
    sonarr.id === radarr.id ||
    !isDay(asOf)
  ) {
    throw new Error("Invalid isolated dual Arr library configuration");
  }
  const sonarrId = sonarr.id;
  const radarrId = radarr.id;
  const readSonarr = sonarr.read;
  const readRadarr = radarr.read;

  // The actual startup database lease rejects overlapping operations. Queue
  // only authorization lookups; allow the two isolated network reads to fan out.
  let scopeTail = Promise.resolve();
  function liveScope(userId: string) {
    const pending = scopeTail.then(async () => {
      try {
        const current = await getScope(userId);
        return current === null ? null : new Set(current);
      } catch {
        return null;
      }
    });
    scopeTail = pending.then(() => undefined);
    return pending;
  }

  return async (
    userId: string,
    readRestriction?: () => Promise<ReadonlySet<string> | null>,
  ) => {
    async function readScope() {
      const current = await liveScope(userId);
      if (current === null || readRestriction === undefined) return current;
      try {
        const restriction = await readRestriction();
        return restriction === null
          ? null
          : new Set([...current].filter((source) => restriction.has(source)));
      } catch {
        return null;
      }
    }

    const initial = await readScope();
    if (initial === null) return null;
    const signal = AbortSignal.timeout(3000);
    const admission = (sourceId: string): LocalDualArrAdmission => ({
      signal,
      canContinue: async () => {
        if (signal.aborted) return false;
        const scope = await readScope();
        return !signal.aborted && scope?.has(sourceId) === true;
      },
    });

    async function readSeries(): Promise<SonarrResult | null> {
      if (!initial?.has(sonarrId)) return null;
      const permit = admission(sonarrId);
      try {
        if (!(await permit.canContinue())) return null;
        const facts = await readSonarr(permit);
        signal.throwIfAborted();
        const library = readDemoSeriesResult(facts.catalogue);
        if (!library) throw new Error();
        return {
          source: {
            id: sonarrId,
            kind: "sonarr",
            status: "available",
            library,
          },
          facts,
        };
      } catch (error) {
        return {
          source: { id: sonarrId, kind: "sonarr", status: "unavailable" },
          failure: localArrFailure(error),
        };
      }
    }

    async function readMovies(): Promise<RadarrResult | null> {
      if (!initial?.has(radarrId)) return null;
      const permit = admission(radarrId);
      try {
        if (!(await permit.canContinue())) return null;
        const facts = await readRadarr(permit);
        signal.throwIfAborted();
        const library = readDemoMoviesResult(facts.catalogue);
        if (!library) throw new Error();
        return {
          source: {
            id: radarrId,
            kind: "radarr",
            status: "available",
            library,
          },
          facts,
        };
      } catch (error) {
        return {
          source: { id: radarrId, kind: "radarr", status: "unavailable" },
          failure: localArrFailure(error),
        };
      }
    }

    const [sonarrResult, radarrResult] = await Promise.all([
      readSeries(),
      readMovies(),
    ]);
    // Never return a result for a permission granted midway through a read,
    // a source since revoked, or a subject whose lookup is now unavailable.
    const final = await readScope();
    if (final === null) return null;
    const series = final.has(sonarrId) ? sonarrResult : null;
    const movies = final.has(radarrId) ? radarrResult : null;
    const library: DemoLibraryResult = {
      sources: [series, movies]
        .flatMap((read) => (read === null ? [] : [read.source]))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    };
    return {
      library,
      diagnostics: projectLocalArrDiagnostics(
        library,
        clock(),
        (id) => (id === sonarrId ? series?.facts : movies?.facts),
        (id) => (id === sonarrId ? series?.failure : movies?.failure),
      ),
      calendar: projectLocalArrCalendar(
        library,
        asOf,
        (source, id) =>
          source === sonarrId ? series?.facts?.episodes.get(id) : undefined,
        (source, id) =>
          source === radarrId ? movies?.facts?.films.get(id) : undefined,
      ),
      missingEpisodes: summarizeDemoMissingEpisodes(
        library,
        asOf,
        (source, id) =>
          source === sonarrId ? series?.facts?.episodes.get(id) : undefined,
        undefined,
        undefined,
        (source) =>
          source === sonarrId
            ? (series?.facts?.queue ?? "unavailable")
            : undefined,
      ),
      missingFilms: summarizeDemoMissingFilms(
        library,
        asOf,
        (source, id) =>
          source === radarrId ? movies?.facts?.films.get(id) : undefined,
        undefined,
        undefined,
        undefined,
        (source) =>
          source === radarrId
            ? (movies?.facts?.queue ?? "unavailable")
            : undefined,
      ),
    };
  };
}
