import { expect, test } from "vitest";
import {
  parseSearchReceipt,
  parseWantedPage,
  type WantedQuery,
  type WantedTarget,
} from "./private-business-wanted-contract";

const source = "arr-11111111-1111-4111-8111-111111111111";
const ref = "12345678-1234-4234-8234-123456789abc";
const target = { kind: "film", movieId: 7, tmdbId: 42000 } as const;
const episode = {
  kind: "episode",
  seriesId: 7,
  episodeId: 92,
  seasonNumber: 1,
  episodeNumber: 2,
} as const;
const observedAt = "2026-12-01T10:00:00Z";
const query: WantedQuery = {
  source,
  mode: "missing",
  monitored: true,
  page: 1,
  triage: true,
};
const wanted = {
  state: "observed",
  kind: "radarr",
  mode: "missing",
  monitored: true,
  page: 1,
  totalRecords: 1,
  nextPage: null,
  beyondPageLimit: false,
  observedAt,
  diskEvidence: "not-checked",
  actionability: "not-established",
  rows: [
    {
      media: {
        kind: "movie",
        movieId: 7,
        tmdbId: 42000,
        title: "Fixture",
        qualityProfileId: 11,
      },
      monitored: true,
      declaredFile: "absent",
      evidence: "native-missing",
      lastSearchAt: null,
    },
  ],
  triage: {
    queueTotalRecords: 0,
    queueRowsObserved: 0,
    rows: [
      {
        nativeId: 7,
        eligibility: "eligible-metadata",
        queueRelation: "not-observed-first-page",
      },
    ],
  },
};
function plan(t: WantedTarget, state: string) {
  return {
    scope: "explicit-targeted-search-review",
    operation: "targeted-search",
    execution: "not-authorized",
    nativeCommand: t.kind === "film" ? "MoviesSearch" : "EpisodeSearch",
    globalConflicts: "not-checked",
    state,
    preparationRef: ref,
    expiresAt: "2026-12-01T10:02:00Z",
    queueCoverage: "complete-identities",
    personalExclusions: "owner-observed",
    items: [
      {
        target: t,
        personalExclusion: "none",
        localConflict: "none-observed",
        reasons: [],
      },
    ],
  };
}
test("a bounded source wanted page yields exact film/episode targets; malformed pages never render", () => {
  expect(parseWantedPage(wanted, query, "radarr")?.rows[0]?.target).toEqual(
    target,
  );
  const episodePage = {
    ...wanted,
    kind: "sonarr",
    rows: [
      {
        ...wanted.rows[0],
        media: {
          ...episode,
          kind: "episode",
          seriesTitle: "Fixture series",
          episodeTitle: "Fixture episode",
          seriesMonitored: true,
          airAt: observedAt,
          qualityProfileId: 11,
        },
      },
    ],
    triage: {
      ...wanted.triage,
      rows: [{ ...wanted.triage.rows[0], nativeId: 92 }],
    },
  };
  expect(
    parseWantedPage(episodePage, query, "sonarr")?.rows[0]?.target,
  ).toEqual(episode);
  for (const forged of [
    { ...wanted, kind: "sonarr" },
    { ...wanted, totalRecords: 2 },
    { ...wanted, rows: [...wanted.rows, ...wanted.rows] },
    {
      ...wanted,
      triage: {
        ...wanted.triage,
        rows: [{ ...wanted.triage.rows[0], nativeId: 99 }],
      },
    },
    { ...wanted, targetedSearchPlan: plan(target, "prepared") },
  ])
    expect(parseWantedPage(forged, query, "radarr")).toBeNull();
});
test("confirmation must echo exact target and ref, complete queue, owner evidence and no conflict", () => {
  const prep: WantedQuery = {
    ...query,
    selection: [target],
    targetedSearch: { stage: "prepare" },
  };
  const confirm: WantedQuery = {
    ...query,
    selection: [target],
    targetedSearch: { stage: "confirm", preparationRef: ref },
  };
  expect(
    parseWantedPage(
      { ...wanted, targetedSearchPlan: plan(target, "prepared") },
      prep,
      "radarr",
    )?.plan?.kind,
  ).toBe("prepared");
  const valid = plan(target, "confirmed-preview");
  expect(
    parseWantedPage({ ...wanted, targetedSearchPlan: valid }, confirm, "radarr")
      ?.plan?.kind,
  ).toBe("confirmed-preview");
  for (const forged of [
    { ...valid, preparationRef: "22345678-1234-4234-8234-123456789abc" },
    { ...valid, queueCoverage: "incomplete" },
    { ...valid, personalExclusions: "not-checked" },
    {
      ...valid,
      items: [{ ...valid.items[0], target: { ...target, movieId: 8 } }],
    },
    {
      ...valid,
      items: [{ ...valid.items[0], localConflict: "own-unresolved" }],
    },
  ])
    expect(
      parseWantedPage(
        { ...wanted, targetedSearchPlan: forged },
        confirm,
        "radarr",
      ),
    ).toBeNull();
  expect(
    parseWantedPage({ ...wanted, targetedSearchPlan: valid }, prep, "radarr"),
  ).toBeNull();
});
test("only owner response identifying operation, source, channel and exact target is displayed as accepted", () => {
  const receipt = {
    sourceId: source,
    operationId: ref,
    operation: "targeted-search",
    channel: "web",
    target,
    state: "accepted",
  };
  const result = (r: unknown) => ({
    state: "journal-result",
    result: { receipt: r },
  });
  expect(parseSearchReceipt(result(receipt), source, target, ref)).toEqual({
    state: "accepted",
    operationId: ref,
  });
  for (const forged of [
    { ...receipt, sourceId: "other" },
    { ...receipt, channel: "mcp" },
    { ...receipt, target: episode },
    { ...receipt, operationId: "other" },
    { ...receipt, state: "download-complete" },
  ])
    expect(parseSearchReceipt(result(forged), source, target, ref)).toBeNull();
});

test("source count review is explicit and keeps unknown buckets distinct from zero", () => {
  const counts = {
    scope: "source-native-list-counts",
    state: "partial",
    buckets: [
      { mode: "missing", monitored: true, totalRecords: 1, observedAt },
      { mode: "missing", monitored: false, totalRecords: 0, observedAt },
      { mode: "cutoff", monitored: true, totalRecords: 0, observedAt },
      {
        mode: "cutoff",
        monitored: false,
        totalRecords: null,
        observedAt: null,
      },
    ],
  };
  const q = { ...query, sourceTotals: true as const };
  expect(
    parseWantedPage(
      { ...wanted, sourceSummary: counts },
      q,
      "radarr",
    )?.sourceCounts?.map((b) => b.total),
  ).toEqual([1, 0, 0, null]);
  expect(
    parseWantedPage({ ...wanted, sourceSummary: counts }, query, "radarr"),
  ).toBeNull();
  expect(
    parseWantedPage(
      { ...wanted, sourceSummary: { ...counts, state: "observed" } },
      q,
      "radarr",
    ),
  ).toBeNull();
  expect(
    parseWantedPage(
      {
        ...wanted,
        sourceSummary: {
          ...counts,
          buckets: [
            { ...counts.buckets[0], totalRecords: 2 },
            ...counts.buckets.slice(1),
          ],
        },
      },
      q,
      "radarr",
    ),
  ).toBeNull();
});
