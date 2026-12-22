import { expect, test } from "vitest";
import {
  createQueueComparison,
  queueComparisonThresholdSeconds,
  maxQueueObservationRefLength,
} from "./private-arr-queue-comparison.js";
import {
  privateQueueInput,
  privateQueueOutput,
  projectPrivateQueue,
  matchesPrivateQueuePage,
  privateQueuePairOutput,
  projectPrivateQueuePair,
} from "./private-arr-queue.js";
const start = Date.parse("2026-12-22T00:00:00Z"),
  added = "2026-12-21T23:00:00Z";
const scope = "actor:source:revision:grant:page:filters";
function row(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    movieId: 8,
    downloadId: "PRIVATE-TRANSFER",
    title: "same title",
    status: "downloading",
    trackedDownloadState: "downloading",
    trackedDownloadStatus: "ok",
    size: 100_000,
    sizeleft: 80_000,
    added,
    ...overrides,
  };
}
function prepare(kind: "Sonarr" | "Radarr", rows: unknown[], time: number) {
  const raw = {
    page: 1,
    pageSize: 25,
    totalRecords: rows.length,
    records: rows,
  };
  const queue = projectPrivateQueue(kind, 1, raw, new Date(start + time));
  if (queue.state !== "observed") throw Error("invalid fixture");
  return { raw, queue };
}
function fixture(
  kind: "Sonarr" | "Radarr" = "Radarr",
  initial: unknown[] = [row(1)],
) {
  let tick = 100;
  const engine = createQueueComparison(() => tick);
  const first = prepare(kind, initial, 0);
  const capture = engine.compare(
    engine.capture(kind, first.raw, first.queue),
    scope,
  );
  function compare(
    rows: unknown[],
    time: number,
    prior = capture.observationRef,
    currentScope = scope,
  ) {
    tick = 100 + time;
    const next = prepare(kind, rows, time);
    const result = engine.compare(
      engine.capture(kind, next.raw, next.queue),
      currentScope,
      prior,
    );
    return { result, queue: next.queue };
  }
  return { capture, compare, engine };
}
test("explicit encrypted observation yields exact net progress and average estimate, not instantaneous telemetry", () => {
  const { capture, compare } = fixture();
  expect(capture.state).toBe("baseline-captured");
  expect(capture.rows).toEqual([]);
  expect(capture.observationRef).toMatch(/^qobs1\./);
  expect(capture.observationRef).not.toContain("PRIVATE-TRANSFER");
  const { result, queue } = compare([row(22, { sizeleft: 60_000 })], 10_000);
  expect(result).toMatchObject({
    scope: "two-observed-queue-pages",
    state: "compared",
    baselineObservedAt: "2026-12-22T00:00:00.000Z",
    intervalMilliseconds: 10_000,
    stagnationThresholdSeconds: 7200,
    rows: [
      {
        queueId: 22,
        state: "progress-observed",
        bytesMoved: 20_000,
        averageBytesPerSecond: 2000,
        estimatedRemainingSeconds: 30,
      },
    ],
  });
  expect(
    privateQueueOutput.safeParse({ ...queue, comparison: result }).success,
  ).toBe(true);
  expect(JSON.stringify({ queue, result })).not.toContain("PRIVATE-TRANSFER");
  expect(matchesPrivateQueuePage({ ...queue, comparison: result }, 1)).toBe(
    false,
  );
  expect(
    matchesPrivateQueuePage({ ...queue, comparison: result }, 1, undefined, {
      baseline: capture.observationRef,
    }),
  ).toBe(true);
  expect(
    matchesPrivateQueuePage({ ...queue, comparison: result }, 1, undefined, {}),
  ).toBe(false);
  expect(
    privateQueuePairOutput.safeParse(
      projectPrivateQueuePair(
        { ...queue, comparison: result },
        { state: "unavailable" },
      ),
    ).success,
  ).toBe(false);
  for (const invalid of [
    { ...result, rows: [{ ...result.rows[0], queueId: 99 }] },
    { ...result, rows: [{ ...result.rows[0], averageBytesPerSecond: 2001 }] },
    { ...result, rows: [{ ...result.rows[0], estimatedRemainingSeconds: 60 }] },
    { ...result, rows: [{ ...result.rows[0], bytesMoved: 99_999 }] },
    { ...result, rows: [] },
    { ...result, intervalMilliseconds: 0 },
    { ...result, baselineObservedAt: queue.observedAt },
    { ...result, state: "baseline-captured" },
  ])
    expect(
      privateQueueOutput.safeParse({ ...queue, comparison: invalid }).success,
    ).toBe(false);
});
test("only two coherent active samples separated by at least two hours can signal possible stagnation", () => {
  const { compare } = fixture();
  const threshold = queueComparisonThresholdSeconds * 1000;
  for (const [time, state] of [
    [threshold - 1, "unchanged"],
    [threshold, "possible-stagnation"],
    [threshold + 1000, "possible-stagnation"],
  ] as const) {
    const { result, queue } = compare([row(1)], time);
    expect(result.rows).toEqual([
      {
        queueId: 1,
        state,
        bytesMoved: 0,
        averageBytesPerSecond: null,
        estimatedRemainingSeconds: null,
      },
    ]);
    expect(
      privateQueueOutput.safeParse({ ...queue, comparison: result }).success,
    ).toBe(true);
  }
  for (const [overrides, state] of [
    [{ status: "paused" }, "not-active"],
    [{ trackedDownloadStatus: "warning" }, "not-active"],
    [{ status: "queued" }, "not-active"],
    [{ trackedDownloadState: "importBlocked" }, "not-active"],
    [{ size: 200_000 }, "size-inconsistent"],
    [{ sizeleft: 90_000 }, "counter-reset"],
    [{ sizeleft: 0 }, "size-inconsistent"],
    [{ added: "2026-12-21T22:00:00Z" }, "attempt-uncertain"],
    [{ added: null }, "attempt-uncertain"],
    [{ downloadId: null }, "identity-unknown"],
    [{ downloadId: "private-transfer" }, "not-observed-in-baseline"],
    [{ movieId: 99 }, "not-observed-in-baseline"],
  ] as const) {
    expect(compare([row(1, overrides)], threshold).result.rows).toEqual([
      {
        queueId: 1,
        state,
        bytesMoved: null,
        averageBytesPerSecond: null,
        estimatedRemainingSeconds: null,
      },
    ]);
  }
  expect(compare([], threshold).result.rows).toEqual([]);
});
test("exact identity must be unique in both pages and Sonarr requires episode identity", () => {
  const { compare } = fixture();
  expect(
    compare([row(1), row(2)], 20_000).result.rows.map((r) => r.state),
  ).toEqual(["identity-ambiguous", "identity-ambiguous"]);
  expect(
    fixture("Radarr", [row(1), row(2)]).compare([row(3)], 20_000).result.rows[0]
      ?.state,
  ).toBe("identity-ambiguous");
  const f = fixture("Sonarr", [row(1, { seriesId: 8, episodeId: 9 })]);
  expect(
    f
      .compare(
        [
          row(2, { seriesId: 8, episodeId: 10 }),
          row(3, { seriesId: 8, episodeId: 9, sizeleft: 60_000 }),
          row(4, { seriesId: 8 }),
        ],
        10_000,
      )
      .result.rows.map((r) => r.state),
  ).toEqual([
    "not-observed-in-baseline",
    "progress-observed",
    "identity-unknown",
  ]);
});
test("wrong scope, tampering, malformed reference, elapsed clock reversal and runtime restart fall back without denying a fresh page", () => {
  const { capture, compare } = fixture();
  const ref = capture.observationRef;
  const parts = ref.split(".");
  parts[2] = (parts[2]![0] === "A" ? "B" : "A") + parts[2]!.slice(1);
  for (const [prior, currentScope, time] of [
    [parts.join("."), scope, 10_000],
    [ref, "other actor", 10_000],
    [ref, "other revision", 10_000],
    [ref, "other source/pagination", 10_000],
    ["bad", scope, 10_000],
    [ref, scope, 50],
    [ref, scope, -50],
  ] as const) {
    const { result, queue } = compare([row(1)], time, prior, currentScope);
    expect(result).toMatchObject({
      state: "baseline-unavailable",
      rows: [],
      intervalMilliseconds: null,
      baselineObservedAt: null,
    });
    expect(
      privateQueueOutput.safeParse({ ...queue, comparison: result }).success,
    ).toBe(true);
  }
  const restarted = fixture();
  expect(restarted.compare([row(1)], 10_000, ref).result.state).toBe(
    "baseline-unavailable",
  );
  expect(
    privateQueueInput.safeParse({
      source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
      comparison: { baseline: "bad" },
    }).success,
  ).toBe(true);
  expect(
    privateQueueInput.safeParse({
      source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
      comparison: { baseline: "a".repeat(maxQueueObservationRefLength + 1) },
    }).success,
  ).toBe(false);
});
test("maximum bounded page fits the opaque reference with safe-integer metrics; slow rate or huge estimate remains unknown if not representable", () => {
  const rows = Array.from({ length: 25 }, (_, i) =>
    row(2147483647 - i, {
      movieId: i + 1,
      downloadId: "x".repeat(128),
      size: Number.MAX_SAFE_INTEGER,
      sizeleft: Number.MAX_SAFE_INTEGER - 1,
    }),
  );
  const { capture, compare } = fixture("Radarr", rows);
  expect(capture.observationRef.length).toBeLessThanOrEqual(
    maxQueueObservationRefLength,
  );
  const r = compare(
    rows.map((entry, i) =>
      i === 0 ? { ...entry, sizeleft: Number.MAX_SAFE_INTEGER - 2 } : entry,
    ),
    10_000,
  ).result;
  expect(r.rows[0]).toMatchObject({
    state: "progress-observed",
    bytesMoved: 1,
    averageBytesPerSecond: null,
    estimatedRemainingSeconds: null,
  });
});
