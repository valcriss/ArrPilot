import {
  demoCandidateTtlMs,
  type DemoEpisodeCandidateScopes,
} from "@arrpilot/core";
import { describe, expect, it } from "vitest";
import {
  createDemoEpisodeReleasePages,
  demoEpisodeReleaseRequest,
  demoEpisodeReleaseResult,
  projectDemoEpisodeReleaseSnapshot,
} from "./demo-episode-release-pages.js";

const target = { source: "sonarr-main", seriesId: 23, season: 1, episode: 2 };
const scope: DemoEpisodeCandidateScopes = {
  ...target,
  provenance: "synthetic-sonarr-release",
  candidates: [
    {
      id: "candidate-1",
      kind: "single",
      match: "exact",
      fullSeason: false,
      seasonNumber: 1,
      episodeNumbers: [2],
    },
    {
      id: "candidate-2",
      kind: "multi",
      match: "broader",
      fullSeason: false,
      seasonNumber: 1,
      episodeNumbers: [2, 3],
    },
    {
      id: "candidate-3",
      kind: "season-pack",
      match: "broader",
      fullSeason: true,
      seasonNumber: 1,
      episodeNumbers: [1, 2, 3],
    },
    {
      id: "candidate-4",
      kind: "unknown",
      match: "unconfirmed",
      fullSeason: null,
      seasonNumber: null,
      episodeNumbers: null,
    },
  ],
};
const evidence = [
  {
    id: "candidate-1",
    resolution: 1080,
    customFormatScore: 15,
    decision: "approved",
    reasons: [],
  },
  {
    id: "candidate-2",
    resolution: 2160,
    customFormatScore: -10,
    decision: "rejected",
    reasons: ["minimum-score"],
  },
  {
    id: "candidate-3",
    resolution: 1080,
    customFormatScore: 25,
    decision: "approved",
    reasons: [],
  },
  {
    id: "candidate-4",
    resolution: null,
    customFormatScore: null,
    decision: "unknown",
    reasons: null,
  },
];
const snapshot = () => {
  const x = projectDemoEpisodeReleaseSnapshot(scope, 900023, 5, evidence);
  if (!x) throw new Error("Missing observation");
  return x;
};
const unavail = { status: "unavailable" };
const request = demoEpisodeReleaseRequest.parse({
  ...target,
  filter: "all",
  pageSize: 2,
});

describe("synthetic exact-episode comparison", () => {
  it("preserves fixture order and native declared rejects without promoting packs", () => {
    const read = createDemoEpisodeReleasePages(() => 0);
    const input = snapshot();
    const compatible = read(
      "owner",
      demoEpisodeReleaseRequest.parse(target),
      input,
    );
    expect(compatible).toMatchObject({
      status: "available",
      tvdbId: 900023,
      total: 1,
      counts: { compatible: 1, rejected: 1, broader: 2, unconfirmed: 1 },
      candidates: [{ id: "candidate-1", match: "exact", decision: "approved" }],
    });
    const first = read("owner", request, input);
    if (first.status !== "available") throw new Error("Missing page");
    expect(demoEpisodeReleaseResult.safeParse(first).success).toBe(true);
    expect(first).toMatchObject({
      total: 4,
      hasNext: true,
      candidates: [
        { id: "candidate-1" },
        { id: "candidate-2", decision: "rejected", reasons: ["minimum-score"] },
      ],
    });
    const next = { ...request, sessionId: first.sessionId, page: 2 };
    expect(read("owner", next, input)).toMatchObject({
      hasNext: false,
      candidates: [
        { id: "candidate-3", kind: "season-pack", match: "broader" },
        { id: "candidate-4", match: "unconfirmed", resolution: null },
      ],
    });
    expect(read("owner", { ...next, page: 3 }, input)).toEqual({
      status: "no-page",
    });
    expect(read("owner", { ...request, page: 2 }, input)).toEqual({
      status: "no-page",
    });
    expect(
      read(
        "owner",
        { ...request, filter: "compatible" },
        { ...input, candidates: input.candidates.slice(1) },
      ),
    ).toMatchObject({ status: "available", total: 0, candidates: [] });
  });

  it("binds continuation to account, filter, exact source and current episode observation", () => {
    const read = createDemoEpisodeReleasePages(() => 0);
    const input = snapshot();
    const first = read("owner", request, input);
    if (first.status !== "available") throw new Error("Missing page");
    const next = { ...request, sessionId: first.sessionId, page: 2 };
    expect(read("other", next, input)).toEqual(unavail);
    expect(read("owner", { ...next, source: "sonarr-east" }, input)).toEqual(
      unavail,
    );
    expect(read("owner", { ...next, episode: 3 }, input)).toEqual(unavail);
    expect(read("owner", { ...next, filter: "compatible" }, input)).toEqual(
      unavail,
    );
    expect(read("owner", { ...next, pageSize: 1 }, input)).toEqual(unavail);
    expect(
      read("owner", request, { ...input, identity: { ...target, episode: 3 } }),
    ).toEqual(unavail);
    expect(read("owner", next, { ...input, tvdbId: 900024 })).toEqual(unavail);
    expect(read("owner", next, input)).toEqual(unavail);
    const restarted = read("owner", request, input);
    if (restarted.status !== "available") throw new Error("Missing page");
    const replay = { ...next, sessionId: restarted.sessionId };
    expect(read("owner", replay, null)).toEqual(unavail);
    expect(read("owner", replay, input)).toEqual(unavail);
  });

  it("only reports expiration to the same owner with current access and drops expired payloads", () => {
    let now = 0;
    const read = createDemoEpisodeReleasePages(() => now);
    const input = snapshot();
    const first = read("owner", request, input);
    if (first.status !== "available") throw new Error("Missing page");
    const next = { ...request, sessionId: first.sessionId, page: 2 };
    now = demoCandidateTtlMs - 1;
    expect(read("owner", next, input)).toMatchObject({ status: "available" });
    now++;
    expect(read("other", next, input)).toEqual(unavail);
    expect(read("owner", next, input)).toEqual({ status: "expired" });
    now += 5 * 60_000;
    expect(read("owner", next, input)).toEqual(unavail);
  });

  it("bounds active sessions and refuses malformed declarations or arbitrary URLs", () => {
    const read = createDemoEpisodeReleasePages(() => 0);
    const input = snapshot();
    const first = read("owner", request, input);
    expect(read("owner", request, input)).toEqual(first);
    for (let i = 3; i <= 9; i++)
      expect(read("owner", { ...request, pageSize: i }, input).status).toBe(
        "available",
      );
    expect(read("owner", { ...request, pageSize: 10 }, input)).toEqual({
      status: "no-page",
    });
    expect(read("other", request, input).status).toBe("available");
    expect(read("", request, input)).toEqual(unavail);
    expect(read("owner", request, null)).toEqual(unavail);
    expect(projectDemoEpisodeReleaseSnapshot(scope, 0, 5, evidence)).toBeNull();
    expect(
      projectDemoEpisodeReleaseSnapshot(scope, 900023, -1, evidence),
    ).toBeNull();
    expect(
      projectDemoEpisodeReleaseSnapshot(scope, 900023, 5, [
        evidence[0],
        ...evidence.slice(0, 3),
      ]),
    ).toBeNull();
    expect(
      projectDemoEpisodeReleaseSnapshot(scope, 900023, 5, evidence.slice(1)),
    ).toBeNull();
    expect(
      projectDemoEpisodeReleaseSnapshot(
        scope,
        900023,
        5,
        evidence.map((row) =>
          row.id === "candidate-1" ? { ...row, id: "candidate-5" } : row,
        ),
      ),
    ).toBeNull();
    expect(
      demoEpisodeReleaseRequest.safeParse({
        ...target,
        downloadUrl: "https://example.invalid/",
      }).success,
    ).toBe(false);
  });
});
