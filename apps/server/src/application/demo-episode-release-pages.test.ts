import {
  demoCandidateTtlMs,
  type DemoEpisodeCandidateScopes,
  type DemoWorkCopy,
} from "@arrpilot/core";
import { describe, expect, it } from "vitest";
import {
  classifyDemoEpisodeReviewQueue,
  createDemoEpisodeReleasePages,
  demoEpisodeReleaseRequest,
  demoEpisodeReleaseReviewRequest,
  demoEpisodeReleaseSimulationRequest,
  demoEpisodeReleaseReceiptResult,
  demoEpisodeReleaseReviewResult,
  demoEpisodeReleaseResult,
  projectDemoEpisodeReleaseSnapshot,
  observeDemoEpisodeReleaseFile,
} from "./demo-episode-release-pages.js";

import { unknownDemoEpisodeFollowup } from "./demo-episode-followup.js";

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
  type Reader = ReturnType<typeof createDemoEpisodeReleasePages>;
  const verify = (
    read: Reader,
    owner: string,
    request: Parameters<Reader["review"]>[1],
    observed: Parameters<Reader["review"]>[2],
  ) => read.review(owner, request, observed, async () => "no-match");

  const request = demoEpisodeReleaseRequest.parse({
    ...target,
    filter: "all",
    pageSize: 1,
  });

  it("rechecks the exact displayed reference without another read or confirmation", () => {
    let now = 0;
    const read = createDemoEpisodeReleasePages(() => now);
    const input = snapshot();
    const page = read("owner", request, input);
    if (page.status !== "available" || !page.candidates[0])
      throw new Error("Missing test candidate");
    const { id, reviewRef } = page.candidates[0];
    const choice = {
      ...target,
      sessionId: page.sessionId,
      candidateId: id,
      reviewRef,
    };
    expect(read.referenceState("owner", choice, input)).toBe("current");
    expect(read.referenceState("other", choice, input)).toBe("unavailable");
    expect(read.referenceState("owner", choice, null)).toBe("unavailable");
    expect(read.referenceState("owner", { ...choice, episode: 3 }, input)).toBe(
      "unavailable",
    );
    expect(
      read.referenceState("owner", { ...choice, seriesId: 99 }, input),
    ).toBe("unavailable");
    expect(read.referenceState("owner", { ...choice, season: 2 }, input)).toBe(
      "unavailable",
    );
    expect(
      read.referenceState("owner", { ...choice, source: "sonarr-east" }, input),
    ).toBe("unavailable");
    expect(
      read.referenceState(
        "owner",
        { ...choice, reviewRef: "x".repeat(32) },
        input,
      ),
    ).toBe("unavailable");
    expect(
      read.referenceState(
        "owner",
        { ...choice, sessionId: "x".repeat(32) },
        input,
      ),
    ).toBe("unavailable");
    expect(
      read.referenceState("owner", choice, { ...input, nativeEpisodeId: 999 }),
    ).toBe("unavailable");
    now = demoCandidateTtlMs;
    expect(read.referenceState("owner", choice, input)).toBe("expired");
    now = Number.NaN;
    expect(read.referenceState("owner", choice, input)).toBe("unavailable");
  });

  it("only reviews an explicitly shown row with its own opaque reference", async () => {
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
    const good = await verify(read, "owner", review, input);
    expect(demoEpisodeReleaseReviewResult.safeParse(good).success).toBe(true);
    expect(good).toMatchObject({
      status: "review",
      scope: "exact-episode",
      effect: "none",
      nativeQueue: "not-checked",
      fixtureQueue: "observed-clear",
      candidateId: id,
      potentialReplacement: false,
    });
    expect(await verify(read, "owner", review, input)).toEqual(good);
    expect(
      read("owner", { ...request, sessionId: first.sessionId }, input),
    ).toEqual(first);
    expect(await verify(read, "observer", review, input)).toEqual(unavail);
    expect(
      await verify(read, "owner", { ...review, source: "sonarr-east" }, input),
    ).toEqual(unavail);
    expect(
      await verify(read, "owner", { ...review, episode: 3 }, input),
    ).toEqual(unavail);
    expect(
      await verify(read, "owner", { ...review, season: 2 }, input),
    ).toEqual(unavail);
    expect(
      await verify(read, "owner", { ...review, seriesId: 99 }, input),
    ).toEqual(unavail);
    expect(
      await verify(
        read,
        "owner",
        { ...review, reviewRef: "x".repeat(32) },
        input,
      ),
    ).toEqual(unavail);
    expect(
      await verify(
        read,
        "owner",
        { ...review, candidateId: "candidate-2" },
        input,
      ),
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
        await verify(
          read,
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
      await verify(
        read,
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

  it("rechecks the episode, file and permission without treating unknown decisions as approved", async () => {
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
    expect(await verify(read, "owner", payload, obs)).toMatchObject({
      status: "review",
      potentialReplacement: true,
      existingFile: file.view,
    });
    expect(
      await verify(read, "owner", payload, {
        ...obs,
        existingFile: { ...file, nativeId: 56 },
      }),
    ).toEqual(unavail);
    expect(await verify(read, "owner", payload, obs)).toEqual(unavail);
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
    expect(await verify(read, "owner", linked, changed)).toEqual({
      status: "blocked",
      reason: "decision-unverified",
    });
    expect(await verify(read, "owner", linked, null)).toEqual(unavail);
    expect(await verify(read, "owner", linked, changed)).toEqual(unavail);
    expect(await verify(read, "", linked, changed)).toEqual(unavail);
  });

  it("expires without revealing the result to another account", async () => {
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
    expect(await verify(read, "observer", payload, input)).toEqual(unavail);
    expect(await verify(read, "owner", payload, input)).toEqual({
      status: "expired",
    });
    now += 5 * 60_000;
    expect(await verify(read, "owner", payload, input)).toEqual(unavail);
  });
});

describe("exact episode queue preflight", () => {
  it("treats absence in a complete fixture page differently from unknown or active", () => {
    expect(classifyDemoEpisodeReviewQueue(undefined, 23, 2300102)).toBe(
      "unavailable",
    );
    expect(classifyDemoEpisodeReviewQueue(null, 23, 2300102)).toBe(
      "unavailable",
    );
    expect(classifyDemoEpisodeReviewQueue(new Set(), 23, 2300102)).toBe(
      "observed-clear",
    );
    expect(
      classifyDemoEpisodeReviewQueue(
        new Set(["23:2300103", "24:2300102"]),
        23,
        2300102,
      ),
    ).toBe("observed-clear");
    expect(
      classifyDemoEpisodeReviewQueue(new Set(["23:2300102"]), 23, 2300102),
    ).toBe("active");
    expect(
      classifyDemoEpisodeReviewQueue(new Set(["23:2300102"]), 0, 2300102),
    ).toBe("unavailable");
  });

  it("checks only an authenticated visible selection and never promotes an uncertain queue", async () => {
    let now = 0;
    const read = createDemoEpisodeReleasePages(() => now);
    const input = snapshot();
    const first = read("owner", request, input);
    if (
      first.status !== "available" ||
      !first.candidates[0] ||
      !first.candidates[1]
    )
      throw new Error("Missing first page");
    const cmd = {
      ...target,
      sessionId: first.sessionId,
      candidateId: first.candidates[0].id,
      reviewRef: first.candidates[0].reviewRef,
    };
    let reads = 0;
    const active = async () => {
      reads++;
      return "active" as const;
    };
    expect(await read.review("other", cmd, input, active)).toEqual(unavail);
    expect(
      await read.review(
        "owner",
        {
          ...cmd,
          candidateId: first.candidates[1].id,
          reviewRef: first.candidates[1].reviewRef,
        },
        input,
        active,
      ),
    ).toEqual({ status: "blocked", reason: "rejected" });
    expect(reads).toBe(0);
    expect(await read.review("owner", cmd, input, active)).toEqual({
      status: "blocked",
      reason: "fixture-transfer-active",
    });
    expect(reads).toBe(1);
    expect(await read.review("owner", cmd, input)).toEqual({
      status: "blocked",
      reason: "fixture-queue-unavailable",
    });
    expect(
      await read.review("owner", cmd, input, async () => {
        throw new Error("fixture timeout");
      }),
    ).toEqual({ status: "blocked", reason: "fixture-queue-unavailable" });
    expect(await read.review("owner", cmd, input, async () => null)).toEqual(
      unavail,
    );
    expect(
      await read.review("owner", cmd, input, async (exact) => {
        expect(exact).toEqual({
          ...target,
          nativeEpisodeId: 5,
          tvdbId: 900023,
          candidateId: cmd.candidateId,
        });
        return "no-match";
      }),
    ).toMatchObject({
      status: "review",
      fixtureQueue: "observed-clear",
      nativeQueue: "not-checked",
    });
    expect(
      await read.review("owner", cmd, input, async () => {
        now = demoCandidateTtlMs;
        return "no-match";
      }),
    ).toEqual({ status: "expired" });
  });

  it("does not publish an in-flight queue result after the reference was invalidated", async () => {
    const read = createDemoEpisodeReleasePages(() => 0);
    const input = snapshot();
    const first = read("owner", request, input);
    if (first.status !== "available" || !first.candidates[0])
      throw new Error("Missing first page");
    const cmd = {
      ...target,
      sessionId: first.sessionId,
      candidateId: first.candidates[0].id,
      reviewRef: first.candidates[0].reviewRef,
    };
    expect(
      await read.review("owner", cmd, input, async () => {
        expect(
          await read.review("owner", cmd, { ...input, nativeEpisodeId: 6 }),
        ).toEqual(unavail);
        return "no-match";
      }),
    ).toEqual(unavail);
  });
});

describe("bounded receipt of one fictional confirmation", () => {
  const requestId = "10203040-5060-4080-90a0-010203040506";
  const alternateId = "20304050-6070-4080-90a0-010203040506";
  const clear = async () => "no-match" as const;

  async function reviewed(
    read: ReturnType<typeof createDemoEpisodeReleasePages>,
    input = snapshot(),
  ) {
    const page = read("owner", request, input);
    if (page.status !== "available" || !page.candidates[0])
      throw new Error("Missing first page");
    const chosen = page.candidates[0];
    const choice = {
      ...target,
      sessionId: page.sessionId,
      candidateId: chosen.id,
      reviewRef: chosen.reviewRef,
    };
    const recap = await read.review("owner", choice, input, clear);
    if (recap.status !== "review") throw new Error("Missing preview");
    return {
      input,
      command: {
        ...choice,
        confirmed: true as const,
        requestId,
        simulationRef: recap.simulationRef,
      },
    };
  }

  it("only observes the exact authorized receipt and discards results after revocation or expiry", async () => {
    let now = 0;
    const read = createDemoEpisodeReleasePages(() => now);
    const { input, command } = await reviewed(read);
    const lookup = { ...target, requestId };
    let calls = 0;
    const fixture = async () => {
      calls++;
      return unknownDemoEpisodeFollowup;
    };
    expect(await read.readFollowup("owner", lookup, input, fixture)).toEqual(
      unavail,
    );
    const receipt = await read.simulate("owner", command, input, clear);
    if (receipt.status !== "simulated") throw new Error("Missing test receipt");
    expect(await read.readFollowup("other", lookup, input, fixture)).toEqual(
      unavail,
    );
    expect(
      await read.readFollowup(
        "owner",
        { ...lookup, episode: 3 },
        input,
        fixture,
      ),
    ).toEqual(unavail);
    expect(await read.readFollowup("owner", lookup, null, fixture)).toEqual(
      unavail,
    );
    expect(calls).toBe(0);
    const view = await read.readFollowup(
      "owner",
      lookup,
      input,
      async (binding) => {
        expect(binding).toEqual({
          source: target.source,
          seriesId: target.seriesId,
          tvdbId: input.tvdbId,
          nativeEpisodeId: input.nativeEpisodeId,
          candidateId: receipt.candidateId,
          receiptId: receipt.receiptId,
        });
        return fixture();
      },
    );
    expect(view).toEqual({
      ...receipt,
      status: "followup",
      observation: unknownDemoEpisodeFollowup,
    });
    expect(calls).toBe(1);
    expect(
      await read.readFollowup("owner", lookup, input, async () => {
        throw new Error("The observation or authorization could not be read");
      }),
    ).toEqual(unavail);
    expect(
      await read.readFollowup("owner", lookup, input, async () => null),
    ).toEqual(unavail);
    expect(
      await read.readFollowup("owner", lookup, input, async () => {
        now = -1;
        return fixture();
      }),
    ).toEqual(unavail);
    now = 0;
    expect(
      await read.readFollowup("owner", lookup, input, async () => {
        now = 600_000;
        return fixture();
      }),
    ).toEqual(unavail);
    expect(read.readReceipt("owner", lookup, input)).toEqual(unavail);
  });

  it("uses one receipt across concurrent retries and can find it without another confirmation", async () => {
    const read = createDemoEpisodeReleasePages(() => 0);
    const { input, command } = await reviewed(read);
    expect(read.readReceipt("owner", { ...target, requestId }, input)).toEqual(
      unavail,
    );
    const [first, repeated] = await Promise.all([
      read.simulate("owner", command, input, clear),
      read.simulate("owner", command, input, clear),
    ]);
    expect(first).toMatchObject({
      status: "simulated",
      effect: "none",
      mode: "fixture-only",
      requestId,
    });
    expect(repeated).toEqual(first);
    expect(demoEpisodeReleaseReceiptResult.safeParse(first).success).toBe(true);
    expect(
      await read.simulate("owner", command, input, async () => "active"),
    ).toEqual(first);
    expect(read.readReceipt("owner", { ...target, requestId }, input)).toEqual(
      first,
    );
    expect(
      read.readReceipt("observer", { ...target, requestId }, input),
    ).toEqual(unavail);
    expect(
      read.readReceipt("owner", { ...target, episode: 3, requestId }, input),
    ).toEqual(unavail);
    expect(read.readReceipt("owner", { ...target, requestId }, null)).toEqual(
      unavail,
    );
    expect(
      read.readReceipt(
        "owner",
        { ...target, requestId },
        { ...input, tvdbId: 900024 },
      ),
    ).toEqual(unavail);
    expect(
      read.readReceipt(
        "owner",
        { ...target, requestId },
        { ...input, nativeEpisodeId: 123 },
      ),
    ).toEqual(unavail);
    expect(
      await read.simulate(
        "owner",
        { ...command, requestId: alternateId },
        input,
        clear,
      ),
    ).toEqual({ status: "confirmation-used" });
    expect(
      await read.simulate(
        "owner",
        { ...command, candidateId: "candidate-2" },
        input,
        clear,
      ),
    ).toEqual({ status: "request-conflict" });
  });

  it("requires a real successful recap and rechecks the fixture before creating a new receipt", async () => {
    const read = createDemoEpisodeReleasePages(() => 0);
    const { input, command } = await reviewed(read);
    expect(
      demoEpisodeReleaseSimulationRequest.safeParse({
        ...command,
        confirmed: false,
      }).success,
    ).toBe(false);
    expect(
      demoEpisodeReleaseSimulationRequest.safeParse({
        ...command,
        url: "https://example.invalid",
      }).success,
    ).toBe(false);
    expect(await read.simulate("observer", command, input, clear)).toEqual(
      unavail,
    );
    expect(
      await read.simulate(
        "owner",
        { ...command, simulationRef: "x".repeat(32) },
        input,
        clear,
      ),
    ).toEqual(unavail);
    expect(
      await read.simulate(
        "owner",
        { ...command, candidateId: "candidate-2" },
        input,
        clear,
      ),
    ).toEqual(unavail);
    expect(
      await read.simulate("owner", command, input, async () => "active"),
    ).toEqual({ status: "blocked", reason: "fixture-transfer-active" });
    expect(
      await read.simulate("owner", command, input, async () => "unavailable"),
    ).toEqual({ status: "blocked", reason: "fixture-queue-unavailable" });
    expect(
      await read.simulate("owner", command, input, async () => null),
    ).toEqual(unavail);
    expect(read.readReceipt("owner", { ...target, requestId }, input)).toEqual(
      unavail,
    );
    expect(await read.simulate("owner", command, input, clear)).toMatchObject({
      status: "simulated",
    });
  });

  it("keeps a historical receipt briefly without making an expired selection usable", async () => {
    let now = 0;
    const read = createDemoEpisodeReleasePages(() => now);
    const { input, command } = await reviewed(read);
    now = demoCandidateTtlMs - 1;
    const outcome = await read.simulate("owner", command, input, clear);
    expect(outcome).toMatchObject({ status: "simulated" });
    now++;
    expect(read.readReceipt("owner", { ...target, requestId }, input)).toEqual(
      outcome,
    );
    expect(
      await read.simulate(
        "owner",
        { ...command, requestId: alternateId },
        input,
        clear,
      ),
    ).toEqual({ status: "expired" });
    now += 10 * 60_000;
    expect(read.readReceipt("owner", { ...target, requestId }, input)).toEqual(
      unavail,
    );
  });
});

it("bounds receipts per owner and consumes each confirmation only once", async () => {
  const read = createDemoEpisodeReleasePages(() => 0);
  const input = snapshot();
  const second = input.candidates[1];
  if (!second) throw new Error("Missing test candidate");
  input.candidates[1] = {
    ...second,
    kind: "single",
    match: "exact",
    fullSeason: false,
    episodeNumbers: [2],
    decision: "approved",
    reasons: [],
  };
  let counted = 1;
  async function requestConfirmation(pageSize: number, index = 0) {
    const page = read("owner", { ...request, pageSize }, input);
    if (page.status !== "available" || !page.candidates[index])
      throw new Error("Missing test candidate");
    const candidate = page.candidates[index];
    const choice = {
      ...target,
      sessionId: page.sessionId,
      candidateId: candidate.id,
      reviewRef: candidate.reviewRef,
    };
    const checked = await read.review(
      "owner",
      choice,
      input,
      async () => "no-match",
    );
    if (checked.status !== "review") throw new Error("Missing test recap");
    const requestId =
      "10203040-5060-4080-90a0-" + (counted++).toString().padStart(12, "0");
    return {
      ...choice,
      requestId,
      simulationRef: checked.simulationRef,
      confirmed: true as const,
    };
  }
  const first = await requestConfirmation(2);
  const same = { ...first, requestId: "10203040-5060-4080-90a0-999999999999" };
  const racing = await Promise.all([
    read.simulate("owner", first, input, async () => "no-match"),
    read.simulate("owner", same, input, async () => "no-match"),
  ]);
  expect(racing.map(({ status }) => status).sort()).toEqual([
    "confirmation-used",
    "simulated",
  ]);
  expect(
    (
      await read.simulate(
        "owner",
        await requestConfirmation(2, 1),
        input,
        async () => "no-match",
      )
    ).status,
  ).toBe("simulated");
  for (let size = 3; size <= 8; size++)
    expect(
      (
        await read.simulate(
          "owner",
          await requestConfirmation(size),
          input,
          async () => "no-match",
        )
      ).status,
    ).toBe("simulated");
  expect(
    await read.simulate(
      "owner",
      await requestConfirmation(9),
      input,
      async () => "no-match",
    ),
  ).toEqual({ status: "capacity" });
});
