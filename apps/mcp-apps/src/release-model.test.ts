import { expect, test } from "vitest";
import {
  acceptRelease,
  emptyReleaseState,
  nextReleaseSelection,
  rejectRelease,
  releaseSelectionMeta,
  selectRelease,
} from "./release-model";
const source = "arr-00000000-0000-0000-0000-000000000001";
const foreign = "arr-00000000-0000-0000-0000-000000000002";
const target = { kind: "film", movieId: 42, tmdbId: 12345 };
const sessionId = "10000000-0000-4000-8000-000000000001";
const query = { source, target, page: 1, pageSize: 2, filter: "all" };
const first = {
  rank: 1,
  scope: "film",
  decision: "approved",
  qualityId: 5,
  customFormatScore: 4,
  sizeBytes: 100,
  rejectionCount: 0,
  title: "Fixture title",
  indexer: "Fixture indexer",
  protocol: "torrent",
  ageDays: 1,
  qualityName: "HDTV",
  reportedResolution: 1080,
  customFormatNames: [],
  mappedEpisodeNumbers: null,
  fullSeason: null,
};
const second = {
  ...first,
  rank: 2,
  title: "Fixture rejected",
  sizeBytes: 200,
  decision: "rejected",
  customFormatScore: 1,
  rejectionCount: 1,
  knownRejections: ["Release is blocklisted"],
};
const base = {
  status: "observed",
  source,
  target,
  sessionId,
  observedAt: "2026-12-30T10:00:00Z",
  feedHealth: "unverified",
  filter: "all",
  page: 1,
  pageSize: 2,
  nextPage: 2,
  total: 3,
  compatible: 2,
  rejected: 1,
  packs: 0,
  observedRows: 3,
  omitted: 0,
  truncated: false,
  nativeRows: 3,
  rows: [first, second],
};
const envelope = (data: unknown = base, selection: unknown = query) => ({
  structuredContent: data,
  _meta: { [releaseSelectionMeta]: selection },
});
test("release view uses only exact cached session for page/filter and visible distinct comparison ranks", () => {
  const pending = selectRelease(emptyReleaseState(), query),
    ready = acceptRelease(pending, envelope());
  expect(ready.status).toBe("ready");
  expect(nextReleaseSelection(ready, "next")).toEqual({
    ...query,
    sessionId,
    page: 2,
  });
  expect(
    nextReleaseSelection(ready, { kind: "filter", filter: "rejected" }),
  ).toEqual({ ...query, sessionId, filter: "rejected" });
  expect(
    nextReleaseSelection(ready, { kind: "compare", ranks: [1, 3] }),
  ).toBeNull();
  const q = nextReleaseSelection(ready, { kind: "compare", ranks: [1, 2] });
  expect(q).toEqual({ ...query, sessionId, compareRanks: [1, 2] });
  const next = selectRelease(ready, q);
  expect(next.data).toBeNull();
  expect(acceptRelease(next, envelope(), ready.version)).toBe(next);
  const result = {
    ...base,
    comparison: {
      status: "observed",
      ranks: [1, 2],
      first,
      second,
      difference: { sizeBytes: 100, customFormatScore: -3, resolution: 0 },
    },
  };
  expect(acceptRelease(next, envelope(result, q)).status).toBe("ready");
  expect(
    acceptRelease(
      next,
      envelope(
        {
          ...result,
          comparison: {
            ...result.comparison,
            difference: { ...result.comparison.difference, sizeBytes: -100 },
          },
        },
        q,
      ),
    ).status,
  ).toBe("unavailable");
  expect(nextReleaseSelection(rejectRelease(ready), "next")).toBeNull();
});
test("rejects foreign/malformed scope, rank, counts, session and write-like fields", () => {
  const pending = selectRelease(emptyReleaseState(), query);
  for (const bad of [
    { structuredContent: base },
    envelope(base, { ...query, source: foreign }),
    envelope({ ...base, source: foreign }),
    envelope({ ...base, target: { ...target, tmdbId: 9 } }),
    envelope({ ...base, rows: [first, { ...second, rank: 1 }] }),
    envelope({ ...base, total: 4 }),
    envelope({ ...base, rows: [first, { ...second, scope: "pack" }] }),
    envelope({
      ...base,
      rows: [first, { ...second, indexer: "token=secret" }],
    }),
    envelope({ ...base, preparation: { status: "revalidated" } }),
    { ...envelope(), isError: true },
  ])
    expect(acceptRelease(pending, bad).status).toBe("unavailable");
  expect(
    selectRelease(pending, { ...query, sessionId, prepareRank: 1 }).selection,
  ).toBeNull();
  expect(
    selectRelease(pending, { ...query, sessionId, compareFileRank: 1 })
      .selection,
  ).toBeNull();
  const stale = selectRelease(pending, { ...query, sessionId, page: 2 });
  expect(
    acceptRelease(
      stale,
      envelope(
        {
          ...base,
          page: 2,
          rows: [{ ...first, rank: 3 }],
          nextPage: null,
          sessionId: "10000000-0000-4000-8000-000000000002",
        },
        { ...query, sessionId, page: 2 },
      ),
    ).status,
  ).toBe("unavailable");
});
test("exact episode mapping refuses unrelated packs, accepts partial and empty evidence only with coherent totals", () => {
  const ep = {
    kind: "episode",
    seriesId: 8,
    seasonNumber: 2,
    episodeNumber: 3,
    episodeId: 99,
  };
  const q = { ...query, target: ep, pageSize: 10 };
  const item = {
    ...first,
    scope: "pack",
    mappedEpisodeNumbers: [3, 4],
    fullSeason: false,
  };
  const d = {
    ...base,
    target: ep,
    pageSize: 10,
    nextPage: null,
    nativeRows: 2,
    observedRows: 1,
    omitted: 1,
    total: 1,
    compatible: 0,
    rejected: 0,
    packs: 1,
    status: "partial",
    rows: [item],
  };
  const p = selectRelease(emptyReleaseState(), q);
  expect(acceptRelease(p, envelope(d, q)).status).toBe("ready");
  expect(
    acceptRelease(
      p,
      envelope({ ...d, rows: [{ ...item, mappedEpisodeNumbers: [4, 5] }] }, q),
    ).status,
  ).toBe("unavailable");
  expect(
    acceptRelease(
      p,
      envelope({ ...d, rows: [{ ...item, mappedEpisodeNumbers: [3, 3] }] }, q),
    ).status,
  ).toBe("unavailable");
  expect(
    acceptRelease(
      p,
      envelope(
        {
          ...d,
          status: "empty",
          rows: [],
          nativeRows: 0,
          observedRows: 0,
          omitted: 0,
          total: 0,
          packs: 0,
        },
        q,
      ),
    ).status,
  ).toBe("ready");
});
