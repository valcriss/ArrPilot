import { expect, test } from "vitest";
import {
  maxDemoAudioStreams,
  projectDemoFilmMediaInfo,
} from "./demo-film-media-info.js";

test("keeps an explicit empty track list separate from an unknown one", () => {
  for (const input of [
    null,
    [],
    {},
    0,
    { audioStreams: null },
    { audioStreams: "stereo" },
    { audioStreams: [null] },
    {
      audioStreams: Array(maxDemoAudioStreams + 1).fill({
        codec: "AAC",
        channels: 2,
      }),
    },
  ]) {
    expect(projectDemoFilmMediaInfo(input)).toBeNull();
  }
  expect(projectDemoFilmMediaInfo({ audioStreams: [] })).toEqual({
    videoCodec: null,
    videoDynamicRangeType: null,
    audioStreams: [],
    subtitleStreams: null,
  });
});

test("sanitizes fields independently without inferring codecs, HDR or channels", () => {
  expect(
    projectDemoFilmMediaInfo({
      videoCodec: "x265",
      videoDynamicRangeType: "DV HDR10",
      audioStreams: [
        { codec: "DTS-HD MA", channels: 7.1, language: "French" },
        { codec: " x", channels: 2 },
        { codec: "x\r", channels: 33 },
        { channels: "5.1" },
        { codec: "AAC", channels: 1.01 },
      ],
    }),
  ).toEqual({
    videoCodec: "x265",
    videoDynamicRangeType: "DV HDR10",
    subtitleStreams: null,
    audioStreams: [
      { codec: "DTS-HD MA", channels: 7.1, language: null },
      { codec: null, channels: 2, language: null },
      { codec: null, channels: null, language: null },
      { codec: null, channels: null, language: null },
      { codec: "AAC", channels: null, language: null },
    ],
  });
});

test("projects language tags and subtitle flags without inferring names or absent tracks", () => {
  expect(
    projectDemoFilmMediaInfo({
      audioStreams: [
        { language: "pt-BR", codec: "AAC" },
        { language: "und" },
        { language: "English" },
        { language: "zh-Hant" },
      ],
      subtitleStreams: [
        {
          language: "eng",
          format: "subrip",
          forced: false,
          hearingImpaired: true,
          title: "private",
        },
        { language: "mul", forced: "true", hearingImpaired: 1 },
      ],
    }),
  ).toEqual({
    videoCodec: null,
    videoDynamicRangeType: null,
    audioStreams: [
      { language: "pt-BR", codec: "AAC", channels: null },
      { language: null, codec: null, channels: null },
      { language: null, codec: null, channels: null },
      { language: "zh-Hant", codec: null, channels: null },
    ],
    subtitleStreams: [
      {
        language: "eng",
        format: "subrip",
        forced: false,
        hearingImpaired: true,
      },
      { language: null, format: null, forced: null, hearingImpaired: null },
    ],
  });
  expect(
    projectDemoFilmMediaInfo({ subtitleStreams: [] })?.subtitleStreams,
  ).toEqual([]);
  for (const subtitleStreams of [
    "eng",
    [null],
    Array(33).fill({ language: "eng" }),
  ]) {
    expect(
      projectDemoFilmMediaInfo({ subtitleStreams, videoCodec: "x265" })
        ?.subtitleStreams,
    ).toBeNull();
  }
});
