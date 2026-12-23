import { expect, test } from "vitest";
import {
  bindSeriesAdditionEvidence,
  buildNativeSeriesAddition,
  nativeSeriesAdditionPayload,
  projectNativeSeriesAdditionAcceptance,
} from "./sonarr-addition-contract.js";
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  activationId = "11111111-2222-4333-8444-555555555555",
  writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision = "a".repeat(64),
  tvdbId = 420;
const selection = {
  profileId: 11,
  folderId: 31,
  tagIds: [12, 10],
  seriesType: "anime",
  seasonFolder: true,
  mode: "unmonitored",
  seasonSelection: { kind: "none" },
  includeSpecials: false,
  futureSeasons: false,
};
const base = {
  operationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
  source,
  activationId,
  writeEpoch,
  revision,
  tvdbId,
  selection,
  evidenceDigest: "0".repeat(64),
  channel: "web",
};
const evidence = {
  source,
  activationId,
  writeEpoch,
  revision,
  tvdbId,
  title: "Série fictive",
  year: 2025,
  seasons: [2, 0, 1],
  reportedSeriesType: "anime",
  profile: { id: 11, label: "HD", nativeDigest: "b".repeat(64) },
  folder: { id: 31, path: "/fixture/series" },
  tags: [
    { id: 12, label: "family" },
    { id: 10, label: "demo" },
  ],
  registration: "not-observed",
};
function bound() {
  const result = bindSeriesAdditionEvidence(base, evidence);
  if (!result) throw Error("expected evidence");
  return { ...base, evidenceDigest: result.hash };
}
test("native Sonarr first tranche permits only explicit unmonitored series and disables every known season and future/search", () => {
  const intent = bound();
  expect(bindSeriesAdditionEvidence(intent, evidence)).toMatchObject({
    qualification: "unmonitored-only",
  });
  const payload = buildNativeSeriesAddition(intent, evidence);
  expect(payload).toEqual({
    tvdbId,
    title: "Série fictive",
    qualityProfileId: 11,
    rootFolderPath: "/fixture/series",
    seriesType: "anime",
    seasonFolder: true,
    monitored: false,
    monitorNewItems: "none",
    seasons: [0, 1, 2].map((seasonNumber) => ({
      seasonNumber,
      monitored: false,
    })),
    tags: [10, 12],
    addOptions: {
      monitor: "none",
      searchForMissingEpisodes: false,
      searchForCutoffUnmetEpisodes: false,
    },
  });
  expect(
    buildNativeSeriesAddition(
      { ...intent, evidenceDigest: "c".repeat(64) },
      evidence,
    ),
  ).toBeNull();
  expect(
    buildNativeSeriesAddition(intent, { ...evidence, seasons: [0, 1, 2, 3] }),
  ).toBeNull();
  expect(
    buildNativeSeriesAddition(intent, {
      ...evidence,
      folder: { id: 31, path: "/danger/../other" },
    }),
  ).toBeNull();
  expect(
    buildNativeSeriesAddition(
      { ...intent, revision: "c".repeat(64) },
      evidence,
    ),
  ).toBeNull();
  expect(
    buildNativeSeriesAddition(intent, {
      ...evidence,
      profile: { ...evidence.profile, nativeDigest: "c".repeat(64) },
    }),
  ).toBeNull();
  expect(
    buildNativeSeriesAddition(intent, { ...evidence, seasons: [0, 0] }),
  ).toBeNull();
  expect(
    buildNativeSeriesAddition(intent, {
      ...evidence,
      registration: "existing",
    }),
  ).toBeNull();
  expect(
    buildNativeSeriesAddition(intent, {
      ...evidence,
      tags: [{ id: 10, label: "demo" }],
    }),
  ).toBeNull();
  expect(
    buildNativeSeriesAddition(intent, {
      ...evidence,
      source: "arr-00000000-0000-0000-0000-000000000001",
    }),
  ).toBeNull();
  expect(
    buildNativeSeriesAddition(intent, {
      ...evidence,
      activationId: "00000000-0000-4000-8000-000000000000",
    }),
  ).toBeNull();
  expect(
    buildNativeSeriesAddition(intent, {
      ...evidence,
      writeEpoch: "00000000-0000-4000-8000-000000000000",
    }),
  ).toBeNull();
  expect(
    buildNativeSeriesAddition(intent, { ...evidence, tvdbId: 421 }),
  ).toBeNull();
  expect(
    buildNativeSeriesAddition(intent, {
      ...evidence,
      profile: { ...evidence.profile, id: 9 },
    }),
  ).toBeNull();
  expect(
    buildNativeSeriesAddition(intent, {
      ...evidence,
      folder: { ...evidence.folder, id: 9 },
    }),
  ).toBeNull();
  expect(
    buildNativeSeriesAddition(intent, {
      ...evidence,
      tags: [
        { id: 9, label: "other" },
        { id: 12, label: "family" },
      ],
    }),
  ).toBeNull();
});
test("monitored and episode plans never become a native POST before isolated qualification", () => {
  const selected = {
    ...base,
    selection: {
      ...selection,
      mode: "monitor-only",
      seasonSelection: { kind: "last" },
      futureSeasons: true,
    },
  };
  const b = bindSeriesAdditionEvidence(selected, evidence);
  expect(b).toMatchObject({
    qualification: "monitoring-not-qualified",
    plan: { selectedSeasons: [2], monitorNewItems: "all" },
  });
  expect(
    buildNativeSeriesAddition(
      { ...selected, evidenceDigest: b?.hash },
      evidence,
    ),
  ).toBeNull();
  expect(
    bindSeriesAdditionEvidence(
      {
        ...selected,
        selection: {
          ...selected.selection,
          seasonSelection: {
            kind: "episodes",
            episodes: [{ seasonNumber: 1, episodeNumber: 3 }],
          },
        },
      },
      evidence,
    ),
  ).toBeNull();
  const native = buildNativeSeriesAddition(bound(), evidence)!;
  for (const unsafe of [
    { ...native, monitored: true },
    { ...native, monitorNewItems: "all" },
    { ...native, seasons: [{ seasonNumber: 1, monitored: true }] },
    {
      ...native,
      addOptions: { ...native.addOptions, searchForMissingEpisodes: true },
    },
    { ...native, addOptions: { ...native.addOptions, monitor: "skip" } },
    { ...native, allow: true },
  ]) {
    expect(nativeSeriesAdditionPayload.safeParse(unsafe).success).toBe(false);
  }
});
test("201 exact echoed series registration is not episode or download evidence and mismatches remain unknown", () => {
  const payload = buildNativeSeriesAddition(bound(), evidence)!;
  const response = {
    ...payload,
    id: 81,
    path: "/not-for-display",
    images: [{ url: "https://private.invalid" }],
  };
  expect(projectNativeSeriesAdditionAcceptance(payload, 201, response)).toEqual(
    {
      state: "accepted",
      nativeSeriesId: 81,
      tvdbId,
      monitoring: "series-reported-unmonitored",
      episodes: "not-verified",
      searchRequested: false,
      download: "not-verified",
    },
  );
  for (const status of [200, 202, 409, 500])
    expect(
      projectNativeSeriesAdditionAcceptance(payload, status, response),
    ).toEqual({ state: "unknown" });
  for (const altered of [
    { ...response, tvdbId: 421 },
    { ...response, title: "Other" },
    { ...response, qualityProfileId: 7 },
    { ...response, rootFolderPath: "/other" },
    { ...response, seriesType: "daily" },
    { ...response, seasonFolder: false },
    { ...response, seasons: [{ seasonNumber: 1, monitored: false }] },
    {
      ...response,
      seasons: [
        { seasonNumber: 0, monitored: false },
        { seasonNumber: 1, monitored: false },
        { seasonNumber: 3, monitored: false },
      ],
    },
    { ...response, tags: [99] },
    { ...response, tags: [99, 12] },
    { ...response, monitored: true },
    { ...response, monitorNewItems: "all" },
    { ...response, id: 0 },
  ]) {
    expect(
      projectNativeSeriesAdditionAcceptance(payload, 201, altered),
    ).toEqual({ state: "unknown" });
  }
  expect(projectNativeSeriesAdditionAcceptance(null, 201, response)).toEqual({
    state: "unknown",
  });
});
