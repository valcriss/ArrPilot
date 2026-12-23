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
    await service("owner", { source, days: 30 }, { signal, stillSignedIn }),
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
