import { expect, test, vi } from "vitest";
import {
  createPrivateDownloadObservations,
  matchesDownloadObservations,
  privateDownloadObservationsOutput,
} from "./private-download-observations.js";
const source = "arr-11111111-2222-4333-8444-555555555555",
  at = 1800000000000;
const queue = {
  total: 30,
  rows: 25,
  waiting: 10,
  downloading: 8,
  paused: 2,
  importing: 1,
  blocked: 1,
  failed: 1,
  other: 2,
  sizeKnown: 20,
  sizeBytes: 1000,
  remainingKnown: 10,
  remainingBytes: 500,
};
const latest = {
  observedAtMs: at - 60000,
  state: "observed",
  queue,
  history: null,
};
const report = {
  source,
  observedAtMs: at,
  days: 1,
  intervalMs: 60000,
  fromMs: at - 86400000,
  toMs: at,
  expectedSlots: 1440,
  recordedSlots: 1,
  maintenanceSlots: 0,
  missingSlots: 1439,
  queue: {
    complete: 0,
    partial: 1,
    unavailable: 0,
    peakReportedTotal: 30,
    peakDownloadingInPage: 8,
  },
  history: { complete: 0, partial: 0, unavailable: 1 },
  latest,
  latestStale: false,
  recent: [latest],
  basis: "sampled-page-counts-not-transfer-totals",
};
test("strict output rejects fake coverage, duplicate time buckets, row identity, invalid counts, invented freshness", () => {
  const value = privateDownloadObservationsOutput.parse(report);
  expect(matchesDownloadObservations(value, { source, days: 1 })).toBe(true);
  expect(matchesDownloadObservations(value, { source, days: 7 })).toBe(false);
  for (const bad of [
    { ...report, missingSlots: 1438 },
    { ...report, latestStale: true },
    { ...report, recent: [latest, latest] },
    { ...report, queue: { ...report.queue, partial: 0 } },
    {
      ...report,
      latest: { ...latest, queue: { ...queue, downloadId: "PRIVATE" } },
    },
    { ...report, latest: { ...latest, queue: { ...queue, rows: 24 } } },
    { ...report, peak: "invented" },
  ])
    expect(privateDownloadObservationsOutput.safeParse(bad).success).toBe(
      false,
    );
});
test("reader is bounded to source/day and current permissions even if revoked mid-read", async () => {
  const store = {
    readDownloadObservations: vi.fn(
      async () =>
        report as ReturnType<typeof privateDownloadObservationsOutput.parse>,
    ),
  };
  const reader = createPrivateDownloadObservations(store);
  const permission = {
    signal: new AbortController().signal,
    stillSignedIn: vi.fn(async () => true),
  };
  expect(await reader("admin", { source }, permission)).toEqual(report);
  expect(await reader("admin", { source, days: 3 }, permission)).toBeNull();
  expect(
    await reader(
      "admin",
      { source: "arr-22222222-2222-4333-8444-555555555555" },
      permission,
    ),
  ).toBeNull();
  permission.stillSignedIn
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false);
  expect(await reader("admin", { source }, permission)).toBeNull();
});

test("stagnation counts are optional, only valid in a complete queue and bounded by active rows", () => {
  const reportWith = (total: number, stagnation: unknown) => {
    const sample = { ...latest, queue: { ...queue, total, stagnation } };
    return {
      ...report,
      queue: {
        ...report.queue,
        complete: total === 25 ? 1 : 0,
        partial: total === 25 ? 0 : 1,
        peakReportedTotal: total,
      },
      latest: sample,
      recent: [sample],
    };
  };
  expect(
    privateDownloadObservationsOutput.safeParse(
      reportWith(25, { thresholdMinutes: 120, eligible: 3, possible: 1 }),
    ).success,
  ).toBe(true);
  for (const invalid of [
    { thresholdMinutes: 0, eligible: 3, possible: 1 },
    { thresholdMinutes: 120, eligible: 9, possible: 1 },
    { thresholdMinutes: 120, eligible: 3, possible: 4 },
    { thresholdMinutes: 120, eligible: 3, possible: 1, key: "private" },
  ])
    expect(
      privateDownloadObservationsOutput.safeParse(reportWith(25, invalid))
        .success,
    ).toBe(false);
  expect(
    privateDownloadObservationsOutput.safeParse(
      reportWith(30, { thresholdMinutes: 120, eligible: 3, possible: 1 }),
    ).success,
  ).toBe(false);
});
