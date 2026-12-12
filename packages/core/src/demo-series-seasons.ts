import { demoSourceIdPattern, type DemoLibraryResult } from "./demo-library.js";
import type { DemoWorkCopy } from "./demo-library-identity.js";

export const demoSeriesSeasonsPath = "/api/v1/demo/library/series-seasons";

export type DemoSeriesSnapshot = {
  library: DemoLibraryResult;
  copies: readonly DemoWorkCopy[];
};

export type DemoSeriesSelection = {
  source: string;
  seriesId: number;
  title: string;
  year: number;
};

export type DemoSeriesSeasons =
  | { observation: "unavailable"; seasons: null }
  | { observation: "empty" | "observed"; seasons: number[] };

function ordinal(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 9999;
}

const matchesDemoSeries = (
  { id, title, year }: { id: number; title: string; year: number },
  selection: DemoSeriesSelection,
) =>
  id === selection.seriesId &&
  title === selection.title &&
  year === selection.year;

export function exactDemoSeriesStatus(
  library: DemoLibraryResult,
  selection: DemoSeriesSelection,
) {
  const { source, seriesId } = selection;
  if (
    !demoSourceIdPattern.test(source) ||
    !Number.isSafeInteger(seriesId) ||
    seriesId < 1
  )
    return null;
  const row = library.sources.find(({ id }) => id === source);
  if (row?.kind !== "sonarr") return null;
  if (row.status === "unavailable") return "unavailable" as const;
  return row.library.series.some((media) => matchesDemoSeries(media, selection))
    ? ("available" as const)
    : null;
}

/** Never supplement evidence from another source, even with the same TVDB ID. */
export function exactDemoSeriesCopy(
  snapshot: DemoSeriesSnapshot,
  selection: DemoSeriesSelection,
) {
  const status = exactDemoSeriesStatus(snapshot.library, selection);
  if (status === null) return null;
  if (status === "unavailable") return undefined;
  const copies = snapshot.copies.filter(
    (copy) =>
      copy.kind === "sonarr" &&
      copy.source === selection.source &&
      matchesDemoSeries(copy.media, selection),
  );
  const copy = copies.length === 1 ? copies[0] : undefined;
  return copy?.kind === "sonarr" ? copy : undefined;
}

export function exactDemoEpisodeEvidence(
  snapshot: DemoSeriesSnapshot,
  selection: DemoSeriesSelection,
) {
  const copy = exactDemoSeriesCopy(snapshot, selection);
  return copy === null ? null : copy?.episodeEvidence;
}

export function projectDemoSeriesSeasons(
  snapshot: DemoSeriesSnapshot,
  selection: DemoSeriesSelection,
): DemoSeriesSeasons | null {
  const episodes = exactDemoEpisodeEvidence(snapshot, selection);
  if (episodes === null) return null;
  if (episodes === undefined)
    return { observation: "unavailable", seasons: null };
  const seasons = [...new Set(episodes.map(({ season }) => season))].sort(
    (a, b) => a - b,
  );
  if (!seasons.every(ordinal))
    return { observation: "unavailable", seasons: null };
  return { observation: seasons.length === 0 ? "empty" : "observed", seasons };
}

export function readDemoSeriesSeasons(
  value: unknown,
): DemoSeriesSeasons | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("observation" in value) ||
    !("seasons" in value)
  )
    return null;
  const { observation, seasons } = value;
  if (observation === "unavailable" && seasons === null)
    return { observation, seasons };
  if (
    (observation !== "observed" && observation !== "empty") ||
    !Array.isArray(seasons) ||
    seasons.length > 10000 ||
    (observation === "empty") !== (seasons.length === 0)
  )
    return null;
  const ordered: number[] = [];
  let previous = -1;
  for (const n of seasons as unknown[]) {
    if (!ordinal(n) || n <= previous) return null;
    ordered.push(n);
    previous = n;
  }
  return { observation, seasons: ordered };
}

/** Require the exact authorized identity and consistent observation from both views. */
export function observedMonitoringCopy(
  snapshot: DemoSeriesSnapshot,
  selection: DemoSeriesSelection,
) {
  const copy = exactDemoSeriesCopy(snapshot, selection);
  if (copy == null) return null;
  const source = snapshot.library.sources.find(
    ({ id }) => id === selection.source,
  );
  const exactRows =
    source?.kind === "sonarr" && source.status === "available"
      ? source.library.series.filter(
          ({ id, title, year }) =>
            id === selection.seriesId &&
            title === selection.title &&
            year === selection.year,
        )
      : [];
  const observed = exactRows[0];
  if (
    exactRows.length !== 1 ||
    typeof observed?.monitored !== "boolean" ||
    copy.media.monitored !== observed.monitored
  )
    return null;
  return copy;
}
