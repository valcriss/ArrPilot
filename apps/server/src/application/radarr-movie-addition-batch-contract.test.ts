import { expect, test } from "vitest";
import {
  matchesMovieAdditionBatchResult,
  movieAdditionBatchChildId,
  movieAdditionBatchDigest,
  movieAdditionBatchInput,
  movieAdditionBatchResult,
} from "./radarr-movie-addition-batch-contract.js";

const source = "arr-11111111-2222-4333-8444-555555555555";
const other = "arr-66666666-7777-4888-8999-aaaaaaaaaaaa";
const ref = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const settings = {
  profileId: 2,
  folderId: 3,
  tagIds: [9, 4],
  minimumAvailability: "released",
  mode: "unmonitored",
} as const;
const a = { source, tmdbId: 401, selection: settings };
const b = {
  source: other,
  tmdbId: 401,
  selection: { ...settings, mode: "automatic-search" },
};
const c = { source, tmdbId: 402, selection: settings };
const plan = { items: [a, b, c] };

test("a bounded ordered movie batch permits an explicit second instance, never duplicate identities or implicit settings", () => {
  expect(movieAdditionBatchInput.safeParse(plan).success).toBe(true);
  for (const raw of [
    { items: [a, a] },
    { items: [a] },
    { items: [a, { source, tmdbId: 402 }] },
    { items: [a, { ...b, selection: { ...settings, tagIds: [4, 4] } }] },
    { items: Array.from({ length: 51 }, (_, i) => ({ ...a, tmdbId: i + 1 })) },
    { items: [a, b], automatic: true },
  ])
    expect(movieAdditionBatchInput.safeParse(raw).success).toBe(false);
  const huge = Array.from({ length: 50 }, (_, i) => ({
    ...a,
    tmdbId: i + 1,
    selection: {
      ...settings,
      tagIds: Array.from({ length: 30 }, (_, j) => 2000000000 + j),
    },
  }));
  expect(movieAdditionBatchInput.safeParse({ items: huge }).success).toBe(
    false,
  );
  expect(movieAdditionBatchDigest(plan)).toMatch(/^[a-f0-9]{64}$/u);
  expect(
    movieAdditionBatchDigest({
      items: [{ ...a, selection: { ...settings, tagIds: [4, 9] } }, b, c],
    }),
  ).toBe(movieAdditionBatchDigest(plan));
  for (const otherPlan of [
    { items: [b, a, c] },
    { items: [a, { ...b, selection: { ...b.selection, folderId: 8 } }, c] },
    { items: [a, { ...b, source, tmdbId: 403 }, c] },
  ]) {
    expect(movieAdditionBatchDigest(otherPlan)).not.toBe(
      movieAdditionBatchDigest(plan),
    );
    expect(movieAdditionBatchChildId(ref, otherPlan, 0)).not.toBe(
      movieAdditionBatchChildId(ref, plan, 0),
    );
  }
  expect(
    new Set(plan.items.map((_, i) => movieAdditionBatchChildId(ref, plan, i)))
      .size,
  ).toBe(3);
  expect(movieAdditionBatchChildId(ref, plan, 3)).toBeNull();
  expect(movieAdditionBatchChildId("invalid", plan, 0)).toBeNull();
});

test("results match exact positions and durable child identities; an unknown outcome prevents later dispatch", () => {
  const base = {
    state: "batch-result",
    batchRef: ref,
    planDigest: movieAdditionBatchDigest(plan),
    fileEvidence: "not-checked",
    transfer: "not-verified",
  } as const;
  const entries = plan.items.map((v, i) => ({
    source: v.source,
    tmdbId: v.tmdbId,
    operationId: movieAdditionBatchChildId(ref, plan, i),
    download: "not-verified",
    outcome: "not-attempted",
    nativeMovieId: null,
    searchRequested: false,
  }));
  const accepted = { ...entries[0], outcome: "accepted", nativeMovieId: 7 };
  const unknown = { ...entries[1], outcome: "outcome-unknown" };
  const result = { ...base, entries: [accepted, unknown, entries[2]] };
  expect(movieAdditionBatchResult.safeParse(result).success).toBe(true);
  expect(matchesMovieAdditionBatchResult(result, plan, ref)).toBe(true);
  expect(
    matchesMovieAdditionBatchResult(
      {
        ...result,
        entries: [
          accepted,
          unknown,
          { ...entries[2], outcome: "accepted", nativeMovieId: 8 },
        ],
      },
      plan,
      ref,
    ),
  ).toBe(false);
  const successful = {
    ...base,
    entries: [
      { ...entries[0], outcome: "refused" },
      {
        ...entries[1],
        outcome: "accepted",
        nativeMovieId: 8,
        searchRequested: true,
      },
      { ...entries[2], outcome: "already-registered", nativeMovieId: 9 },
    ],
  };
  expect(matchesMovieAdditionBatchResult(successful, plan, ref)).toBe(true);
  expect(
    matchesMovieAdditionBatchResult(
      {
        ...successful,
        entries: [
          successful.entries[0],
          { ...successful.entries[1], searchRequested: false },
          successful.entries[2],
        ],
      },
      plan,
      ref,
    ),
  ).toBe(false);
  expect(
    matchesMovieAdditionBatchResult(
      {
        ...successful,
        entries: [
          successful.entries[1],
          successful.entries[0],
          successful.entries[2],
        ],
      },
      plan,
      ref,
    ),
  ).toBe(false);
  expect(
    matchesMovieAdditionBatchResult(
      {
        ...successful,
        entries: [
          { ...successful.entries[0], operationId: ref },
          successful.entries[1],
          successful.entries[2],
        ],
      },
      plan,
      ref,
    ),
  ).toBe(false);
  expect(
    matchesMovieAdditionBatchResult(
      { ...successful, planDigest: "0".repeat(64) },
      plan,
      ref,
    ),
  ).toBe(false);
});
