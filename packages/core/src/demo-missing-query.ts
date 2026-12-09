import type { DemoMissingEpisodes } from "./demo-missing-episodes.js";
import { isDay, type DemoMissingFilms } from "./demo-missing-films.js";

export type DemoMissingSearchRow = {
  source: string;
  mediaId: number;
  title: string;
  year: number;
  monitored: boolean;
  state: DemoMissingEpisodes["rows"][number]["state"];
  date: string | null;
  daysSinceKnownDate: number | null;
  season: number | null;
  episode: number | null;
};

export type DemoMissingSearchQuery = {
  source?: string;
  state?: DemoMissingSearchRow["state"];
  monitored?: boolean;
  year?: number;
  sort?: "date-asc" | "date-desc";
};

function daysSinceKnownDate(date: string | null, asOf: string): number | null {
  if (!isDay(date) || !isDay(asOf) || date > asOf) return null;
  return (Date.parse(asOf) - Date.parse(date)) / 86_400_000;
}

export function projectDemoMissingFilms(
  report: DemoMissingFilms,
): DemoMissingSearchRow[] {
  return report.rows.map(({ source, film, state, eligibleOn }) => ({
    source,
    mediaId: film.id,
    title: film.title,
    year: film.year,
    monitored: film.monitored,
    state,
    date: eligibleOn,
    daysSinceKnownDate: daysSinceKnownDate(eligibleOn, report.asOf),
    season: null,
    episode: null,
  }));
}

export function projectDemoMissingEpisodes(
  report: DemoMissingEpisodes,
): DemoMissingSearchRow[] {
  return report.rows.map(
    ({ source, series, season, episode, state, airedOn, monitored }) => ({
      source,
      mediaId: series.id,
      title: series.title,
      year: series.year,
      monitored: series.monitored && monitored,
      state,
      date: airedOn,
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
  const { source, state, monitored, year, sort } = query;
  const matches = rows.filter(
    (row) =>
      (source === undefined || row.source === source) &&
      (state === undefined || row.state === state) &&
      (monitored === undefined || row.monitored === monitored) &&
      (year === undefined || row.year === year),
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
