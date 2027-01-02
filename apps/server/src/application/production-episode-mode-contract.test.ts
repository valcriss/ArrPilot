import { expect, test } from "vitest";
import {
  productionEpisodeModeInput,
  productionEpisodeModeResultMatches,
  productionEpisodeModeScopes,
  productionEpisodeModeTools,
  type ProductionEpisodeModeAction,
} from "./production-episode-mode-contract.js";
import { sonarrModeChildId } from "./sonarr-episode-mode-execution.js";
const source = "arr-11111111-2222-4333-8444-555555555555",
  seriesId = 21,
  tvdbId = 401,
  reviewId = "11111111-2222-4333-8444-555555555555",
  planDigest = "a".repeat(64);
const identity = { source, seriesId, tvdbId, reviewId, planDigest };
const select = (action: ProductionEpisodeModeAction) =>
  productionEpisodeModeTools.find((d) => d.action === action)!;
const match = (
  action: ProductionEpisodeModeAction,
  input: unknown,
  output: unknown,
) => productionEpisodeModeResultMatches(select(action), input, output);
test("mode has an independent OAuth qualifier and confirmations require the full identity", () => {
  expect(productionEpisodeModeScopes).toEqual([
    "library:read",
    "monitoring:write",
    "monitoring:mode",
  ]);
  expect(productionEpisodeModeTools).toHaveLength(5);
  expect(
    productionEpisodeModeInput("execute", {
      ...identity,
      confirmedByUser: true,
    }),
  ).not.toBeNull();
  for (const bad of [
    identity,
    { ...identity, confirmedByUser: false },
    { ...identity, confirmedByUser: true, extra: true },
    { ...identity, seriesId: undefined, confirmedByUser: true },
  ])
    expect(productionEpisodeModeInput("execute", bad)).toBeNull();
  expect(
    productionEpisodeModeInput("receipt", { ...identity, step: 3 }),
  ).toBeNull();
  const cancelled = { state: "review-cancelled", source, reviewId };
  expect(match("cancel", identity, cancelled)).toBe(true);
  expect(
    match("cancel", identity, {
      ...cancelled,
      reviewId: "aaaaaaaa-bbbb-4ccc-8ddd-000000000001",
    }),
  ).toBe(false);
});
test("mode receipt matches original review, series and ordered child, not a Web or other operation", () => {
  const query = { ...identity, step: 1 };
  const receipt = {
    source,
    seriesId,
    tvdbId,
    operationId: sonarrModeChildId(reviewId, planDigest, 0),
    operation: "remove-only",
    targets: [{ id: 12, tvdbId: 345, seasonNumber: 1, episodeNumber: 1 }],
    changedIds: [12],
    state: "change-observed",
    reason: "change-observed",
    createdAtMs: 1,
    updatedAtMs: 2,
    seriesActivationRequested: false,
    searchRequested: false,
  };
  const output = {
    ...query,
    channel: "mcp",
    state: "episode-mode-receipt",
    receipt,
  };
  expect(match("receipt", query, output)).toBe(true);
  expect(match("reconcile", query, output)).toBe(true);
  for (const bad of [
    { ...output, channel: "web" },
    { ...output, seriesId: 99 },
    { ...output, receipt: { ...receipt, tvdbId: 99 } },
    {
      ...output,
      receipt: {
        ...receipt,
        operationId: sonarrModeChildId(reviewId, planDigest, 1),
      },
    },
    { ...output, planDigest: "b".repeat(64) },
  ])
    expect(match("receipt", query, bad)).toBe(false);
  const unknown = {
    ...output,
    receipt: {
      ...receipt,
      state: "outcome-unknown",
      reason: "transport-unknown",
    },
  };
  expect(match("receipt", query, unknown)).toBe(true);
  expect(match("reconcile", query, unknown)).toBe(false);
});

test("mode response cannot alter the requested plan, series, strategy or deterministic children", () => {
  const selection = {
    source,
    seriesId,
    tvdbId,
    strategy: "replacement",
    includeSpecials: false,
    mode: { kind: "missing-file" },
  };
  const changes = [
    {
      seasonNumber: 1,
      episodeNumber: 1,
      hasFile: true,
      before: true,
      after: false,
      beforeEffective: true,
      afterEffective: false,
    },
    {
      seasonNumber: 1,
      episodeNumber: 2,
      hasFile: false,
      before: false,
      after: true,
      beforeEffective: false,
      afterEffective: true,
    },
  ];
  const steps = [
    {
      operation: "remove-only",
      operationId: sonarrModeChildId(reviewId, planDigest, 0),
      count: 1,
    },
    {
      operation: "add-only",
      operationId: sonarrModeChildId(reviewId, planDigest, 1),
      count: 1,
    },
  ];
  const review = {
    ...selection,
    state: "episode-mode-review",
    asOfMs: 1000,
    summary: {
      configured: 1,
      eligible: 2,
      selected: 1,
      additions: 1,
      removals: 1,
      untouchedSpecials: 0,
      eligibleUndated: 0,
      seriesMonitored: true,
    },
    reviewId,
    planDigest,
    expiresInMs: 120000,
    changes,
    steps,
    authorization: "confirmation-required",
    atomic: false,
    searchRequested: false,
    seriesActivationRequested: false,
    seasonFlagsChanged: false,
    futurePolicyChanged: false,
    fileMoveRequested: false,
    downloadCancellation: false,
  };
  expect(match("prepare", selection, review)).toBe(true);
  expect(match("prepare", selection, { ...review, seriesId: 99 })).toBe(false);
  expect(match("prepare", selection, { ...review, strategy: "additive" })).toBe(
    false,
  );
  expect(
    match("prepare", selection, { ...review, steps: steps.toReversed() }),
  ).toBe(false);
  const execution = {
    ...identity,
    state: "mode-execution",
    atomic: false,
    searchRequested: false,
    finalObservation: "matched",
    steps: steps.map(({ operation, operationId }) => ({
      operation,
      operationId,
      outcome: "change-observed",
    })),
  };
  const confirm = { ...identity, confirmedByUser: true };
  expect(match("execute", confirm, execution)).toBe(true);
  expect(match("execute", confirm, { ...execution, seriesId: 99 })).toBe(false);
  expect(
    match("execute", confirm, { ...execution, planDigest: "c".repeat(64) }),
  ).toBe(false);
  expect(
    match("execute", confirm, {
      ...execution,
      steps: execution.steps.toReversed(),
    }),
  ).toBe(false);
  expect(match("execute", confirm, { state: "not-submitted" })).toBe(true);
  expect(
    match("execute", { ...confirm, confirmedByUser: false }, execution),
  ).toBe(false);
});
