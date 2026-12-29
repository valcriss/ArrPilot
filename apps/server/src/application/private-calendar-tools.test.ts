import { expect, test } from "vitest";
import {
  matchesUpcomingMovies,
  matchesMovieDates,
  matchesUpcomingEpisodes,
  movieDatesQuery,
  upcomingMoviesQuery,
  privateUpcomingMoviesInput,
  privateMovieDatesInput,
} from "./private-calendar-tools.js";
import {
  projectPrivateCataloguePage,
  privateCataloguePageOutput,
} from "./local-mcp-private-catalogue-page.js";
import {
  privateSonarrCalendarInput,
  projectPrivateSonarrCalendarPage,
} from "./local-mcp-private-sonarr-calendar.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const date = "2027-01-03";
const undatedFilm = {
  id: 21,
  canonicalId: 123,
  title: "Test",
  year: 2027,
  monitored: true,
  hasFile: false,
};
const film = {
  ...undatedFilm,
  releaseDates: { theatricalOn: "2027-01-02", digitalOn: date },
};

test("single-source movie projections preserve date coverage, exact window filters and page sizes", () => {
  const input = privateUpcomingMoviesInput.parse({
    source,
    window: { from: date, to: date, kind: "digitalOn" },
  });
  const result = projectPrivateCataloguePage(
    {
      kind: "radarr",
      library: {
        movies: [
          film,
          {
            ...film,
            id: 22,
            canonicalId: 124,
            releaseDates: { digitalOn: "2027-01-01" },
          },
          { ...undatedFilm, id: 23, canonicalId: 125 },
          { ...film, id: 24, canonicalId: 126, monitored: false },
        ],
      },
    },
    upcomingMoviesQuery(input),
  );
  expect(result).toMatchObject({
    rows: [{ releaseDates: { digitalOn: date } }],
    totalMatches: 1,
    releaseCoverage: { considered: 3, missing: 1, outside: 1 },
  });
  expect(matchesUpcomingMovies(result, input)).toBe(true);
  if (result.state !== "observed")
    throw new Error("expected observed projection");
  expect(
    matchesUpcomingMovies(
      { ...result, releaseCoverage: { considered: 2, outside: 0, missing: 0 } },
      input,
    ),
  ).toBe(false);
  expect(
    matchesUpcomingMovies(
      {
        ...result,
        rows: [{ ...result.rows[0]!, releaseDates: film.releaseDates }],
      },
      input,
    ),
  ).toBe(false);
  expect(matchesUpcomingMovies({ ...result, kind: "sonarr" }, input)).toBe(
    false,
  );
  expect(matchesUpcomingMovies({ ...result, totalMatches: 2 }, input)).toBe(
    false,
  );
  expect(matchesUpcomingMovies({ state: "unavailable" }, input)).toBe(true);
  expect(
    privateUpcomingMoviesInput.safeParse({
      source,
      window: { from: date, to: "2028-01-04" },
    }).success,
  ).toBe(false);
});

test("exact movie identity distinguishes absent date from missing match and refuses ambiguous identity", () => {
  const query = movieDatesQuery(
    privateMovieDatesInput.parse({ source, tmdbId: 123 }),
  );
  expect(query.title).toBe("tmdb:123");
  const catalogue = {
    kind: "radarr" as const,
    library: { movies: [film, { ...film, canonicalId: 456, id: 22 }] },
  };
  const out = projectPrivateCataloguePage(catalogue, query);
  expect(matchesMovieDates(out)).toBe(true);
  expect(privateCataloguePageOutput.parse(out)).toMatchObject({
    totalMatches: 1,
    rows: [{ releaseDates: film.releaseDates }],
  });
  const missingDates = projectPrivateCataloguePage(
    {
      kind: "radarr",
      library: { movies: [undatedFilm] },
    },
    query,
  );
  expect(matchesMovieDates(missingDates)).toBe(true);
  expect(missingDates).toMatchObject({ totalMatches: 1 });
  expect(missingDates).not.toHaveProperty("rows.0.releaseDates");
  expect(
    matchesMovieDates(
      projectPrivateCataloguePage(
        { kind: "radarr", library: { movies: [] } },
        query,
      ),
    ),
  ).toBe(true);
  expect(
    matchesMovieDates(
      projectPrivateCataloguePage(
        { kind: "radarr", library: { movies: [film, { ...film, id: 22 }] } },
        query,
      ),
    ),
  ).toBe(false);
  expect(privateMovieDatesInput.safeParse({ source, tmdbId: 0 }).success).toBe(
    false,
  );
});

test("upcoming episodes never silently accept cached, wrong-window or unmonitored rows", () => {
  const input = privateSonarrCalendarInput.parse({
    source,
    window: { from: date, to: date },
  });
  const row = {
    seriesTitle: "Test",
    seasonNumber: 1,
    episodeNumber: 1,
    episodeTitle: null,
    airDateUtc: date + "T01:00:00Z",
    monitored: true,
    hasFile: null,
  };
  const out = projectPrivateSonarrCalendarPage([row], 1, Date.parse(date));
  expect(matchesUpcomingEpisodes(out, input)).toBe(true);
  expect(
    matchesUpcomingEpisodes(
      projectPrivateSonarrCalendarPage(
        [{ ...row, monitored: false }],
        1,
        Date.parse(date),
      ),
      input,
    ),
  ).toBe(false);
  expect(
    matchesUpcomingEpisodes(
      projectPrivateSonarrCalendarPage(
        [{ ...row, airDateUtc: "2027-01-04T00:00:00Z" }],
        1,
        Date.parse(date),
      ),
      input,
    ),
  ).toBe(false);
  if (out.state !== "observed") throw new Error("expected observed projection");
  expect(
    matchesUpcomingEpisodes(
      {
        ...out,
        observation: {
          observedAt: out.observedAt,
          reuse: "cached",
          warning: "not-current-state-proof",
        },
      },
      input,
    ),
  ).toBe(false);
  expect(matchesUpcomingEpisodes({ state: "unavailable" }, input)).toBe(true);
});
