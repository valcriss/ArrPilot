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

test("exact selected episode file declares technical and quality metadata without paths, IDs or inferred counts", () => {
  const file = {
    id: 501,
    seriesId: 7,
    path: "/private/episode-file",
    size: 345678901,
    mediaInfo: {
      resolution: "1920x1080",
      videoCodec: "HEVC",
      videoDynamicRangeType: "HDR10",
      audioStreams: [
        {
          codec: "DTS",
          language: "fra",
          channels: 5.1,
          title: "private track",
        },
      ],
      subtitleStreams: [{ language: "fra" }],
    },
    quality: { quality: { id: 5, name: "private quality" } },
    customFormats: [{ id: 17, name: "private format" }],
    customFormatScore: -5,
  };
  const entry = { ...example, episodeFileId: 501, episodeFile: file };
  const result = projectPrivateSonarrEpisodes(7, [entry], true)!;
  expect(result[0]?.declaredFile).toEqual({
    sizeBytes: 345678901,
    resolution: "1920x1080",
    technical: {
      videoCodec: "hevc",
      dynamicRange: "hdr10",
      audioTracks: [{ codec: "dts", language: "fra", channels: 5.1 }],
      subtitleLanguages: ["fra"],
    },
    quality: { qualityId: 5, customFormatIds: [17], customFormatScore: -5 },
  });
  expect(JSON.stringify(result)).not.toMatch(/private|501/);
  expect(
    projectPrivateSonarrEpisodes(7, [entry], false)?.[0],
  ).not.toHaveProperty("declaredFile");
  for (const row of [
    { ...entry, hasFile: false },
    { ...entry, hasFile: null },
    { ...entry, episodeFileId: 502 },
    { ...entry, episodeFile: { ...file, seriesId: 8 } },
  ])
    expect(
      projectPrivateSonarrEpisodes(7, [row], true)?.[0],
    ).not.toHaveProperty("declaredFile");
  const sparse = {
    ...entry,
    episodeFile: {
      ...file,
      size: null,
      mediaInfo: null,
      quality: null,
      customFormats: [],
      customFormatScore: 0,
    },
  };
  expect(
    projectPrivateSonarrEpisodes(7, [sparse], true)?.[0]?.declaredFile,
  ).toEqual({
    sizeBytes: null,
    resolution: null,
    quality: { qualityId: null, customFormatIds: [], customFormatScore: 0 },
  });
  const shared = projectPrivateSonarrEpisodes(
    7,
    [entry, { ...entry, id: 102, episodeNumber: 2 }],
    true,
  )!;
  expect(shared).toHaveLength(2);
  expect(shared[0]?.declaredFile).toEqual(shared[1]?.declaredFile);
});

test("refuses an expanded normalized details observation above the byte cap without truncating", () => {
  const raw = Array.from({ length: maxPrivateSonarrEpisodes }, (_, i) => ({
    id: i + 1,
    seriesId: 7,
    seasonNumber: 1,
    episodeNumber: i + 1,
    hasFile: true,
    episodeFileId: i + 1,
    episodeFile: {
      id: i + 1,
      seriesId: 7,
      mediaInfo: {
        audioStreams: Array.from({ length: 16 }, () => ({})),
        subtitleStreams: Array.from({ length: 32 }, () => ({})),
      },
    },
  }));
  expect(Buffer.byteLength(JSON.stringify(raw))).toBeLessThan(
    maxPrivateSonarrEpisodeBytes,
  );
  expect(projectPrivateSonarrEpisodes(7, raw, false)).toHaveLength(
    maxPrivateSonarrEpisodes,
  );
  expect(projectPrivateSonarrEpisodes(7, raw, true)).toBeNull();
});

test("projects the pinned native Sonarr flat audio and subtitle declaration without inventing track associations", () => {
  const raw = [
    {
      id: 21,
      seriesId: 7,
      seasonNumber: 1,
      episodeNumber: 1,
      hasFile: true,
      episodeFileId: 5,
      episodeFile: {
        id: 5,
        seriesId: 7,
        size: 1024,
        quality: { quality: { id: 3 } },
        mediaInfo: {
          resolution: "1920x1080",
          videoCodec: "HEVC",
          videoDynamicRangeType: "HDR10",
          audioCodec: "EAC3 Atmos",
          audioChannels: 5.1,
          audioStreamCount: 2,
          audioLanguages: "fra/eng",
          subtitles: "fra/und",
        },
        path: "/fixture/private.mkv",
      },
    },
  ];
  const rows = projectPrivateSonarrEpisodes(7, raw, true);
  expect(rows?.[0]?.declaredFile).toEqual({
    sizeBytes: 1024,
    resolution: "1920x1080",
    technical: {
      videoCodec: "hevc",
      dynamicRange: "hdr10",
      audioTracks: null,
      subtitleLanguages: ["fra", null],
    },
    audioSummary: {
      codec: "eac3",
      channels: 5.1,
      streamCount: 2,
      languages: ["fra", "eng"],
    },
    quality: { qualityId: 3, customFormatIds: null, customFormatScore: null },
  });
  expect(JSON.stringify(rows)).not.toContain("private.mkv");
  expect(projectPrivateSonarrEpisodes(7, raw, false)?.[0]).not.toHaveProperty(
    "declaredFile",
  );
  raw[0]!.episodeFile.mediaInfo.audioLanguages = "secret note/und";
  expect(
    projectPrivateSonarrEpisodes(7, raw, true)?.[0]?.declaredFile?.audioSummary
      ?.languages,
  ).toBeNull();
});

test("projects the packaged pinned Sonarr file quality, explicit empty formats and zero score only upon opt-in", () => {
  const entry = {
    ...example,
    episodeNumber: 2,
    episodeFileId: 502,
    episodeFile: {
      id: 502,
      seriesId: 7,
      size: 345678901,
      mediaInfo: { resolution: "1920x1080" },
      quality: { quality: { id: 3 } },
      customFormats: [],
      customFormatScore: 0,
      path: "/synthetic/fictional-sonarr-copy.mkv",
    },
  };
  const expected = {
    sizeBytes: 345678901,
    resolution: "1920x1080",
    quality: { qualityId: 3, customFormatIds: [], customFormatScore: 0 },
  };
  const observed = projectPrivateSonarrEpisodes(7, [entry], true)!;
  expect(observed[0]?.declaredFile).toEqual(expected);
  expect(JSON.stringify(observed)).not.toMatch(
    /fictional-sonarr-copy|episodeFileId/u,
  );
  expect(
    projectPrivateSonarrEpisodes(7, [entry], false)?.[0],
  ).not.toHaveProperty("declaredFile");
});
