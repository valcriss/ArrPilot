import { expect, test } from "vitest";
import { projectEpisodeMonitoringEvidence } from "./sonarr-episode-monitoring-contract.js";
import {
  bindSonarrSeasonMonitoringPolicy,
  buildNativeSonarrSeasonMonitoringPolicy,
  expectedSonarrSeasonMonitoringPolicy,
  matchesSonarrSeasonMonitoringPolicyObservation,
  nativeSeasonMonitoringPolicyPayload,
  projectNativeSeasonMonitoringPolicyAcceptance,
  sonarrSeasonMonitoringPolicyIntent,
} from "./sonarr-season-monitoring-policy-contract.js";
const binding = {
  source: "arr-11111111-2222-4333-8444-555555555555",
  activationId: "11111111-2222-4333-8444-555555555555",
  writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision: "a".repeat(64),
};
const native = {
  id: 81,
  tvdbId: 420,
  monitored: false,
  monitorNewItems: "none",
  qualityProfileId: 2,
  seriesType: "standard",
  seasonFolder: true,
  path: "/fixture/private",
  seasons: [
    { seasonNumber: 1, monitored: true },
    { seasonNumber: 0, monitored: false },
  ],
  tags: [5, 2],
};
const episodes = [
  {
    id: 12,
    seriesId: 81,
    tvdbId: 121,
    seasonNumber: 1,
    episodeNumber: 1,
    monitored: true,
    hasFile: true,
    episodeFileId: 44,
  },
  {
    id: 13,
    seriesId: 81,
    tvdbId: 122,
    seasonNumber: 0,
    episodeNumber: 1,
    monitored: false,
    hasFile: false,
    episodeFileId: 0,
  },
];
const evidence = projectEpisodeMonitoringEvidence(binding, native, episodes)!;
function prepared(change: unknown, e = evidence) {
  const draft = {
    ...binding,
    seriesId: 81,
    tvdbId: 420,
    operationId: "33333333-3333-4333-8333-333333333333",
    channel: "web",
    change,
    evidenceDigest: "0".repeat(64),
  };
  const bound = bindSonarrSeasonMonitoringPolicy(draft, e);
  if (!bound) throw Error("review");
  return { ...draft, evidenceDigest: bound.evidenceDigest };
}

test("one season flag remains distinct from existing episode flags, disabled global series stays disabled", () => {
  const i = prepared({
      seasonNumber: 1,
      monitored: false,
      includeSpecials: false,
    }),
    b = bindSonarrSeasonMonitoringPolicy(i, evidence)!;
  expect(b.before).toMatchObject({
    seasonNumber: 1,
    seriesMonitored: false,
    seasonConfigured: true,
    seasonEffective: false,
    configuredEpisodes: 1,
    effectiveEpisodes: 0,
    monitorNewItems: "none",
  });
  expect(b.after).toMatchObject({
    seasonConfigured: false,
    seasonEffective: false,
    configuredEpisodes: 1,
  });
  expect(b.next.episodes).toEqual(evidence.episodes);
  expect(b.next.series).toEqual({
    ...evidence.series,
    seasons: evidence.series.seasons.map((s) =>
      s.seasonNumber === 1 ? { ...s, monitored: false } : s,
    ),
  });
  expect(JSON.stringify(b)).not.toContain("/fixture/private");
  expect(buildNativeSonarrSeasonMonitoringPolicy(i, evidence)).toEqual({
    state: "ready",
    payload: {
      series: [{ id: 81, seasons: [{ seasonNumber: 1, monitored: false }] }],
    },
  });
  expect(
    projectNativeSeasonMonitoringPolicyAcceptance(i, evidence, 202, {}),
  ).toEqual({ state: "reported", seriesId: 81 });
  expect(
    matchesSonarrSeasonMonitoringPolicyObservation(
      expectedSonarrSeasonMonitoringPolicy(i, evidence),
      b.next,
    ),
  ).toBe(true);
  for (const bad of [
    { ...b.next, series: { ...b.next.series, monitored: true } },
    { ...b.next, series: { ...b.next.series, monitorNewItems: "all" } },
    { ...b.next, series: { ...b.next.series, tags: [] } },
    {
      ...b.next,
      episodes: b.next.episodes.map((p) => ({ ...p, monitored: false })),
    },
  ])
    expect(
      matchesSonarrSeasonMonitoringPolicyObservation(
        b.expectedObservationDigest,
        bad,
      ),
    ).toBe(false);
  for (const [status, reply] of [
    [200, {}],
    [202, []],
    [202, { id: 81 }],
    [202, null],
  ] as const)
    expect(
      projectNativeSeasonMonitoringPolicyAcceptance(i, evidence, status, reply),
    ).toEqual({ state: "unknown" });
});
test("strict identity, no-op, special opt-in and payload cannot widen", () => {
  const i = prepared({
    seasonNumber: 0,
    monitored: true,
    includeSpecials: true,
  });
  expect(buildNativeSonarrSeasonMonitoringPolicy(i, evidence)).toMatchObject({
    state: "ready",
  });
  for (const change of [
    { seasonNumber: 0, monitored: true, includeSpecials: false },
    { seasonNumber: 1, monitored: true, includeSpecials: true },
    {
      seasonNumber: 1,
      monitored: true,
      includeSpecials: false,
      monitoringOptions: { monitor: "all" },
    },
  ])
    expect(
      sonarrSeasonMonitoringPolicyIntent.safeParse({ ...i, change }).success,
    ).toBe(false);
  expect(
    bindSonarrSeasonMonitoringPolicy(
      {
        ...i,
        change: { seasonNumber: 99, monitored: true, includeSpecials: false },
      },
      evidence,
    ),
  ).toBeNull();
  const noop = prepared({
    seasonNumber: 1,
    monitored: true,
    includeSpecials: false,
  });
  expect(buildNativeSonarrSeasonMonitoringPolicy(noop, evidence)).toEqual({
    state: "no-change",
  });
  expect(expectedSonarrSeasonMonitoringPolicy(noop, evidence)).toBeNull();
  for (const override of [
    { seriesId: 82 },
    { tvdbId: 421 },
    { revision: "c".repeat(64) },
    { writeEpoch: "11111111-2222-4333-8444-555555555555" },
    { activationId: "66666666-7777-4888-8999-aaaaaaaaaaaa" },
  ])
    expect(
      bindSonarrSeasonMonitoringPolicy({ ...i, ...override }, evidence),
    ).toBeNull();
  expect(
    buildNativeSonarrSeasonMonitoringPolicy(
      { ...i, evidenceDigest: "b".repeat(64) },
      evidence,
    ),
  ).toBeNull();
  const one = { id: 81, seasons: [{ seasonNumber: 0, monitored: true }] };
  for (const bad of [
    { series: [one], monitoringOptions: { monitor: "all" } },
    { series: [{ ...one, monitored: true }] },
    { series: [one, one] },
    { series: [{ ...one, seasons: [...one.seasons, ...one.seasons] }] },
    { series: [{ ...one, seasons: [{ ...one.seasons[0], statistics: {} }] }] },
  ])
    expect(nativeSeasonMonitoringPolicyPayload.safeParse(bad).success).toBe(
      false,
    );
});
