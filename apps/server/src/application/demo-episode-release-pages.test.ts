import {
  demoCandidateTtlMs,
  type DemoEpisodeCandidateScopes,
  type DemoWorkCopy,
} from "@arrpilot/core";
import { describe, expect, it } from "vitest";
import {
  createDemoEpisodeReleasePages,
  demoEpisodeReleaseRequest,
  demoEpisodeReleaseReviewRequest,
  demoEpisodeReleaseReviewResult,
  demoEpisodeReleaseResult,
  projectDemoEpisodeReleaseSnapshot,
  observeDemoEpisodeReleaseFile,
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

describe("existing episode files", () => {
  const episode = {
    season: 1,
    episode: 2,
    nativeId: 5,
    hasFile: true,
    monitored: true,
  };
  const declared = {
    episodeId: 5,
    fileId: 52,
    resolution: 1080,
    sizeBytes: 3 * 1024 ** 3,
    customFormatScore: 25,
  };
  const profile = {
    id: 17,
    cutoff: 3,
    ranks: [8, 3, 5],
    files: [{ episodeId: 5, profileId: 17, qualityId: 8 }],
  };
  const copy: Extract<DemoWorkCopy, { kind: "sonarr" }> = {
    kind: "sonarr",
    source: target.source,
    media: { id: 23, title: "L’Épreuve", year: 2026, monitored: true },
    episodeEvidence: [episode],
    episodeReleaseFiles: [declared],
    episodeQualityProfile: profile,
  };
  it("uses the declared profile order rather than numerical quality IDs", () => {
    expect(observeDemoEpisodeReleaseFile(copy, episode)).toMatchObject({
      nativeId: 52,
      view: { cutoff: "below", qualityId: 8, sizeBytes: 3 * 1024 ** 3 },
    });
    expect(
      observeDemoEpisodeReleaseFile(
        {
          ...copy,
          episodeQualityProfile: {
            ...profile,
            files: [{ ...profile.files[0]!, qualityId: 3 }],
          },
        },
        episode,
      ),
    ).toMatchObject({ view: { cutoff: "at-or-above" } });
    expect(
      observeDemoEpisodeReleaseFile(
        { ...copy, episodeQualityProfile: { ...profile, ranks: [8, 3, 3, 5] } },
        episode,
      ),
    ).toMatchObject({ view: { cutoff: "unknown" } });
    expect(
      observeDemoEpisodeReleaseFile(
        {
          ...copy,
          episodeQualityProfile: {
            ...profile,
            files: [{ ...profile.files[0]!, profileId: 99 }],
          },
        },
        episode,
      ),
    ).toMatchObject({ view: { cutoff: "unknown", qualityId: null } });
    expect(
      observeDemoEpisodeReleaseFile(
        { ...copy, episodeReleaseFiles: [declared, declared] },
        episode,
      ),
    ).toBeNull();
    expect(
      observeDemoEpisodeReleaseFile(
        { ...copy, episodeReleaseFiles: [{ ...declared, sizeBytes: 0 }] },
        episode,
      ),
    ).toBeNull();
    expect(
      observeDemoEpisodeReleaseFile(copy, { ...episode, hasFile: false }),
    ).toBeNull();
  });

  it("compares only exact candidates, leaves missing fields unknown and invalidates on replaced files", () => {
    const file = observeDemoEpisodeReleaseFile(copy, episode);
    if (!file) throw new Error("Missing file");
    const qualities = evidence.map((item) =>
      item.id === "candidate-1"
        ? {
            ...item,
            resolution: 2160,
            advertisedSizeBytes: 4 * 1024 ** 3,
            decision: "rejected",
            reasons: ["minimum-score"],
          }
        : item,
    );
    const getSnapshot = (asset = file) =>
      projectDemoEpisodeReleaseSnapshot(
        scope,
        900023,
        episode.nativeId,
        qualities,
        "stable",
        asset,
      );
    const read = createDemoEpisodeReleasePages(() => 0);
    const first = read("owner", request, getSnapshot());
    if (first.status !== "available") throw new Error("Missing page");
    expect(first.existingFile).toEqual(file.view);
    expect(first.candidates[0]).toMatchObject({
      id: "candidate-1",
      decision: "rejected",
      differences: {
        resolutionDelta: 1080,
        sizeDeltaBytes: 1024 ** 3,
        scoreDelta: -10,
      },
    });
    expect(first.candidates[1]).not.toHaveProperty("differences");
    expect(
      read("owner", { ...request, filter: "compatible" }, getSnapshot()),
    ).toMatchObject({
      total: 0,
      candidates: [],
    });
    const detailsUnavailable = observeDemoEpisodeReleaseFile(
      {
        ...copy,
        episodeReleaseFiles: [
          {
            ...declared,
            resolution: null,
            sizeBytes: null,
            customFormatScore: null,
          },
        ],
      },
      episode,
    );
    if (!detailsUnavailable) throw new Error("Missing presence");
    expect(
      read("owner", request, getSnapshot(detailsUnavailable)),
    ).toMatchObject({
      candidates: [
        {
          differences: {
            resolutionDelta: null,
            sizeDeltaBytes: null,
            scoreDelta: null,
          },
        },
        {},
      ],
    });
    expect(
      read(
        "owner",
        { ...request, page: 2, sessionId: first.sessionId },
        getSnapshot({ ...file, nativeId: 99 }),
      ),
    ).toEqual(unavail);
  });
});

describe("read-only selection of one displayed episode result", () => {
  const request = demoEpisodeReleaseRequest.parse({
    ...target,
    filter: "all",
    pageSize: 1,
  });

  it("only reviews an explicitly shown row with its own opaque reference", () => {
    const read = createDemoEpisodeReleasePages(() => 0);
    const input = snapshot();
    const first = read("owner", request, input);
    if (first.status !== "available" || !first.candidates[0])
      throw new Error("Missing first page");
    const { id, reviewRef } = first.candidates[0];
    const review = demoEpisodeReleaseReviewRequest.parse({
      ...target,
      sessionId: first.sessionId,
      candidateId: id,
      reviewRef,
    });
    const good = read.review("owner", review, input);
    expect(demoEpisodeReleaseReviewResult.safeParse(good).success).toBe(true);
    expect(good).toMatchObject({
      status: "review",
      scope: "exact-episode",
      effect: "none",
      nativeQueue: "not-checked",
      candidateId: id,
      potentialReplacement: false,
    });
    expect(read.review("owner", review, input)).toEqual(good);
    expect(
      read("owner", { ...request, sessionId: first.sessionId }, input),
    ).toEqual(first);
    expect(read.review("observer", review, input)).toEqual(unavail);
    expect(
      read.review("owner", { ...review, source: "sonarr-east" }, input),
    ).toEqual(unavail);
    expect(read.review("owner", { ...review, episode: 3 }, input)).toEqual(
      unavail,
    );
    expect(read.review("owner", { ...review, season: 2 }, input)).toEqual(
      unavail,
    );
    expect(read.review("owner", { ...review, seriesId: 99 }, input)).toEqual(
      unavail,
    );
    expect(
      read.review("owner", { ...review, reviewRef: "x".repeat(32) }, input),
    ).toEqual(unavail);
    expect(
      read.review("owner", { ...review, candidateId: "candidate-2" }, input),
    ).toEqual(unavail);
    for (const [page, reason] of [
      [2, "rejected"],
      [3, "scope-broader"],
      [4, "scope-unknown"],
    ] as const) {
      const shown = read(
        "owner",
        { ...request, sessionId: first.sessionId, page },
        input,
      );
      if (shown.status !== "available" || !shown.candidates[0])
        throw new Error("Missing page");
      expect(shown.candidates[0].reviewRef).not.toBe(reviewRef);
      expect(
        read.review(
          "owner",
          {
            ...review,
            candidateId: shown.candidates[0].id,
            reviewRef: shown.candidates[0].reviewRef,
          },
          input,
        ),
      ).toEqual({ status: "blocked", reason });
    }
    const anotherFilter = read(
      "owner",
      { ...request, filter: "compatible" },
      input,
    );
    if (anotherFilter.status !== "available")
      throw new Error("Missing compatible page");
    expect(
      read.review(
        "owner",
        { ...review, sessionId: anotherFilter.sessionId },
        input,
      ),
    ).toEqual(unavail);
    expect(
      demoEpisodeReleaseReviewRequest.safeParse({
        ...review,
        url: "https://example.invalid",
      }).success,
    ).toBe(false);
  });

  it("rechecks the episode, file and permission without treating unknown decisions as approved", () => {
    const read = createDemoEpisodeReleasePages(() => 0);
    const file = {
      nativeId: 55,
      view: {
        resolution: 1080 as const,
        sizeBytes: null,
        customFormatScore: null,
        cutoff: "unknown" as const,
        qualityId: null,
      },
    };
    const obs = projectDemoEpisodeReleaseSnapshot(
      scope,
      900023,
      5,
      evidence,
      "same",
      file,
    );
    if (!obs) throw new Error("Missing observation");
    const first = read("owner", request, obs);
    if (first.status !== "available" || !first.candidates[0])
      throw new Error("Missing first page");
    const payload = {
      ...target,
      sessionId: first.sessionId,
      candidateId: first.candidates[0].id,
      reviewRef: first.candidates[0].reviewRef,
    };
    expect(read.review("owner", payload, obs)).toMatchObject({
      status: "review",
      potentialReplacement: true,
      existingFile: file.view,
    });
    expect(
      read.review("owner", payload, {
        ...obs,
        existingFile: { ...file, nativeId: 56 },
      }),
    ).toEqual(unavail);
    expect(read.review("owner", payload, obs)).toEqual(unavail);
    const changed = projectDemoEpisodeReleaseSnapshot(
      scope,
      900023,
      5,
      evidence.map((row) =>
        row.id === "candidate-1"
          ? { ...row, decision: "unknown", reasons: null }
          : row,
      ),
      "other",
    );
    if (!changed) throw new Error("Missing changed observation");
    const now = read("owner", request, changed);
    if (now.status !== "available" || !now.candidates[0])
      throw new Error("Missing changed page");
    const linked = {
      ...payload,
      sessionId: now.sessionId,
      reviewRef: now.candidates[0].reviewRef,
    };
    expect(read.review("owner", linked, changed)).toEqual({
      status: "blocked",
      reason: "decision-unverified",
    });
    expect(read.review("owner", linked, null)).toEqual(unavail);
    expect(read.review("owner", linked, changed)).toEqual(unavail);
    expect(read.review("", linked, changed)).toEqual(unavail);
  });

  it("expires without revealing the result to another account", () => {
    let now = 0;
    const read = createDemoEpisodeReleasePages(() => now);
    const input = snapshot();
    const first = read("owner", request, input);
    if (first.status !== "available" || !first.candidates[0])
      throw new Error("Missing first page");
    const payload = {
      ...target,
      sessionId: first.sessionId,
      candidateId: first.candidates[0].id,
      reviewRef: first.candidates[0].reviewRef,
    };
    now = demoCandidateTtlMs;
    expect(read.review("observer", payload, input)).toEqual(unavail);
    expect(read.review("owner", payload, input)).toEqual({ status: "expired" });
    now += 5 * 60_000;
    expect(read.review("owner", payload, input)).toEqual(unavail);
  });
});
