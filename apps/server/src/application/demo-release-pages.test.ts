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

describe("exact film review", () => {
  const copy = {
    tmdbId: 900078,
    fileId: 402,
    grantRevision: 0,
    quality: {
      source: scope.source,
      film: {
        id: 38,
        title: "Les Balises du soir",
        year: 2020,
        monitored: true,
        hasFile: true,
      },
      target: 2160,
      observed: 1080,
      state: "below-target",
    },
  } as const;

  it("only references an approved row actually shown and safely reuses the same page reference", async () => {
    const read = createDemoReleasePages(() => 0);
    const first = read("alice", fixture, scope, copy);
    if (first.status !== "available" || !first.sessionId)
      throw new Error("Missing session");
    expect(first.reviewRefs).toBeUndefined();
    const wrong = {
      source: scope.source,
      filmId: 38,
      sessionId: first.sessionId,
      reviewRef: "a".repeat(32),
    };
    const observe = async () => ({ report: fixture, copy });
    let checked = 0;
    async function evidence() {
      checked++;
      return "clear" as const;
    }
    expect(await read.review("alice", wrong, observe, evidence)).toEqual(
      unavailable,
    );
    const input = { ...scope, page: 2, sessionId: first.sessionId };
    const second = read("alice", fixture, input, copy);
    expect(second).toEqual(read("alice", fixture, input, copy));
    if (second.status !== "available") throw new Error("Missing second page");
    expect(second.reviewRefs).toEqual([
      { id: "candidate-2", reviewRef: expect.stringMatching(/^[\w-]{32}$/u) },
    ]);
    const exact = { ...wrong, reviewRef: second.reviewRefs![0]!.reviewRef };
    expect(await read.review("bob", exact, observe, evidence)).toEqual(
      unavailable,
    );
    expect(
      await read.review("alice", { ...exact, filmId: 78 }, observe, evidence),
    ).toEqual(unavailable);
    expect(
      await read.review(
        "alice",
        { ...exact, source: "radarr-west" },
        observe,
        evidence,
      ),
    ).toEqual(unavailable);
    expect(checked).toBe(0);
    expect(await read.review("alice", exact, observe, evidence)).toEqual({
      status: "reviewed",
      source: scope.source,
      filmId: 38,
      tmdbId: 900078,
      candidateId: "candidate-2",
      fileObserved: true,
      evidence: "clear",
      provenance: "synthetic-release",
    });
    expect(checked).toBe(1);
  });

  it.each(["file", "rights", "expired", "ambiguous", "identity"])(
    "invalidates a previously shown result after %s drift during observed reads",
    async (drift) => {
      let now = 0;
      const read = createDemoReleasePages(() => now);
      const result = read("alice", fixture, { ...scope, pageSize: 2 }, copy);
      if (
        result.status !== "available" ||
        !result.sessionId ||
        !result.reviewRefs?.[0]
      )
        throw new Error("Missing review reference");
      const exact = {
        source: scope.source,
        filmId: scope.filmId,
        sessionId: result.sessionId,
        reviewRef: result.reviewRefs[0].reviewRef,
      };
      let observed = {
        report: fixture as DemoMissingFilms | null,
        copy: copy as import("./demo-release-pages.js").DemoFilmCopy | null,
      };
      const observe = async () => observed;
      expect(
        await read.review("alice", exact, observe, async () => {
          if (drift === "file")
            observed = { report: fixture, copy: { ...copy, fileId: 403 } };
          if (drift === "rights") observed = { report: null, copy: null };
          if (drift === "expired") now = 600_000;
          if (drift === "identity")
            observed = { report: fixture, copy: { ...copy, tmdbId: 900079 } };
          if (drift === "ambiguous")
            observed = {
              report: {
                ...fixture,
                candidateComparisons: [
                  fixture.candidateComparisons![0]!,
                  fixture.candidateComparisons![0]!,
                ],
              },
              copy,
            };
          return "imported";
        }),
      ).toEqual(unavailable);
      observed = { report: fixture, copy };
      expect(
        await read.review("alice", exact, observe, async () => "clear"),
      ).toEqual(unavailable);
    },
  );
});
