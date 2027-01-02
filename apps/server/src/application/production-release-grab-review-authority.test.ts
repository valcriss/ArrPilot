import { expect, test } from "vitest";
import { createProductionReleaseGrabReviewAuthority } from "./production-release-grab-review-authority.js";
const ref = "12345678-1234-4234-8234-123456789abc";
const a = {
  actor: "owner",
  scope: "csrf",
  source: "fixture-source",
  sessionId: "session",
  target: { kind: "film", movieId: 7, tmdbId: 8 } as const,
  epoch: "grant-1",
  activationId: "activation-1",
};
test("production release preparation does not survive re-grant, role actor, session, target or expiry", () => {
  let now = Date.now();
  const q = createProductionReleaseGrabReviewAuthority(() => now);
  const until = new Date(now + 120000).toISOString();
  expect(q.remember(a, ref, 1, until)).toBe(true);
  expect(q.admitsConfirmation(a, ref)).toBe(true);
  expect(q.admitsExecution(a, ref)).toBe(false);
  for (const wrong of [
    { ...a, actor: "foreign" },
    { ...a, scope: "other" },
    { ...a, source: "other" },
    { ...a, sessionId: "other" },
    { ...a, epoch: "grant-2" },
    { ...a, activationId: "activation-2" },
    { ...a, target: { ...a.target, movieId: 9 } },
  ]) {
    expect(q.admitsConfirmation(wrong, ref)).toBe(false);
    expect(q.admitsExecution(wrong, ref)).toBe(false);
  }
  expect(q.confirm(a, ref, 2, true)).toBe(false);
  expect(q.confirm(a, ref, 1, false)).toBe(true);
  expect(q.admitsExecution(a, ref)).toBe(false);
  expect(q.confirm(a, ref, 1, true)).toBe(true);
  expect(q.admitsExecution(a, ref)).toBe(true);
  now += 120000;
  expect(q.admitsExecution(a, ref)).toBe(false);
});
