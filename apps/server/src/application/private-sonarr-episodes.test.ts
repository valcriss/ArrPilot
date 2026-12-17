import { expect, test } from "vitest";
import {
  maxPrivateSonarrEpisodes,
  projectPrivateSonarrEpisodes,
} from "./private-sonarr-episodes.js";

const example = {
  id: 101,
  seriesId: 7,
  seasonNumber: 1,
  episodeNumber: 1,
  title: " Premier épisode ",
  monitored: false,
  hasFile: true,
  airDateUtc: "2026-12-17T19:00:00Z",
  airDate: "2026-12-17",
  episodeFile: { path: "/not-for-browser/private" },
};
test("sorts specials and seasons, preserves explicit facts and strips embedded objects and IDs", () => {
  expect(
    projectPrivateSonarrEpisodes(7, [
      example,
      { ...example, id: 102, seasonNumber: 0, airDateUtc: null },
    ]),
  ).toEqual([
    {
      seasonNumber: 0,
      episodeNumber: 1,
      title: "Premier épisode",
      monitored: false,
      hasFile: true,
      airDateUtc: null,
      airDate: "2026-12-17",
    },
    {
      seasonNumber: 1,
      episodeNumber: 1,
      title: "Premier épisode",
      monitored: false,
      hasFile: true,
      airDateUtc: "2026-12-17T19:00:00Z",
      airDate: "2026-12-17",
    },
  ]);
});

test("distinguishes no episodes, unknown data and a reported absence", () => {
  expect(projectPrivateSonarrEpisodes(7, [])).toEqual([]);
  expect(
    projectPrivateSonarrEpisodes(7, [
      {
        id: 201,
        seriesId: 7,
        seasonNumber: 0,
        episodeNumber: 0,
        hasFile: false,
        airDate: "2026-02-31",
        airDateUtc: "unspecified",
      },
    ]),
  ).toEqual([
    {
      seasonNumber: 0,
      episodeNumber: 0,
      title: null,
      monitored: null,
      hasFile: false,
      airDateUtc: null,
      airDate: null,
    },
  ]);
});

test("rejects foreign series, contradictory positions, unbounded and invalid responses", () => {
  for (const payload of [
    [{ ...example, seriesId: 8 }],
    [example, { ...example, id: 102 }],
    [example, { ...example, episodeNumber: 2 }],
    [{ ...example, seasonNumber: -1 }],
    new Array(maxPrivateSonarrEpisodes + 1).fill(example),
    { episodes: [example] },
  ])
    expect(projectPrivateSonarrEpisodes(7, payload)).toBeNull();
  expect(projectPrivateSonarrEpisodes(2_147_483_648, [example])).toBeNull();
});

test("projects only verified nested file size and dimensions", () => {
  const file = {
    id: 501,
    seriesId: 7,
    size: 345_678_901,
    path: "/private/path",
    relativePath: "real title.mkv",
    sceneName: "do not return",
    mediaInfo: { resolution: "1920x1080", subtitles: "do not return" },
  };
  const entry = { ...example, episodeFileId: 501, episodeFile: file };
  expect(projectPrivateSonarrEpisodes(7, [entry])?.[0]).not.toHaveProperty(
    "declaredFile",
  );
  const result = projectPrivateSonarrEpisodes(7, [entry], true)?.[0];
  expect(result?.declaredFile).toEqual({
    sizeBytes: 345_678_901,
    resolution: "1920x1080",
  });
  expect(JSON.stringify(result)).not.toMatch(/501|private|mkv|do not return/);
  for (const bad of [
    { ...entry, hasFile: false },
    { ...entry, hasFile: null },
    { ...entry, episodeFileId: 502 },
    { ...entry, episodeFile: { ...file, seriesId: 8 } },
    {
      ...entry,
      episodeFile: { ...file, size: 0, mediaInfo: { resolution: "0x0" } },
    },
  ])
    expect(
      projectPrivateSonarrEpisodes(7, [bad], true)?.[0],
    ).not.toHaveProperty("declaredFile");
  expect(
    projectPrivateSonarrEpisodes(
      7,
      [{ ...entry, episodeFile: { ...file, size: -1 } }],
      true,
    )?.[0]?.declaredFile,
  ).toEqual({ sizeBytes: null, resolution: "1920x1080" });
});
