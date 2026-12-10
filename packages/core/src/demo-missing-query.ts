import type { DemoGenre } from "./demo-genres.js";
import type { DemoMissingEpisodes } from "./demo-missing-episodes.js";
import {
  demoFilmDateSources,
  isDay,
  type DemoMissingFilms,
} from "./demo-missing-films.js";

export const demoMissingDateSources = [
  ...demoFilmDateSources,
  "broadcast",
] as const;
export const demoMissingDecisionReasons = [
  "eligible-date-reached",
  "file-in-transfer",
  "transfer-not-verified",
  "date-not-reached",
  "no-title-monitoring",
  "no-episode-monitoring",
  "special-episode",
  "no-release-policy",
  "no-date-for-policy",
  "no-broadcast-date",
] as const;
export const maxDemoMissingAgeDays = 365_000;

type Reason = (typeof demoMissingDecisionReasons)[number];

export type DemoMissingSearchRow = {
  source: string;
  mediaId: number;
  title: string;
  genres: readonly DemoGenre[] | null;
  year: number;
  monitored: boolean;
  state: DemoMissingEpisodes["rows"][number]["state"];
  date: string | null;
  dateSources: (typeof demoMissingDateSources)[number][];
  reason: Reason;
  daysSinceKnownDate: number | null;
  season: number | null;
  episode: number | null;
};

export type DemoMissingSearchQuery = {
  source?: string;
  seriesId?: number;
  season?: number;
  state?: DemoMissingSearchRow["state"];
  monitored?: boolean;
  year?: number;
  genre?: DemoGenre;
  reason?: Reason;
  minAgeDays?: number;
  sort?: "date-asc" | "date-desc";
};

function daysSinceKnownDate(date: string | null, asOf: string): number | null {
  if (!isDay(date) || !isDay(asOf) || date > asOf) return null;
  return (Date.parse(asOf) - Date.parse(date)) / 86_400_000;
}

const commonReasons = {
  eligible: "eligible-date-reached",
  upcoming: "date-not-reached",
  "in-progress": "file-in-transfer",
  "transfer-unknown": "transfer-not-verified",
} as const satisfies Partial<Record<DemoMissingSearchRow["state"], Reason>>;

export function projectDemoMissingFilms(
  report: DemoMissingFilms,
): DemoMissingSearchRow[] {
  return report.rows.map(
    ({ source, film, genres, state, eligibleOn, minimum, dateSources }) => ({
      source,
      mediaId: film.id,
      title: film.title,
      genres,
      year: film.year,
      monitored: film.monitored,
      state,
      date: eligibleOn,
      dateSources,
      reason:
        state === "unmonitored"
          ? "no-title-monitoring"
          : state === "unknown"
            ? minimum === null
              ? "no-release-policy"
              : "no-date-for-policy"
            : commonReasons[state],
      daysSinceKnownDate: daysSinceKnownDate(eligibleOn, report.asOf),
      season: null,
      episode: null,
    }),
  );
}

export function projectDemoMissingEpisodes(
  report: DemoMissingEpisodes,
): DemoMissingSearchRow[] {
  return report.rows.map(
    ({
      source,
      series,
      genres,
      season,
      episode,
      state,
      airedOn,
      monitored,
    }) => ({
      source,
      mediaId: series.id,
      title: series.title,
      genres,
      year: series.year,
      monitored: series.monitored && monitored,
      state,
      date: airedOn,
      dateSources: airedOn === null ? [] : ["broadcast"],
      reason:
        state === "unmonitored"
          ? series.monitored
            ? "no-episode-monitoring"
            : "no-title-monitoring"
          : state === "unknown"
            ? "no-broadcast-date"
            : state === "special"
              ? "special-episode"
              : commonReasons[state],
      daysSinceKnownDate:
        season === 0 ? null : daysSinceKnownDate(airedOn, report.asOf),
      season,
      episode,
    }),
  );
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function filterDemoMissingRows(
  rows: readonly DemoMissingSearchRow[],
  query: DemoMissingSearchQuery,
): DemoMissingSearchRow[] {
  const {
    source,
    seriesId,
    season,
    state,
    monitored,
    year,
    genre,
    reason,
    minAgeDays,
    sort,
  } = query;
  // Native series IDs and season filters require a particular source.
  if (source === undefined && (seriesId !== undefined || season !== undefined))
    return [];
  if (
    minAgeDays !== undefined &&
    (!Number.isSafeInteger(minAgeDays) ||
      minAgeDays < 0 ||
      minAgeDays > maxDemoMissingAgeDays)
  )
    return [];
  const matches = rows.filter(
    (row) =>
      (source === undefined || row.source === source) &&
      (seriesId === undefined ||
        (row.season !== null && row.mediaId === seriesId)) &&
      (season === undefined || row.season === season) &&
      (state === undefined || row.state === state) &&
      (monitored === undefined || row.monitored === monitored) &&
      (year === undefined || row.year === year) &&
      (genre === undefined || row.genres?.includes(genre) === true) &&
      (reason === undefined || row.reason === reason) &&
      (minAgeDays === undefined ||
        (row.daysSinceKnownDate !== null &&
          row.daysSinceKnownDate >= minAgeDays)),
  );
  if (sort === undefined) return matches;
  const direction = sort === "date-asc" ? 1 : -1;
  return matches.sort((a, b) => {
    if (a.date === null && b.date !== null) return 1;
    if (a.date !== null && b.date === null) return -1;
    const dateOrder =
      a.date === null || b.date === null ? 0 : compareText(a.date, b.date);
    return (
      dateOrder * direction ||
      compareText(a.source, b.source) ||
      a.mediaId - b.mediaId ||
      (a.season ?? 0) - (b.season ?? 0) ||
      (a.episode ?? 0) - (b.episode ?? 0)
    );
  });
}
