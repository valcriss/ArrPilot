import { expect, test, vi } from "vitest";
import {
  localArrFailure,
  projectLocalArrDiagnostics,
  requireLocalArrProbe,
} from "./local-arr-source-diagnostics.js";
import type { ArrStatus } from "./arr-status-response.js";

const expected = "4.0.20.3014";

test("keeps explicitly observed probe failures and rejects an unverified version", () => {
  expect(
    requireLocalArrProbe({ state: "reachable", version: expected }, expected),
  ).toBe(expected);
  for (const [status, reason, observedVersion] of [
    [{ state: "auth-rejected" }, "auth-rejected", null],
    [{ state: "unexpected-service" }, "unexpected-service", null],
    [{ state: "timeout" }, "probe-timeout", null],
    [{ state: "unavailable" }, "probe-unavailable", null],
    [
      { state: "reachable", version: "4.0.20.3015" },
      "version-unverified",
      "4.0.20.3015",
    ],
    [{ state: "reachable", version: "unknown" }, "version-unverified", null],
  ] as const satisfies readonly (readonly [
    ArrStatus,
    string,
    string | null,
  ])[]) {
    let failure: unknown;
    try {
      requireLocalArrProbe(status, expected);
    } catch (error) {
      failure = error;
    }
    expect(localArrFailure(failure)).toEqual({ reason, observedVersion });
  }
  expect(localArrFailure(new Error("not for the report"))).toEqual({
    reason: "catalogue-unavailable",
    observedVersion: null,
  });
});

test("a healthy empty library and a failed source remain independent", () => {
  const success = vi.fn(() => ({
    observedVersion: expected,
    queue: "unavailable" as const,
  }));
  const failure = vi.fn(() => ({
    reason: "auth-rejected" as const,
    observedVersion: null,
  }));
  const checkedAt = "2026-12-13T07:21:00.000Z";
  const result = projectLocalArrDiagnostics(
    {
      sources: [
        {
          id: "sonarr-fixture",
          kind: "sonarr",
          status: "available",
          library: { series: [] },
        },
        { id: "radarr-fixture", kind: "radarr", status: "unavailable" },
      ],
    },
    checkedAt,
    success,
    failure,
  );
  expect(result).toEqual({
    checkedAt,
    sources: [
      {
        id: "sonarr-fixture",
        kind: "sonarr",
        state: "catalogue-observed",
        itemCount: 0,
        observedVersion: expected,
        queue: "unavailable",
      },
      {
        id: "radarr-fixture",
        kind: "radarr",
        state: "unavailable",
        reason: "auth-rejected",
        observedVersion: null,
      },
    ],
  });
  expect(success).toHaveBeenCalledExactlyOnceWith("sonarr-fixture");
  expect(failure).toHaveBeenCalledExactlyOnceWith("radarr-fixture");
});
