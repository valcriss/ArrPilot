import { expect, test } from "vitest";
import { createNativeReleaseCollisionRegistry } from "./private-release-cache-collision.js";
const first = { kind: "film", movieId: 1, tmdbId: 11 } as const;
const second = { kind: "film", movieId: 2, tmdbId: 22 } as const;
const episode = {
  kind: "episode",
  seriesId: 1,
  episodeId: 2,
  seasonNumber: 1,
  episodeNumber: 3,
} as const;
const horizon = 30 * 60_000;

test("same observed pair is only negative evidence within a native binding, not another source or revision", () => {
  let now = 0;
  const r = createNativeReleaseCollisionRegistry(() => now);
  expect(r.permitsKnownPair("a", "r1", first, undefined)).toBe(false);
  expect(r.permitsKnownPair("a", "r1", first, "opaque-a")).toBe(false);
  r.observe("a", "r1", first, ["opaque-a", "opaque-b"]);
  r.observe("a", "r1", first, ["opaque-a"]);
  expect(r.permitsKnownPair("a", "r1", first, "opaque-a")).toBe(true);
  expect(r.permitsKnownPair("a", "r1", second, "opaque-a")).toBe(false);
  r.observe("b", "r1", second, ["opaque-a"]);
  r.observe("a", "r2", episode, ["opaque-a"]);
  expect(r.permitsKnownPair("b", "r1", second, "opaque-a")).toBe(true);
  expect(r.permitsKnownPair("a", "r2", episode, "opaque-a")).toBe(true);
  now = 100;
  r.observe("a", "r1", second, ["opaque-a"]);
  expect(r.permitsKnownPair("a", "r1", first, "opaque-a")).toBe(false);
  expect(r.permitsKnownPair("a", "r1", second, "opaque-a")).toBe(false);
  expect(r.permitsKnownPair("a", "r1", first, "opaque-b")).toBe(true);
  now = horizon;
  r.observe("a", "r1", first, ["opaque-a"]);
  expect(r.permitsKnownPair("a", "r1", first, "opaque-a")).toBe(false);
  expect(r.permitsKnownPair("a", "r1", first, "opaque-b")).toBe(false);
  now = 2 * horizon;
  r.observe("a", "r1", first, ["opaque-a"]);
  expect(r.permitsKnownPair("a", "r1", first, "opaque-a")).toBe(true);
  expect(JSON.stringify(r)).not.toContain("opaque-a");
});

test("saturation never evicts live evidence or makes an untracked binding appear safe", () => {
  let now = 0;
  const r = createNativeReleaseCollisionRegistry(() => now, 2, 2);
  r.observe("a", "r", first, ["one", "two"]);
  r.observe("b", "r", second, ["one"]);
  expect(r.permitsKnownPair("a", "r", first, "one")).toBe(true);
  r.observe("a", "r", first, ["three"]);
  expect(r.permitsKnownPair("a", "r", first, "one")).toBe(false);
  expect(r.permitsKnownPair("b", "r", second, "one")).toBe(true);
  r.observe("c", "r", episode, ["one"]);
  expect(r.permitsKnownPair("c", "r", episode, "one")).toBe(false);
  now = horizon - 1;
  r.observe("c", "r", episode, ["one"]);
  now = horizon;
  r.observe("a", "r", first, ["one"]);
  expect(r.permitsKnownPair("a", "r", first, "one")).toBe(true);
  r.observe("c", "r", episode, ["one"]);
  expect(r.permitsKnownPair("c", "r", episode, "one")).toBe(false);
  now = 2 * horizon;
  r.observe("c", "r", episode, ["one"]);
  expect(r.permitsKnownPair("c", "r", episode, "one")).toBe(true);
});
