import { expect, test } from "vitest";
import {
  filterDemoMissingRows,
  projectDemoMissingEpisodes,
  projectDemoMissingFilms,
} from "./demo-missing-query.js";

const series = { id: 2, title: "Test", year: 2026, monitored: false };
const asOf = "2026-12-09";

test("projects effective episode monitoring and filters combined criteria", () => {
  const rows = projectDemoMissingEpisodes({
    asOf,
    sources: [],
    seasons: [],
    seriesStates: [],
    rows: [
      {
        source: "east",
        series,
        season: 1,
        episode: 1,
        monitored: true,
        inProgress: false,
        state: "unmonitored",
        genres: ["mystery"],
        airedOn: asOf,
      },
      {
        source: "main",
        series: { ...series, monitored: true },
        season: 2,
        episode: 1,
        monitored: true,
        inProgress: false,
        state: "eligible",
        genres: null,
        airedOn: asOf,
      },
    ],
  });
  const result = filterDemoMissingRows(rows, {
    source: "east",
    state: "unmonitored",
    year: 2026,
    monitored: false,
    genre: "mystery",
  });
  expect(result).toEqual([
    {
      source: "east",
      mediaId: 2,
      title: "Test",
      year: 2026,
      monitored: false,
      state: "unmonitored",
      date: asOf,
      genres: ["mystery"],
      dateSources: ["broadcast"],
      reason: "no-title-monitoring",
      daysSinceKnownDate: 0,
      season: 1,
      episode: 1,
    },
  ]);
  expect(filterDemoMissingRows(rows, { year: 2025 })).toEqual([]);
  expect(filterDemoMissingRows(rows, { seriesId: 2 })).toEqual([]);
  expect(filterDemoMissingRows(rows, { season: 2 })).toEqual([]);
  expect(
    filterDemoMissingRows(rows, { source: "east", seriesId: 2, season: 2 }),
  ).toEqual([]);
  expect(
    filterDemoMissingRows(rows, { source: "main", seriesId: 2, season: 2 }),
  ).toMatchObject([{ source: "main", mediaId: 2, season: 2, episode: 1 }]);
  const special = { ...rows[0]!, season: 0 };
  expect(
    filterDemoMissingRows([...rows, special], {
      source: "east",
      seriesId: 2,
      season: 0,
    }),
  ).toEqual([special]);

  expect(filterDemoMissingRows(rows, { genre: "western" })).toEqual([]);
  expect(
    filterDemoMissingRows(rows, { source: "main", genre: "mystery" }),
  ).toEqual([]);
});

test("date sort leaves unknown last in both directions and ties stable by source and ID", () => {
  const film = { ...series, monitored: true, hasFile: false };
  const rows = projectDemoMissingFilms({
    asOf,
    sources: [],
    collections: [],
    quality: [],
    rows: [
      {
        source: "west",
        film,
        state: "eligible",
        eligibleOn: asOf,
        minimum: "released",
        genres: null,
        dateSources: ["digital"],
      },
      {
        source: "main",
        film: { ...film, id: 3 },
        state: "unknown",
        eligibleOn: null,
        minimum: "released",
        genres: null,
        dateSources: [],
      },
      {
        source: "main",
        film,
        state: "eligible",
        eligibleOn: asOf,
        minimum: "released",
        genres: null,
        dateSources: ["digital"],
      },
      {
        source: "main",
        film: { ...film, id: 4 },
        state: "upcoming",
        eligibleOn: "2026-12-10",
        minimum: "released",
        genres: null,
        dateSources: ["digital"],
      },
      {
        source: "main",
        film: { ...film, id: 1 },
        state: "eligible",
        eligibleOn: asOf,
        minimum: "released",
        genres: null,
        dateSources: ["digital"],
      },
      {
        source: "west",
        film: { ...film, id: 9 },
        state: "unknown",
        eligibleOn: null,
        minimum: "released",
        genres: null,
        dateSources: [],
      },
    ],
  });
  expect(
    filterDemoMissingRows(rows, { sort: "date-asc" }).map((row) => row.mediaId),
  ).toEqual([1, 2, 2, 4, 3, 9]);
  expect(
    filterDemoMissingRows(rows, { sort: "date-desc" }).map(
      (row) => row.mediaId,
    ),
  ).toEqual([4, 1, 2, 2, 3, 9]);
  expect(
    filterDemoMissingRows(rows, {
      sort: "date-asc",
      source: "main",
      monitored: true,
    }).map((row) => row.mediaId),
  ).toEqual([1, 2, 4, 3]);
  expect(rows.map((row) => row.mediaId)).toEqual([2, 3, 2, 4, 1, 9]);
});

test("calendar days count from supplied dates only, never from title year or future dates", () => {
  const film = { ...series, monitored: true, hasFile: false };
  const films = projectDemoMissingFilms({
    asOf: "2024-03-31",
    sources: [],
    collections: [],
    quality: [],
    rows: [
      {
        source: "main",
        film,
        state: "eligible",
        eligibleOn: "2024-02-29",
        minimum: "released",
        genres: null,
        dateSources: ["digital"],
      },
      {
        source: "main",
        film,
        state: "unknown",
        eligibleOn: null,
        minimum: "released",
        genres: null,
        dateSources: [],
      },
      {
        source: "main",
        film,
        state: "upcoming",
        eligibleOn: "2024-04-01",
        minimum: "released",
        genres: null,
        dateSources: ["digital"],
      },
      {
        source: "main",
        film,
        state: "unknown",
        eligibleOn: "2024-02-31",
        minimum: "released",
        genres: null,
        dateSources: ["digital"],
      },
    ],
  });
  expect(films[1]?.reason).toBe("no-date-for-policy");
  expect(films.map((row) => row.daysSinceKnownDate)).toEqual([
    31,
    null,
    null,
    null,
  ]);
  const episodes = projectDemoMissingEpisodes({
    asOf: "2024-03-31",
    sources: [],
    seasons: [],
    seriesStates: [],
    rows: [
      {
        source: "east",
        series,
        season: 0,
        episode: 1,
        monitored: true,
        inProgress: false,
        state: "special",
        genres: null,
        airedOn: "2024-03-01",
      },
      {
        source: "east",
        series,
        season: 1,
        episode: 1,
        monitored: true,
        inProgress: true,
        state: "in-progress",
        genres: null,
        airedOn: "2024-03-30",
      },
    ],
  });
  expect(episodes.map((row) => row.daysSinceKnownDate)).toEqual([null, 1]);
});
