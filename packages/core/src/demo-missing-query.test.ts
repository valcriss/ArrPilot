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
        airedOn: asOf,
      },
    ],
  });
  const result = filterDemoMissingRows(rows, {
    source: "east",
    state: "unmonitored",
    year: 2026,
    monitored: false,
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
      season: 1,
      episode: 1,
    },
  ]);
  expect(filterDemoMissingRows(rows, { year: 2025 })).toEqual([]);
});

test("date sort leaves unknown last in both directions and ties stable by source and ID", () => {
  const film = { ...series, monitored: true, hasFile: false };
  const rows = projectDemoMissingFilms({
    asOf,
    sources: [],
    collections: [],
    rows: [
      { source: "west", film, state: "eligible", eligibleOn: asOf },
      {
        source: "main",
        film: { ...film, id: 3 },
        state: "unknown",
        eligibleOn: null,
      },
      { source: "main", film, state: "eligible", eligibleOn: asOf },
      {
        source: "main",
        film: { ...film, id: 4 },
        state: "upcoming",
        eligibleOn: "2026-12-10",
      },
      {
        source: "main",
        film: { ...film, id: 1 },
        state: "eligible",
        eligibleOn: asOf,
      },
      {
        source: "west",
        film: { ...film, id: 9 },
        state: "unknown",
        eligibleOn: null,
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
