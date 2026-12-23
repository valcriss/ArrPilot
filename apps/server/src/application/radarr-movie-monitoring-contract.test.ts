import { describe, expect, it } from "vitest";
import {
  bindMovieMonitoringEvidence,
  buildNativeMovieMonitoring,
  collectionFutureOnlyMonitoringCapability,
  matchesMovieMonitoringObservation,
  movieMonitoringIntent,
  nativeMovieMonitoringPayload,
  projectNativeMovieMonitoringAcceptance,
  readExactRadarrMovieMonitoring,
} from "./radarr-movie-monitoring-contract.js";
const target = {
  source: "arr-11111111-2222-4333-8444-555555555555",
  tmdbId: 420,
  nativeMovieId: 81,
};
const base = {
  ...target,
  operationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
  activationId: "11111111-2222-4333-8444-555555555555",
  writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision: "a".repeat(64),
  monitored: true,
  evidenceDigest: "0".repeat(64),
  channel: "mcp" as const,
};
const row = {
  id: 81,
  tmdbId: 420,
  title: "Fictional film",
  year: 2020,
  monitored: false,
  qualityProfileId: 9,
  minimumAvailability: "released",
  path: "/private/movies/film",
  rootFolderPath: "/private/movies",
  tags: [3, 1],
  hasFile: true,
};
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
const evidence = (v: unknown = row) =>
  readExactRadarrMovieMonitoring(target, bytes([v]));
function bound() {
  const e = evidence()!;
  const b = bindMovieMonitoringEvidence(base, e)!;
  return {
    before: e,
    intent: movieMonitoringIntent.parse({ ...base, evidenceDigest: b.hash }),
  };
}
describe("exact Radarr movie monitoring contract", () => {
  it("binds exact registration and protects paths through a digest only", () => {
    const e = evidence()!;
    expect(e).toMatchObject({
      ...target,
      monitored: false,
      hasFile: true,
      profileId: 9,
      tagIds: [1, 3],
    });
    expect(JSON.stringify(e)).not.toContain("/private");
    expect(evidence({ ...row, tags: [1, 3] })?.configurationDigest).toBe(
      e.configurationDigest,
    );
    expect(
      evidence({ ...row, path: "/another/place" })?.configurationDigest,
    ).not.toBe(e.configurationDigest);
    expect(evidence({ ...row, hasFile: undefined })?.hasFile).toBeNull();
    expect(evidence({ ...row, year: 0 })?.year).toBeNull();
  });
  it("refuses duplicate, wrong identity, malformed or overly large native evidence", () => {
    for (const invalid of [
      [],
      [row, row],
      [{ ...row, id: 82 }],
      [{ ...row, tmdbId: 421 }],
      [{ ...row, monitored: "false" }],
      [{ ...row, tags: [1, 1] }],
      [{ ...row, path: "/private/../external" }],
      [{ ...row, path: "relative" }],
      [{ ...row, qualityProfileId: 0 }],
      [{ ...row, rootFolderPath: "" }],
    ]) {
      expect(readExactRadarrMovieMonitoring(target, bytes(invalid))).toBeNull();
    }
    expect(
      readExactRadarrMovieMonitoring(target, new Uint8Array([0xff])),
    ).toBeNull();
    expect(
      readExactRadarrMovieMonitoring(target, new Uint8Array(256 * 1024 + 1)),
    ).toBeNull();
    expect(
      readExactRadarrMovieMonitoring(
        { ...target, source: "unsafe" },
        bytes([row]),
      ),
    ).toBeNull();
  });
  it("constructs one narrow editor request only for a current, changed exact target", () => {
    const { intent, before } = bound();
    expect(buildNativeMovieMonitoring(intent, before)).toEqual({
      movieIds: [81],
      monitored: true,
      moveFiles: false,
    });
    expect(
      buildNativeMovieMonitoring(
        { ...intent, evidenceDigest: "f".repeat(64) },
        before,
      ),
    ).toBeNull();
    expect(
      buildNativeMovieMonitoring(intent, { ...before, monitored: true }),
    ).toBeNull();
    expect(
      bindMovieMonitoringEvidence({ ...intent, tmdbId: 999 }, before),
    ).toBeNull();
    expect(
      bindMovieMonitoringEvidence(intent, { ...before, nativeMovieId: 9 }),
    ).toBeNull();
    expect(
      bindMovieMonitoringEvidence(intent, {
        ...before,
        source: "arr-11111111-2222-4333-8444-555555555556",
      }),
    ).toBeNull();
    expect(
      buildNativeMovieMonitoring(
        {
          ...intent,
          monitored: false,
          evidenceDigest: bindMovieMonitoringEvidence(
            { ...intent, monitored: false },
            before,
          )!.hash,
        },
        before,
      ),
    ).toBeNull();
    for (const raw of [
      { movieIds: [81, 82], monitored: true, moveFiles: false },
      { movieIds: [], monitored: true, moveFiles: false },
      { movieIds: [81], monitored: true, moveFiles: true },
      {
        movieIds: [81],
        monitored: true,
        moveFiles: false,
        qualityProfileId: 9,
      },
      { movieIds: [81], monitored: true, moveFiles: false, deleteFiles: false },
    ])
      expect(nativeMovieMonitoringPayload.safeParse(raw).success).toBe(false);
  });
  it("requires the exact accepted resource and independent observed state", () => {
    const { intent, before } = bound();
    const after = { ...row, monitored: true };
    expect(
      projectNativeMovieMonitoringAcceptance(intent, 200, [after]),
    ).toEqual({
      state: "accepted",
      nativeMovieId: 81,
      tmdbId: 420,
      monitored: true,
    });
    for (const [status, response] of [
      [202, [after]],
      [200, [after, after]],
      [200, [row]],
      [200, [{ ...after, id: 82 }]],
      [200, [{ ...after, tmdbId: 421 }]],
      [200, []],
    ] as const) {
      expect(
        projectNativeMovieMonitoringAcceptance(intent, status, response),
      ).toEqual({ state: "unknown" });
    }
    expect(
      matchesMovieMonitoringObservation(intent, before, evidence(after)),
    ).toBe(true);
    expect(
      matchesMovieMonitoringObservation(intent, before, evidence(row)),
    ).toBe(false);
    expect(
      matchesMovieMonitoringObservation(
        intent,
        before,
        evidence({ ...after, qualityProfileId: 10 }),
      ),
    ).toBe(false);
    expect(
      matchesMovieMonitoringObservation(intent, before, {
        ...evidence(after),
        nativeMovieId: 82,
      }),
    ).toBe(false);
    expect(matchesMovieMonitoringObservation(intent, before, null)).toBe(false);
    expect(
      matchesMovieMonitoringObservation(
        { ...intent, evidenceDigest: "f".repeat(64) },
        before,
        evidence(after),
      ),
    ).toBe(false);
  });
  it("never substitutes broader collection refresh for future-only monitoring", () => {
    expect(collectionFutureOnlyMonitoringCapability("7.0.3.10918")).toEqual({
      state: "unsupported",
      reason: "also-adds-eligible-known-movies",
    });
    expect(collectionFutureOnlyMonitoringCapability("8.0.0")).toEqual({
      state: "unknown",
      reason: "unqualified-version",
    });
  });
});
