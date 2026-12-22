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
