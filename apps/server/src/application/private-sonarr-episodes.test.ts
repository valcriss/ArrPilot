import { expect, test } from "vitest";
import {
  maxPrivateSonarrEpisodes,
  maxPrivateSonarrEpisodeBytes,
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

test("50,000 synthetic episodes across bounded exact-series reads preserve availability and reject foreign rows", () => {
  let total = 0,
    reported = 0,
    absent = 0,
    unknown = 0;
  // Do not increase the native request limit or claim a single 50k response.
  for (let seriesId = 1; seriesId <= 50; seriesId++) {
    const raw = Array.from({ length: 1000 }, (_, i) => ({
      id: (seriesId - 1) * 1000 + i + 1,
      seriesId,
      seasonNumber: Math.floor(i / 100) + 1,
      episodeNumber: (i % 100) + 1,
      title: "Synthetic episode",
      monitored: true,
      hasFile: i % 4 === 0 ? null : i % 4 === 1 ? false : true,
    })).reverse();
    expect(Buffer.byteLength(JSON.stringify(raw))).toBeLessThan(
      maxPrivateSonarrEpisodeBytes,
    );
    const rows = projectPrivateSonarrEpisodes(seriesId, raw)!;
    expect(rows).toHaveLength(1000);
    expect(rows[0]).toMatchObject({
      seasonNumber: 1,
      episodeNumber: 1,
      hasFile: null,
    });
    expect(rows.at(-1)).toMatchObject({
      seasonNumber: 10,
      episodeNumber: 100,
      hasFile: true,
    });
    total += rows.length;
    for (const row of rows) {
      if (row.hasFile === true) reported++;
      else if (row.hasFile === false) absent++;
      else unknown++;
    }
    expect(
      projectPrivateSonarrEpisodes(seriesId, [
        ...raw.slice(0, -1),
        { ...raw.at(-1)!, seriesId: seriesId + 1 },
      ]),
    ).toBeNull();
  }
  expect({ total, reported, absent, unknown }).toEqual({
    total: 50000,
    reported: 25000,
    absent: 12500,
    unknown: 12500,
  });
});
