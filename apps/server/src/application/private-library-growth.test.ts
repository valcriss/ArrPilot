import { expect, test, vi } from "vitest";
import {
  createPrivateLibraryGrowth,
  privateLibraryGrowthOutput,
} from "./private-library-growth.js";
const source = "arr-11111111-2222-4333-8444-555555555555";
const from = Date.parse("2026-11-28T00:00:00Z"),
  through = Date.parse("2026-12-28T00:00:00Z");
const received = {
  source,
  scope: "current-activation-source-copies" as const,
  observedAtMs: through + 1000,
  months: 1 as const,
  fromDayMs: from,
  throughDayMs: through,
  expectedDays: 31,
  recordedDays: 1,
  missingDays: 30,
  total: 1,
  page: 1,
  nextPage: null,
  rows: [
    {
      dayStartMs: through,
      capturedAtMs: through + 1,
      kind: "radarr" as const,
      titles: 1,
      monitored: 1,
      reported: 1,
      noFile: 0,
      unknownFile: 0,
      metricKnown: 0,
      metricUnknown: 1,
      declaredTotal: null,
      metric: "declared-file-bytes" as const,
    },
  ],
};
test("read-only authorized history returns actual days, rejects mismatch and revoked sessions", async () => {
  const store = { readLibraryDailyGrowth: vi.fn(async () => received) };
  const read = createPrivateLibraryGrowth(store);
  const signal = new AbortController().signal;
  const query = { source, months: 1, page: 1 };
  expect(
    await read("admin", query, { signal, stillSignedIn: async () => false }),
  ).toBeNull();
  expect(store.readLibraryDailyGrowth).not.toHaveBeenCalled();
  expect(
    await read("admin", query, { signal, stillSignedIn: async () => true }),
  ).toEqual(received);
  expect(store.readLibraryDailyGrowth).toHaveBeenLastCalledWith(
    "admin",
    source,
    1,
    1,
  );
  let signed = 0;
  expect(
    await read("admin", query, {
      signal,
      stillSignedIn: async () => ++signed === 1,
    }),
  ).toBeNull();
  expect(
    await read(
      "admin",
      { ...query, page: 2 },
      { signal, stillSignedIn: async () => true },
    ),
  ).toBeNull();
  expect(
    privateLibraryGrowthOutput.safeParse({
      ...received,
      rows: [{ ...received.rows[0], declaredTotal: "0" }],
    }).success,
  ).toBe(false);
  expect(
    privateLibraryGrowthOutput.safeParse({ ...received, recordedDays: 2 })
      .success,
  ).toBe(false);
  expect(
    privateLibraryGrowthOutput.safeParse({
      ...received,
      rows: [{ ...received.rows[0], capturedAtMs: through + 2000 }],
    }).success,
  ).toBe(false);
});
