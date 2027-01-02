import { expect, test } from "vitest";
import {
  parsePolicyInspection,
  parsePolicyReview,
  parsePolicyReceipt,
  policyChange,
  type PolicyTarget,
} from "./private-business-series-policy-contract";
const source = "arr-11111111-1111-4111-8111-111111111111",
  identity = { source, seriesId: 3, tvdbId: 42 };
const target: PolicyTarget = { ...identity, mode: "series" };
const before = {
  seriesMonitored: false,
  monitorNewItems: "all",
  configuredEpisodes: 2,
  effectiveEpisodes: 0,
  configuredSeasons: 1,
  totalEpisodes: 3,
};
const proof = "11111111-1111-4111-8111-111111111111";
test("exact series/future policy preview validates identity, unchanged effects and current before/after", () => {
  const observation = {
    state: "series-policy-inspection",
    ...identity,
    flags: before,
    searchRequested: false,
  };
  expect(parsePolicyInspection(observation, target)).toEqual(before);
  expect(
    parsePolicyInspection({ ...observation, seriesId: 5 }, target),
  ).toBeNull();
  const after = { ...before, seriesMonitored: true, effectiveEpisodes: 2 };
  const review = {
    state: "series-policy-review",
    ...identity,
    change: { kind: "series", monitored: true },
    before,
    after,
    proof,
    expiresInMs: 120000,
    authorization: "confirmation-required",
    searchRequested: false,
    fileMoveRequested: false,
    episodeFlagsChanged: false,
    seasonFlagsChanged: false,
  };
  expect(
    parsePolicyReview(
      review,
      target,
      true,
      parsePolicyInspection(observation, target)!,
    ),
  ).toMatchObject({ proof, before, after });
  for (const invalid of [
    { ...review, searchRequested: true },
    { ...review, after: { ...after, monitorNewItems: "none" } },
    { ...review, after: { ...after, configuredEpisodes: 1 } },
    { ...review, source: "other" },
    { ...review, proof: "bad" },
  ])
    expect(
      parsePolicyReview(
        invalid,
        target,
        true,
        parsePolicyInspection(observation, target)!,
      ),
    ).toBeNull();
  const future = { ...target, mode: "future-seasons" as const };
  expect(policyChange(future, false)).toEqual({
    kind: "future-seasons",
    monitorNewItems: "none",
  });
  expect(
    parsePolicyReview(
      {
        ...review,
        change: { kind: "future-seasons", monitorNewItems: "none" },
        after: { ...before, monitorNewItems: "none" },
      },
      future,
      false,
    ),
  ).not.toBeNull();
});
test("season 0 explicitly includes specials and receipt is bound to the exact series, source and season", () => {
  const season = { ...identity, mode: "season" as const, seasonNumber: 0 };
  expect(policyChange(season, true)).toEqual({
    seasonNumber: 0,
    monitored: true,
    includeSpecials: true,
  });
  const r = {
    ...identity,
    seasonNumber: 0,
    operationId: proof,
    channel: "web",
    beforeEnabled: false,
    enabled: true,
    state: "reported",
    createdAtMs: 10,
    updatedAtMs: 11,
    searchRequested: false,
    download: "not-verified",
  };
  expect(parsePolicyReceipt(r, season, proof)).toMatchObject({
    operationId: proof,
    state: "reported",
  });
  for (const invalid of [
    { ...r, seasonNumber: 1 },
    { ...r, channel: "mcp" },
    { ...r, download: "finished" },
    { ...r, operationId: "22222222-2222-4222-8222-222222222222" },
  ])
    expect(parsePolicyReceipt(invalid, season, proof)).toBeNull();
});

test("exact season undo preview preserves global, future and episode state and never cancels a download", () => {
  const t = { ...identity, mode: "season" as const, seasonNumber: 1 };
  const before = {
    seriesMonitored: true,
    monitorNewItems: "all",
    seasonNumber: 1,
    seasonConfigured: false,
    seasonEffective: false,
    configuredEpisodes: 2,
    effectiveEpisodes: 2,
    totalEpisodes: 3,
  };
  const after = { ...before, seasonConfigured: true, seasonEffective: true };
  const undoOf = "99999999-9999-4999-8999-999999999999";
  const review = {
    state: "season-policy-undo-review",
    ...identity,
    change: { seasonNumber: 1, monitored: true, includeSpecials: false },
    before,
    after,
    proof,
    expiresInMs: 120000,
    authorization: "confirmation-required",
    searchRequested: false,
    fileMoveRequested: false,
    episodeFlagsChanged: false,
    seriesFlagChanged: false,
    futureSeasonPolicyChanged: false,
    downloadCancellation: false,
    undoOf,
  };
  expect(parsePolicyReview(review, t, true, undefined, undoOf)).toMatchObject({
    proof,
    undoOf,
    before,
    after,
  });
  for (const invalid of [
    { ...review, downloadCancellation: true },
    { ...review, undoOf: proof },
    { ...review, seriesFlagChanged: true },
    {
      ...review,
      after: {
        ...after,
        seriesMonitored: false,
        effectiveEpisodes: 0,
        seasonEffective: false,
      },
    },
    { ...review, change: { ...review.change, includeSpecials: true } },
  ])
    expect(parsePolicyReview(invalid, t, true, undefined, undoOf)).toBeNull();
});
