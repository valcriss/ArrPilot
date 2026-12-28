import { expect, test } from "vitest";
import {
  readExactRadarrFileMetadata,
  readExactRadarrFileQuality,
  libraryFileMetadata,
} from "./private-library-file-metadata.js";
import { readLibraryRowMetadata } from "./private-library-metadata.js";
const movie = {
  id: 3,
  hasFile: true,
  movieFileId: 7,
  movieFile: {
    id: 7,
    movieId: 3,
    path: "/private/movies/example.mkv",
    mediaInfo: {
      videoCodec: "x265",
      videoDynamicRangeType: "DV HDR10",
      audioStreams: [
        {
          codec: "DTS-HD MA",
          language: "FR",
          channels: 5.1,
          title: "private title",
        },
        { codec: "AAC", language: "eng", channels: 2 },
      ],
      subtitleStreams: [{ language: "fr" }, { language: "und" }],
      audioLanguages: "Should not be used",
    },
  },
};
test("only exact linked Radarr current embedded file exposes bounded technical fields", () => {
  const media = readExactRadarrFileMetadata(movie)!;
  expect(media).toEqual({
    videoCodec: "hevc",
    dynamicRange: "dv-hdr10",
    audioTracks: [
      { codec: "dts-hd", language: "fr", channels: 5.1 },
      { codec: "aac", language: "eng", channels: 2 },
    ],
    subtitleLanguages: ["fr", null],
  });
  expect(libraryFileMetadata.safeParse(media).success).toBe(true);
  expect(JSON.stringify(media)).not.toContain("private");
  expect(readLibraryRowMetadata(movie, "radarr").fileMetadata).toEqual(media);
  expect(readLibraryRowMetadata(movie, "sonarr").fileMetadata).toBeUndefined();
  for (const raw of [
    { ...movie, hasFile: false },
    { ...movie, movieFileId: 8 },
    { ...movie, id: 4 },
    { ...movie, movieFile: { ...movie.movieFile, movieId: 9 } },
    { ...movie, movieFile: { ...movie.movieFile, id: 8 } },
    { ...movie, movieFile: null },
  ])
    expect(readExactRadarrFileMetadata(raw)).toBeUndefined();
});
test("unknown labels and summary-only fields cannot manufacture tracks; explicit empty lists are distinct", () => {
  const raw = (mediaInfo: unknown) => ({
    ...movie,
    movieFile: { ...movie.movieFile, mediaInfo },
  });
  expect(
    readExactRadarrFileMetadata(
      raw({
        videoCodec: "/private",
        audioCodec: "AAC",
        audioChannels: 5.1,
        audioLanguages: "eng",
        subtitles: "fr",
      }),
    ),
  ).toBeUndefined();
  expect(
    readExactRadarrFileMetadata(raw({ audioStreams: [], subtitleStreams: [] })),
  ).toEqual({
    videoCodec: null,
    dynamicRange: null,
    audioTracks: [],
    subtitleLanguages: [],
  });
  expect(
    readExactRadarrFileMetadata(
      raw({
        audioStreams: [{ codec: "???", language: "und", channels: 99 }],
        subtitleStreams: [{ language: "https://private" }],
      }),
    ),
  ).toEqual({
    videoCodec: null,
    dynamicRange: null,
    audioTracks: [{ codec: null, language: null, channels: null }],
    subtitleLanguages: [null],
  });
  expect(
    readExactRadarrFileMetadata(
      raw({ audioStreams: Array(17).fill({ codec: "aac" }) }),
    ),
  ).toBeUndefined();
});

test("exact linked quality and custom formats are independent of mediaInfo and never disclose native labels or rules", () => {
  const q = {
    ...movie,
    movieFile: {
      ...movie.movieFile,
      mediaInfo: null,
      quality: { quality: { id: 5, name: "private quality" } },
      customFormats: [
        { id: 22, name: "private label", specifications: ["hidden"] },
        { id: 17 },
      ],
      customFormatScore: -5,
    },
  };
  const expected = {
    qualityId: 5,
    customFormatIds: [17, 22],
    customFormatScore: -5,
  };
  expect(readExactRadarrFileQuality(q)).toEqual(expected);
  expect(readLibraryRowMetadata(q, "radarr").fileQualityMetadata).toEqual(
    expected,
  );
  expect(
    readLibraryRowMetadata(q, "sonarr").fileQualityMetadata,
  ).toBeUndefined();
  expect(JSON.stringify(readExactRadarrFileQuality(q))).not.toContain(
    "private",
  );
  expect(readExactRadarrFileQuality({ ...q, hasFile: false })).toBeUndefined();
  expect(readExactRadarrFileQuality({ ...q, movieFileId: 8 })).toBeUndefined();
  expect(
    readExactRadarrFileQuality({
      ...q,
      movieFile: { ...q.movieFile, movieId: 9 },
    }),
  ).toBeUndefined();
  expect(
    readExactRadarrFileQuality({
      ...q,
      movieFile: { ...q.movieFile, customFormats: [], customFormatScore: 0 },
    }),
  ).toMatchObject({ customFormatIds: [], customFormatScore: 0 });
  for (const customFormats of [
    [{ id: 1 }, { id: 1 }],
    [{ id: -1 }],
    [{ name: "missing id" }],
    Array.from({ length: 65 }, (_, i) => ({ id: i + 1 })),
  ])
    expect(
      readExactRadarrFileQuality({
        ...q,
        movieFile: { ...q.movieFile, customFormats },
      }),
    ).toMatchObject({ customFormatIds: null, customFormatScore: -5 });
  expect(
    readExactRadarrFileQuality({
      ...q,
      movieFile: {
        ...q.movieFile,
        quality: { quality: { id: 0 } },
        customFormats: undefined,
        customFormatScore: 1.5,
      },
    }),
  ).toBeUndefined();
});
