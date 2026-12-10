import { expect, test } from "vitest";
import { projectDemoSonarrEpisodes } from "./demo-sonarr-episodes.js";
import { createLocalSonarrEpisodeFixture } from "../infrastructure/local-arr-read-fixture.js";

const raw = {
  id: 101,
  seriesId: 21,
  seasonNumber: 1,
  episodeNumber: 2,
  monitored: true,
  hasFile: false,
};

test("keeps the calendar day and only falls back to an explicit timestamp when absent", () => {
  expect(
    projectDemoSonarrEpisodes(21, [
      {
        ...raw,
        airDate: "2026-03-20",
        airDateUtc: "2026-03-21T00:30:01Z",
        privatePath: "drop",
      },
      {
        ...raw,
        id: 102,
        episodeNumber: 3,
        airDate: null,
        airDateUtc: "2026-03-20T23:59:59Z",
      },
      {
        ...raw,
        id: 103,
        episodeNumber: 4,
        airDate: "2026-02-30",
        airDateUtc: "2026-02-28T00:00:00Z",
      },
      {
        ...raw,
        id: 104,
        seasonNumber: 0,
        episodeNumber: 1,
        monitored: false,
        hasFile: true,
      },
    ]),
  ).toEqual([
    {
      nativeId: 101,
      season: 1,
      episode: 2,
      monitored: true,
      hasFile: false,
      airedOn: "2026-03-20",
      announcedOn: "2026-03-20",
      broadcastAt: "2026-03-21T00:30:01.000Z",
    },
    {
      nativeId: 102,
      season: 1,
      episode: 3,
      monitored: true,
      hasFile: false,
      airedOn: "2026-03-20",
      broadcastAt: "2026-03-20T23:59:59.000Z",
    },
    {
      nativeId: 103,
      season: 1,
      episode: 4,
      monitored: true,
      hasFile: false,
      broadcastAt: "2026-02-28T00:00:00.000Z",
    },
    { nativeId: 104, season: 0, episode: 1, monitored: false, hasFile: true },
  ]);
});

test("rejects foreign, duplicate, oversize and structurally ambiguous rows rather than inventing absence", () => {
  expect(projectDemoSonarrEpisodes(21, [])).toEqual([]);
  for (const payload of [
    null,
    [null],
    [{}],
    [raw, raw],
    [raw, { ...raw, episodeNumber: 3 }],
    [{ ...raw, id: 0 }],
    Array(25).fill(raw),
    [{ ...raw, seriesId: 22 }],
    [{ ...raw, seasonNumber: -1 }],
    [{ ...raw, episodeNumber: 0 }],
    [{ ...raw, episodeNumber: 1.5 }],
    [{ ...raw, monitored: "true" }],
    [{ ...raw, hasFile: null }],
  ])
    expect(projectDemoSonarrEpisodes(21, payload)).toBeNull();
});

test("fixture episode reader refuses invalid series identifiers before network work", () => {
  for (const id of [-1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1])
    expect(() =>
      createLocalSonarrEpisodeFixture(id, () => [], {
        port: 8080,
        key: "fictional-test-key",
      }),
    ).toThrow("Invalid local Sonarr series id");
});

test("preserves only native markers on regular episodes and does not infer a finale", () => {
  const episodes = projectDemoSonarrEpisodes(21, [
    { ...raw, finaleType: "series" },
    { ...raw, id: 102, episodeNumber: 3, finaleType: "season" },
    { ...raw, id: 103, episodeNumber: 4, finaleType: "midseason" },
    { ...raw, id: 104, episodeNumber: 5, finaleType: "fake" },
    { ...raw, id: 105, episodeNumber: 6 },
    {
      ...raw,
      id: 106,
      seasonNumber: 0,
      episodeNumber: 1,
      finaleType: "season",
    },
  ]);
  expect(episodes?.map(({ finaleType }) => finaleType)).toEqual([
    "series",
    "season",
    "midseason",
    undefined,
    undefined,
    undefined,
  ]);
});
