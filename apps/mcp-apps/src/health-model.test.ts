import { expect, test } from "vitest";
import {
  acceptHealth,
  emptyHealthState,
  nextHealthSelection,
  rejectHealth,
  selectHealth,
} from "./health-model";
const source = "arr-00000000-0000-0000-0000-000000000001";
const at = Date.parse("2026-12-30T12:00:00Z");
const q = { source, days: 1 };
const half = 43200000;
const out = {
  source,
  days: 1,
  observedAtMs: at,
  statistics: {
    fromMs: at - 86400000,
    toMs: at,
    duration: {
      operational: half,
      degraded: 0,
      unavailable: 0,
      "auth-rejected": 0,
      incompatible: 0,
      maintenance: 0,
      unknown: half,
    },
    coverageRatio: 0.5,
    availableRatio: 1,
    operationalRatio: 1,
    eligibleObservedMs: half,
    observedChecks: 1,
    errorRatio: 0,
    latency: {
      count: 1,
      minMs: 42,
      meanMs: 42,
      maxMs: 42,
      medianMs: 42,
      p95Ms: 42,
    },
  },
  latest: {
    state: "operational",
    observedAtMs: at - 1000,
    latencyMs: 42,
    stale: false,
  },
  incidents: [],
  incidentsTruncated: false,
};
const receive = (s: ReturnType<typeof emptyHealthState>, data: unknown = out) =>
  acceptHealth(s, { structuredContent: data });
test("health distinguishes observed availability from coverage, omits unrelated fields and preserves source when changing period", () => {
  const loaded = receive(selectHealth(emptyHealthState(), q), {
    ...out,
    notifications: { private: "not rendered" },
  });
  expect(loaded.status).toBe("ready");
  expect(loaded.data?.statistics.coverageRatio).toBe(0.5);
  expect(loaded.data?.statistics.availableRatio).toBe(1);
  expect(loaded.data).not.toHaveProperty("notifications");
  expect(nextHealthSelection(loaded, 7)).toEqual({ source, days: 7 });
  expect(nextHealthSelection(loaded, 1)).toBeNull();
  const next = selectHealth(loaded, nextHealthSelection(loaded, 7));
  expect(next.data).toBeNull();
  expect(acceptHealth(next, { structuredContent: out }, loaded.version)).toBe(
    next,
  );
  expect(nextHealthSelection(rejectHealth(next), "refresh")).toEqual({
    source,
    days: 7,
  });
});
test("health refuses source, period, impossible coverage, latency, timestamps, stale and invalid incidents", () => {
  const s = selectHealth(emptyHealthState(), q);
  for (const bad of [
    { ...out, source: "arr-00000000-0000-0000-0000-000000000002" },
    { ...out, days: 7 },
    { ...out, trend: {} },
    { ...out, statistics: { ...out.statistics, coverageRatio: 1 } },
    { ...out, statistics: { ...out.statistics, availableRatio: 0.5 } },
    {
      ...out,
      statistics: {
        ...out.statistics,
        duration: { ...out.statistics.duration, unknown: 0 },
      },
    },
    {
      ...out,
      statistics: {
        ...out.statistics,
        latency: { ...out.statistics.latency, count: 2 },
      },
    },
    { ...out, latest: { ...out.latest, stale: true } },
    { ...out, latest: { ...out.latest, observedAtMs: at + 1 } },
    {
      ...out,
      incidents: [
        {
          id: "00000000-0000-4000-8000-000000000001",
          suspectedAtMs: at,
          openedAtMs: at - 1,
          closedAtMs: null,
          reason: "unavailable",
          resolution: null,
        },
      ],
    },
  ])
    expect(receive(s, bad).status).toBe("unavailable");
  expect(
    selectHealth(emptyHealthState(), { ...q, trendPage: 1 }).selection,
  ).toBeNull();
  expect(
    selectHealth(emptyHealthState(), { ...q, days: 2 }).selection,
  ).toBeNull();
  expect(
    acceptHealth(s, { structuredContent: out, isError: true }).data,
  ).toBeNull();
});
test("unknown and maintenance are not available or operational", () => {
  const loaded = receive(selectHealth(emptyHealthState(), q), {
    ...out,
    latest: null,
    statistics: {
      ...out.statistics,
      duration: {
        ...out.statistics.duration,
        operational: 0,
        maintenance: half,
      },
      availableRatio: null,
      operationalRatio: null,
      eligibleObservedMs: 0,
      observedChecks: 0,
      errorRatio: null,
      latency: null,
    },
  });
  expect(loaded.status).toBe("ready");
  expect(loaded.data?.statistics.availableRatio).toBeNull();
  expect(loaded.data?.latest).toBeNull();
});

test("long calendar periods require UTC bounds and declared quantile approximation", () => {
  const from = Math.floor(at / 86400000) * 86400000 - 29 * 86400000;
  const span = at - from;
  const s = selectHealth(emptyHealthState(), { source, days: 30 });
  const monthly = {
    ...out,
    days: 30,
    windowBasis: "utc-calendar-days",
    quantilePrecisionMs: 100,
    statistics: {
      ...out.statistics,
      fromMs: from,
      duration: {
        ...out.statistics.duration,
        operational: span / 2,
        unknown: span / 2,
      },
      eligibleObservedMs: span / 2,
    },
  };
  expect(receive(s, monthly).status).toBe("ready");
  expect(receive(s, { ...monthly, windowBasis: undefined }).status).toBe(
    "unavailable",
  );
  expect(
    receive(s, { ...monthly, quantilePrecisionMs: undefined }).status,
  ).toBe("unavailable");
  expect(
    receive(s, {
      ...monthly,
      statistics: { ...monthly.statistics, fromMs: at - 30 * 86400000 },
    }).status,
  ).toBe("unavailable");
});
