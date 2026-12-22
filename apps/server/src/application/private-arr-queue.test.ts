import { expect, test } from "vitest";
import {
  privateQueueInput,
  privateQueuePairInput,
  privateQueuePairOutput,
  projectPrivateQueuePair,
  privateQueueOutput,
  projectPrivateQueue,
} from "./private-arr-queue.js";

const page = (records: unknown[], number = 1, total = records.length) => ({
  page: number,
  pageSize: 25,
  records,
  totalRecords: total,
});

test("observed native progress and states are separate from file availability", () => {
  const value = projectPrivateQueue(
    "Radarr",
    1,
    page([
      {
        id: 1,
        title: "Test",
        status: "downloading",
        size: 100,
        sizeleft: 30,
        downloadId: "secret",
      },
      {
        id: 2,
        status: "paused",
        trackedDownloadState: "downloading",
        size: 0,
        sizeleft: 0,
      },
      { id: 3, status: "completed", trackedDownloadState: "importPending" },
      { id: 4, status: "completed", trackedDownloadState: "importing" },
      { id: 5, status: "completed", trackedDownloadState: "imported" },
      { id: 6, status: "completed" },
      { id: 7, status: "failed" },
      { id: 8, status: "unknown vendor text", size: 5, sizeleft: 6 },
      { id: 9, status: "queued" },
    ]),
    new Date("2026-01-01T00:00:00.000Z"),
  );
  expect(privateQueueOutput.parse(value)).toMatchObject({
    state: "observed",
    totalRecords: 9,
    nextPage: null,
    rows: [
      { state: "downloading", progress: 70 },
      { state: "paused", progress: null },
      { state: "import-pending" },
      { state: "importing" },
      { state: "import-reported" },
      { state: "transfer-reported-complete" },
      { state: "failure" },
      { state: "unknown", progress: null },
      { state: "queued" },
    ],
  });
  expect(JSON.stringify(value)).not.toContain("secret");
  expect(JSON.stringify(value)).not.toContain("unknown vendor text");
});

test("bounded pages distinguish empty, incomplete, duplicate, and beyond-limit data", () => {
  expect(projectPrivateQueue("Sonarr", 1, page([]))).toMatchObject({
    state: "observed",
    totalRecords: 0,
    rows: [],
  });
  expect(projectPrivateQueue("Radarr", 1, page([{ id: 1 }], 1, 2))).toEqual({
    state: "unavailable",
  });
  expect(
    projectPrivateQueue("Radarr", 1, page([{ id: 1 }, { id: 1 }])),
  ).toEqual({ state: "unavailable" });
  expect(projectPrivateQueue("Radarr", 1, page([], 2))).toEqual({
    state: "unavailable",
  });
  const rows = Array.from({ length: 25 }, (_, i) => ({ id: i + 1 }));
  expect(projectPrivateQueue("Radarr", 1, page(rows, 1, 2501))).toMatchObject({
    totalRecords: 2501,
    nextPage: 2,
    beyondPageLimit: true,
  });
  expect(
    projectPrivateQueue("Radarr", 100, page(rows, 100, 2501)),
  ).toMatchObject({ nextPage: null, beyondPageLimit: true });
  expect(
    privateQueueInput.safeParse({
      source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
      page: 101,
    }).success,
  ).toBe(false);
});

test("two-source counts are per observed source, never unique or falsely zero", () => {
  const first = projectPrivateQueue(
    "Sonarr",
    1,
    page([{ id: 1, title: "Same" }]),
  );
  const second = projectPrivateQueue(
    "Radarr",
    2,
    page([{ id: 1, title: "Same" }], 2, 26),
  );
  const no = { state: "unavailable" } as const;
  expect(
    privateQueuePairOutput.parse(projectPrivateQueuePair(first, second)),
  ).toMatchObject({
    state: "observed",
    observedSources: 2,
    reportedEntries: 27,
    first: { rows: [{ queueId: 1 }] },
    second: { rows: [{ queueId: 1 }] },
  });
  expect(projectPrivateQueuePair(no, second)).toMatchObject({
    state: "partial",
    reportedEntries: 26,
  });
  expect(projectPrivateQueuePair(no, no)).toMatchObject({
    state: "unavailable",
    reportedEntries: null,
  });
  expect(
    privateQueuePairOutput.safeParse({
      ...projectPrivateQueuePair(no, no),
      reportedEntries: 0,
    }).success,
  ).toBe(false);
  const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
  expect(
    privateQueuePairInput.safeParse({
      firstSource: source,
      secondSource: source,
    }).success,
  ).toBe(false);
});

test("native queue telemetry is bounded, explicit and never invents ETA or severity", () => {
  const now = new Date("2026-01-03T00:00:00Z");
  const metadata = {
    status: "downloading",
    trackedDownloadStatus: "ok",
    trackedDownloadState: "downloading",
    size: 100,
    sizeleft: 50,
    added: "2026-01-02T18:00:00-05:00",
    estimatedCompletionTime: "2026-01-03T01:00:00+00:00",
    protocol: "torrent",
    quality: { quality: { resolution: 2160 } },
    statusMessages: [{ message: "/private/path" }],
    errorMessage: "secret-error",
    downloadClient: "secret-client",
  };
  const value = projectPrivateQueue(
    "Sonarr",
    1,
    page([
      { id: 1, ...metadata },
      { id: 2, ...metadata, status: "paused" },
      {
        id: 3,
        ...metadata,
        status: "completed",
        trackedDownloadState: "importBlocked",
      },
      { id: 4, ...metadata, trackedDownloadState: "failedPending" },
      { id: 5, ...metadata, trackedDownloadState: "ignored" },
      { id: 6, ...metadata, status: "downloadClientUnavailable" },
      {
        id: 7,
        ...metadata,
        status: "warning",
        trackedDownloadStatus: "warning",
      },
      { id: 8, ...metadata, status: "fallback" },
      { id: 9, ...metadata, estimatedCompletionTime: "2026-01-02T23:59:59Z" },
      { id: 10, ...metadata, sizeleft: 101 },
      { id: 11, ...metadata, sizeleft: 0 },
      {
        id: 12,
        ...metadata,
        added: "2026-01-04T00:00:00Z",
        estimatedCompletionTime: "2026-01-03T01:00:00",
        trackedDownloadStatus: "error",
      },
      {
        id: 13,
        status: "vendor-private",
        protocol: "unknown",
        quality: { quality: { resolution: 4320 } },
        trackedDownloadState: "custom",
      },
    ]),
    now,
  );
  expect(privateQueueOutput.parse(value)).toMatchObject({
    state: "observed",
    rows: [
      {
        state: "downloading",
        progress: 50,
        telemetry: {
          nativeStatus: "downloading",
          nativeTrackedState: "downloading",
          attention: "ok",
          protocol: "torrent",
          reportedResolution: 2160,
          addedAt: "2026-01-02T23:00:00.000Z",
          estimatedCompletionAt: "2026-01-03T01:00:00.000Z",
          estimateProvenance: "native",
          nativeMessageReported: true,
        },
      },
      { state: "paused", telemetry: { estimatedCompletionAt: null } },
      { state: "import-blocked", telemetry: { estimatedCompletionAt: null } },
      { state: "failure-pending", telemetry: { estimatedCompletionAt: null } },
      { state: "ignored", telemetry: { estimatedCompletionAt: null } },
      {
        state: "client-unavailable",
        telemetry: { estimatedCompletionAt: null },
      },
      {
        state: "warning",
        telemetry: { attention: "warning", estimatedCompletionAt: null },
      },
      { state: "fallback", telemetry: { estimatedCompletionAt: null } },
      {
        telemetry: {
          estimatedCompletionAt: null,
          estimateProvenance: "unknown",
        },
      },
      { progress: null, telemetry: { estimatedCompletionAt: null } },
      { progress: 100, telemetry: { estimatedCompletionAt: null } },
      { telemetry: { addedAt: null, estimatedCompletionAt: null } },
      {
        state: "unknown",
        telemetry: {
          nativeStatus: null,
          nativeTrackedState: null,
          protocol: null,
          reportedResolution: null,
          nativeMessageReported: null,
          attention: null,
        },
      },
    ],
  });
  expect(
    projectPrivateQueue(
      "Radarr",
      1,
      page([{ id: 1, ...metadata, status: "delay" }]),
      now,
    ),
  ).toMatchObject({
    rows: [{ state: "delayed", telemetry: { estimatedCompletionAt: null } }],
  });
  expect(JSON.stringify(value)).not.toMatch(
    /secret-error|secret-client|vendor-private|\/private\/path/,
  );
});

test("queue statistics describe only the current page and never sum unknown or overflowing quantities", () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({
    id: i + 1,
    status: i < 2 ? "downloading" : "queued",
    ...(i < 2 ? { size: Number.MAX_SAFE_INTEGER, sizeleft: 0 } : {}),
  }));
  const projected = projectPrivateQueue("Radarr", 2, page(rows, 2, 70));
  expect(projected).toMatchObject({
    page: 2,
    totalRecords: 70,
    pageSummary: {
      scope: "current-page-entries-not-deduplicated",
      entries: 25,
      states: { downloading: 2, queued: 23 },
      sizeKnownEntries: 2,
      sizeBytes: null,
      remainingKnownEntries: 2,
      remainingBytes: 0,
    },
  });
  const observed = projectPrivateQueue(
    "Radarr",
    1,
    page([
      { id: 1, size: 100, sizeleft: 50 },
      { id: 2, size: 35, sizeleft: 10 },
      { id: 3, size: 0, sizeleft: 0 },
    ]),
  );
  expect(privateQueueOutput.parse(observed)).toMatchObject({
    pageSummary: {
      entries: 3,
      sizeKnownEntries: 2,
      sizeBytes: 135,
      remainingKnownEntries: 2,
      remainingBytes: 60,
    },
  });
  expect(projectPrivateQueue("Sonarr", 1, page([]))).toMatchObject({
    pageSummary: {
      entries: 0,
      sizeKnownEntries: 0,
      sizeBytes: null,
      remainingKnownEntries: 0,
      remainingBytes: null,
    },
  });
  expect(projectPrivateQueue("Sonarr", 1, page([{ id: 1 }], 1, 2))).toEqual({
    state: "unavailable",
  });
});

test("the output contract rejects false page totals and stale or contradictory ETA", () => {
  const result = projectPrivateQueue(
    "Radarr",
    1,
    page([
      {
        id: 1,
        status: "downloading",
        size: 100,
        sizeleft: 50,
        estimatedCompletionTime: "2026-01-03T01:00:00Z",
      },
    ]),
    new Date("2026-01-03T00:00:00Z"),
  );
  if (
    result.state !== "observed" ||
    !result.pageSummary ||
    !result.rows[0]?.telemetry
  )
    throw Error("fixture");
  expect(
    privateQueueOutput.safeParse({
      ...result,
      pageSummary: { ...result.pageSummary, sizeBytes: 999 },
    }).success,
  ).toBe(false);
  expect(
    privateQueueOutput.safeParse({
      ...result,
      rows: [
        {
          ...result.rows[0],
          telemetry: {
            ...result.rows[0].telemetry,
            estimatedCompletionAt: "2026-01-02T00:00:00Z",
          },
        },
      ],
    }).success,
  ).toBe(false);
});

test("native queue filters are exact and retained even for empty pages", () => {
  const filters = { nativeStatus: "downloading", protocol: "torrent" } as const;
  const row = {
    id: 1,
    status: "downloading",
    protocol: "torrent",
    size: 100,
    sizeleft: 50,
  };
  expect(
    privateQueueInput.safeParse({
      source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
      filters,
    }).success,
  ).toBe(true);
  for (const other of [
    {},
    { nativeStatus: "import-blocked" },
    { protocol: "http://malicious" },
    { url: "/queue" },
  ])
    expect(
      privateQueueInput.safeParse({
        source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
        filters: other,
      }).success,
    ).toBe(false);
  expect(
    projectPrivateQueue(
      "Radarr",
      1,
      page([row]),
      new Date(),
      undefined,
      filters,
    ),
  ).toMatchObject({
    state: "observed",
    appliedFilters: filters,
    totalRecords: 1,
  });
  expect(
    projectPrivateQueue("Sonarr", 1, page([]), new Date(), undefined, filters),
  ).toMatchObject({
    state: "observed",
    appliedFilters: filters,
    totalRecords: 0,
  });
  for (const wrong of [
    { ...row, status: "queued" },
    { ...row, protocol: "usenet" },
    { ...row, protocol: undefined },
  ])
    expect(
      projectPrivateQueue(
        "Radarr",
        1,
        page([wrong]),
        new Date(),
        undefined,
        filters,
      ),
    ).toEqual({ state: "unavailable" });
  expect(
    projectPrivateQueue(
      "Radarr",
      2,
      page([row], 2, 26),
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
  const value = projectPrivateQueue(
    "Radarr",
    1,
    page([row]),
    new Date(),
    undefined,
    filters,
  );
  if (value.state !== "observed") throw Error("fixture");
  expect(
    privateQueueOutput.safeParse({
      ...value,
      appliedFilters: { nativeStatus: "paused" },
    }).success,
  ).toBe(false);
});
