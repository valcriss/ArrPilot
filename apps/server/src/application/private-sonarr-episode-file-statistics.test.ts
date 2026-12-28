import { expect, test } from "vitest";
import { projectPrivateSonarrEpisodes } from "./private-sonarr-episodes.js";
import {
  privateEpisodeFileStatistics,
  summarizePrivateEpisodeFiles,
} from "./private-sonarr-episode-file-statistics.js";

test("episode statistics retain unique memberships per episode, unknowns, empty, partial and bounded omissions", () => {
  const base = { seriesId: 7, seasonNumber: 1, monitored: true };
  const shared = {
    id: 5,
    seriesId: 7,
    mediaInfo: {
      resolution: "1920x1080",
      videoCodec: "HEVC",
      audioStreams: [
        { codec: "DTS", language: "fra", channels: 5.1 },
        { codec: "DTS", language: "fra", channels: 2 },
        { codec: "DTS", language: "und", channels: 2 },
      ],
      subtitleStreams: [],
      audioCodec: "DTS",
      audioChannels: 5.1,
      audioLanguages: "fra/eng",
      audioStreamCount: 3,
    },
    quality: { quality: { id: 5 } },
    customFormats: [{ id: 17 }],
    customFormatScore: -5,
  };
  const raws = [
    ...Array.from({ length: 2 }, (_, i) => ({
      ...base,
      id: i + 1,
      episodeNumber: i + 1,
      hasFile: true,
      episodeFileId: 5,
      episodeFile: shared,
    })),
    { ...base, id: 3, episodeNumber: 3, hasFile: false },
    { ...base, id: 4, episodeNumber: 4 },
    { ...base, id: 5, episodeNumber: 5, hasFile: true },
    ...Array.from({ length: 65 }, (_, i) => ({
      ...base,
      id: 6 + i,
      episodeNumber: 6 + i,
      hasFile: true,
      episodeFileId: 100 + i,
      episodeFile: {
        id: 100 + i,
        seriesId: 7,
        customFormats: [{ id: 100 + i }],
      },
    })),
  ];
  const rows = projectPrivateSonarrEpisodes(7, raws, true)!;
  const stats = summarizePrivateEpisodeFiles(rows);
  expect(privateEpisodeFileStatistics.safeParse(stats).success).toBe(true);
  expect(stats).toMatchObject({
    episodes: 70,
    reportedFileEpisodes: 68,
    noFileEpisodes: 1,
    unknownFileEpisodes: 1,
    exactDeclarationEpisodes: 67,
    distributions: {
      videoCodecs: {
        buckets: [{ value: "hevc", count: 2 }],
        taggedEpisodes: 2,
        unknownEpisodes: 66,
      },
      trackAudioCodecs: {
        buckets: [{ value: "dts", count: 2 }],
        taggedEpisodes: 2,
      },
      trackAudioLanguages: {
        buckets: [{ value: "fra", count: 2 }],
        partialEpisodes: 2,
      },
      reportedAudioLanguages: {
        buckets: [
          { value: "eng", count: 2 },
          { value: "fra", count: 2 },
        ],
      },
      subtitleLanguages: { emptyEpisodes: 2, unknownEpisodes: 66 },
      customFormatIds: {
        taggedEpisodes: 67,
        unknownEpisodes: 1,
        omittedMemberships: 2,
      },
    },
  });
  expect(stats.distributions.customFormatIds.buckets).toHaveLength(64);
  expect(
    privateEpisodeFileStatistics.safeParse({
      ...stats,
      distributions: {
        ...stats.distributions,
        videoCodecs: {
          ...stats.distributions.videoCodecs,
          buckets: [{ value: "/secret", count: 2 }],
        },
      },
    }).success,
  ).toBe(false);
  expect(summarizePrivateEpisodeFiles([])).toMatchObject({
    episodes: 0,
    reportedFileEpisodes: 0,
  });
});
