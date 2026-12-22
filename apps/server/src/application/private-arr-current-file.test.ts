import { expect, test } from "vitest";
import {
  projectCurrentFile,
  resolveCurrentFilePointer,
} from "./private-arr-current-file.js";
const film = { kind: "film", movieId: 8, tmdbId: 401 } as const;
const episode = {
  kind: "episode",
  seriesId: 8,
  seasonNumber: 1,
  episodeNumber: 1,
  episodeId: 91,
} as const;
const nativeEpisode = {
  id: 91,
  seriesId: 8,
  seasonNumber: 1,
  episodeNumber: 1,
  hasFile: true,
  episodeFileId: 71,
};

test("requires consistent exact film and episode file pointers", () => {
  expect(
    resolveCurrentFilePointer(film, {
      id: 8,
      tmdbId: 401,
      movieFileId: 0,
      hasFile: false,
    }),
  ).toEqual({ state: "none" });
  expect(
    resolveCurrentFilePointer(film, {
      id: 8,
      tmdbId: 401,
      movieFileId: 71,
      hasFile: true,
    }),
  ).toEqual({ state: "present", fileId: 71 });
  for (const raw of [
    { id: 8, tmdbId: 402, movieFileId: 71, hasFile: true },
    { id: 8, tmdbId: 401, movieFileId: 71, hasFile: false },
    { id: 8, tmdbId: 401, hasFile: true },
    null,
  ])
    expect(resolveCurrentFilePointer(film, raw)).toEqual({
      state: "ambiguous",
    });
  expect(resolveCurrentFilePointer(episode, [nativeEpisode])).toEqual({
    state: "present",
    fileId: 71,
  });
  expect(
    resolveCurrentFilePointer(episode, [
      { ...nativeEpisode, hasFile: false, episodeFileId: 0 },
    ]),
  ).toEqual({ state: "none" });
  expect(
    resolveCurrentFilePointer(episode, [
      nativeEpisode,
      { ...nativeEpisode, id: 92, episodeNumber: 2 },
    ]),
  ).toEqual({ state: "shared" });
  expect(
    resolveCurrentFilePointer(episode, [
      nativeEpisode,
      { ...nativeEpisode, id: 92, episodeNumber: 2, episodeFileId: 72 },
    ]),
  ).toEqual({ state: "present", fileId: 71 });
  for (const raw of [
    null,
    [],
    [nativeEpisode, { ...nativeEpisode, id: 92 }],
    [{ ...nativeEpisode, seriesId: 9 }],
    [{ ...nativeEpisode, seasonNumber: 2 }],
    [{ ...nativeEpisode, episodeFileId: 0 }],
    [
      nativeEpisode,
      { ...nativeEpisode, id: 92, episodeNumber: 2, hasFile: false },
    ],
    Array(1501).fill(nativeEpisode),
  ])
    expect(resolveCurrentFilePointer(episode, raw)).toEqual({
      state: "ambiguous",
    });
});

test("projects only exact native declared file metadata and separates media resolution from quality", () => {
  const native = {
    id: 71,
    movieId: 8,
    size: 65,
    quality: {
      quality: { id: 4, name: "720p", resolution: 720, source: "web" },
    },
    mediaInfo: { resolution: "1920x1080", path: "/private" },
    customFormatScore: -3,
    customFormats: [{ name: "Format" }],
    languages: [
      { id: 2, name: "French" },
      { id: 2, name: "French" },
    ],
    path: "/private/file",
    originalFilePath: "/private/original",
  };
  const projected = projectCurrentFile(film, 71, native);
  expect(projected).toEqual({
    fileId: 71,
    sizeBytes: 65,
    qualityId: 4,
    qualityName: "720p",
    qualitySource: "web",
    reportedResolution: 720,
    mediaResolution: "1920x1080",
    customFormatScore: -3,
    customFormatNames: ["Format"],
    languageNames: ["French"],
  });
  expect(JSON.stringify(projected)).not.toContain("/private");
  expect(projectCurrentFile(film, 71, { ...native, id: 72 })).toBeNull();
  expect(projectCurrentFile(film, 71, { ...native, movieId: 9 })).toBeNull();
  expect(projectCurrentFile(film, 71, { ...native, seriesId: 8 })).toBeNull();
  expect(
    projectCurrentFile(episode, 71, {
      id: 71,
      seriesId: 8,
      seasonNumber: 1,
      size: 0,
      quality: { quality: { name: "/private", resolution: 123 } },
      customFormats: [{ name: "token=secret" }],
      languages: [{ id: 2, name: "https://private" }],
      mediaInfo: { resolution: "private" },
    }),
  ).toMatchObject({
    fileId: 71,
    sizeBytes: null,
    qualityName: null,
    reportedResolution: null,
    customFormatNames: null,
    languageNames: null,
    mediaResolution: null,
  });
  expect(
    projectCurrentFile(episode, 71, { id: 71, seriesId: 8, seasonNumber: 2 }),
  ).toBeNull();
});
