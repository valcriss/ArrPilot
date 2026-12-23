import { expect, test } from "vitest";
import {
  bindEpisodeMonitoringEvidence,
  expectedEpisodeMonitoringObservation,
  matchesEpisodeMonitoringObservation,
  buildNativeEpisodeMonitoring,
  projectEpisodeMonitoringEvidence,
  projectNativeEpisodeMonitoringAcceptance,
  verifyEpisodeMonitoringObservation,
} from "./sonarr-episode-monitoring-contract.js";
const binding = {
  source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  activationId: "11111111-2222-4333-8444-555555555555",
  writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision: "a".repeat(64),
};
const series = {
  id: 8,
  tvdbId: 420,
  monitored: true,
  monitorNewItems: "none",
  qualityProfileId: 1,
  seriesType: "standard",
  seasonFolder: true,
  path: "/fixture/series",
  seasons: [0, 1, 2].map((seasonNumber) => ({
    seasonNumber,
    monitored: false,
  })),
  tags: [7, 3],
};
const rows = [
  {
    id: 11,
    tvdbId: 101,
    seriesId: 8,
    seasonNumber: 1,
    episodeNumber: 1,
    monitored: true,
    hasFile: true,
    episodeFileId: 99,
  },
  {
    id: 12,
    tvdbId: 102,
    seriesId: 8,
    seasonNumber: 2,
    episodeNumber: 1,
    monitored: false,
    hasFile: false,
    episodeFileId: 0,
  },
  {
    id: 13,
    tvdbId: 0,
    seriesId: 8,
    seasonNumber: 0,
    episodeNumber: 1,
    monitored: false,
    hasFile: false,
    episodeFileId: 0,
  },
  {
    id: 14,
    tvdbId: 104,
    seriesId: 8,
    seasonNumber: 2,
    episodeNumber: 2,
    monitored: false,
    hasFile: false,
    episodeFileId: 0,
  },
];
const evidence = projectEpisodeMonitoringEvidence(binding, series, rows)!;
function target(n: number) {
  const { id, tvdbId, seasonNumber, episodeNumber } = evidence.episodes[n]!;
  return { id, tvdbId, seasonNumber, episodeNumber };
}
const base = {
  ...binding,
  channel: "web",
  operationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
  seriesId: 8,
  tvdbId: 420,
  operation: "add-only",
  includeSpecials: false,
  targets: [target(0), target(1)],
  evidenceDigest: "0".repeat(64),
};
function bound(input = base, observed = evidence) {
  const b = bindEpisodeMonitoringEvidence(input, observed);
  if (!b) throw Error("Unexpected evidence rejection");
  return { ...input, evidenceDigest: b.hash };
}
test("exact additive selection preserves an existing monitored episode and does not expand adjacent episodes, seasons, S00 or future", () => {
  const intent = bound();
  expect(buildNativeEpisodeMonitoring(intent, evidence)).toEqual({
    state: "ready",
    payload: { episodeIds: [12], monitored: true },
  });
  expect(
    buildNativeEpisodeMonitoring(
      bound({ ...base, targets: [target(0)] }),
      evidence,
    ),
  ).toEqual({ state: "no-change" });
  expect(
    buildNativeEpisodeMonitoring(
      bound({
        ...base,
        operation: "remove-only",
        targets: [target(0), target(1)],
      }),
      evidence,
    ),
  ).toEqual({
    state: "ready",
    payload: { episodeIds: [11], monitored: false },
  });
  expect(
    buildNativeEpisodeMonitoring(
      bound({ ...base, includeSpecials: true, targets: [target(2)] }),
      evidence,
    ),
  ).toEqual({ state: "ready", payload: { episodeIds: [13], monitored: true } });
  expect(
    bindEpisodeMonitoringEvidence({ ...base, targets: [target(2)] }, evidence),
  ).toBeNull();
  expect(
    bindEpisodeMonitoringEvidence(base, {
      ...evidence,
      series: { ...evidence.series, monitored: false },
    }),
  ).toBeNull();
});
test("bind source, revision, exact identities, complete episode state and stable sorted order", () => {
  const q = bound();
  expect(
    bindEpisodeMonitoringEvidence(
      { ...q, source: "arr-00000000-0000-0000-0000-000000000000" },
      evidence,
    ),
  ).toBeNull();
  expect(
    bindEpisodeMonitoringEvidence(
      { ...q, activationId: q.writeEpoch },
      evidence,
    ),
  ).toBeNull();
  expect(
    bindEpisodeMonitoringEvidence(
      { ...q, writeEpoch: q.activationId },
      evidence,
    ),
  ).toBeNull();
  expect(
    bindEpisodeMonitoringEvidence({ ...q, revision: "b".repeat(64) }, evidence),
  ).toBeNull();
  expect(
    bindEpisodeMonitoringEvidence({ ...q, seriesId: 9 }, evidence),
  ).toBeNull();
  expect(
    bindEpisodeMonitoringEvidence({ ...q, tvdbId: 421 }, evidence),
  ).toBeNull();
  expect(
    bindEpisodeMonitoringEvidence(
      { ...q, targets: [{ ...target(1), tvdbId: 999 }] },
      evidence,
    ),
  ).toBeNull();
  expect(
    bindEpisodeMonitoringEvidence(
      { ...q, targets: [target(1), target(1)] },
      evidence,
    ),
  ).toBeNull();
  expect(
    buildNativeEpisodeMonitoring(q, {
      ...evidence,
      episodes: evidence.episodes.slice(0, 3),
    }),
  ).toBeNull();
  expect(
    buildNativeEpisodeMonitoring(q, {
      ...evidence,
      series: { ...evidence.series, tags: [7] },
    }),
  ).toBeNull();
  expect(
    buildNativeEpisodeMonitoring(
      q,
      projectEpisodeMonitoringEvidence(
        binding,
        { ...series, tags: [3, 7], seasons: [...series.seasons].reverse() },
        [...rows].reverse(),
      ),
    ),
  ).toEqual({ state: "ready", payload: { episodeIds: [12], monitored: true } });
});
test("native acceptance is not final proof; exact independent observation excludes collateral changes", () => {
  const q = bound(),
    updated = rows.map((r) => (r.id === 12 ? { ...r, monitored: true } : r));
  const served = [updated[1]];
  expect(
    projectNativeEpisodeMonitoringAcceptance(q, evidence, 202, served),
  ).toEqual({ state: "reported", episodeIds: [12] });
  for (const [status, response] of [
    [200, served],
    [202, []],
    [202, [updated[0], ...served]],
    [202, [rows[1]]],
    [202, [{ ...updated[1], seriesId: 9 }]],
    [202, [{ ...updated[1], episodeNumber: 3 }]],
    [202, [{ ...updated[1], hasFile: true, episodeFileId: 1 }]],
  ] as const)
    expect(
      projectNativeEpisodeMonitoringAcceptance(q, evidence, status, response),
    ).toEqual({ state: "unknown" });
  expect(
    verifyEpisodeMonitoringObservation(
      q,
      evidence,
      projectEpisodeMonitoringEvidence(binding, series, updated),
    ),
  ).toEqual({ state: "change-observed", episodeIds: [12] });
  const variants = [
    projectEpisodeMonitoringEvidence(binding, series, rows),
    projectEpisodeMonitoringEvidence(binding, series, updated.slice(0, 3)),
    projectEpisodeMonitoringEvidence(
      binding,
      { ...series, seriesType: "anime" },
      updated,
    ),
    projectEpisodeMonitoringEvidence(
      binding,
      { ...series, monitorNewItems: "all" },
      updated,
    ),
    projectEpisodeMonitoringEvidence(
      binding,
      {
        ...series,
        seasons: series.seasons.map((s) => ({ ...s, monitored: true })),
      },
      updated,
    ),
    projectEpisodeMonitoringEvidence(
      binding,
      series,
      updated.map((r) => (r.id === 14 ? { ...r, monitored: true } : r)),
    ),
    projectEpisodeMonitoringEvidence(
      binding,
      series,
      updated.map((r) =>
        r.id === 11 ? { ...r, hasFile: false, episodeFileId: 0 } : r,
      ),
    ),
  ];
  for (const observation of variants)
    expect(
      verifyEpisodeMonitoringObservation(q, evidence, observation),
    ).toEqual({ state: "unknown" });
});
test("strict projection requires native completeness and omits paths and unrelated metadata", () => {
  expect(evidence.series).not.toHaveProperty("path");
  expect(evidence.episodes[2]).toMatchObject({
    tvdbId: null,
    episodeFileId: null,
  });
  expect(
    projectEpisodeMonitoringEvidence(
      binding,
      { ...series, path: "/fixture/another" },
      rows,
    )?.series.pathDigest,
  ).not.toEqual(evidence.series.pathDigest);
  expect(
    projectEpisodeMonitoringEvidence(
      binding,
      { ...series, monitorNewItems: "invalid" },
      rows,
    ),
  ).toBeNull();
  expect(
    projectEpisodeMonitoringEvidence(binding, series, [...rows, rows[0]]),
  ).toBeNull();
  expect(
    projectEpisodeMonitoringEvidence(binding, series, [
      ...rows,
      { ...rows[0], id: 15 },
    ]),
  ).toBeNull();
  expect(
    projectEpisodeMonitoringEvidence(
      binding,
      series,
      rows.slice(0, 1).map((r) => ({ ...r, seriesId: 9 })),
    ),
  ).toBeNull();
  expect(
    projectEpisodeMonitoringEvidence(
      binding,
      series,
      rows.map((r) => ({ ...r, monitored: undefined })),
    ),
  ).toBeNull();
  expect(
    projectEpisodeMonitoringEvidence(
      binding,
      series,
      rows.map((r) => ({ ...r, seasonNumber: 3 })),
    ),
  ).toBeNull();
  expect(
    projectEpisodeMonitoringEvidence(
      binding,
      series,
      rows.map((r) => ({ ...r, hasFile: true })),
    ),
  ).toBeNull();
  expect(
    projectEpisodeMonitoringEvidence(
      binding,
      series,
      rows.map((r) => ({ ...r, apiKey: "fictional" })),
    ),
  ).toEqual(evidence);
});

test("durable observation commitment has no raw library metadata and binds channel and exact original activation", () => {
  const q = bound();
  expect(
    buildNativeEpisodeMonitoring({ ...q, channel: "mcp" }, evidence),
  ).toBeNull();
  const expected = expectedEpisodeMonitoringObservation(q, evidence);
  expect(expected).toEqual({
    observationDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
    episodeIds: [12],
  });
  const after = projectEpisodeMonitoringEvidence(
    binding,
    series,
    rows.map((r) => (r.id === 12 ? { ...r, monitored: true } : r)),
  );
  expect(
    matchesEpisodeMonitoringObservation(expected?.observationDigest, after),
  ).toBe(true);
  expect(
    matchesEpisodeMonitoringObservation(expected?.observationDigest, evidence),
  ).toBe(false);
  expect(
    matchesEpisodeMonitoringObservation(expected?.observationDigest, {
      ...after,
      activationId: binding.writeEpoch,
    }),
  ).toBe(false);
  expect(
    matchesEpisodeMonitoringObservation(expected?.observationDigest, {
      ...after,
      revision: "b".repeat(64),
    }),
  ).toBe(false);
  expect(
    matchesEpisodeMonitoringObservation(expected?.observationDigest, {
      ...after,
      writeEpoch: binding.activationId,
    }),
  ).toBe(false);
  expect(matchesEpisodeMonitoringObservation("bad", after)).toBe(false);
  expect(
    expectedEpisodeMonitoringObservation(
      bound({ ...base, targets: [target(0)] }),
      evidence,
    ),
  ).toBeNull();
});
