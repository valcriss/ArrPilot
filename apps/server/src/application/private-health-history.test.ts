import { expect, test, vi } from "vitest";
import { createPrivateHealthHistory } from "./private-health-history.js";
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  now = 1800000000000;
const result = {
  source,
  observedAtMs: now,
  days: 1 as const,
  statistics: {
    fromMs: now - 86400000,
    toMs: now,
    duration: {
      operational: 0,
      degraded: 0,
      unavailable: 0,
      "auth-rejected": 0,
      incompatible: 0,
      maintenance: 0,
      unknown: 86400000,
    },
    coverageRatio: 0,
    availableRatio: null,
    operationalRatio: null,
    eligibleObservedMs: 0,
    observedChecks: 0,
    errorRatio: null,
    latency: null,
  },
  latest: null,
  incidents: [],
  incidentsTruncated: false,
};
test("read-only health output protects unknown coverage, exact scope and grant freshness", async () => {
  const read = vi
    .fn<Parameters<typeof createPrivateHealthHistory>[0]["readHealthHistory"]>()
    .mockResolvedValue(result);
  const service = createPrivateHealthHistory({ readHealthHistory: read });
  const stillSignedIn = vi.fn(async () => true),
    signal = new AbortController().signal;
  expect(await service("owner", { source }, { signal, stillSignedIn })).toEqual(
    result,
  );
  expect(read).toHaveBeenCalledWith("owner", source, 1);
  read.mockResolvedValueOnce({
    ...result,
    statistics: { ...result.statistics, availableRatio: 1 },
  });
  expect(
    await service("owner", { source }, { signal, stillSignedIn }),
  ).toBeNull();
  read.mockResolvedValueOnce({
    ...result,
    source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
  });
  expect(
    await service("owner", { source }, { signal, stillSignedIn }),
  ).toBeNull();
  stillSignedIn.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect(
    await service("owner", { source }, { signal, stillSignedIn }),
  ).toBeNull();
  const calls = read.mock.calls.length;
  expect(
    await service("owner", { source, days: 90 }, { signal, stillSignedIn }),
  ).toBeNull();
  expect(
    await service(
      "owner",
      { source, action: "delete" },
      { signal, stillSignedIn },
    ),
  ).toBeNull();
  expect(read).toHaveBeenCalledTimes(calls);
});

test("long calendar periods are explicitly approximate and cannot claim unsupported duration", async () => {
  const long = {
    ...result,
    days: 30 as const,
    windowBasis: "utc-calendar-days" as const,
    quantilePrecisionMs: 100 as const,
  };
  const from = Math.floor(now / 86400000) * 86400000 - 29 * 86400000;
  long.statistics = {
    ...long.statistics,
    fromMs: from,
    duration: { ...long.statistics.duration, unknown: now - from },
  };
  const read = vi
    .fn<Parameters<typeof createPrivateHealthHistory>[0]["readHealthHistory"]>()
    .mockResolvedValue(long);
  const service = createPrivateHealthHistory({ readHealthHistory: read });
  const p = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
  };
  expect(await service("owner", { source, days: 30 }, p)).toEqual(long);
  read.mockResolvedValueOnce({
    ...result,
    days: 30,
    quantilePrecisionMs: 100,
    statistics: long.statistics,
  });
  expect(await service("owner", { source, days: 30 }, p)).toBeNull();
  read.mockResolvedValueOnce({
    ...long,
    statistics: { ...long.statistics, fromMs: now - 30 * 86400000 },
  });
  expect(await service("owner", { source, days: 30 }, p)).toBeNull();
});

test("the paginated trend must exactly partition the requested UTC window and reject unexpected pages", async () => {
  const buckets = Array.from({ length: 24 }, (_, i) => ({
    fromMs: now - (i + 1) * 3600000,
    toMs: now - i * 3600000,
    duration: { ...result.statistics.duration, unknown: 3600000 },
    coverageRatio: 0,
    availableRatio: null,
    observedChecks: 0,
    errorRatio: null,
    latency: null,
    quantilePrecisionMs: 0 as const,
  }));
  const withTrend = {
    ...result,
    trend: {
      page: 1,
      total: 24,
      nextPage: null,
      granularity: "hour" as const,
      buckets,
    },
  };
  const read = vi
    .fn<Parameters<typeof createPrivateHealthHistory>[0]["readHealthHistory"]>()
    .mockResolvedValue(withTrend);
  const service = createPrivateHealthHistory({ readHealthHistory: read });
  const p = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
  };
  expect(await service("owner", { source, days: 1, trendPage: 1 }, p)).toEqual(
    withTrend,
  );
  expect(read).toHaveBeenCalledWith("owner", source, 1, 1);
  expect(await service("owner", { source }, p)).toBeNull();
  read.mockResolvedValueOnce({
    ...withTrend,
    trend: {
      ...withTrend.trend,
      buckets: [...buckets.slice(0, 23), buckets[0]!],
    },
  });
  expect(await service("owner", { source, trendPage: 1 }, p)).toBeNull();
});

test("redacted active alerts validate unique code, severity and freshness", async () => {
  const alert = {
    id: "5c668dcc-9eb3-4f77-af99-897e2a56a640",
    code: "storage-critical" as const,
    severity: "critical" as const,
    openedAtMs: now - 180000,
    lastSeenMs: now - 180000,
    stale: true,
  };
  const read = vi
    .fn<Parameters<typeof createPrivateHealthHistory>[0]["readHealthHistory"]>()
    .mockResolvedValue({ ...result, alerts: [alert] });
  const service = createPrivateHealthHistory({ readHealthHistory: read });
  const p = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
  };
  expect(await service("owner", { source }, p)).toMatchObject({
    alerts: [alert],
  });
  read.mockResolvedValueOnce({
    ...result,
    alerts: [{ ...alert, stale: false }],
  });
  expect(await service("owner", { source }, p)).toBeNull();
  read.mockResolvedValueOnce({
    ...result,
    alerts: [{ ...alert, severity: "warning" }],
  });
  expect(await service("owner", { source }, p)).toBeNull();
  read.mockResolvedValueOnce({ ...result, alerts: [alert, alert] });
  expect(await service("owner", { source }, p)).toBeNull();
});
