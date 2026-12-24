import { expect, test } from "vitest";
import { projectEpisodeMonitoringEvidence } from "./sonarr-episode-monitoring-contract.js";
import {
  bindSonarrSeriesMonitoringPolicy,
  buildNativeSonarrSeriesMonitoringPolicy,
  expectedSonarrSeriesMonitoringPolicy,
  matchesSonarrSeriesMonitoringPolicyObservation,
  nativeSeriesMonitoringPolicyPayload,
  projectNativeSeriesMonitoringPolicyAcceptance,
  sonarrSeriesMonitoringPolicyIntent,
} from "./sonarr-series-monitoring-policy-contract.js";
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
  const bound = bindSonarrSeriesMonitoringPolicy(draft, e);
  if (!bound) throw Error("review");
  return { ...draft, evidenceDigest: bound.evidenceDigest };
}
test("explicit global series flag only changes effective count, never configured flags, other settings or files", () => {
  const i = prepared({ kind: "series", monitored: true });
  const b = bindSonarrSeriesMonitoringPolicy(i, evidence)!;
  expect(b.before).toMatchObject({
    seriesMonitored: false,
    configuredEpisodes: 1,
    effectiveEpisodes: 0,
    monitorNewItems: "none",
  });
  expect(b.after).toMatchObject({
    seriesMonitored: true,
    configuredEpisodes: 1,
    effectiveEpisodes: 1,
    monitorNewItems: "none",
  });
  expect(b.next.episodes).toEqual(evidence.episodes);
  expect(b.next.series).toEqual({ ...evidence.series, monitored: true });
  expect(JSON.stringify(b)).not.toContain("/fixture/private");
  expect(buildNativeSonarrSeriesMonitoringPolicy(i, evidence)).toEqual({
    state: "ready",
    payload: { seriesIds: [81], monitored: true, moveFiles: false },
  });
  expect(
    projectNativeSeriesMonitoringPolicyAcceptance(i, evidence, 202, [
      { ...native, monitored: true },
    ]),
  ).toEqual({ state: "reported", seriesId: 81 });
  expect(
    matchesSonarrSeriesMonitoringPolicyObservation(
      expectedSonarrSeriesMonitoringPolicy(i, evidence),
      b.next,
    ),
  ).toBe(true);
  for (const changed of [
    { ...b.next, series: { ...b.next.series, monitorNewItems: "all" } },
    {
      ...b.next,
      episodes: b.next.episodes.map((e) => ({ ...e, monitored: true })),
    },
    { ...b.next, series: { ...b.next.series, qualityProfileId: 3 } },
    { ...b.next, series: { ...b.next.series, pathDigest: "b".repeat(64) } },
  ])
    expect(
      matchesSonarrSeriesMonitoringPolicyObservation(
        b.expectedObservationDigest,
        changed,
      ),
    ).toBe(false);
});
test("future seasons policy does not activate disabled series, and native payload can't combine global and future fields", () => {
  const i = prepared({ kind: "future-seasons", monitorNewItems: "all" });
  const b = bindSonarrSeriesMonitoringPolicy(i, evidence)!;
  expect(b.before).toMatchObject({
    seriesMonitored: false,
    monitorNewItems: "none",
    effectiveEpisodes: 0,
  });
  expect(b.after).toMatchObject({
    seriesMonitored: false,
    monitorNewItems: "all",
    effectiveEpisodes: 0,
  });
  expect(b.next).toEqual({
    ...evidence,
    series: { ...evidence.series, monitorNewItems: "all" },
  });
  expect(buildNativeSonarrSeriesMonitoringPolicy(i, evidence)).toEqual({
    state: "ready",
    payload: { seriesIds: [81], monitorNewItems: "all", moveFiles: false },
  });
  expect(
    projectNativeSeriesMonitoringPolicyAcceptance(i, evidence, 202, [
      { ...native, monitorNewItems: "all" },
    ]),
  ).toEqual({ state: "reported", seriesId: 81 });
  for (const payload of [
    { seriesIds: [81, 82], monitored: true, moveFiles: false },
    {
      seriesIds: [81],
      monitored: true,
      monitorNewItems: "all",
      moveFiles: false,
    },
    { seriesIds: [81], monitored: true, moveFiles: true },
    { seriesIds: [81], monitorNewItems: "none", moveFiles: false, tags: [1] },
  ])
    expect(nativeSeriesMonitoringPolicyPayload.safeParse(payload).success).toBe(
      false,
    );
});
test("wrong evidence, identity, stale context, malformed effect or unverified response never qualifies", () => {
  const i = prepared({ kind: "series", monitored: true });
  for (const invalid of [
    { ...i, seriesId: 82 },
    { ...i, tvdbId: 421 },
    { ...i, revision: "b".repeat(64) },
    { ...i, evidenceDigest: "1".repeat(64) },
    {
      ...i,
      change: { kind: "series", monitored: true, monitorNewItems: "all" },
    },
  ])
    expect(
      buildNativeSonarrSeriesMonitoringPolicy(invalid, evidence),
    ).toBeNull();
  expect(
    sonarrSeriesMonitoringPolicyIntent.safeParse({ ...i, search: true })
      .success,
  ).toBe(false);
  const stale = {
    ...evidence,
    series: { ...evidence.series, tags: [2, 5, 9] },
  };
  expect(buildNativeSonarrSeriesMonitoringPolicy(i, stale)).toBeNull();
  for (const [status, reply] of [
    [200, [{ ...native, monitored: true }]],
    [202, []],
    [
      202,
      [
        { ...native, monitored: true },
        { ...native, monitored: true },
      ],
    ],
    [202, [{ ...native, monitored: true, tags: [99] }]],
    [202, [{ ...native, monitored: true, id: 99 }]],
    [202, [{ ...native, monitored: true, path: "/other" }]],
  ] as const)
    expect(
      projectNativeSeriesMonitoringPolicyAcceptance(i, evidence, status, reply),
    ).toEqual({ state: "unknown" });
  const no = prepared({ kind: "series", monitored: false });
  expect(buildNativeSonarrSeriesMonitoringPolicy(no, evidence)).toEqual({
    state: "no-change",
  });
  expect(expectedSonarrSeriesMonitoringPolicy(no, evidence)).toBeNull();
  expect(matchesSonarrSeriesMonitoringPolicyObservation("bad", evidence)).toBe(
    false,
  );
});
