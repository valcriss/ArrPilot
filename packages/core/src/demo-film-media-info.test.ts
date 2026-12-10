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
    audioStreams: [
      { codec: "DTS-HD MA", channels: 7.1 },
      { codec: null, channels: 2 },
      { codec: null, channels: null },
      { codec: null, channels: null },
      { codec: "AAC", channels: null },
    ],
  });
});
