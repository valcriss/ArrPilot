import { expect, test } from "vitest";
import {
  matchesSeriesAdditionBatchResult,
  seriesAdditionBatchChildId,
  seriesAdditionBatchDigest,
  seriesAdditionBatchInput,
  seriesAdditionBatchResult,
} from "./sonarr-series-addition-batch-contract.js";

const source = "arr-11111111-2222-4333-8444-555555555555";
const other = "arr-66666666-7777-4888-8999-aaaaaaaaaaaa";
const ref = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const settings = {
  profileId: 2,
  folderId: 3,
  tagIds: [9, 4],
  seriesType: "standard",
  seasonFolder: true,
  mode: "unmonitored",
  seasonSelection: { kind: "none" },
  includeSpecials: false,
  futureSeasons: false,
} as const;
const a = { source, tvdbId: 401, selection: settings };
const b = {
  source: other,
  tvdbId: 401,
  selection: { ...settings, seriesType: "anime" },
};
const c = { source, tvdbId: 402, selection: settings };
const plan = { items: [a, b, c] };

test("a bounded ordered series batch permits an explicit second instance, never duplicate identities or implicit settings", () => {
  expect(seriesAdditionBatchInput.safeParse(plan).success).toBe(true);
  for (const raw of [
    { items: [a, a] },
    { items: [a] },
    { items: [a, { source, tvdbId: 402 }] },
    { items: [a, { ...b, selection: { ...settings, tagIds: [4, 4] } }] },
    { items: Array.from({ length: 21 }, (_, i) => ({ ...a, tvdbId: i + 1 })) },
    { items: [a, b], automatic: true },
  ])
    expect(seriesAdditionBatchInput.safeParse(raw).success).toBe(false);
  const huge = Array.from({ length: 20 }, (_, i) => ({
    ...a,
    tvdbId: i + 1,
    selection: {
      ...settings,
      tagIds: Array.from({ length: 30 }, (_, j) => 2000000000 + j),
    },
  }));
  expect(seriesAdditionBatchInput.safeParse({ items: huge }).success).toBe(
    true,
  );
  for (const selection of [
    { ...settings, mode: "automatic-search" },
    { ...settings, futureSeasons: true },
    { ...settings, includeSpecials: true },
    { ...settings, seasonSelection: { kind: "all" } },
  ]) {
    expect(
      seriesAdditionBatchInput.safeParse({ items: [a, { ...b, selection }] })
        .success,
    ).toBe(false);
  }
  expect(seriesAdditionBatchDigest(plan)).toMatch(/^[a-f0-9]{64}$/u);
  expect(
    seriesAdditionBatchDigest({
      items: [{ ...a, selection: { ...settings, tagIds: [4, 9] } }, b, c],
    }),
  ).toBe(seriesAdditionBatchDigest(plan));
  for (const otherPlan of [
    { items: [b, a, c] },
    { items: [a, { ...b, selection: { ...b.selection, folderId: 8 } }, c] },
    { items: [a, { ...b, source, tvdbId: 403 }, c] },
  ]) {
    expect(seriesAdditionBatchDigest(otherPlan)).not.toBe(
      seriesAdditionBatchDigest(plan),
    );
    expect(seriesAdditionBatchChildId(ref, otherPlan, 0)).not.toBe(
      seriesAdditionBatchChildId(ref, plan, 0),
    );
  }
  expect(
    new Set(plan.items.map((_, i) => seriesAdditionBatchChildId(ref, plan, i)))
      .size,
  ).toBe(3);
  expect(seriesAdditionBatchChildId(ref, plan, 3)).toBeNull();
  expect(seriesAdditionBatchChildId("invalid", plan, 0)).toBeNull();
});

test("results match exact positions and durable child identities; an unknown outcome prevents later dispatch", () => {
  const base = {
    state: "batch-result",
    batchRef: ref,
    planDigest: seriesAdditionBatchDigest(plan),
    fileEvidence: "not-checked",
    transfer: "not-verified",
  } as const;
  const entries = plan.items.map((v, i) => ({
    source: v.source,
    tvdbId: v.tvdbId,
    operationId: seriesAdditionBatchChildId(ref, plan, i),
    download: "not-verified",
    outcome: "not-attempted",
    nativeSeriesId: null,
    searchRequested: false,
  }));
  const accepted = { ...entries[0], outcome: "accepted", nativeSeriesId: 7 };
  const unknown = { ...entries[1], outcome: "outcome-unknown" };
  const result = { ...base, entries: [accepted, unknown, entries[2]] };
  expect(seriesAdditionBatchResult.safeParse(result).success).toBe(true);
  expect(matchesSeriesAdditionBatchResult(result, plan, ref)).toBe(true);
  expect(
    matchesSeriesAdditionBatchResult(
      {
        ...result,
        entries: [
          accepted,
          unknown,
          { ...entries[2], outcome: "accepted", nativeSeriesId: 8 },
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
        nativeSeriesId: 8,
        searchRequested: false,
      },
      { ...entries[2], outcome: "already-registered", nativeSeriesId: 9 },
    ],
  };
  expect(matchesSeriesAdditionBatchResult(successful, plan, ref)).toBe(true);
  expect(
    matchesSeriesAdditionBatchResult(
      {
        ...successful,
        entries: [
          successful.entries[0],
          { ...successful.entries[1], searchRequested: true },
          successful.entries[2],
        ],
      },
      plan,
      ref,
    ),
  ).toBe(false);
  expect(
    matchesSeriesAdditionBatchResult(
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
    matchesSeriesAdditionBatchResult(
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
    matchesSeriesAdditionBatchResult(
      { ...successful, planDigest: "0".repeat(64) },
      plan,
      ref,
    ),
  ).toBe(false);
});
