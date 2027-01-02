import { expect, test } from "vitest";
import {
  parseNativeAdditionAvailability,
  parseNativeAdditionReview,
  parseNativeAdditionReceipt,
} from "./private-business-native-addition";
import type {
  MetadataPreparation,
  FilmSelection,
  SeriesSelection,
} from "./private-business-metadata-contract";
const source = {
    id: "arr-11111111-1111-4111-8111-111111111111",
    kind: "radarr" as const,
    name: "Fixture Radarr",
  },
  series = { ...source, kind: "sonarr" as const },
  proof = "11111111-1111-4111-8111-111111111111";
const profile = { id: 1, label: "Fixture profile" },
  folder = { id: 2, label: "Movies" },
  tag = { id: 3, label: "fixture" };
const selection: FilmSelection = {
  profileId: 1,
  folderId: 2,
  tagIds: [3],
  mode: "automatic-search",
  minimumAvailability: "released",
};
const prepared: Extract<MetadataPreparation, { state: "prepared" }> = {
  state: "prepared",
  id: 123,
  title: "Fixture movie",
  year: 2020,
  references: { profiles: [profile], folders: [folder], tags: [tag] },
  seasons: null,
  plan: {
    profile,
    folder,
    tags: [tag],
    mode: selection.mode,
    monitored: true,
    search: true,
    future: true,
    seasons: null,
    minimumAvailability: "released",
  },
};
const review = {
  state: "movie-addition-review",
  source: source.id,
  tmdbId: 123,
  proof,
  expiresInMs: 120000,
  movie: { title: prepared.title, year: 2020 },
  settings: {
    profile,
    folder,
    tags: [tag],
    mode: selection.mode,
    monitored: true,
    searchRequested: true,
    minimumAvailability: "released",
  },
  authorization: "confirmation-required",
};
test("native confirmation review must bind exact prepared source, identity, selected references and mode", () => {
  expect(
    parseNativeAdditionReview(review, source, prepared, selection),
  ).toMatchObject({ proof, title: prepared.title });
  for (const bad of [
    { ...review, source: "foreign" },
    { ...review, tmdbId: 124 },
    { ...review, proof: "forged" },
    { ...review, expiresInMs: 0 },
    { ...review, authorization: "granted" },
    { ...review, movie: { ...review.movie, title: "Changed" } },
    {
      ...review,
      settings: { ...review.settings, folder: { ...folder, path: "secret" } },
    },
    { ...review, settings: { ...review.settings, mode: "unmonitored" } },
    { ...review, settings: { ...review.settings, tags: [] } },
    { ...review, settings: { ...review.settings, searchRequested: false } },
    {
      ...review,
      settings: { ...review.settings, minimumAvailability: "announced" },
    },
  ])
    expect(
      parseNativeAdditionReview(bad, source, prepared, selection),
    ).toBeNull();
});
test("Sonarr confirmation refuses monitored or silently substituted seasons", () => {
  const s: SeriesSelection = {
    profileId: 1,
    folderId: 2,
    tagIds: [3],
    mode: "unmonitored",
    seriesType: "standard",
    seasonFolder: true,
    seasonSelection: { kind: "none" },
    includeSpecials: false,
    futureSeasons: false,
  };
  const p: typeof prepared = {
    ...prepared,
    seasons: [0, 1, 2],
    plan: {
      profile,
      folder,
      tags: [tag],
      mode: "unmonitored",
      monitored: false,
      search: false,
      future: false,
      seasons: [],
      seriesType: "standard",
      seasonFolder: true,
    },
  };
  const r = {
    state: "series-addition-review",
    source: series.id,
    tvdbId: 123,
    proof,
    expiresInMs: 120000,
    series: { title: p.title, year: 2020 },
    authorization: "confirmation-required",
    settings: {
      profile,
      folder,
      tags: [tag],
      mode: "unmonitored",
      monitored: false,
      searchRequested: false,
      futureSeasons: false,
      seasons: [
        { seasonNumber: 0, monitored: false },
        { seasonNumber: 1, monitored: false },
        { seasonNumber: 2, monitored: false },
      ],
      seriesType: "standard",
      seasonFolder: true,
    },
  };
  expect(parseNativeAdditionReview(r, series, p, s)).toMatchObject({ proof });
  expect(
    parseNativeAdditionReview(
      {
        ...r,
        settings: {
          ...r.settings,
          seasons: [{ seasonNumber: 0, monitored: false }],
        },
      },
      series,
      p,
      s,
    ),
  ).toBeNull();
  expect(
    parseNativeAdditionReview(r, series, p, { ...s, futureSeasons: true }),
  ).toBeNull();
  expect(
    parseNativeAdditionReview(r, series, p, { ...s, mode: "monitor-only" }),
  ).toBeNull();
});
test("availability is source specific and only enabled, non-held approval can be used", () => {
  const raw = {
    state: "native-addition-availability",
    source: source.id,
    kind: "movie",
    available: true,
    enabled: true,
    canManage: true,
    writeHeld: false,
  };
  expect(parseNativeAdditionAvailability(raw, source)).toMatchObject({
    available: true,
    canManage: true,
  });
  for (const v of [
    { ...raw, source: "foreign" },
    { ...raw, kind: "series" },
    { ...raw, enabled: false },
    { ...raw, writeHeld: true },
    { ...raw, canManage: "true" },
  ])
    expect(parseNativeAdditionAvailability(v, source)).toBeNull();
});
test("owner receipt only accepts the current operation and never claims physical downloads", () => {
  const receipt = {
    operationId: proof,
    source: source.id,
    tmdbId: 123,
    state: "accepted",
    reason: "native-accepted",
    searchRequested: true,
    nativeMovieId: 50,
    download: "not-verified",
  };
  const result = {
    state: "journal-result",
    result: { state: "recorded", receipt },
  };
  expect(parseNativeAdditionReceipt(result, source, 123, proof)).toEqual({
    operationId: proof,
    state: "accepted",
    reason: "native-accepted",
    searchRequested: true,
    nativeId: 50,
  });
  expect(
    parseNativeAdditionReceipt(
      {
        state: "movie-addition-receipt",
        receipt: {
          ...receipt,
          state: "outcome-unknown",
          reason: "transport-unknown",
          searchRequested: false,
          nativeMovieId: null,
        },
      },
      source,
      123,
      proof,
    ),
  ).toMatchObject({ state: "outcome-unknown", nativeId: null });
  expect(parseNativeAdditionReceipt(result, source, 124, proof)).toBeNull();
  expect(parseNativeAdditionReceipt(result, source, 123, "foreign")).toBeNull();
  for (const bad of [
    { ...receipt, download: "verified" },
    { ...receipt, source: "foreign" },
    { ...receipt, nativeMovieId: null },
    { ...receipt, state: "invented" },
  ])
    expect(
      parseNativeAdditionReceipt(
        { state: "movie-addition-receipt", receipt: bad },
        source,
        123,
        proof,
      ),
    ).toBeNull();
});
