import { expect, test } from "vitest";
import {
  projectWatchSeries,
  watchWriteInput,
} from "./private-library-watch-projection.js";
const q = {
  source: "arr-00000000-0000-0000-0000-000000000001",
  canonicalId: 42,
  includeSpecials: false,
  page: 1,
};
const now = "2026-12-28T15:00:00.000Z";
const episode = (
  seasonNumber: number,
  episodeNumber: number,
  fileState: "reported" | "none" | "unknown",
) => ({ seasonNumber, episodeNumber, title: "Fixture", fileState });
const declaration = (target: object, status: string) => ({
  target,
  status,
  version: 1,
  updatedAtMs: 1000,
});
test("progress uses declarations independently of file state, special filter and parent status, next is only not declared watched", () => {
  const episodes = [
    episode(1, 2, "none"),
    episode(1, 1, "reported"),
    episode(0, 1, "reported"),
    episode(2, 1, "unknown"),
  ];
  const entries = [
    declaration({ kind: "series", canonicalId: 42 }, "watched"),
    declaration(
      { kind: "season", canonicalId: 42, seasonNumber: 1 },
      "watched",
    ),
    declaration(
      { kind: "episode", canonicalId: 42, seasonNumber: 1, episodeNumber: 1 },
      "watched",
    ),
  ];
  expect(projectWatchSeries(q, episodes, entries, now)).toMatchObject({
    total: 3,
    seriesStatus: "watched",
    coverage: { watched: 1, unknown: 2, explicit: 1 },
    next: {
      seasonNumber: 1,
      episodeNumber: 2,
      fileState: "none",
      status: "unknown",
      declared: false,
    },
  });
  expect(
    projectWatchSeries({ ...q, includeSpecials: true }, episodes, entries, now),
  ).toMatchObject({ total: 4, next: { seasonNumber: 0, episodeNumber: 1 } });
  expect(
    projectWatchSeries(q, [...episodes, episodes[0]], entries, now),
  ).toBeNull();
  expect(
    projectWatchSeries(
      q,
      episodes,
      [
        ...entries,
        declaration(
          {
            kind: "episode",
            canonicalId: 99,
            seasonNumber: 1,
            episodeNumber: 1,
          },
          "watched",
        ),
      ],
      now,
    ),
  ).toBeNull();
  expect(
    watchWriteInput.safeParse({
      source: q.source,
      target: {
        kind: "episode",
        canonicalId: 42,
        seasonNumber: 1,
        episodeNumber: 1,
      },
      status: "watched",
      expectedVersion: 0,
    }).success,
  ).toBe(false);
});

test("exact season, episode and file criteria preserve unknowns and distinguish filtered progress", () => {
  const episodes = [
    episode(0, 1, "reported"),
    episode(1, 1, "reported"),
    episode(1, 2, "none"),
    episode(1, 3, "unknown"),
    episode(2, 1, "none"),
  ];
  const entries = [
    declaration({ kind: "series", canonicalId: 42 }, "watched"),
    declaration(
      { kind: "episode", canonicalId: 42, seasonNumber: 1, episodeNumber: 1 },
      "watched",
    ),
  ];
  const season = projectWatchSeries(
    { ...q, episodeFilter: { seasonNumber: 1 } },
    episodes,
    entries,
    now,
  );
  expect(season).toMatchObject({
    total: 3,
    fileCoverage: { reported: 1, none: 1, unknown: 1 },
    coverage: { watched: 1, unknown: 2 },
    next: { episodeNumber: 2 },
  });
  const unknown = projectWatchSeries(
    { ...q, episodeFilter: { seasonNumber: 1, fileState: "unknown" } },
    episodes,
    entries,
    now,
  );
  expect(unknown).toMatchObject({
    total: 1,
    fileCoverage: { reported: 0, none: 0, unknown: 1 },
    rows: [{ episodeNumber: 3 }],
  });
  expect(
    projectWatchSeries(
      {
        ...q,
        episodeFilter: {
          seasonNumber: 1,
          episodeNumber: 2,
          fileState: "reported",
        },
      },
      episodes,
      entries,
      now,
    ),
  ).toMatchObject({ total: 0, next: null });
  expect(
    projectWatchSeries(
      { ...q, episodeFilter: { seasonNumber: 0 } },
      episodes,
      entries,
      now,
    ),
  ).toBeNull();
});
