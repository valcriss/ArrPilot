import { demoSourceIdPattern, type DemoLibraryResult } from "./demo-library.js";
import type { DemoWorkCopy } from "./demo-library-identity.js";

export const demoSeriesSeasonsPath = "/api/v1/demo/library/series-seasons";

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

/** Resolve one exact copy from a fresh authorized snapshot. Never supplement
 * its seasons from another source, even if the series has the same TVDB ID. */
export function projectDemoSeriesSeasons(
  snapshot: { library: DemoLibraryResult; copies: readonly DemoWorkCopy[] },
  selection: DemoSeriesSelection,
): DemoSeriesSeasons | null {
  const { source, seriesId, title, year } = selection;
  if (
    !demoSourceIdPattern.test(source) ||
    !Number.isSafeInteger(seriesId) ||
    seriesId < 1
  )
    return null;
  const row = snapshot.library.sources.find(({ id }) => id === source);
  if (row?.kind !== "sonarr") return null;
  if (row.status === "unavailable")
    return { observation: "unavailable", seasons: null };
  const expected = ({
    id,
    title: currentTitle,
    year: currentYear,
  }: {
    id: number;
    title: string;
    year: number;
  }) => id === seriesId && currentTitle === title && currentYear === year;
  if (!row.library.series.some(expected)) return null;
  const copies = snapshot.copies.filter(
    (copy) =>
      copy.kind === "sonarr" && copy.source === source && expected(copy.media),
  );
  const copy = copies.length === 1 ? copies[0] : undefined;
  if (copy?.kind !== "sonarr" || copy.episodeEvidence === undefined)
    return { observation: "unavailable", seasons: null };
  const seasons = [
    ...new Set(copy.episodeEvidence.map(({ season }) => season)),
  ].sort((a, b) => a - b);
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
