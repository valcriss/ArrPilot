import { expect, test } from "vitest";
import {
  attachPrivateWantedTriage,
  attachPrivateWantedSelection,
  attachPrivateWantedSourceSummary,
  otherWantedSourceBuckets,
  privateWantedInput,
  privateWantedOutput,
  projectPrivateWanted,
  matchesPrivateWantedPage,
} from "./private-arr-wanted.js";
import { projectPrivateQueue } from "./private-arr-queue.js";
const source = "arr-12345678-1234-1234-1234-123456789abc";
const now = new Date("2026-12-23T00:00:00Z");
const page = (records: unknown[], number = 1, total = records.length) => ({
  page: number,
  pageSize: 25,
  totalRecords: total,
  records,
});
const movie = {
  id: 1,
  title: "Fictional movie",
  monitored: true,
  hasFile: false,
  isAvailable: true,
  qualityProfileId: 9,
  digitalRelease: "2024-01-02T00:00:00Z",
  path: "/secret",
  movieFile: { path: "/private" },
};
const ep = {
  id: 2,
  title: "Fictional episode",
  seriesId: 3,
  seasonNumber: 0,
  episodeNumber: 1,
  monitored: true,
  hasFile: false,
  airDateUtc: "2027-01-02T00:00:00Z",
  series: {
    id: 3,
    title: "Fictional series",
    monitored: true,
    qualityProfileId: 5,
    path: "/secret",
  },
};
const missing = privateWantedInput.parse({ source, mode: "missing" });
test("native missing and cutoff lists are disjoint declarations, not physical files, searchability or an aggregate", () => {
  const a = projectPrivateWanted("Radarr", missing, page([movie]), now);
  expect(a).toMatchObject({
    state: "observed",
    mode: "missing",
    rows: [
      {
        declaredFile: "absent",
        evidence: "native-missing",
        media: {
          movieId: 1,
          availability: "reported-available",
          qualityProfileId: 9,
        },
      },
    ],
    transferEvidence: "not-checked",
    diskEvidence: "not-checked",
    actionability: "not-established",
  });
  const b = projectPrivateWanted(
    "Radarr",
    { ...missing, mode: "cutoff" },
    page([{ ...movie, hasFile: true }]),
    now,
  );
  expect(b).toMatchObject({
    state: "observed",
    mode: "cutoff",
    rows: [{ declaredFile: "present", evidence: "native-cutoff-unmet" }],
  });
  expect(JSON.stringify(a)).not.toContain("/secret");
  expect(JSON.stringify(b)).not.toContain("/private");
  expect(
    projectPrivateWanted(
      "Radarr",
      missing,
      page([{ ...movie, hasFile: true }]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    projectPrivateWanted(
      "Radarr",
      { ...missing, mode: "cutoff" },
      page([movie]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
  expect(matchesPrivateWantedPage(a, missing)).toBe(true);
  expect(matchesPrivateWantedPage(a, { ...missing, mode: "cutoff" })).toBe(
    false,
  );
});
test("Sonarr effective monitoring combines series and episode; special, future and unknown remain distinct", () => {
  const a = projectPrivateWanted(
    "Sonarr",
    missing,
    page([ep, { ...ep, id: 4, seasonNumber: 1, airDateUtc: undefined }]),
    now,
  );
  expect(a).toMatchObject({
    state: "observed",
    rows: [
      { media: { episodeId: 2, seasonNumber: 0, airing: "future" } },
      { media: { episodeId: 4, airing: "unknown" } },
    ],
    summary: {
      entries: 2,
      futureEpisodes: 1,
      specials: 1,
      availabilityUnknown: 1,
    },
  });
  expect(
    projectPrivateWanted(
      "Sonarr",
      missing,
      page([{ ...ep, series: { ...ep.series, monitored: false } }]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    projectPrivateWanted(
      "Sonarr",
      { ...missing, monitored: false },
      page([{ ...ep, series: { ...ep.series, monitored: false } }]),
      now,
    ),
  ).toMatchObject({
    state: "observed",
    rows: [
      {
        monitored: false,
        media: { episodeMonitored: true, seriesMonitored: false },
      },
    ],
  });
  expect(
    projectPrivateWanted(
      "Sonarr",
      missing,
      page([{ ...ep, series: { ...ep.series, id: 7 } }]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
});
test("pagination and schemas reject duplicate or malformed rows, bad monitoring, unexpected claims", () => {
  const a = projectPrivateWanted(
    "Radarr",
    { ...missing, page: 2 },
    page([movie], 2, 26),
    now,
  );
  expect(a).toMatchObject({
    state: "observed",
    page: 2,
    totalRecords: 26,
    nextPage: null,
    summary: { entries: 1 },
  });
  expect(
    projectPrivateWanted("Radarr", missing, page([movie, movie]), now),
  ).toEqual({ state: "unavailable" });
  expect(
    projectPrivateWanted("Radarr", missing, page([movie], 1, 2), now),
  ).toEqual({ state: "unavailable" });
  expect(
    projectPrivateWanted(
      "Radarr",
      missing,
      page([{ ...movie, monitored: false }]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    projectPrivateWanted(
      "Radarr",
      missing,
      page([{ ...movie, hasFile: null }]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    privateWantedOutput.safeParse({ ...a, actionability: "confirmed" }).success,
  ).toBe(false);
  expect(
    privateWantedInput.safeParse({
      source,
      mode: "missing",
      path: "/wanted/missing",
    }).success,
  ).toBe(false);
});

test("contradictory reported file pointers do not establish file evidence", () => {
  expect(
    projectPrivateWanted(
      "Radarr",
      missing,
      page([{ ...movie, movieFileId: 7 }]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    projectPrivateWanted(
      "Sonarr",
      { ...missing, mode: "cutoff" },
      page([{ ...ep, hasFile: true, episodeFileId: 0 }]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
});

test("native Radarr wanted rows preserve a positive canonical identity only when declared", () => {
  const request = {
    source,
    mode: "missing" as const,
    monitored: true,
    page: 1,
  };
  const entry = { ...movie, tmdbId: 401 };
  expect(projectPrivateWanted("Radarr", request, page([entry]))).toMatchObject({
    state: "observed",
    rows: [{ media: { movieId: movie.id, tmdbId: 401 } }],
  });
  const unknown = projectPrivateWanted(
    "Radarr",
    request,
    page([{ ...movie, tmdbId: 0 }]),
  );
  if (unknown.state !== "observed")
    throw new Error("expected observed native row");
  expect(unknown.rows[0]?.media).not.toHaveProperty("tmdbId");
});

test("explicit triage separates metadata eligibility from exact or ambiguous first-page queue evidence", () => {
  const request = { ...missing, triage: true as const };
  const wanted = projectPrivateWanted(
    "Sonarr",
    request,
    page([
      { ...ep, id: 11, seasonNumber: 1, airDateUtc: "2026-12-20T00:00:00Z" },
      { ...ep, id: 12, seasonNumber: 1, airDateUtc: "2027-01-02T00:00:00Z" },
      {
        ...ep,
        id: 13,
        seriesId: 4,
        series: { ...ep.series, id: 4 },
        seasonNumber: 1,
        airDateUtc: undefined,
      },
      {
        ...ep,
        id: 14,
        seriesId: 5,
        series: { ...ep.series, id: 5 },
        seasonNumber: 1,
        airDateUtc: "2026-12-22T00:00:00Z",
      },
      { ...ep, id: 15 },
    ]),
    now,
  );
  const raw = page([
    {
      id: 101,
      seriesId: 3,
      episodeId: 11,
      title: "secret queue title",
      status: "downloading",
      downloadId: "private-id",
      outputPath: "/private",
    },
    { id: 102, seriesId: 4, status: "queued" },
    { id: 103, seriesId: 6, episodeId: 14, status: "downloading" },
  ]);
  const queue = projectPrivateQueue("Sonarr", 1, raw, now);
  const result = attachPrivateWantedTriage(wanted, raw, queue);
  expect(matchesPrivateWantedPage(result, request)).toBe(true);
  expect(matchesPrivateWantedPage(result, missing)).toBe(false);
  expect(result).toMatchObject({
    state: "observed",
    transferEvidence: "first-queue-page-checked",
    diskEvidence: "not-checked",
    actionability: "not-established",
    triage: {
      queueTotalRecords: 3,
      queueRowsObserved: 3,
      rows: [
        {
          nativeId: 11,
          eligibility: "eligible-metadata",
          queueRelation: "reported-exact",
          daysSinceAir: 3,
        },
        {
          nativeId: 12,
          eligibility: "future",
          queueRelation: "not-observed-first-page",
          daysSinceAir: null,
        },
        {
          nativeId: 13,
          eligibility: "unknown",
          queueRelation: "reported-series-only",
          daysSinceAir: null,
        },
        {
          nativeId: 14,
          eligibility: "eligible-metadata",
          queueRelation: "not-observed-first-page",
          daysSinceAir: 1,
        },
        {
          nativeId: 15,
          eligibility: "special",
          queueRelation: "not-observed-first-page",
          daysSinceAir: null,
        },
      ],
      eligibilityCounts: {
        "eligible-metadata": 2,
        future: 1,
        unknown: 1,
        special: 1,
      },
      queueCounts: {
        "reported-exact": 1,
        "reported-series-only": 1,
        "not-observed-first-page": 3,
      },
    },
  });
  expect(JSON.stringify(result)).not.toMatch(
    /secret queue title|private-id|\/private/u,
  );
  if (result.state !== "observed" || !result.triage)
    throw new Error("Missing triage");
  expect(
    privateWantedOutput.safeParse({
      ...result,
      triage: {
        ...result.triage,
        rows: result.triage.rows.map((r, i) =>
          i === 0 ? { ...r, nativeId: 99 } : r,
        ),
      },
    }).success,
  ).toBe(false);
  expect(
    attachPrivateWantedTriage(wanted, raw, { state: "unavailable" }),
  ).toMatchObject({
    transferEvidence: "queue-page-unavailable",
    triage: {
      queueTotalRecords: null,
      queueRowsObserved: null,
      queueCounts: { unavailable: 5 },
    },
  });
  expect(
    attachPrivateWantedTriage(
      wanted,
      page([{ id: 99, seriesId: 3, episodeId: 11, status: "downloading" }]),
      queue,
    ),
  ).toMatchObject({ transferEvidence: "queue-page-unavailable" });
});

test("movie availability uses native flag and cutoff, not calendar dates as missing age", () => {
  const request = { ...missing, triage: true as const };
  const wanted = projectPrivateWanted(
    "Radarr",
    request,
    page([
      movie,
      { ...movie, id: 2, isAvailable: false },
      { ...movie, id: 3, isAvailable: undefined },
    ]),
    now,
  );
  const raw = page([{ id: 88, movieId: 1, status: "queued" }]);
  const result = attachPrivateWantedTriage(
    wanted,
    raw,
    projectPrivateQueue("Radarr", 1, raw, now),
  );
  expect(result).toMatchObject({
    triage: {
      rows: [
        {
          nativeId: 1,
          eligibility: "eligible-metadata",
          queueRelation: "reported-exact",
          daysSinceAir: null,
        },
        {
          nativeId: 2,
          eligibility: "not-available",
          queueRelation: "not-observed-first-page",
          daysSinceAir: null,
        },
        {
          nativeId: 3,
          eligibility: "unknown",
          queueRelation: "not-observed-first-page",
          daysSinceAir: null,
        },
      ],
    },
  });
  const cutoff = projectPrivateWanted(
    "Radarr",
    { ...request, mode: "cutoff" },
    page([{ ...movie, hasFile: true }]),
    now,
  );
  expect(
    attachPrivateWantedTriage(
      cutoff,
      raw,
      projectPrivateQueue("Radarr", 1, raw, now),
    ),
  ).toMatchObject({ triage: { rows: [{ eligibility: "quality-upgrade" }] } });
  const noWatch = projectPrivateWanted(
    "Radarr",
    { ...request, monitored: false },
    page([{ ...movie, monitored: false }]),
    now,
  );
  expect(
    attachPrivateWantedTriage(
      noWatch,
      raw,
      projectPrivateQueue("Radarr", 1, raw, now),
    ),
  ).toMatchObject({ triage: { rows: [{ eligibility: "unmonitored" }] } });
});

test("four separately observed source totals distinguish cutoff and monitoring and retain unavailable buckets", () => {
  const request = { ...missing, sourceTotals: true as const };
  const main = projectPrivateWanted("Radarr", request, page([movie]), now);
  const others = otherWantedSourceBuckets(request);
  expect(others).toEqual([
    { source, page: 1, mode: "missing", monitored: false },
    { source, page: 1, mode: "cutoff", monitored: true },
    { source, page: 1, mode: "cutoff", monitored: false },
  ]);
  const partial = attachPrivateWantedSourceSummary(main, [
    projectPrivateWanted("Radarr", others[0]!, page([]), now),
    projectPrivateWanted(
      "Radarr",
      others[1]!,
      page([{ ...movie, hasFile: true }]),
      now,
    ),
    { state: "unavailable" },
  ]);
  expect(matchesPrivateWantedPage(partial, request)).toBe(true);
  expect(matchesPrivateWantedPage(partial, missing)).toBe(false);
  expect(partial).toMatchObject({
    state: "observed",
    sourceSummary: {
      scope: "source-native-list-counts",
      state: "partial",
      buckets: [
        { mode: "missing", monitored: true, totalRecords: 1 },
        { mode: "missing", monitored: false, totalRecords: 0 },
        { mode: "cutoff", monitored: true, totalRecords: 1 },
        {
          mode: "cutoff",
          monitored: false,
          totalRecords: null,
          observedAt: null,
        },
      ],
    },
  });
  if (partial.state !== "observed" || !partial.sourceSummary)
    throw Error("summary");
  expect(
    privateWantedOutput.safeParse({
      ...partial,
      sourceSummary: { ...partial.sourceSummary, state: "observed" },
    }).success,
  ).toBe(false);
  expect(
    privateWantedOutput.safeParse({
      ...partial,
      sourceSummary: {
        ...partial.sourceSummary,
        buckets: [...partial.sourceSummary.buckets].reverse(),
      },
    }).success,
  ).toBe(false);
  const complete = attachPrivateWantedSourceSummary(main, [
    projectPrivateWanted("Radarr", others[0]!, page([]), now),
    projectPrivateWanted(
      "Radarr",
      others[1]!,
      page([{ ...movie, hasFile: true }]),
      now,
    ),
    projectPrivateWanted("Radarr", others[2]!, page([]), now),
  ]);
  expect(complete).toMatchObject({ sourceSummary: { state: "observed" } });
});

test("selection preview rechecks exactly selected identities against a fresh triaged page, never substitutes", () => {
  const selected = { kind: "film" as const, movieId: 1, tmdbId: 401 };
  const moved = { kind: "film" as const, movieId: 2, tmdbId: 402 };
  const query = {
    ...missing,
    triage: true as const,
    selection: [selected, moved],
  };
  const wanted = projectPrivateWanted(
    "Radarr",
    query,
    page([
      { ...movie, tmdbId: 401 },
      { ...movie, id: 2, tmdbId: 999 },
    ]),
    now,
  );
  const raw = page([{ id: 88, movieId: 1, status: "queued" }]);
  const triaged = attachPrivateWantedTriage(
    wanted,
    raw,
    projectPrivateQueue("Radarr", 1, raw, now),
  );
  const result = attachPrivateWantedSelection(triaged, query.selection);
  expect(result).toMatchObject({
    state: "observed",
    selectionPreview: {
      scope: "explicit-selection-on-current-wanted-page",
      execution: "not-authorized",
      items: [
        {
          state: "reviewed",
          target: selected,
          eligibility: "eligible-metadata",
          queueRelation: "reported-exact",
          declaredFile: "absent",
        },
        { state: "not-visible-on-page", target: moved },
      ],
    },
  });
  expect(matchesPrivateWantedPage(result, query)).toBe(true);
  expect(
    matchesPrivateWantedPage(result, {
      ...query,
      selection: [moved, selected],
    }),
  ).toBe(false);
  expect(matchesPrivateWantedPage(result, { ...missing, triage: true })).toBe(
    false,
  );
  if (result.state !== "observed" || !result.selectionPreview)
    throw Error("selection");
  const forged = {
    ...result,
    selectionPreview: {
      ...result.selectionPreview,
      items: [
        {
          ...result.selectionPreview.items[0],
          queueRelation: "not-observed-first-page",
        },
        result.selectionPreview.items[1],
      ],
    },
  };
  expect(privateWantedOutput.safeParse(forged).success).toBe(false);
  expect(attachPrivateWantedSelection(wanted, query.selection)).toEqual({
    state: "unavailable",
  });
  expect(
    privateWantedInput.safeParse({ ...missing, selection: [selected] }).success,
  ).toBe(false);
  expect(
    privateWantedInput.safeParse({
      ...query,
      selection: [selected, { ...selected, tmdbId: 999 }],
    }).success,
  ).toBe(false);
});
