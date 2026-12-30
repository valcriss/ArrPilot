import { expect, test } from "vitest";
import {
  acceptWanted,
  emptyWantedState,
  nextWantedSelection,
  rejectWanted,
  selectWanted,
  wantedSelectionMeta,
} from "./wanted-model";
const source = "arr-00000000-0000-0000-0000-000000000001";
const foreign = "arr-00000000-0000-0000-0000-000000000002";
const query = { source, mode: "missing", monitored: true, page: 1 };
const row = {
  media: {
    kind: "movie",
    movieId: 1,
    tmdbId: 123,
    title: "<script>fixture</script>",
    qualityProfileId: 11,
    availability: "reported-available",
    digitalReleaseAt: null,
    physicalReleaseAt: null,
  },
  monitored: true,
  declaredFile: "absent",
  evidence: "native-missing",
  lastSearchAt: null,
};
const observedAt = "2026-12-30T08:00:00Z";
const data = {
  state: "observed",
  kind: "radarr",
  mode: "missing",
  monitored: true,
  page: 1,
  totalRecords: 26,
  nextPage: 2,
  beyondPageLimit: false,
  observedAt,
  rows: Array.from({ length: 25 }, (_, i) => ({
    ...row,
    media: { ...row.media, movieId: i + 1 },
  })),
  summary: {
    scope: "current-page-only",
    entries: 25,
    monitored: 25,
    unmonitored: 0,
    futureEpisodes: 0,
    specials: 0,
    availabilityUnknown: 0,
  },
  transferEvidence: "not-checked",
  diskEvidence: "not-checked",
  actionability: "not-established",
};
const response = (d: unknown = data, q: unknown = query) => ({
  structuredContent: d,
  _meta: { [wantedSelectionMeta]: q },
});
test("read only wanted selection preserves exact source, mode, native filter and pagination", () => {
  const pending = selectWanted(emptyWantedState(), { source, mode: "missing" });
  const ready = acceptWanted(pending, response());
  expect(ready.status).toBe("ready");
  expect(ready.data?.rows[0]?.media).toMatchObject({
    title: "<script>fixture</script>",
  });
  expect(nextWantedSelection(ready, "next")).toEqual({ ...query, page: 2 });
  expect(nextWantedSelection(ready, "previous")).toBeNull();
  const next = selectWanted(ready, nextWantedSelection(ready, "next"));
  expect(next.data).toBeNull();
  expect(acceptWanted(next, response(), ready.version)).toBe(next);
  expect(nextWantedSelection(rejectWanted(next), "refresh")).toEqual({
    ...query,
    page: 2,
  });
});
test("fails closed on missing metadata, foreign sources, changed filters, incorrect counts or action fields", () => {
  const pending = selectWanted(emptyWantedState(), query);
  for (const bad of [
    { structuredContent: data },
    { ...response(), isError: true },
    response(data, { ...query, source: foreign }),
    response(data, { ...query, monitored: false }),
    response(data, { ...query, mode: "cutoff" }),
    response(data, { ...query, page: 2 }),
    response({ ...data, nextPage: 3 }),
    response({ ...data, rows: data.rows.slice(1) }),
    response({ ...data, summary: { ...data.summary, monitored: 24 } }),
    response({ ...data, rows: [...data.rows.slice(1), data.rows[1]] }),
    response({
      ...data,
      rows: [{ ...row, declaredFile: "present" }, ...data.rows.slice(1)],
    }),
    response({ ...data, targetedSearchPlan: {} }),
    response({ ...data, selectionPreview: {} }),
    response({ state: "unavailable" }),
  ]) {
    const rejected = acceptWanted(pending, bad);
    expect(rejected.status).toBe("unavailable");
    expect(rejected.data).toBeNull();
  }
  for (const bad of [
    { ...query, targetedSearch: { stage: "prepare" } },
    { ...query, selection: [] },
    { ...query, source: "foreign" },
    { ...query, page: 101 },
    { ...query, triage: false },
  ])
    expect(selectWanted(emptyWantedState(), bad).selection).toBeNull();
});
test("triage and separate native totals remain bounded, partial and not actionable", () => {
  const q = { ...query, triage: true, sourceTotals: true };
  const triage = {
    scope: "wanted-page-and-first-queue-page",
    queueObservedAt: null,
    queueTotalRecords: null,
    queueRowsObserved: null,
    rows: data.rows.map((r) => ({
      nativeId: r.media.movieId,
      eligibility: "eligible-metadata",
      queueRelation: "unavailable",
      daysSinceAir: null,
    })),
    eligibilityCounts: {
      unmonitored: 0,
      "quality-upgrade": 0,
      special: 0,
      future: 0,
      "not-available": 0,
      unknown: 0,
      "eligible-metadata": 25,
    },
    queueCounts: {
      "reported-exact": 0,
      "reported-series-only": 0,
      "not-observed-first-page": 0,
      unavailable: 25,
    },
  };
  const sourceSummary = {
    scope: "source-native-list-counts",
    state: "partial",
    buckets: [
      { mode: "missing", monitored: true, totalRecords: 26, observedAt },
      {
        mode: "missing",
        monitored: false,
        totalRecords: null,
        observedAt: null,
      },
      { mode: "cutoff", monitored: true, totalRecords: 3, observedAt },
      { mode: "cutoff", monitored: false, totalRecords: 0, observedAt },
    ],
  };
  const out = {
    ...data,
    triage,
    transferEvidence: "queue-page-unavailable",
    sourceSummary,
  };
  const pending = selectWanted(emptyWantedState(), q);
  const ready = acceptWanted(pending, response(out, q));
  expect(ready.status).toBe("ready");
  expect(nextWantedSelection(ready, "next")).toEqual({ ...q, page: 2 });
  for (const bad of [
    { ...out, transferEvidence: "not-checked" },
    { ...out, triage: { ...triage, rows: triage.rows.slice(1) } },
    {
      ...out,
      triage: {
        ...triage,
        queueCounts: { ...triage.queueCounts, unavailable: 24 },
      },
    },
    {
      ...out,
      triage: {
        ...triage,
        rows: [
          { ...triage.rows[0], queueRelation: "reported-exact" },
          ...triage.rows.slice(1),
        ],
      },
    },
    { ...out, sourceSummary: { ...sourceSummary, state: "observed" } },
    {
      ...out,
      sourceSummary: {
        ...sourceSummary,
        buckets: [
          { ...sourceSummary.buckets[0], totalRecords: 27 },
          ...sourceSummary.buckets.slice(1),
        ],
      },
    },
    {
      ...out,
      sourceSummary: {
        ...sourceSummary,
        buckets: [...sourceSummary.buckets.slice(1), sourceSummary.buckets[1]],
      },
    },
    { ...out, actionability: "established" },
  ])
    expect(acceptWanted(pending, response(bad, q)).status).toBe("unavailable");
});
test("empty native result is distinct from a missing response", () => {
  const pending = selectWanted(emptyWantedState(), query);
  const ready = acceptWanted(
    pending,
    response({
      ...data,
      totalRecords: 0,
      nextPage: null,
      rows: [],
      summary: { ...data.summary, entries: 0, monitored: 0 },
    }),
  );
  expect(ready.status).toBe("ready");
  expect(ready.data?.rows).toEqual([]);
  expect(nextWantedSelection(ready, "next")).toBeNull();
  expect(
    acceptWanted(ready, response({ state: "unavailable" })).data,
  ).toBeNull();
});

test("Sonarr cutoff retains reported series-only queue evidence and episode age", () => {
  const q = { source, mode: "cutoff", monitored: true, page: 1, triage: true };
  const episode = {
    media: {
      kind: "episode",
      seriesId: 21,
      episodeId: 8,
      seriesTitle: "Series",
      episodeTitle: "Episode",
      seasonNumber: 1,
      episodeNumber: 2,
      episodeMonitored: true,
      seriesMonitored: true,
      airAt: "2026-12-28T08:00:00Z",
      airing: "aired",
      qualityProfileId: 11,
    },
    monitored: true,
    declaredFile: "present",
    evidence: "native-cutoff-unmet",
    lastSearchAt: null,
  };
  const triage = {
    scope: "wanted-page-and-first-queue-page",
    queueObservedAt: observedAt,
    queueTotalRecords: 30,
    queueRowsObserved: 25,
    rows: [
      {
        nativeId: 8,
        eligibility: "quality-upgrade",
        queueRelation: "reported-series-only",
        daysSinceAir: 2,
      },
    ],
    eligibilityCounts: {
      unmonitored: 0,
      "quality-upgrade": 1,
      special: 0,
      future: 0,
      "not-available": 0,
      unknown: 0,
      "eligible-metadata": 0,
    },
    queueCounts: {
      "reported-exact": 0,
      "reported-series-only": 1,
      "not-observed-first-page": 0,
      unavailable: 0,
    },
  };
  const out = {
    ...data,
    kind: "sonarr",
    mode: "cutoff",
    totalRecords: 1,
    nextPage: null,
    rows: [episode],
    summary: { ...data.summary, entries: 1, monitored: 1 },
    transferEvidence: "first-queue-page-checked",
    triage,
  };
  const pending = selectWanted(emptyWantedState(), q);
  const ready = acceptWanted(pending, response(out, q));
  expect(ready.status).toBe("ready");
  expect(ready.data?.triage?.rows[0]).toMatchObject({
    queueRelation: "reported-series-only",
    daysSinceAir: 2,
  });
  expect(ready.data?.actionability).toBe("not-established");
  for (const bad of [
    {
      ...out,
      rows: [
        { ...episode, media: { ...episode.media, seriesMonitored: false } },
      ],
    },
    {
      ...out,
      triage: { ...triage, rows: [{ ...triage.rows[0], daysSinceAir: 3 }] },
    },
    { ...out, triage: { ...triage, queueRowsObserved: 24 } },
  ])
    expect(acceptWanted(pending, response(bad, q)).status).toBe("unavailable");
});
