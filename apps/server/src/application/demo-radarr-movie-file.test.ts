import { expect, test } from "vitest";
import { projectDemoRadarrFile } from "./demo-radarr-movie-file.js";
import { createLocalRadarrMovieFileFixture } from "../infrastructure/local-arr-read-fixture.js";

const raw = {
  id: 401,
  movieId: 31,
  path: "/fixture/private-movie-path.example",
  quality: { quality: { name: "Do not use the name", resolution: 1080 } },
};

test("only keeps the declared supported resolution from a unique matching file", () => {
  expect(projectDemoRadarrFile(31, [raw])).toEqual({ resolution: 1080 });
  expect(
    projectDemoRadarrFile(31, [
      { ...raw, quality: { quality: { resolution: 720 } } },
    ]),
  ).toEqual({ resolution: 720 });
  expect(
    projectDemoRadarrFile(31, [
      { ...raw, quality: { quality: { resolution: 2160 } } },
    ]),
  ).toEqual({ resolution: 2160 });
});

test("rejects foreign, missing, ambiguous or malformed observations without inferring from labels", () => {
  for (const payload of [
    null,
    [],
    [null],
    [{}],
    [raw, { ...raw, id: 402 }],
    [{ ...raw, movieId: 32 }],
    [{ ...raw, id: 0 }],
    [{ ...raw, id: "401" }],
    [{ ...raw, quality: null }],
    [{ ...raw, quality: { quality: "2160p" } }],
    [{ ...raw, quality: { quality: { name: "2160p" } } }],
    [{ ...raw, quality: { quality: { resolution: 480 } } }],
    [{ ...raw, quality: { quality: { resolution: "1080" } } }],
  ])
    expect(projectDemoRadarrFile(31, payload)).toBeNull();
  for (const id of [-1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1])
    expect(() =>
      createLocalRadarrMovieFileFixture(id, () => [], {
        port: 8080,
        key: "fictional-test-key",
      }),
    ).toThrow("Invalid local Radarr movie id");
});

test("projects a signed declared custom format score independently of quality", () => {
  for (const customFormatScore of [-2147483648, -5, 0, 60, 2147483647]) {
    expect(
      projectDemoRadarrFile(31, [{ id: 401, movieId: 31, customFormatScore }]),
    ).toEqual({ customFormatScore });
  }
  for (const customFormatScore of [
    null,
    "0",
    true,
    1.5,
    2147483648,
    -2147483649,
  ]) {
    expect(projectDemoRadarrFile(31, [{ ...raw, customFormatScore }])).toEqual({
      resolution: 1080,
    });
  }
  expect(
    projectDemoRadarrFile(31, [{ ...raw, movieId: 32, customFormatScore: 0 }]),
  ).toBeNull();
  expect(
    projectDemoRadarrFile(31, [raw, { ...raw, customFormatScore: 0 }]),
  ).toBeNull();
});

test("projects only declared format identities from the same unique file", () => {
  const identities = [{ id: 22, name: "Test WEB" }];
  expect(
    projectDemoRadarrFile(31, [
      {
        id: 401,
        movieId: 31,
        customFormats: [{ ...identities[0], specifications: ["private"] }],
      },
    ]),
  ).toEqual({ matchedFormats: identities });
  expect(projectDemoRadarrFile(31, [{ ...raw, customFormats: [] }])).toEqual({
    resolution: 1080,
    matchedFormats: [],
  });
  for (const customFormats of [
    null,
    {},
    [{ id: 22, name: "bad\nname" }],
    [...identities, ...identities],
    Array.from({ length: 129 }, (_, n) => ({ id: n + 1, name: "x" })),
    [{ id: 1.5, name: "x" }],
    [{ id: 0, name: "x" }],
    [{ id: 99, name: " " }],
  ]) {
    expect(
      projectDemoRadarrFile(31, [
        { ...raw, customFormats, customFormatScore: 0 },
      ]),
    ).toEqual({ resolution: 1080, customFormatScore: 0 });
  }
  expect(
    projectDemoRadarrFile(31, [raw, { ...raw, customFormats: identities }]),
  ).toBeNull();
});

test("projects only observed media info from the uniquely linked Radarr file", () => {
  const movie = {
    id: 401,
    movieId: 31,
    sceneName: "HDR.H265",
    mediaInfo: {
      videoCodec: "x264",
      videoDynamicRangeType: "",
      audioStreams: [
        { codec: "AAC", channels: 2, language: "private-label" },
        { codec: "/private/path", channels: 0 },
      ],
      path: "/other/private",
    },
  };
  expect(projectDemoRadarrFile(31, [movie])).toEqual({
    mediaInfo: {
      videoCodec: "x264",
      videoDynamicRangeType: null,
      subtitleStreams: null,
      audioStreams: [
        { codec: "AAC", channels: 2, language: null },
        { codec: null, channels: null, language: null },
      ],
    },
  });
  expect(projectDemoRadarrFile(31, [{ ...movie, movieId: 32 }])).toBeNull();
  expect(projectDemoRadarrFile(31, [movie, movie])).toBeNull();
  expect(
    projectDemoRadarrFile(31, [
      { ...raw, mediaInfo: { audioCodec: "DTS", audioChannels: 2 } },
    ]),
  ).toEqual({ resolution: 1080 });
});

test("projects only positive, safe byte counts from the exact declared file", () => {
  const size = 4 * 1024 ** 3;
  const sized = {
    id: 401,
    movieId: 31,
    size,
    path: "/fixture/private-size-example",
  };
  expect(projectDemoRadarrFile(31, [sized])).toEqual({ fileSizeBytes: size });
  expect(projectDemoRadarrFile(32, [sized])).toBeNull();
  expect(projectDemoRadarrFile(31, [sized, sized])).toBeNull();
  for (const invalid of [
    0,
    -1,
    1.5,
    "12",
    Number.MAX_SAFE_INTEGER + 1,
    Infinity,
  ]) {
    expect(projectDemoRadarrFile(31, [{ ...sized, size: invalid }])).toBeNull();
  }
});
