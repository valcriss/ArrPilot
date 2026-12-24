import { expect, test } from "vitest";
import {
  episodeModeReviewOutput,
  episodeModeExecutionOutput,
  matchesEpisodeModeReview,
  matchesEpisodeModeExecution,
  prepareEpisodeModeWebInput,
  executeEpisodeModeWebInput,
  cancelEpisodeModeWebInput,
} from "./episode-mode-web-contract.js";
import { sonarrModeChildId } from "./sonarr-episode-mode-execution.js";
const source = "arr-11111111-2222-4333-8444-555555555555",
  reviewId = "11111111-2222-4333-8444-555555555555",
  planDigest = "a".repeat(64);
const q = {
  source,
  seriesId: 21,
  tvdbId: 401,
  strategy: "replacement",
  includeSpecials: false,
  mode: { kind: "missing-file" },
} as const;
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
  ...q,
  state: "episode-mode-review",
  asOfMs: 1000,
  summary: {
    configured: 1,
    eligible: 2,
    selected: 1,
    additions: 1,
    removals: 1,
    untouchedSpecials: 1,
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
test("mode boundary accepts only redacted exact changed positions, valid counts, deterministic child IDs and scope", () => {
  const r = episodeModeReviewOutput.parse(review);
  expect(matchesEpisodeModeReview(r, q)).toBe(true);
  expect(matchesEpisodeModeReview(r, { ...q, mode: { kind: "all" } })).toBe(
    false,
  );
  for (const bad of [
    { ...review, changes: [{ ...changes[0], id: 99 }, changes[1]] },
    { ...review, changes: [changes[0], { ...changes[1], seasonNumber: 0 }] },
    {
      ...review,
      changes: [changes[0], { ...changes[1], beforeEffective: true }],
    },
    { ...review, steps: steps.toReversed() },
    { ...review, steps: [{ ...steps[0], operationId: reviewId }, steps[1]] },
    { ...review, summary: { ...review.summary, selected: 3 } },
    { ...review, strategy: "additive" },
    { ...review, searchRequested: true },
  ])
    expect(episodeModeReviewOutput.safeParse(bad).success).toBe(false);
  const blocked = {
    ...q,
    asOfMs: 1000,
    state: "series-disabled",
    summary: { ...review.summary, seriesMonitored: false },
  };
  expect(episodeModeReviewOutput.safeParse(blocked).success).toBe(true);
  expect(
    episodeModeReviewOutput.safeParse({
      ...blocked,
      state: "already-configured",
    }).success,
  ).toBe(false);
  expect(
    episodeModeReviewOutput.safeParse({ ...blocked, state: "too-many-changes" })
      .success,
  ).toBe(false);
  expect(
    episodeModeReviewOutput.safeParse({ ...blocked, summary: review.summary })
      .success,
  ).toBe(false);
});
test("confirmation must be explicit, source exact, proof outcome ordered and never imply atomicity", () => {
  const confirm = {
    source,
    reviewId,
    planDigest,
    confirmedByUser: true,
  } as const;
  expect(
    prepareEpisodeModeWebInput.safeParse({
      action: "episode-mode-prepare",
      draftId: source,
      query: q,
    }).success,
  ).toBe(true);
  expect(
    executeEpisodeModeWebInput.safeParse({
      action: "episode-mode-confirm",
      draftId: source,
      query: confirm,
    }).success,
  ).toBe(true);
  expect(
    executeEpisodeModeWebInput.safeParse({
      action: "episode-mode-confirm",
      draftId: source,
      query: { ...confirm, confirmedByUser: false },
    }).success,
  ).toBe(false);
  expect(
    cancelEpisodeModeWebInput.safeParse({
      action: "episode-mode-cancel",
      draftId: source,
      query: { source, reviewId, planDigest },
    }).success,
  ).toBe(true);
  const execution = {
    source,
    seriesId: 21,
    tvdbId: 401,
    state: "mode-execution",
    reviewId,
    planDigest,
    atomic: false,
    searchRequested: false,
    finalObservation: "not-complete",
    steps: steps.map(({ operation, operationId }, i) => ({
      operation,
      operationId,
      outcome: i ? "not-attempted" : "needs-reconciliation",
    })),
  };
  const r = episodeModeExecutionOutput.parse(execution);
  expect(matchesEpisodeModeExecution(r, confirm)).toBe(true);
  expect(
    matchesEpisodeModeExecution(r, { ...confirm, planDigest: "b".repeat(64) }),
  ).toBe(false);
  expect(
    episodeModeExecutionOutput.safeParse({
      ...execution,
      finalObservation: "matched",
    }).success,
  ).toBe(false);
  expect(
    episodeModeExecutionOutput.safeParse({
      ...execution,
      steps: [
        execution.steps[0],
        { ...execution.steps[1], outcome: "change-observed" },
      ],
    }).success,
  ).toBe(false);
  expect(
    episodeModeExecutionOutput.safeParse({
      ...execution,
      steps: execution.steps.toReversed(),
    }).success,
  ).toBe(false);
});
