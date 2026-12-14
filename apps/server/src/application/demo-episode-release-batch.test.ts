import { describe, expect, it } from "vitest";
import {
  demoEpisodeReleaseBatchResult,
  reviewDemoEpisodeBatch,
} from "./demo-episode-release-batch.js";
import {
  demoEpisodeReleaseReviewResult,
  type DemoEpisodeReleaseReviewRequest,
} from "./demo-episode-release-pages.js";
import { createDemoReadAdmission } from "./demo-read-admission.js";
import { demoHistoryWindow } from "./demo-episode-history.js";

const one = {
  source: "sonarr-main",
  seriesId: 23,
  season: 1,
  episode: 2,
  candidateId: "candidate-1",
  sessionId: "s".repeat(32),
  reviewRef: "r".repeat(32),
};
const east = { ...one, source: "sonarr-east" };
const allowed = async () => new Set([one.source, east.source]);
const live = () => "current" as const;
const unavailable = { status: "unavailable" } as const;
const ready = (choice: DemoEpisodeReleaseReviewRequest) =>
  demoEpisodeReleaseReviewResult.parse({
    source: choice.source,
    seriesId: choice.seriesId,
    season: choice.season,
    episode: choice.episode,
    status: "review",
    provenance: "synthetic-sonarr-release",
    scope: "exact-episode",
    effect: "none",
    nativeQueue: "not-checked",
    fixtureQueue: "observed-clear",
    nativeHistory: "not-checked",
    fixtureHistory: { state: "no-match", ...demoHistoryWindow },
    simulationRef: "x".repeat(32),
    tvdbId: 900023,
    candidateId: choice.candidateId,
    potentialReplacement: false,
    candidate: {
      id: choice.candidateId,
      resolution: 1080,
      customFormatScore: 0,
      decision: "approved",
      reasons: [],
      kind: "single",
      match: "exact",
      fullSeason: false,
      seasonNumber: choice.season,
      episodeNumbers: [choice.episode],
    },
  });
function deferred() {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}
const inspectReady = async (choice: DemoEpisodeReleaseReviewRequest) => ({
  result: ready(choice),
  referenceState: live,
});

describe("bounded group review of displayed episode results", () => {
  it.each([
    { choices: [] },
    {
      choices: Array.from({ length: 9 }, (_, idx) => ({
        ...one,
        episode: idx + 1,
      })),
    },
    { choices: [{ ...one, url: "https://example.invalid" }] },
    { choices: [{ ...one, confirmed: true }] },
    { choices: [{ ...one, reviewRef: "invalid" }] },
    { choices: [one], simulationRef: "x".repeat(32) },
  ])(
    "rejects malformed, arbitrary or oversized choices before reads (case %#)",
    async (input) => {
      expect(
        await reviewDemoEpisodeBatch(
          input,
          async () => {
            throw new Error("No inspection");
          },
          async () => {
            throw new Error("No scope read");
          },
        ),
      ).toEqual(unavailable);
    },
  );

  it("uses the supplied order, allows the same episode number on another source and never exposes reference details", async () => {
    const seen: DemoEpisodeReleaseReviewRequest[] = [];
    const result = await reviewDemoEpisodeBatch(
      { choices: [east, one] },
      async (choice) => {
        seen.push(choice);
        return inspectReady(choice);
      },
      allowed,
    );
    expect(seen).toEqual([east, one]);
    expect(result).toEqual({
      status: "batch",
      mode: "fixture-only",
      effect: "none",
      allReady: true,
      rows: [
        { index: 0, status: "ready", potentialReplacement: false },
        { index: 1, status: "ready", potentialReplacement: false },
      ],
    });
    expect(demoEpisodeReleaseBatchResult.safeParse(result).success).toBe(true);
  });

  it("does not inspect duplicates even with different candidates, and isolates one failing source", async () => {
    const seen: string[] = [];
    const result = await reviewDemoEpisodeBatch(
      { choices: [one, { ...one, candidateId: "candidate-2" }, east] },
      async (choice) => {
        seen.push(choice.source);
        throw new Error("Fixture unreachable");
      },
      allowed,
    );
    expect(seen).toEqual([east.source]);
    expect(result).toMatchObject({
      allReady: false,
      rows: [
        { index: 0, status: "duplicate" },
        { index: 1, status: "duplicate" },
        { index: 2, status: "unavailable" },
      ],
    });
  });

  it("checks final scope before revealing a blocked reason and checks earlier refs again", async () => {
    const seen: string[] = [];
    const result = await reviewDemoEpisodeBatch(
      { choices: [one, { ...one, episode: 3 }, { ...one, episode: 4 }, east] },
      async (choice) => {
        if (choice.source === east.source)
          return {
            result: { status: "blocked", reason: "fixture-history-imported" },
            referenceState: () => {
              throw new Error("Revoked row not inspected again");
            },
          };
        if (choice.episode === 3)
          return {
            result: { status: "blocked", reason: "rejected" },
            referenceState: live,
          };
        return {
          result: ready(choice),
          referenceState: () => {
            seen.push(String(choice.episode));
            return choice.episode === 4 ? "unavailable" : "expired";
          },
        };
      },
      async () => new Set([one.source]),
    );
    expect(seen).toEqual(["2", "4"]);
    expect(result).toMatchObject({
      allReady: false,
      rows: [
        { index: 0, status: "expired" },
        { index: 1, status: "blocked", reason: "rejected" },
        { index: 2, status: "unavailable" },
        { index: 3, status: "unavailable" },
      ],
    });
  });

  it("retains scoped expiry and non-consultability without adding other details", async () => {
    expect(
      await reviewDemoEpisodeBatch(
        { choices: [one, east] },
        async (choice) => ({
          result:
            choice.source === one.source ? { status: "expired" } : unavailable,
          referenceState: live,
        }),
        allowed,
      ),
    ).toMatchObject({
      rows: [
        { index: 0, status: "expired" },
        { index: 1, status: "unavailable" },
      ],
    });
  });

  it("reads a second source through the shared admission while the first is saturated", async () => {
    const admit = createDemoReadAdmission();
    const holding = new AbortController();
    const selected = new AbortController();
    const jobs = Array.from({ length: 3 }, (_, index) =>
      admit(
        "other-" + index,
        one.source,
        holding.signal,
        async () => true,
        (signal) =>
          new Promise<void>((done) =>
            signal.addEventListener("abort", () => done(), { once: true }),
          ),
      ),
    );
    // The following authorization runs after the other three admissions.
    try {
      const result = await reviewDemoEpisodeBatch(
        { choices: [one, east] },
        (choice) =>
          admit(
            "current",
            choice.source,
            selected.signal,
            async () => true,
            () => inspectReady(choice),
          ),
        allowed,
        { signal: selected.signal },
      );
      expect(result).toMatchObject({
        allReady: false,
        rows: [
          { index: 0, status: "limited", reason: "source-limit" },
          { index: 1, status: "ready", potentialReplacement: false },
        ],
      });
      expect(demoEpisodeReleaseBatchResult.safeParse(result).success).toBe(
        true,
      );
    } finally {
      holding.abort();
      await Promise.all(jobs);
    }
  });

  it("never starts more than two checks and masks interruptions after rights are withdrawn", async () => {
    const controller = new AbortController();
    const waiting = deferred();
    const started = deferred();
    const visited: string[] = [];
    const scope = async () => new Set([east.source]);
    const result = reviewDemoEpisodeBatch(
      { choices: [one, east, { ...east, episode: 3 }] },
      async (choice) => {
        visited.push(choice.source);
        if (visited.length === 2) started.resolve();
        await waiting.promise;
        return { status: "timed-out" };
      },
      scope,
      { signal: controller.signal },
    );
    await started.promise;
    expect(visited).toEqual([one.source, east.source]);
    controller.abort();
    waiting.resolve();
    expect(await result).toMatchObject({
      allReady: false,
      rows: [
        { index: 0, status: "unavailable" },
        { index: 1, status: "cancelled" },
        { index: 2, status: "cancelled" },
      ],
    });
    expect(visited).toHaveLength(2);
  });

  it("discards the whole response if no final grant or observation can be read", async () => {
    expect(
      await reviewDemoEpisodeBatch(
        { choices: [one] },
        inspectReady,
        async () => null,
      ),
    ).toEqual(unavailable);
    expect(
      await reviewDemoEpisodeBatch(
        { choices: [one] },
        inspectReady,
        async () => {
          throw new Error("Scope unavailable");
        },
      ),
    ).toEqual(unavailable);
  });
});
