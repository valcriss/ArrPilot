import { expect, test } from "vitest";
import {
  addHealthRollups,
  buildHealthRollup,
  emptyHealthRollup,
  summarizeHealthRollup,
  validHealthRollup,
  healthHourMs as h,
} from "./health-rollup.js";
import type { HealthSample } from "./observed-health.js";
const at = 1800000000000;
const sample = (
  ms: number,
  state: HealthSample["state"],
  latencyMs: number | null = null,
): HealthSample => ({ observedAtMs: at + ms, state, latencyMs });
test("hour boundary clips duration exactly, never double-counts status checks", () => {
  const samples = [
    sample(h - 30000, "operational", 190),
    sample(h + 10000, "degraded", 199),
    sample(h + 60000, "unavailable", 900),
  ];
  const a = buildHealthRollup(samples, at, at + h)!;
  const b = buildHealthRollup(samples, at + h, at + 2 * h)!;
  expect(a.duration.operational).toBe(30000);
  expect(b.duration.operational).toBe(10000);
  expect(a.checks).toBe(1);
  expect(b.checks).toBe(2);
  const combined = summarizeHealthRollup(
    addHealthRollups(a, b),
    at,
    at + 2 * h,
  )!;
  expect(combined.duration).toMatchObject({
    operational: 40000,
    degraded: 50000,
    unavailable: 60000,
    unknown: 2 * h - 150000,
  });
  expect(combined.observedChecks).toBe(3);
  expect(combined.errorRatio).toBe(1 / 3);
  expect(combined.latency).toMatchObject({
    count: 3,
    minMs: 190,
    maxMs: 900,
    meanMs: 1289 / 3,
    p95Ms: 900,
  });
});
test("missing periods remain unknown, maintenance excluded and aggregate quantiles use raw histogram counts", () => {
  const good = buildHealthRollup(
    [
      sample(0, "operational", 50),
      sample(60000, "operational", 350),
      sample(120000, "maintenance", 60000),
    ],
    at,
    at + h,
  )!;
  const bad = buildHealthRollup(
    [sample(4 * h, "auth-rejected", 2000)],
    at + 4 * h,
    at + 5 * h,
  )!;
  const rollup = addHealthRollups(good, bad);
  const r = summarizeHealthRollup(rollup, at, at + 6 * h)!;
  expect(r.coverageRatio).toBe(240000 / (6 * h));
  expect(r.availableRatio).toBe(2 / 3);
  expect(r.latency).toMatchObject({
    count: 3,
    minMs: 50,
    maxMs: 2000,
    meanMs: 2400 / 3,
    medianMs: 350,
    p95Ms: 2000,
  });
  expect(summarizeHealthRollup(emptyHealthRollup(), at, at + h)).toMatchObject({
    coverageRatio: 0,
    availableRatio: null,
    latency: null,
  });
  expect(validHealthRollup({ ...rollup, histogram: [999] }, 6 * h)).toBe(false);
  expect(
    validHealthRollup(
      { ...rollup, duration: { ...rollup.duration, operational: 6 * h } },
      6 * h,
    ),
  ).toBe(false);
});
