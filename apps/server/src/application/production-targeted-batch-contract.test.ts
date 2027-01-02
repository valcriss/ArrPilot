import { expect, test } from "vitest";
import { targetedBatchChildId } from "./active-arr-targeted-batch-execution.js";
import {
  productionTargetedBatchInput,
  productionTargetedBatchTools,
  productionTargetedBatchResultMatches,
  exactTargetedBatchReceipt,
} from "./production-targeted-batch-contract.js";
const source = "arr-12345678-1234-1234-1234-123456789abc",
  batchRef = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001",
  planDigest = "a".repeat(64);
const targets = [
  {
    kind: "episode" as const,
    episodeId: 12,
    seriesId: 8,
    seasonNumber: 0,
    episodeNumber: 1,
  },
  {
    kind: "episode" as const,
    episodeId: 13,
    seriesId: 8,
    seasonNumber: 0,
    episodeNumber: 2,
  },
];
const execute = {
  source,
  page: 1,
  targets,
  preparationRef: batchRef,
  planDigest,
  confirmedByUser: true,
};
const receiptQuery = {
  source,
  batchRef,
  planDigest,
  position: 1,
  size: 2,
  target: targets[0]!,
};
const executeTool = productionTargetedBatchTools.find(
    (x) => x.action === "execute",
  )!,
  receiptTool = productionTargetedBatchTools.find(
    (x) => x.action === "receipt",
  )!,
  reconcileTool = productionTargetedBatchTools.find(
    (x) => x.action === "reconcile",
  )!;
const entry = (i: number, id: number) => ({
  operationId: targetedBatchChildId(batchRef, source, i, targets[i]!),
  target: {
    kind: "episode",
    seriesId: 8,
    episodeId: 12 + i,
    seasonNumber: 0,
    episodeNumber: 1 + i,
  },
  outcome: "accepted",
  nativeCommandId: id,
});
const result = {
  state: "batch-result",
  source,
  batchRef,
  planDigest,
  entries: [entry(0, 101), entry(1, 102)],
  transfer: "not-checked",
  file: "not-checked",
};
const at = "2027-01-02T00:00:00.000Z";
const row = {
  operationId: entry(0, 101).operationId,
  sourceId: source,
  sourceBinding: "current-activation",
  operation: "targeted-search",
  channel: "mcp",
  target: entry(0, 101).target,
  state: "accepted",
  reason: "adapter-accepted",
  createdAt: at,
  updatedAt: at,
  dispatchAdmittedAt: at,
  nativeCommandId: 101,
  batch: { reference: batchRef, position: 1, size: 2 },
  transfer: "not-checked",
  file: "not-checked",
  events: [
    {
      sequence: 1,
      state: "accepted",
      reason: "adapter-accepted",
      origin: "adapter",
      observedAt: at,
    },
  ],
};
test("group input is an exact unique single-kind ordered selection, explicit confirmation and bounded receipt", () => {
  expect(productionTargetedBatchInput("execute", execute)).toEqual(execute);
  for (const wrong of [
    { ...execute, targets: [targets[0], targets[0]] },
    { ...execute, targets: [targets[0], { ...targets[0], seriesId: 99 }] },
    {
      ...execute,
      targets: [targets[0], { kind: "film", movieId: 5, tmdbId: 6 }],
    },
    {
      ...execute,
      targets: Array.from({ length: 26 }, (_, i) => ({
        ...targets[0],
        episodeId: i + 1,
        episodeNumber: i + 1,
      })),
    },
    { ...execute, confirmedByUser: false },
    { ...execute, planDigest: undefined },
  ])
    expect(productionTargetedBatchInput("execute", wrong)).toBeNull();
  expect(
    productionTargetedBatchInput("receipt", { ...receiptQuery, position: 3 }),
  ).toBeNull();
  expect(
    productionTargetedBatchInput("receipt", {
      ...receiptQuery,
      target: { ...targets[0], nativeCommandId: 101 },
    }),
  ).toBeNull();
});
test("result projection denies different identity, digest, reordered receipt or impossible post-ambiguity writes", () => {
  expect(
    productionTargetedBatchResultMatches(executeTool, execute, result),
  ).toBe(true);
  const unknown = {
    ...entry(0, 101),
    outcome: "outcome-unknown",
    nativeCommandId: undefined,
  };
  const tail = {
    ...entry(1, 102),
    outcome: "not-attempted",
    nativeCommandId: undefined,
  };
  expect(
    productionTargetedBatchResultMatches(executeTool, execute, {
      ...result,
      entries: [unknown, tail],
    }),
  ).toBe(true);
  for (const wrong of [
    { ...result, planDigest: "b".repeat(64) },
    { ...result, batchRef: "aaaaaaaa-bbbb-4ccc-8ddd-000000000002" },
    { ...result, entries: [entry(1, 102), entry(0, 101)] },
    {
      ...result,
      entries: [
        { ...entry(0, 101), target: { ...targets[0], episodeNumber: 2 } },
        entry(1, 102),
      ],
    },
    { ...result, entries: [unknown, entry(1, 102)] },
    {
      ...result,
      entries: [
        {
          ...entry(0, 101),
          outcome: "not-attempted",
          nativeCommandId: undefined,
        },
        entry(1, 102),
      ],
    },
    { ...result, entries: [entry(0, 101), entry(1, 101)] },
    {
      ...result,
      entries: [
        { ...entry(0, 101), nativeCommandId: undefined },
        entry(1, 102),
      ],
    },
  ])
    expect(
      productionTargetedBatchResultMatches(executeTool, execute, wrong),
    ).toBe(false);
});
test("receipt projection validates the exact target and current activation; reconciliation requires terminal evidence", () => {
  expect(exactTargetedBatchReceipt(row, receiptQuery)?.nativeCommandId).toBe(
    101,
  );
  expect(
    productionTargetedBatchResultMatches(receiptTool, receiptQuery, {
      state: "visible",
      receipt: row,
    }),
  ).toBe(true);
  for (const wrong of [
    { ...row, channel: "web" },
    { ...row, sourceBinding: "changed" },
    { ...row, batch: { ...row.batch, position: 2 } },
    { ...row, operationId: entry(1, 102).operationId },
    { ...row, target: { ...row.target, seriesId: 42 } },
  ])
    expect(exactTargetedBatchReceipt(wrong, receiptQuery)).toBeNull();
  expect(
    productionTargetedBatchResultMatches(reconcileTool, receiptQuery, {
      state: "reconciled",
      receipt: row,
    }),
  ).toBe(false);
  expect(
    productionTargetedBatchResultMatches(reconcileTool, receiptQuery, {
      state: "reconciled",
      receipt: {
        ...row,
        reconciliation: {
          status: "completed",
          queuedAt: at,
          observedAt: at,
          recordedAt: at,
          evidence: "current-activation-terminal-native-command",
        },
      },
    }),
  ).toBe(true);
});
