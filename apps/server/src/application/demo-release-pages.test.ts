import { describe, expect, it } from "vitest";
import type { DemoMissingFilms } from "@arrpilot/core";
import {
  createDemoReleasePages,
  demoReleasePageDefault,
} from "./demo-release-pages.js";

const scope = { source: "radarr-main", filmId: 38, page: 1, pageSize: 1 };
const unavailable = { status: "unavailable" };
const fixture: DemoMissingFilms = {
  asOf: "2026-12-10",
  collections: [],
  quality: [],
  rows: [],
  sources: [{ id: scope.source, status: "available" }],
  candidateObservation: {
    status: "complete",
    capturedAt: "2026-12-10T12:00:00.000Z",
    checkedAt: "2026-12-10T12:05:00.000Z",
    sources: [{ id: scope.source, status: "observed", count: 2 }],
  },
  candidateComparisons: [
    {
      source: scope.source,
      filmId: scope.filmId,
      provenance: "synthetic-release",
      candidates: [
        {
          id: "candidate-1",
          resolution: 2160,
          customFormatScore: -40,
          decision: "rejected",
          reasons: ["minimum-score"],
        },
        {
          id: "candidate-2",
          resolution: 1080,
          customFormatScore: 25,
          decision: "approved",
          reasons: [],
        },
      ],
    },
  ],
};

describe("synthetic release sessions", () => {
  it("pages in fixture order while retaining a reject and expires at 15 minutes from observation", () => {
    let now = 0;
    const read = createDemoReleasePages(() => now);
    const first = read("alice", fixture, scope);
    expect(first).toMatchObject({
      status: "available",
      total: 2,
      hasNext: true,
      candidates: [{ id: "candidate-1", decision: "rejected" }],
    });
    if (first.status !== "available") throw new Error("Missing first page");
    const second = { ...scope, page: 2, sessionId: first.sessionId };
    now = 599_999;
    expect(read("alice", fixture, second)).toMatchObject({
      sessionId: first.sessionId,
      page: 2,
      hasNext: false,
      candidates: [{ id: "candidate-2" }],
    });
    expect(read("alice", fixture, { ...second, page: 3 })).toEqual(unavailable);
    now = 600_000;
    expect(read("alice", fixture, second)).toEqual(unavailable);
  });

  it("requires the same account, film, source, page size and current evidence", () => {
    const read = createDemoReleasePages(() => 0);
    const first = read("alice", fixture, scope);
    if (first.status !== "available") throw new Error("Missing first page");
    const next = { ...scope, page: 2, sessionId: first.sessionId };
    expect(read("bob", fixture, next)).toEqual(unavailable);
    expect(read("alice", fixture, { ...next, source: "radarr-west" })).toEqual(
      unavailable,
    );
    expect(read("alice", fixture, { ...next, filmId: 39 })).toEqual(
      unavailable,
    );
    expect(
      read("alice", fixture, { ...next, pageSize: demoReleasePageDefault }),
    ).toEqual(unavailable);
    const changed = structuredClone(fixture);
    changed.candidateComparisons?.[0]?.candidates.reverse();
    expect(read("alice", changed, next)).toEqual(unavailable);
    expect(read("alice", fixture, next)).toEqual(unavailable);
  });

  it("does not accept a missing capture or mint references for expired or unavailable observations", () => {
    const read = createDemoReleasePages(() => 0);
    const expired = structuredClone(fixture);
    expired.candidateObservation!.status = "expired";
    expect(read("alice", expired, scope)).toEqual(unavailable);
    const absent = structuredClone(fixture);
    delete absent.candidateObservation;
    expect(read("alice", absent, scope)).toEqual(unavailable);
    expect(read("alice", fixture, { ...scope, page: 2 })).toEqual(unavailable);
    expect(read("alice", fixture, { ...scope, filmId: 39 })).toEqual(
      unavailable,
    );
  });
});
