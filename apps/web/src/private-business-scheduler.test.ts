import { expect, test } from "vitest";
import { parseScheduledReview } from "./private-business-scheduler";
const source = "arr-00000000-0000-4000-8000-000000000001";
const draftId = "00000000-0000-4000-8000-000000000002";
const proof = "00000000-0000-4000-8000-000000000003";
const review = {
  state: "scheduled-rule-preview",
  effect: "separate-durable-scheduler-consent",
  proof,
  sourceId: source,
  draftId,
  expiresInMs: 120000,
  nextRunMs: 1800000000000,
  intervalMs: 86400000,
  cooldownMs: 86400000,
  perRun: 2,
  perDay: 15,
  mode: "missing",
  items: [
    {
      target: { kind: "film", movieId: 1, tmdbId: 123 },
      priority: 50,
      profileId: 1,
    },
  ],
};
test("scheduler preview binds the source, draft and separately approved limits", () => {
  expect(parseScheduledReview(review, source, draftId)).toMatchObject({
    kind: "rule",
    draftId,
    perRun: 2,
    cooldownDays: 1,
  });
  expect(parseScheduledReview(review, source)).toBeNull();
  for (const invalid of [
    { ...review, sourceId: "foreign" },
    { ...review, draftId: proof },
    { ...review, perRun: 11 },
    { ...review, perDay: 1 },
    { ...review, cooldownMs: 1 },
    { ...review, items: [review.items[0], review.items[0]] },
    { ...review, effect: "save-disabled-draft-only" },
  ])
    expect(parseScheduledReview(invalid, source, draftId)).toBeNull();
});
