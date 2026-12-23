import { expect, test } from "vitest";
import {
  privateHistoryInput,
  privateHistoryOutput,
  projectPrivateHistory,
  historyNativeEventType,
} from "./private-arr-history.js";

function page(records: unknown[], number = 1, total = records.length) {
  return { page: number, pageSize: 25, totalRecords: total, records };
}
test("history omits sourceTitle, native messages, download IDs and inconsistent media metadata", () => {
  const answer = projectPrivateHistory(
    "Radarr",
    1,
    page([
      {
        id: 1,
        movieId: 5,
        movie: { id: 5, title: "Film", path: "/private" },
        eventType: "grabbed",
        date: "2026-01-02T12:00:00+01:00",
        sourceTitle: "/secret/path",
        downloadId: "secret-id",
        data: { path: "/path" },
      },
      {
        id: 2,
        movieId: 5,
        movie: { id: 6, title: "Wrong movie" },
        eventType: "downloadFolderImported",
        date: "bad",
        quality: { quality: { resolution: 2160 } },
      },
      { id: 3, movieId: 5, eventType: "downloadFailed" },
      { id: 4, eventType: "movieFileDeleted" },
      { id: 5, eventType: "movieFileRenamed" },
      { id: 6, eventType: "movieFolderImported" },
      { id: 7, eventType: "downloadIgnored" },
      { id: 8, eventType: "arbitrary private text" },
    ]),
    new Date("2026-01-03T00:00:00Z"),
  );
  expect(privateHistoryOutput.parse(answer)).toMatchObject({
    state: "observed",
    kind: "radarr",
    totalRecords: 8,
    fileEvidence: "not-checked",
    receiptCorrelation: "not-established",
    rows: [
      {
        eventId: 1,
        event: "grab-recorded",
        occurredAt: "2026-01-02T11:00:00.000Z",
        media: { movieId: 5, title: "Film" },
      },
      {
        eventId: 2,
        event: "import-recorded",
        occurredAt: null,
        media: { movieId: 5, title: null },
        reportedResolution: 2160,
      },
      { event: "failure-recorded" },
      { event: "file-removal-recorded" },
      { event: "file-rename-recorded" },
      { event: "folder-import-recorded" },
      { event: "ignored-recorded" },
      { event: "unknown" },
    ],
  });
  for (const hidden of [
    "/private",
    "/secret/path",
    "secret-id",
    "/path",
    "Wrong movie",
    "arbitrary private text",
  ])
    expect(JSON.stringify(answer)).not.toContain(hidden);
});
test("Sonarr identifies only the matching series and episode, not path or import evidence", () => {
  const answer = projectPrivateHistory(
    "Sonarr",
    1,
    page([
      {
        id: 1,
        seriesId: 8,
        episodeId: 9,
        series: { id: 8, title: "Série" },
        episode: { id: 9, title: "Épisode", path: "/private" },
        eventType: "episodeFileDeleted",
      },
      {
        id: 2,
        seriesId: 8,
        episodeId: 10,
        series: { id: 7, title: "wrong" },
        episode: { id: 11, title: "wrong" },
        eventType: "seriesFolderImported",
      },
    ]),
  );
  expect(answer).toMatchObject({
    state: "observed",
    kind: "sonarr",
    fileEvidence: "not-checked",
    rows: [
      {
        event: "file-removal-recorded",
        media: {
          kind: "episode",
          seriesId: 8,
          episodeId: 9,
          seriesTitle: "Série",
          episodeTitle: "Épisode",
        },
      },
      {
        event: "folder-import-recorded",
        media: {
          seriesId: 8,
          episodeId: 10,
          seriesTitle: null,
          episodeTitle: null,
        },
      },
    ],
  });
  expect(JSON.stringify(answer)).not.toContain("wrong");
});
test("history pagination rejects inconsistent and duplicate rows, and states its bound", () => {
  expect(projectPrivateHistory("Radarr", 1, page([]))).toMatchObject({
    state: "observed",
    totalRecords: 0,
  });
  expect(projectPrivateHistory("Radarr", 1, page([{ id: 1 }], 1, 2))).toEqual({
    state: "unavailable",
  });
  expect(
    projectPrivateHistory("Radarr", 1, page([{ id: 1 }, { id: 1 }])),
  ).toEqual({ state: "unavailable" });
  expect(projectPrivateHistory("Radarr", 1, page([], 2))).toEqual({
    state: "unavailable",
  });
  const rows = Array.from({ length: 25 }, (_, i) => ({ id: i + 1 }));
  expect(projectPrivateHistory("Radarr", 1, page(rows, 1, 2501))).toMatchObject(
    { nextPage: 2, beyondPageLimit: true },
  );
  expect(
    projectPrivateHistory("Radarr", 100, page(rows, 100, 2501)),
  ).toMatchObject({ nextPage: null, beyondPageLimit: true });
  const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
  expect(privateHistoryInput.safeParse({ source, page: 101 }).success).toBe(
    false,
  );
  expect(
    privateHistoryInput.safeParse({ source, downloadId: "untrusted" }).success,
  ).toBe(false);
});

test("history statistics cover only the current page of distinct events, not a transfer success rate", () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({
    id: i + 1,
    eventType: i < 2 ? "downloadFolderImported" : "downloadFailed",
    ...(i === 0
      ? { date: "2026-01-02T12:00:00+01:00" }
      : i === 1
        ? { date: "2026-01-01T22:00:00Z" }
        : {}),
  }));
  const value = projectPrivateHistory("Radarr", 2, page(rows, 2, 60));
  expect(privateHistoryOutput.parse(value)).toMatchObject({
    totalRecords: 60,
    nextPage: 3,
    pageSummary: {
      scope: "current-page-events",
      entries: 25,
      events: { "import-recorded": 2, "failure-recorded": 23 },
      datedEntries: 2,
      earliestOccurredAt: "2026-01-01T22:00:00.000Z",
      latestOccurredAt: "2026-01-02T11:00:00.000Z",
    },
  });
  expect(projectPrivateHistory("Sonarr", 1, page([]))).toMatchObject({
    pageSummary: {
      entries: 0,
      datedEntries: 0,
      earliestOccurredAt: null,
      latestOccurredAt: null,
    },
  });
});

test("the output contract rejects fabricated page event counts or date coverage", () => {
  const result = projectPrivateHistory(
    "Sonarr",
    1,
    page([{ id: 1, eventType: "grabbed", date: "2026-01-02T00:00:00Z" }]),
  );
  if (result.state !== "observed" || !result.pageSummary)
    throw Error("fixture");
  expect(
    privateHistoryOutput.safeParse({
      ...result,
      pageSummary: { ...result.pageSummary, datedEntries: 0 },
    }).success,
  ).toBe(false);
  expect(
    privateHistoryOutput.safeParse({
      ...result,
      pageSummary: {
        ...result.pageSummary,
        events: { ...result.pageSummary.events, "grab-recorded": 0 },
      },
    }).success,
  ).toBe(false);
});

test("history filters use the exact source's event code and reject mismatched rows", () => {
  expect(historyNativeEventType("Sonarr", "file-removal-recorded")).toBe(5);
  expect(historyNativeEventType("Radarr", "file-removal-recorded")).toBe(6);
  expect(historyNativeEventType("Sonarr", "file-rename-recorded")).toBe(6);
  expect(historyNativeEventType("Radarr", "file-rename-recorded")).toBe(8);
  expect(historyNativeEventType("Sonarr", "ignored-recorded")).toBe(7);
  expect(historyNativeEventType("Radarr", "ignored-recorded")).toBe(9);
  expect(historyNativeEventType("Sonarr", "folder-import-recorded")).toBe(2);
  expect(historyNativeEventType("Radarr", "folder-import-recorded")).toBe(7);
  expect(
    projectPrivateHistory(
      "Radarr",
      1,
      page([{ id: 1, eventType: "episodeFileDeleted" }]),
      new Date(),
      undefined,
      { event: "file-removal-recorded" },
    ),
  ).toEqual({ state: "unavailable" });
  const filters = { event: "ignored-recorded" } as const;
  expect(
    projectPrivateHistory(
      "Sonarr",
      2,
      page([{ id: 1, eventType: "downloadIgnored" }], 2, 26),
      new Date(),
      undefined,
      filters,
    ),
  ).toMatchObject({
    state: "observed",
    page: 2,
    totalRecords: 26,
    appliedFilters: filters,
    pageSummary: { entries: 1 },
  });
  expect(
    projectPrivateHistory(
      "Sonarr",
      1,
      page([{ id: 1, eventType: "downloadIgnored" }]),
      new Date(),
      undefined,
      filters,
    ),
  ).toMatchObject({ state: "observed", appliedFilters: filters });
  expect(
    projectPrivateHistory(
      "Radarr",
      1,
      page([]),
      new Date(),
      undefined,
      filters,
    ),
  ).toMatchObject({
    state: "observed",
    appliedFilters: filters,
    totalRecords: 0,
  });
  expect(
    projectPrivateHistory(
      "Radarr",
      1,
      page([{ id: 1, eventType: "downloadFailed" }]),
      new Date(),
      undefined,
      filters,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    privateHistoryInput.safeParse({
      source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
      filters: { event: "unknown" },
    }).success,
  ).toBe(false);
});

test("related history rejects malformed identity, wrong episode and mismatched response anchor", async () => {
  const {
    resolveHistoryTransferAnchor,
    projectRelatedTransferHistory,
    matchesPrivateHistoryPage,
  } = await import("./private-arr-history.js");
  const anchor = {
    page: 1,
    eventId: 2,
    filters: { event: "grab-recorded" as const },
  };
  const entry = {
    id: 2,
    seriesId: 7,
    episodeId: 8,
    downloadId: "identity-8",
    eventType: "grabbed",
  };
  const identity = resolveHistoryTransferAnchor(
    "Sonarr",
    anchor,
    page([entry]),
  );
  expect(identity).toEqual({
    downloadId: "identity-8",
    media: { kind: "episode", seriesId: 7, episodeId: 8 },
  });
  expect(
    resolveHistoryTransferAnchor(
      "Sonarr",
      anchor,
      page([{ ...entry, episodeId: undefined }]),
    ),
  ).toBeNull();
  expect(
    resolveHistoryTransferAnchor(
      "Sonarr",
      anchor,
      page([{ ...entry, downloadId: "bad&param=1" }]),
    ),
  ).toBeNull();
  expect(
    resolveHistoryTransferAnchor(
      "Sonarr",
      anchor,
      page([{ ...entry, eventType: "downloadFailed" }]),
    ),
  ).toBeNull();
  expect(
    resolveHistoryTransferAnchor(
      "Sonarr",
      { page: 1, eventId: 2 },
      page([{ ...entry, eventType: "episodeFileDeleted" }]),
    ),
  ).toBeNull();
  const valid = projectRelatedTransferHistory(
    "Sonarr",
    2,
    anchor,
    identity!,
    page([{ ...entry, id: 3, eventType: "downloadFolderImported" }], 2, 26),
  );
  expect(privateHistoryOutput.parse(valid)).toMatchObject({
    state: "observed",
    page: 2,
    relatedHistory: { anchor },
    totalRecords: 26,
  });
  expect(matchesPrivateHistoryPage(valid, 2, undefined, anchor)).toBe(true);
  expect(
    matchesPrivateHistoryPage(valid, 2, undefined, { ...anchor, eventId: 3 }),
  ).toBe(false);
  expect(matchesPrivateHistoryPage(valid, 2)).toBe(false);
  expect(
    projectRelatedTransferHistory(
      "Sonarr",
      1,
      anchor,
      identity!,
      page([{ ...entry, episodeId: 9 }]),
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    projectRelatedTransferHistory(
      "Sonarr",
      1,
      anchor,
      identity!,
      page([{ ...entry, downloadId: "other" }]),
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    privateHistoryOutput.safeParse({
      ...valid,
      relatedHistory: {
        anchor,
        media: { kind: "episode", seriesId: 7, episodeId: 9 },
        identity: "same-source-native-transfer-and-media",
      },
    }).success,
  ).toBe(false);
});

test("queue anchor and event anchor cannot substitute for one another, even with numeric IDs equal", async () => {
  const {
    resolveQueueTransferAnchor,
    projectRelatedTransferHistory,
    matchesPrivateHistoryPage,
  } = await import("./private-arr-history.js");
  const anchor = {
    page: 1,
    queueId: 6,
    filters: { protocol: "torrent" as const },
  };
  const entry = {
    id: 6,
    seriesId: 7,
    episodeId: 8,
    downloadId: "identity-8",
    protocol: "torrent",
  };
  const identity = resolveQueueTransferAnchor("Sonarr", anchor, page([entry]));
  expect(identity).toMatchObject({
    downloadId: "identity-8",
    media: { seriesId: 7, episodeId: 8 },
  });
  expect(
    resolveQueueTransferAnchor(
      "Sonarr",
      anchor,
      page([{ ...entry, episodeId: undefined }]),
    ),
  ).toBeNull();
  const valid = projectRelatedTransferHistory(
    "Sonarr",
    1,
    anchor,
    identity!,
    page([{ ...entry, eventType: "grabbed" }]),
  );
  expect(privateHistoryOutput.parse(valid)).toMatchObject({
    state: "observed",
    relatedHistory: { anchor },
  });
  expect(matchesPrivateHistoryPage(valid, 1, undefined, anchor)).toBe(true);
  expect(
    matchesPrivateHistoryPage(valid, 1, undefined, { page: 1, eventId: 6 }),
  ).toBe(false);
  expect(
    matchesPrivateHistoryPage(valid, 1, undefined, {
      ...anchor,
      filters: { protocol: "usenet" },
    }),
  ).toBe(false);
});
