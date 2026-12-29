import { z } from "zod";
import {
  privateCataloguePageInput,
  privateCataloguePageOutput,
} from "./local-mcp-private-catalogue-page.js";
import {
  privateMovieReleaseKinds,
  privateMovieReleaseWindow,
} from "./private-movie-release-dates.js";
import {
  privateSonarrCalendarInput,
  privateSonarrCalendarOutput,
} from "./local-mcp-private-sonarr-calendar.js";

export const privateUpcomingMoviesInput = privateCataloguePageInput
  .pick({ source: true, monitoring: true, fileState: true, page: true })
  .extend({
    window: privateMovieReleaseWindow,
    monitoring: z.enum(["monitored", "unmonitored"]).default("monitored"),
  });
export const privateMovieDatesInput = privateCataloguePageInput
  .pick({ source: true })
  .extend({ tmdbId: z.int().positive().max(2147483647) });

export type UpcomingMovies = z.infer<typeof privateUpcomingMoviesInput>;
export type MovieDates = z.infer<typeof privateMovieDatesInput>;
type CataloguePage = z.infer<typeof privateCataloguePageOutput>;
type EpisodePage = z.infer<typeof privateSonarrCalendarOutput>;
type EpisodeQuery = z.infer<typeof privateSonarrCalendarInput>;

export function upcomingMoviesQuery(input: UpcomingMovies) {
  const { window, ...query } = input;
  return {
    ...query,
    releaseWindow: window,
    includeReleaseDates: true,
    includeReleaseCoverage: true,
  };
}

export function movieDatesQuery(input: MovieDates) {
  return {
    source: input.source,
    page: 1,
    title: "tmdb:" + input.tmdbId,
    includeReleaseDates: true,
  };
}

function matchesPage(
  page: number,
  total: number,
  next: number | null,
  length: number,
) {
  return (
    length === Math.min(20, Math.max(0, total - (page - 1) * 20)) &&
    next === (page * 20 < total ? page + 1 : null)
  );
}

/** Counts are source-copy counts, not releases or unique titles across sources. */
export function matchesUpcomingMovies(
  out: CataloguePage,
  input: UpcomingMovies,
) {
  if (out.state === "unavailable") return true;
  const coverage = out.releaseCoverage;
  const { from, to, kind } = input.window;
  return (
    out.kind === "radarr" &&
    out.page === input.page &&
    out.observation === undefined &&
    out.statistics === undefined &&
    out.fileCounts === undefined &&
    coverage !== undefined &&
    coverage.considered ===
      out.totalMatches + coverage.outside + coverage.missing &&
    matchesPage(out.page, out.totalMatches, out.nextPage, out.rows.length) &&
    out.rows.every(
      (row) =>
        row.monitored === (input.monitoring === "monitored") &&
        (input.fileState === undefined || row.files === input.fileState) &&
        row.releaseDates !== undefined &&
        privateMovieReleaseKinds.every((key) => {
          const date = row.releaseDates?.[key];
          return (
            date === undefined ||
            (date >= from && date <= to && (kind === undefined || key === kind))
          );
        }) &&
        row.nativeId === undefined &&
        row.episodeRef === undefined &&
        row.reportedResolution === undefined,
    )
  );
}

export function matchesMovieDates(out: CataloguePage) {
  if (out.state === "unavailable") return true;
  return (
    out.kind === "radarr" &&
    out.page === 1 &&
    out.totalMatches <= 1 &&
    out.nextPage === null &&
    out.rows.length === out.totalMatches &&
    out.observation === undefined &&
    out.statistics === undefined &&
    out.fileCounts === undefined &&
    out.releaseCoverage === undefined &&
    out.rows.every(
      (row) =>
        row.nativeId === undefined &&
        row.episodeRef === undefined &&
        row.reportedResolution === undefined,
    )
  );
}

/** Existing local Sonarr reader is reused without a cached observation. */
export function matchesUpcomingEpisodes(out: EpisodePage, input: EpisodeQuery) {
  if (out.state === "unavailable") return true;
  return (
    out.page === input.page &&
    out.observation === undefined &&
    matchesPage(out.page, out.totalMatches, out.nextPage, out.rows.length) &&
    out.rows.every((row) => {
      const day = row.airDateUtc.slice(0, 10);
      return (
        day >= input.window.from &&
        day <= input.window.to &&
        (input.window.includeUnmonitored || row.monitored === true)
      );
    })
  );
}
