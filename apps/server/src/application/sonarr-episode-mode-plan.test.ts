import { expect, test } from "vitest";
import {
  confirmSonarrEpisodeModePlan,
  matchesEpisodeModeStepEvidence,
  parseSonarrEpisodeModeEvidence,
  prepareSonarrEpisodeModePlan,
  projectSonarrEpisodeModeEvidence,
  sonarrEpisodeModeIntent,
} from "./sonarr-episode-mode-plan.js";
const binding = {
  source: "arr-11111111-2222-4333-8444-555555555555",
  activationId: "11111111-2222-4333-8444-555555555555",
  writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision: "a".repeat(64),
};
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
    { seasonNumber: 3, monitored: false },
  ],
  tags: [7],
};
const rows = [
  {
    id: 12,
    tvdbId: 500,
    seriesId: 81,
    seasonNumber: 0,
    episodeNumber: 1,
    monitored: true,
    hasFile: false,
    episodeFileId: 0,
    airDateUtc: null,
  },
  {
    id: 13,
    tvdbId: 501,
    seriesId: 81,
    seasonNumber: 1,
    episodeNumber: 1,
    monitored: false,
    hasFile: true,
    episodeFileId: 21,
    airDateUtc: "2026-01-01T00:00:00Z",
  },
  {
    id: 14,
    tvdbId: 502,
    seriesId: 81,
    seasonNumber: 1,
    episodeNumber: 2,
    monitored: true,
    hasFile: false,
    episodeFileId: 0,
    airDateUtc: "2026-01-02T00:00:00Z",
  },
  {
    id: 15,
    tvdbId: 503,
    seriesId: 81,
    seasonNumber: 3,
    episodeNumber: 1,
    monitored: false,
    hasFile: false,
    episodeFileId: 0,
    airDateUtc: "2027-01-01T00:00:00Z",
  },
  {
    id: 16,
    tvdbId: 504,
    seriesId: 81,
    seasonNumber: 3,
    episodeNumber: 2,
    monitored: false,
    hasFile: false,
    episodeFileId: 0,
    airDateUtc: null,
  },
];
const evidence = projectSonarrEpisodeModeEvidence(binding, series, rows)!;
const intent = {
  ...binding,
  seriesId: 81,
  tvdbId: 420,
  operationId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
  channel: "web",
  strategy: "replacement",
  includeSpecials: false,
  asOfMs: Date.parse("2026-12-24T00:00:00Z"),
  mode: { kind: "existing-file" },
  decisionFence: "e".repeat(64),
  planDigest: "0".repeat(64),
};
const run = (
  mode: unknown,
  overrides: Record<string, unknown> = {},
  obs = evidence,
) => prepareSonarrEpisodeModePlan({ ...intent, mode, ...overrides }, obs);
test("explicit replacement produces ordered exact removal then addition, never implicit special or series activation", () => {
  const r = run({ kind: "existing-file" });
  expect(r).toMatchObject({
    state: "ready",
    summary: {
      selected: 1,
      additions: 1,
      removals: 1,
      untouchedSpecials: 1,
      seriesMonitored: true,
    },
    changes: [
      { seasonNumber: 1, episodeNumber: 2, before: true, after: false },
      { seasonNumber: 1, episodeNumber: 1, before: false, after: true },
    ],
    steps: [
      { operation: "remove-only", targets: [{ id: 14 }] },
      { operation: "add-only", targets: [{ id: 13 }] },
    ],
    atomic: false,
    searchRequested: false,
    seriesActivationRequested: false,
    seasonFlagsChanged: false,
    futurePolicyChanged: false,
  });
  if (r.state !== "ready") throw Error("review");
  expect(r.steps[0]!.afterDigest).toBe(r.steps[1]!.beforeDigest);
  expect(r.steps[0]!.afterModeDigest).toBe(r.steps[1]!.beforeModeDigest);
  expect(
    matchesEpisodeModeStepEvidence(r.steps[0]!.beforeModeDigest, evidence),
  ).toBe(true);
  expect(
    matchesEpisodeModeStepEvidence(r.steps[0]!.beforeModeDigest, {
      ...evidence,
      airDates: evidence.airDates.map((d, i) =>
        i === 1 ? { ...d, airDateMs: d.airDateMs! + 1 } : d,
      ),
    }),
  ).toBe(false);
  expect(r.steps[0]!.beforeDigest).toBe(r.initialObservationDigest);
  expect(r.steps[1]!.afterDigest).toBe(r.expectedFinalDigest);
  expect(JSON.stringify(r)).not.toContain("/fixture/private");
  expect(
    confirmSonarrEpisodeModePlan(
      { ...intent, planDigest: r.planDigest },
      evidence,
    ),
  ).toEqual(r);
  expect(confirmSonarrEpisodeModePlan(intent, evidence)).toBeNull();
  expect(
    confirmSonarrEpisodeModePlan(
      { ...intent, planDigest: r.planDigest, decisionFence: "f".repeat(64) },
      evidence,
    ),
  ).toBeNull();
  const additive = run({ kind: "existing-file" }, { strategy: "additive" });
  expect(additive).toMatchObject({
    state: "ready",
    summary: { selected: 1, additions: 1, removals: 0 },
    steps: [{ operation: "add-only" }],
  });
});
test("future mode uses explicit UTC boundary and undated option, not inferred dates or hidden specials", () => {
  const known = run({ kind: "future", includeUndated: false });
  expect(known).toMatchObject({
    state: "ready",
    selected: [{ seasonNumber: 3, episodeNumber: 1 }],
    summary: { eligibleUndated: 1, untouchedSpecials: 1 },
  });
  const unknown = run(
    { kind: "future", includeUndated: true },
    { includeSpecials: true },
  );
  expect(unknown).toMatchObject({
    state: "ready",
    selected: [
      { seasonNumber: 0, episodeNumber: 1 },
      { seasonNumber: 3, episodeNumber: 1 },
      { seasonNumber: 3, episodeNumber: 2 },
    ],
    summary: { eligibleUndated: 2, untouchedSpecials: 0 },
  });
  const changed = projectSonarrEpisodeModeEvidence(
    binding,
    series,
    rows.map((r) =>
      r.id === 15 ? { ...r, airDateUtc: "2026-01-01T00:00:00Z" } : r,
    ),
  )!;
  if (known.state !== "ready") throw Error("review");
  expect(
    confirmSonarrEpisodeModePlan(
      {
        ...intent,
        mode: { kind: "future", includeUndated: false },
        planDigest: known.planDigest,
      },
      changed,
    ),
  ).toBeNull();
  expect(
    projectSonarrEpisodeModeEvidence(
      binding,
      series,
      rows.map((r) => (r.id === 15 ? { ...r, airDateUtc: "garbage" } : r)),
    ),
  ).toBeNull();
  expect(
    parseSonarrEpisodeModeEvidence({
      ...evidence,
      airDates: evidence.airDates.slice(1),
    }),
  ).toBeNull();
  expect(
    parseSonarrEpisodeModeEvidence({
      ...evidence,
      airDates: evidence.airDates.map((a) =>
        a.id === 15 ? { ...a, episodeNumber: 999 } : a,
      ),
    }),
  ).toBeNull();
});
test("pilot, latest, recent and custom preserve exact identities, sparse season numbering and explicit S00", () => {
  expect(run({ kind: "pilot" })).toMatchObject({
    state: "ready",
    selected: [{ seasonNumber: 1, episodeNumber: 1 }],
  });
  expect(run({ kind: "latest-season" })).toMatchObject({
    state: "ready",
    selected: [
      { seasonNumber: 3, episodeNumber: 1 },
      { seasonNumber: 3, episodeNumber: 2 },
    ],
  });
  expect(run({ kind: "recent-seasons", count: 2 })).toMatchObject({
    state: "ready",
    summary: { selected: 4 },
  });
  expect(
    run({ kind: "custom", positions: [{ seasonNumber: 0, episodeNumber: 1 }] }),
  ).toEqual({ state: "not-verifiable" });
  expect(
    run(
      { kind: "custom", positions: [{ seasonNumber: 0, episodeNumber: 1 }] },
      { includeSpecials: true },
    ),
  ).toMatchObject({
    state: "ready",
    selected: [{ seasonNumber: 0, episodeNumber: 1 }],
  });
  expect(
    run({
      kind: "custom",
      positions: [{ seasonNumber: 1, episodeNumber: 99 }],
    }),
  ).toEqual({ state: "not-verifiable" });
  expect(
    sonarrEpisodeModeIntent.safeParse({
      ...intent,
      mode: {
        kind: "custom",
        positions: [
          { seasonNumber: 1, episodeNumber: 1 },
          { seasonNumber: 1, episodeNumber: 1 },
        ],
      },
    }).success,
  ).toBe(false);
});
test("none is a bounded explicit replacement; disabled global never implicitly activates; oversize has no execution steps", () => {
  expect(run({ kind: "none" }, { strategy: "additive" })).toMatchObject({
    state: "already-configured",
    summary: { additions: 0, removals: 0 },
  });
  expect(run({ kind: "none" }, { includeSpecials: true })).toMatchObject({
    state: "ready",
    summary: { additions: 0, removals: 2 },
    steps: [{ operation: "remove-only" }],
  });
  const disabled = projectSonarrEpisodeModeEvidence(
    binding,
    { ...series, monitored: false },
    rows,
  )!;
  expect(run({ kind: "all" }, {}, disabled)).toMatchObject({
    state: "series-disabled",
  });
  expect(run({ kind: "none" }, {}, disabled)).toMatchObject({
    state: "ready",
    summary: { seriesMonitored: false, removals: 1 },
  });
  const large = projectSonarrEpisodeModeEvidence(
    binding,
    series,
    Array.from({ length: 101 }, (_, i) => ({
      ...rows[1],
      id: i + 100,
      tvdbId: i + 1000,
      episodeNumber: i + 1,
      monitored: false,
    })),
  )!;
  const blocked = run({ kind: "all" }, {}, large);
  expect(blocked).toMatchObject({
    state: "too-many-changes",
    summary: { additions: 101 },
    limit: 100,
  });
  expect(blocked).not.toHaveProperty("steps");
  expect(run({ kind: "all" }, { seriesId: 82 })).toEqual({
    state: "not-verifiable",
  });
});

test("current aired season is distinct from a higher future or undated season", () => {
  const current = run({ kind: "current-season" });
  const latest = run({ kind: "latest-season" });
  expect(current).toMatchObject({
    state: "ready",
    selected: [
      { seasonNumber: 1, episodeNumber: 1 },
      { seasonNumber: 1, episodeNumber: 2 },
    ],
  });
  expect(latest).toMatchObject({
    state: "ready",
    selected: [
      { seasonNumber: 3, episodeNumber: 1 },
      { seasonNumber: 3, episodeNumber: 2 },
    ],
  });
  expect(
    run(
      { kind: "current-season" },
      { asOfMs: Date.parse("2025-01-01T00:00:00Z") },
    ),
  ).toEqual({ state: "not-verifiable" });
});
