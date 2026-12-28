import { expect, test } from "vitest";
import {
  evaluateMonitoringRule,
  monitoringRuleDraft,
  monitoringRuleOperationId,
  nextMonitoringRulePhase,
  parseReviewedMonitoringRule,
  prepareMonitoringRule,
  projectMovieRuleObservation,
  projectSeriesRuleObservation,
  type ReviewedMonitoringRule,
} from "./monitoring-rule-contract.js";
import { projectEpisodeMonitoringEvidence } from "./sonarr-episode-monitoring-contract.js";
const source = "arr-11111111-2222-4333-8444-555555555555";
const binding = {
  source,
  activationId: "11111111-2222-4333-8444-555555555555",
  writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision: "a".repeat(64),
};
const now = Date.parse("2026-12-24T00:00:00Z"),
  fence = "b".repeat(64),
  minute = 60000;
const movieTarget = { kind: "radarr-movie", nativeMovieId: 81, tmdbId: 420 };
const base = {
  ...binding,
  ruleId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
  creatorId: "owner",
  channel: "web",
  target: movieTarget,
  reviewedAtMs: now,
  startAtMs: now + minute,
  desiredMonitored: false,
  finalPolicy: { kind: "duration", durationMs: 2 * minute },
};
const movieEvidence = {
  source,
  nativeMovieId: 81,
  tmdbId: 420,
  title: "Fixture only",
  year: 2026,
  monitored: true,
  profileId: 1,
  minimumAvailability: "released",
  tagIds: [2],
  configurationDigest: "c".repeat(64),
  hasFile: false,
};
const obs = (
  draft: unknown = base,
  changes: Record<string, unknown> = {},
  d = fence,
  quality?: unknown,
) =>
  projectMovieRuleObservation(
    draft,
    binding,
    { ...movieEvidence, ...changes },
    d,
    quality,
  );
function reviewed(d: unknown, o: unknown): ReviewedMonitoringRule {
  const r = prepareMonitoringRule(d, o);
  if (r.state !== "review-required") throw Error("review");
  return r.rule;
}
test("a duration begins at durable observed start, not initial due; exact restore is separately identified", () => {
  const r = reviewed(base, obs()),
    start = { phase: "start", nextCheckMs: base.startAtMs };
  expect(parseReviewedMonitoringRule(r)).toEqual(r);
  expect(evaluateMonitoringRule(r, start, obs(), now, "authorized")).toEqual({
    state: "defer",
    reason: "not-due",
    nextCheckMs: base.startAtMs,
  });
  expect(
    evaluateMonitoringRule(r, start, obs(), base.startAtMs, "authorized"),
  ).toMatchObject({
    state: "ready",
    phase: "start",
    before: true,
    after: false,
    searchRequested: false,
    operationId: monitoringRuleOperationId(r, "start"),
  });
  const actual = base.startAtMs + minute;
  const after = nextMonitoringRulePhase(
    r,
    actual,
    monitoringRuleOperationId(r, "start"),
  );
  expect(after).toEqual({
    state: "waiting-restore",
    phase: "restore",
    nextCheckMs: actual + 2 * minute,
    startObservedAtMs: actual,
    priorOperationId: monitoringRuleOperationId(r, "start"),
  });
  if (after?.state !== "waiting-restore") throw Error("phase");
  const { state: _, ...phase } = after;
  void _;
  expect(
    evaluateMonitoringRule(
      r,
      phase,
      obs(base, { monitored: false, hasFile: true }),
      actual + minute,
      "authorized",
    ).state,
  ).toBe("defer");
  expect(
    evaluateMonitoringRule(
      r,
      phase,
      obs(base, { monitored: false, hasFile: true }),
      actual + 2 * minute,
      "authorized",
    ),
  ).toMatchObject({
    state: "ready",
    phase: "restore",
    before: false,
    after: true,
    operationId: monitoringRuleOperationId(r, "restore"),
  });
  expect(monitoringRuleOperationId(r, "start")).not.toBe(
    monitoringRuleOperationId(r, "restore"),
  );
  expect(
    nextMonitoringRulePhase(r, actual, monitoringRuleOperationId(r, "restore")),
  ).toBeNull();
});
test("no rule from equal flags, stale binding, changed review, expired window, revoked authority or newer decision", () => {
  const r = reviewed(base, obs()),
    start = { phase: "start", nextCheckMs: base.startAtMs };
  expect(prepareMonitoringRule(base, obs(base, { monitored: false }))).toEqual({
    state: "already-configured",
  });
  expect(
    projectMovieRuleObservation(
      base,
      { ...binding, writeEpoch: base.ruleId },
      movieEvidence,
      fence,
    ),
  ).toBeNull();
  expect(
    parseReviewedMonitoringRule({ ...r, desiredMonitored: true }),
  ).toBeNull();
  expect(
    evaluateMonitoringRule(
      r,
      start,
      obs(base, {}, "f".repeat(64)),
      base.startAtMs,
      "authorized",
    ),
  ).toEqual({ state: "suspend", reason: "conflicting-context" });
  expect(
    evaluateMonitoringRule(
      r,
      start,
      obs(base, { configurationDigest: "f".repeat(64) }),
      base.startAtMs,
      "authorized",
    ),
  ).toEqual({ state: "suspend", reason: "conflicting-context" });
  expect(
    evaluateMonitoringRule(
      r,
      start,
      obs(base, { monitored: false }),
      base.startAtMs,
      "authorized",
    ),
  ).toEqual({ state: "suspend", reason: "conflicting-flag" });
  expect(
    evaluateMonitoringRule(r, start, obs(), base.startAtMs, "revoked"),
  ).toEqual({ state: "suspend", reason: "revoked" });
  expect(
    evaluateMonitoringRule(r, start, obs(), base.startAtMs, "maintenance"),
  ).toMatchObject({ state: "defer", reason: "maintenance" });
  expect(
    evaluateMonitoringRule(r, start, null, base.startAtMs, "authorized"),
  ).toMatchObject({ state: "defer", reason: "observation-unavailable" });
  const date = {
    ...base,
    finalPolicy: { kind: "at", atMs: base.startAtMs + minute },
  };
  const dated = reviewed(
    date,
    projectMovieRuleObservation(date, binding, movieEvidence, fence),
  );
  expect(
    evaluateMonitoringRule(
      dated,
      start,
      projectMovieRuleObservation(date, binding, movieEvidence, fence),
      base.startAtMs + minute,
      "authorized",
    ),
  ).toEqual({ state: "suspend", reason: "window-elapsed" });
});
test("file condition and profile cutoff are distinct; quality proof must be current and tied to same profile", () => {
  const d = {
    ...base,
    finalPolicy: {
      kind: "condition",
      condition: { kind: "movie-file-present" },
      pollMs: 15 * minute,
    },
  };
  const observation = projectMovieRuleObservation(
    d,
    binding,
    movieEvidence,
    fence,
  );
  const r = reviewed(d, observation),
    next = nextMonitoringRulePhase(
      r,
      base.startAtMs,
      monitoringRuleOperationId(r, "start"),
    );
  if (next?.state !== "waiting-restore") throw Error("next");
  const { state: _, ...phase } = next;
  void _;
  const p = (hasFile: boolean | null) =>
    projectMovieRuleObservation(
      d,
      binding,
      { ...movieEvidence, monitored: false, hasFile },
      fence,
    );
  expect(
    evaluateMonitoringRule(r, phase, p(false), phase.nextCheckMs, "authorized"),
  ).toMatchObject({ state: "defer", reason: "condition-pending" });
  expect(
    evaluateMonitoringRule(r, phase, p(null), phase.nextCheckMs, "authorized"),
  ).toMatchObject({ state: "defer", reason: "condition-unverified" });
  expect(
    evaluateMonitoringRule(r, phase, p(true), phase.nextCheckMs, "authorized"),
  ).toMatchObject({ state: "ready", phase: "restore" });
  const c = {
    ...d,
    finalPolicy: {
      kind: "condition",
      condition: { kind: "movie-profile-cutoff" },
      pollMs: 15 * minute,
    },
  };
  const quality = {
    source,
    nativeMovieId: 81,
    tmdbId: 420,
    profileId: 1,
    configurationDigest: movieEvidence.configurationDigest,
    profileRevision: "d".repeat(64),
    hasFile: false,
    cutoff: "not-met",
  };
  expect(
    projectMovieRuleObservation(c, binding, movieEvidence, fence, true),
  ).toBeNull();
  const before = projectMovieRuleObservation(
      c,
      binding,
      movieEvidence,
      fence,
      quality,
    ),
    cr = reviewed(c, before);
  const phaseC = nextMonitoringRulePhase(
    cr,
    base.startAtMs,
    monitoringRuleOperationId(cr, "start"),
  );
  if (phaseC?.state !== "waiting-restore") throw Error("next");
  const { state: _s, ...pc } = phaseC;
  void _s;
  const file = { ...movieEvidence, monitored: false, hasFile: true };
  expect(
    evaluateMonitoringRule(
      cr,
      pc,
      projectMovieRuleObservation(c, binding, file, fence, {
        ...quality,
        hasFile: true,
      }),
      pc.nextCheckMs,
      "authorized",
    ),
  ).toMatchObject({ state: "defer", reason: "condition-pending" });
  expect(
    evaluateMonitoringRule(
      cr,
      pc,
      projectMovieRuleObservation(c, binding, file, fence, {
        ...quality,
        hasFile: true,
        cutoff: "met",
        profileRevision: "f".repeat(64),
      }),
      pc.nextCheckMs,
      "authorized",
    ),
  ).toEqual({ state: "suspend", reason: "conflicting-context" });
  expect(
    evaluateMonitoringRule(
      cr,
      pc,
      projectMovieRuleObservation(c, binding, file, fence, {
        ...quality,
        hasFile: true,
        cutoff: "met",
      }),
      pc.nextCheckMs,
      "authorized",
    ),
  ).toMatchObject({ state: "ready", phase: "restore" });
});
const series = {
  id: 81,
  tvdbId: 420,
  monitored: true,
  monitorNewItems: "none",
  qualityProfileId: 2,
  seriesType: "standard",
  seasonFolder: true,
  path: "/fixture/private",
  seasons: [
    { seasonNumber: 0, monitored: false },
    { seasonNumber: 1, monitored: true },
  ],
  tags: [7],
};
const episodes = [
  {
    id: 12,
    tvdbId: 501,
    seriesId: 81,
    seasonNumber: 0,
    episodeNumber: 1,
    monitored: false,
    hasFile: false,
    episodeFileId: 0,
  },
  {
    id: 13,
    tvdbId: 502,
    seriesId: 81,
    seasonNumber: 1,
    episodeNumber: 1,
    monitored: true,
    hasFile: false,
    episodeFileId: 0,
  },
];
test("Sonarr file completion permits file appearance only, never new identities or changed episode/season flags", () => {
  const draft = {
    ...base,
    target: { kind: "sonarr-series", seriesId: 81, tvdbId: 420 },
    finalPolicy: {
      kind: "condition",
      condition: {
        kind: "episode-files-present",
        positions: [{ seasonNumber: 1, episodeNumber: 1 }],
        includeSpecials: false,
      },
      pollMs: 15 * minute,
    },
  };
  const before = projectSeriesRuleObservation(
    draft,
    projectEpisodeMonitoringEvidence(binding, series, episodes),
    fence,
  );
  const r = reviewed(draft, before),
    next = nextMonitoringRulePhase(
      r,
      base.startAtMs,
      monitoringRuleOperationId(r, "start"),
    );
  if (next?.state !== "waiting-restore") throw Error("phase");
  const { state: _, ...phase } = next;
  void _;
  const e = episodes.map((x) =>
    x.id === 13 ? { ...x, hasFile: true, episodeFileId: 9 } : x,
  );
  const read = (rows = e, global = { ...series, monitored: false }) =>
    projectSeriesRuleObservation(
      draft,
      projectEpisodeMonitoringEvidence(binding, global, rows),
      fence,
    );
  expect(
    evaluateMonitoringRule(r, phase, read(), phase.nextCheckMs, "authorized"),
  ).toMatchObject({ state: "ready", phase: "restore" });
  expect(
    evaluateMonitoringRule(
      r,
      phase,
      read(e.map((x) => (x.id === 13 ? { ...x, monitored: false } : x))),
      phase.nextCheckMs,
      "authorized",
    ),
  ).toEqual({ state: "suspend", reason: "conflicting-context" });
  expect(
    evaluateMonitoringRule(
      r,
      phase,
      read(e, { ...series, monitored: false, monitorNewItems: "all" }),
      phase.nextCheckMs,
      "authorized",
    ),
  ).toEqual({ state: "suspend", reason: "conflicting-context" });
  expect(
    monitoringRuleDraft.safeParse({
      ...draft,
      finalPolicy: {
        ...draft.finalPolicy,
        condition: {
          ...draft.finalPolicy.condition,
          positions: [{ seasonNumber: 0, episodeNumber: 1 }],
        },
      },
    }).success,
  ).toBe(false);
});

test("do not change native flags if a condition was already fulfilled before start or is unverified", () => {
  const d = {
    ...base,
    finalPolicy: {
      kind: "condition",
      condition: { kind: "movie-file-present" },
      pollMs: 15 * minute,
    },
  };
  const r = reviewed(d, obs(d));
  const start = { phase: "start", nextCheckMs: d.startAtMs };
  expect(
    evaluateMonitoringRule(
      r,
      start,
      obs(d, { hasFile: true }),
      d.startAtMs,
      "authorized",
    ),
  ).toEqual({ state: "suspend", reason: "condition-satisfied" });
  expect(
    evaluateMonitoringRule(
      r,
      start,
      obs(d, { hasFile: null }),
      d.startAtMs,
      "authorized",
    ),
  ).toMatchObject({ state: "defer", reason: "condition-unverified" });
});
