import { expect, test } from "vitest";
import {
  parseReleaseReview,
  type ReleaseQuery,
} from "./private-business-release-contract";
const source = "arr-11111111-1111-4111-8111-111111111111",
  sessionId = "11111111-1111-4111-8111-111111111111";
const q: ReleaseQuery = {
  source,
  target: { kind: "episode", seriesId: 7, seasonNumber: 1, episodeNumber: 2 },
  page: 1,
  pageSize: 10,
  filter: "compatible",
};
const candidate = {
  rank: 1,
  scope: "episode",
  decision: "approved",
  title: "Fictional Release",
  qualityName: "HD",
  reportedResolution: 1080,
  sizeBytes: 1000,
  customFormatScore: 12,
  mappedEpisodeNumbers: [2],
  fullSeason: false,
  languageNames: ["French"],
};
const result = {
  source,
  target: { ...q.target, episodeId: 8 },
  sessionId,
  observedAt: "2027-01-01T12:00:00Z",
  feedHealth: "unverified",
  status: "observed",
  filter: "compatible",
  page: 1,
  pageSize: 10,
  nextPage: null,
  total: 1,
  compatible: 1,
  rejected: 0,
  packs: 0,
  observedRows: 1,
  omitted: 0,
  nativeRows: 1,
  truncated: false,
  rows: [candidate],
};
const wrap = (r: unknown) => r;
test("release view binds exact source, episode coordinates, session and page before rendering", () => {
  expect(parseReleaseReview(wrap(result), q)).toMatchObject({
    status: "observed",
    rows: [{ rank: 1, scope: "episode", score: 12, languages: ["French"] }],
  });
  for (const bad of [
    { ...result, source: "elsewhere" },
    { ...result, target: { ...result.target, episodeNumber: 3 } },
    { ...result, preparation: {} },
    { ...result, confirmation: {} },
    { ...result, rows: [{ ...candidate, decision: "rejected" }] },
    {
      ...result,
      rows: [{ ...candidate, scope: "pack", mappedEpisodeNumbers: [2, 3] }],
    },
  ]) {
    expect(parseReleaseReview(wrap(bad), q)).toBeNull();
  }
  expect(
    parseReleaseReview(wrap(result), {
      ...q,
      sessionId: "22222222-2222-4222-8222-222222222222",
    }),
  ).toBeNull();
});
test("explicit pack and existing-file evidence are not interchangeable with compatible results", () => {
  const pack = {
    ...candidate,
    scope: "pack",
    fullSeason: true,
    mappedEpisodeNumbers: [1, 2, 3],
  };
  expect(
    parseReleaseReview(
      wrap({
        ...result,
        filter: "pack",
        compatible: 0,
        packs: 1,
        rows: [pack],
      }),
      { ...q, filter: "pack" },
    ),
  ).toMatchObject({ rows: [{ scope: "pack", episodes: [1, 2, 3] }] });
  expect(
    parseReleaseReview(
      wrap({
        ...result,
        fileComparison: {
          status: "observed",
          rank: 1,
          candidate,
          file: { qualityName: "HD", sizeBytes: 750 },
        },
      }),
      { ...q, sessionId, compareFileRank: 1 },
    ),
  ).toMatchObject({ file: { rank: 1, size: 750 } });
  expect(
    parseReleaseReview(
      wrap({
        ...result,
        fileComparison: {
          status: "observed",
          rank: 2,
          candidate,
          file: { qualityName: "HD", sizeBytes: 750 },
        },
      }),
      { ...q, sessionId, compareFileRank: 1 },
    ),
  ).toBeNull();
  expect(parseReleaseReview(wrap({ status: "busy" }), q)).toEqual({
    status: "busy",
  });
});
