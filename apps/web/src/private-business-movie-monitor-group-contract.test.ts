import { expect, test } from "vitest";
import {
  parseMovieGroupReview,
  parseMovieGroupOutcome,
  parseMovieGroupReceipts,
} from "./private-business-movie-monitor-group-contract";
const source = "arr-11111111-1111-4111-8111-111111111111";
const plan = {
  items: [
    { source, nativeMovieId: 7, tmdbId: 70, monitored: true },
    { source, nativeMovieId: 8, tmdbId: 80, monitored: true },
  ],
};
const ref = {
  batchRef: "11111111-1111-4111-8111-111111111111",
  planDigest: "a".repeat(64),
};
const review = {
  ...ref,
  state: "batch-review",
  authorization: "confirmation-required",
  searchRequested: false,
  confirmable: true,
  expiresInMs: 1000,
  entries: plan.items.map((i) => ({
    ...i,
    outcome: "ready",
    before: false,
    after: true,
    hasFile: false,
    futureAutomaticSearchPossible: true,
  })),
};
const outcomes = {
  ...ref,
  state: "batch-result",
  transfer: "not-verified",
  entries: plan.items.map((i, n) => ({
    ...i,
    operationId:
      n === 0 ? ref.batchRef : "22222222-2222-4222-8222-222222222222",
    outcome: n === 0 ? "outcome-unknown" : "not-attempted",
    searchRequested: false,
    download: "not-verified",
  })),
};
test("group review and results bind exact selected films and stop after uncertainty", () => {
  expect(parseMovieGroupReview(review, plan)?.entries).toHaveLength(2);
  expect(
    parseMovieGroupReview(
      { ...review, entries: [review.entries[1], review.entries[0]] },
      plan,
    ),
  ).toBeNull();
  expect(
    parseMovieGroupReview(
      {
        ...review,
        entries: [
          ...review.entries,
          { ...review.entries[0], nativeMovieId: 9 },
        ],
      },
      plan,
    ),
  ).toBeNull();
  const parsed = parseMovieGroupOutcome(outcomes, plan, ref);
  expect(parsed?.map((e) => e.outcome)).toEqual([
    "outcome-unknown",
    "not-attempted",
  ]);
  expect(
    parseMovieGroupOutcome(
      {
        ...outcomes,
        entries: [
          outcomes.entries[0],
          { ...outcomes.entries[1], outcome: "change-observed" },
        ],
      },
      plan,
      ref,
    ),
  ).toBeNull();
  const receipts = {
    ...ref,
    state: "batch-receipts",
    absence: "not-established",
    entries: outcomes.entries.map((e) => ({ ...e, state: "not-visible" })),
  };
  expect(
    parseMovieGroupReceipts(receipts, plan, ref, parsed)?.map((e) => e.outcome),
  ).toEqual(["not-visible", "not-visible"]);
  expect(
    parseMovieGroupReceipts(
      {
        ...receipts,
        entries: [
          {
            ...receipts.entries[0],
            operationId: "33333333-3333-4333-8333-333333333333",
          },
          receipts.entries[1],
        ],
      },
      plan,
      ref,
      parsed,
    ),
  ).toBeNull();
});
