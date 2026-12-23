import { expect, test } from "vitest";
import {
  aggregateObservedHealth,
  initialHealthIncident,
  trackHealthIncident,
  type HealthSample,
} from "./observed-health.js";
const at = 1800000000000,
  m = 60000;
const s = (
  offset: number,
  state: HealthSample["state"],
  latencyMs: number | null = null,
): HealthSample => ({ observedAtMs: at + offset * m, state, latencyMs });
test("coverage never fills monitor outages or maintenance; latency and availability use explicit observations only", () => {
  const result = aggregateObservedHealth(
    [
      s(0, "operational", 100),
      s(1, "degraded", 500),
      s(2, "maintenance"),
      s(5, "unavailable", 1000),
      s(6, "unknown"),
    ],
    at,
    at + 8 * m,
  )!;
  expect(result.duration).toEqual({
    operational: m,
    degraded: m,
    unavailable: m,
    maintenance: m,
    unknown: 4 * m,
    "auth-rejected": 0,
    incompatible: 0,
  });
  expect(result.coverageRatio).toBe(0.5);
  expect(result.availableRatio).toBe(2 / 3);
  expect(result.operationalRatio).toBe(1 / 3);
  expect(result.errorRatio).toBe(1 / 3);
  expect(result.latency).toMatchObject({
    count: 3,
    minMs: 100,
    maxMs: 1000,
    meanMs: 1600 / 3,
    medianMs: 500,
    p95Ms: 1000,
  });
  expect(aggregateObservedHealth([], at, at + m)).toMatchObject({
    coverageRatio: 0,
    availableRatio: null,
    operationalRatio: null,
    latency: null,
  });
  expect(
    aggregateObservedHealth([s(0, "maintenance")], at, at + m),
  ).toMatchObject({ coverageRatio: 1, availableRatio: null });
});
test("range clipping handles a predecessor and rejects out-of-order or duplicate samples", () => {
  expect(
    aggregateObservedHealth(
      [s(0, "operational"), s(1, "degraded")],
      at + m / 2,
      at + m + m / 2,
    ),
  ).toMatchObject({
    coverageRatio: 1,
    eligibleObservedMs: m,
    availableRatio: 1,
  });
  expect(
    aggregateObservedHealth(
      [s(1, "operational"), s(0, "degraded")],
      at,
      at + 2 * m,
    ),
  ).toBeNull();
  expect(
    aggregateObservedHealth(
      [s(0, "operational"), s(0, "degraded")],
      at,
      at + m,
    ),
  ).toBeNull();
  expect(
    aggregateObservedHealth([s(0, "operational", -1)], at, at + m),
  ).toBeNull();
});
test("three failures, unknown gaps, maintenance and true recovery are distinct; auth is immediate", () => {
  let t = initialHealthIncident;
  const next = (n: number, state: HealthSample["state"]) => {
    const v = trackHealthIncident(t, s(n, state))!;
    t = v.tracker;
    return v.transition;
  };
  expect(next(0, "unavailable")).toBe("retest");
  expect(next(1, "unavailable")).toBe("potential");
  expect(next(4, "unavailable")).toBe("retest");
  expect(next(5, "unavailable")).toBe("potential");
  expect(next(6, "unavailable")).toBe("opened");
  expect(t.incidentSinceMs).toBe(at + 4 * m);
  expect(next(7, "maintenance")).toBe("none");
  expect(next(8, "unknown")).toBe("none");
  expect(t.incidentSinceMs).toBe(at + 4 * m);
  expect(next(9, "degraded")).toBe("recovered");
  expect(next(10, "auth-rejected")).toBe("opened");
  expect(t.incidentSinceMs).toBe(at + 10 * m);
  expect(trackHealthIncident(t, s(10, "operational"))).toBeNull();
});
