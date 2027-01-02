import { expect, test, vi } from "vitest";
import {
  createActiveSeriesAdditionBatch,
  matchesSeriesAdditionBatchReceipts,
  matchesSeriesAdditionBatchReview,
  type SeriesAdditionBatchAccess,
} from "./active-series-addition-batch.js";
import {
  seriesAdditionBatchChildId,
  matchesSeriesAdditionBatchResult,
} from "./sonarr-series-addition-batch-contract.js";
import type { SeriesAdditionCapability } from "./active-series-addition-execution.js";

const source = "arr-11111111-2222-4333-8444-555555555555";
const other = "arr-66666666-7777-4888-8999-aaaaaaaaaaaa";
const principal = {
  actor: "owner",
  scope: "web-session",
  channel: "web" as const,
};
const selection = {
  profileId: 2,
  folderId: 3,
  tagIds: [4],
  seriesType: "standard" as const,
  seasonFolder: true,
  mode: "unmonitored" as const,
  seasonSelection: { kind: "none" as const },
  includeSpecials: false,
  futureSeasons: false,
};
const plan = {
  items: [
    { source, tvdbId: 401, selection },
    {
      source: other,
      tvdbId: 401,
      selection: { ...selection, seriesType: "anime" as const },
    },
    { source, tvdbId: 402, selection },
  ],
};
type Entry = (typeof plan.items)[number];
function fixture() {
  let now = 1000;
  let allowed = true;
  const cap: SeriesAdditionCapability = {
    ...principal,
    sessionDigest: new Uint8Array(32),
    permission: {
      signal: new AbortController().signal,
      stillSignedIn: async () => allowed,
    },
  };
  type Execution = Parameters<typeof createActiveSeriesAdditionBatch>[0];
  const prepareBatchChild = vi
    .fn<Execution["prepareBatchChild"]>()
    .mockImplementation(async (_cap, raw, proof) => {
      const e = raw as Entry;
      return {
        state: "series-addition-review",
        source: e.source,
        tvdbId: e.tvdbId,
        proof,
        expiresInMs: 120000,
        series: { title: "Fiction", year: 2025 },
        settings: {
          profile: { id: e.selection.profileId, label: "HD" },
          folder: { id: e.selection.folderId, label: "Series" },
          tags: e.selection.tagIds.map((id) => ({ id, label: "Tag" })),
          seriesType: e.selection.seriesType,
          seasonFolder: e.selection.seasonFolder,
          mode: "unmonitored",
          monitored: false,
          seasons: [{ seasonNumber: 1, monitored: false }],
          futureSeasons: false,
          searchRequested: false,
        },
        authorization: "confirmation-required",
      };
    });
  const executeBatchChild = vi.fn<Execution["executeBatchChild"]>();
  const discardBatchChildren = vi.fn<Execution["discardBatchChildren"]>();
  const observeBatchExisting = vi
    .fn<Execution["observeBatchExisting"]>()
    .mockResolvedValue(null);
  const readReceipt = vi
    .fn<Execution["readReceipt"]>()
    .mockResolvedValue({ state: "not-submitted" });
  const access: SeriesAdditionBatchAccess = async (_source, work) => work(cap);
  const batch = createActiveSeriesAdditionBatch(
    {
      prepareBatchChild,
      executeBatchChild,
      discardBatchChildren,
      observeBatchExisting,
      readReceipt,
    },
    () => now,
  );
  return {
    batch,
    access,
    cap,
    prepareBatchChild,
    executeBatchChild,
    discardBatchChildren,
    observeBatchExisting,
    readReceipt,
    advance(ms: number) {
      now += ms;
    },
    revoke() {
      allowed = false;
    },
  };
}
function receipt(operationId: string, e: Entry, nativeSeriesId: number) {
  return {
    operationId,
    source: e.source,
    tvdbId: e.tvdbId,
    state: "accepted" as const,
    reason: "native-accepted" as const,
    nativeSeriesId,
    createdAtMs: 1000,
    updatedAtMs: 1001,
    monitoring: "series-reported-unmonitored" as const,
    episodes: "not-verified" as const,
    searchRequested: false as const,
    download: "not-verified" as const,
  };
}
async function review(f: ReturnType<typeof fixture>) {
  const r = await f.batch.prepare(principal, plan, f.access);
  expect(r.state).toBe("batch-review");
  if (r.state !== "batch-review") throw Error("review required");
  expect(matchesSeriesAdditionBatchReview(r, plan)).toBe(true);
  return r;
}

test("group review never dispatches, validates every exact setting and rejects changed or repeated confirmation", async () => {
  const f = fixture(),
    r = await review(f);
  expect(r.confirmable).toBe(true);
  expect(r.entries.map((e) => e.outcome)).toEqual(["ready", "ready", "ready"]);
  expect(f.executeBatchChild).not.toHaveBeenCalled();
  expect(r.entries.every((e) => !("proof" in e))).toBe(true);
  expect(f.prepareBatchChild.mock.calls.map(([, e, id]) => [e, id])).toEqual(
    plan.items.map((e, i) => [
      e,
      seriesAdditionBatchChildId(r.batchRef, plan, i),
    ]),
  );
  expect(
    await f.batch.execute(
      { ...principal, actor: "intruder" },
      { batchRef: r.batchRef, planDigest: r.planDigest },
      f.access,
    ),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.batch.execute(
      principal,
      { batchRef: r.batchRef, planDigest: "0".repeat(64) },
      f.access,
    ),
  ).toEqual({ state: "not-submitted" });
  expect(f.executeBatchChild).not.toHaveBeenCalled();
  f.executeBatchChild.mockImplementation(async (_cap, raw) => {
    const q = raw as { source: string; proof: string };
    const i = plan.items.findIndex(
      (_, index) =>
        seriesAdditionBatchChildId(r.batchRef, plan, index) === q.proof,
    );
    return {
      state: "journal-result",
      result: {
        state: "recorded",
        receipt: receipt(q.proof, plan.items[i]!, i + 10),
      },
    };
  });
  const result = await f.batch.execute(
    principal,
    { batchRef: r.batchRef, planDigest: r.planDigest },
    f.access,
  );
  expect(matchesSeriesAdditionBatchResult(result, plan, r.batchRef)).toBe(true);
  expect(result).toMatchObject({
    state: "batch-result",
    entries: [
      { outcome: "accepted", searchRequested: false, nativeSeriesId: 10 },
      { outcome: "accepted", searchRequested: false, nativeSeriesId: 11 },
      { outcome: "accepted", searchRequested: false, nativeSeriesId: 12 },
    ],
  });
  expect(f.executeBatchChild).toHaveBeenCalledTimes(3);
  expect(
    await f.batch.execute(
      principal,
      { batchRef: r.batchRef, planDigest: r.planDigest },
      f.access,
    ),
  ).toEqual({ state: "not-submitted" });
  expect(f.executeBatchChild).toHaveBeenCalledTimes(3);
});

test("positive duplicate must be reobserved, known refusal is independent and ambiguous child stops the rest", async () => {
  const f = fixture();
  f.prepareBatchChild.mockResolvedValueOnce({
    state: "series-addition-existing",
    source,
    tvdbId: 401,
    nativeSeriesId: 21,
  });
  const r = await review(f);
  expect(r.entries[0]).toEqual({
    source,
    tvdbId: 401,
    outcome: "already-registered",
    nativeSeriesId: 21,
  });
  f.observeBatchExisting.mockResolvedValueOnce(21);
  f.executeBatchChild.mockResolvedValueOnce({ state: "needs-reconciliation" });
  const result = await f.batch.execute(
    principal,
    { batchRef: r.batchRef, planDigest: r.planDigest },
    f.access,
  );
  expect(matchesSeriesAdditionBatchResult(result, plan, r.batchRef)).toBe(true);
  expect(result).toMatchObject({
    state: "batch-result",
    entries: [
      { outcome: "already-registered", nativeSeriesId: 21 },
      { outcome: "outcome-unknown" },
      { outcome: "not-attempted" },
    ],
  });
  expect(f.executeBatchChild).toHaveBeenCalledTimes(1);
  expect(f.discardBatchChildren).toHaveBeenCalledOnce();
});

test("replaced or expired proof cannot dispatch; unavailable or wrong source never creates a ready row", async () => {
  const f = fixture(),
    first = await review(f),
    second = await review(f);
  expect(
    await f.batch.execute(
      principal,
      { batchRef: first.batchRef, planDigest: first.planDigest },
      f.access,
    ),
  ).toEqual({ state: "not-submitted" });
  f.advance(120001);
  expect(
    await f.batch.execute(
      principal,
      { batchRef: second.batchRef, planDigest: second.planDigest },
      f.access,
    ),
  ).toEqual({ state: "not-submitted" });
  const limited: SeriesAdditionBatchAccess = async (id, work) =>
    id === other ? null : work(f.cap);
  const r = await f.batch.prepare(principal, plan, limited);
  expect(r).toMatchObject({
    state: "batch-review",
    entries: [
      { outcome: "ready" },
      { outcome: "refused" },
      { outcome: "ready" },
    ],
  });
  expect(f.executeBatchChild).not.toHaveBeenCalled();
});

test("read after a lost group reply uses only deterministic existing receipts and never assumes invisible children were not dispatched", async () => {
  const f = fixture(),
    r = await review(f);
  const child = seriesAdditionBatchChildId(r.batchRef, plan, 0)!;
  f.readReceipt.mockResolvedValueOnce({
    state: "series-addition-receipt",
    receipt: receipt(child, plan.items[0]!, 21),
  });
  const snapshot = await f.batch.readReceipts(
    principal,
    { batchRef: r.batchRef, plan },
    f.access,
  );
  expect(
    matchesSeriesAdditionBatchReceipts(snapshot, {
      batchRef: r.batchRef,
      plan,
    }),
  ).toBe(true);
  expect(snapshot).toMatchObject({
    state: "batch-receipts",
    absence: "not-established",
    entries: [
      { state: "visible", operationId: child, receipt: { state: "accepted" } },
      { state: "not-visible" },
      { state: "not-visible" },
    ],
  });
  expect(f.executeBatchChild).not.toHaveBeenCalled();
  f.revoke();
  const after = await f.batch.readReceipts(
    principal,
    { batchRef: r.batchRef, plan },
    f.access,
  );
  expect(after).toMatchObject({
    state: "batch-receipts",
    entries: [
      { state: "not-visible" },
      { state: "not-visible" },
      { state: "not-visible" },
    ],
  });
});

test("an explicit cancellation consumes a review without any native dispatch", async () => {
  const f = fixture(),
    r = await review(f),
    q = { batchRef: r.batchRef, planDigest: r.planDigest };
  expect(f.batch.cancel({ ...principal, scope: "another" }, q)).toEqual({
    state: "not-submitted",
  });
  expect(f.batch.cancel(principal, q)).toEqual({
    state: "batch-cancelled",
    batchRef: r.batchRef,
  });
  expect(await f.batch.execute(principal, q, f.access)).toEqual({
    state: "not-submitted",
  });
  expect(f.executeBatchChild).not.toHaveBeenCalled();
  expect(f.discardBatchChildren).toHaveBeenCalledOnce();
});

test("pre-dispatch access errors are independent, but a lost answer after invoking an authorized child is ambiguous", async () => {
  const f = fixture(),
    r = await review(f);
  let count = 0;
  const flaky: SeriesAdditionBatchAccess = async (_source, work) => {
    count++;
    if (count === 1) throw Error("access failed before child");
    if (count === 2) {
      await work(f.cap);
      throw Error("reply lost after invocation");
    }
    return work(f.cap);
  };
  f.executeBatchChild.mockResolvedValueOnce({ state: "needs-reconciliation" });
  const result = await f.batch.execute(
    principal,
    { batchRef: r.batchRef, planDigest: r.planDigest },
    flaky,
  );
  expect(matchesSeriesAdditionBatchResult(result, plan, r.batchRef)).toBe(true);
  expect(result).toMatchObject({
    state: "batch-result",
    entries: [
      { outcome: "error-before-dispatch" },
      { outcome: "outcome-unknown" },
      { outcome: "not-attempted" },
    ],
  });
  expect(f.executeBatchChild).toHaveBeenCalledTimes(1);
});

test("receipt snapshots and group review cannot trust a returned value if capability callback never ran", async () => {
  const f = fixture();
  const fake: SeriesAdditionBatchAccess = async () => null;
  const r = await f.batch.prepare(principal, plan, fake);
  expect(r).toMatchObject({
    state: "batch-review",
    confirmable: false,
    expiresInMs: 0,
    entries: [
      { outcome: "refused" },
      { outcome: "refused" },
      { outcome: "refused" },
    ],
  });
  expect(f.prepareBatchChild).not.toHaveBeenCalled();
});

test("the trusted access seam receives the same exact parent and deterministic child through prepare, execute and recovered receipts", async () => {
  const f = fixture();
  const captured: Parameters<SeriesAdditionBatchAccess>[2][] = [];
  const access: SeriesAdditionBatchAccess = async (source, work, child) => {
    captured.push(child);
    return f.access(source, work, child);
  };
  const reviewed = await f.batch.prepare(principal, plan, access);
  if (reviewed.state !== "batch-review") throw Error("review required");
  const expected = plan.items.map((_, i) => ({
    batchRef: reviewed.batchRef,
    planDigest: reviewed.planDigest,
    childId: seriesAdditionBatchChildId(reviewed.batchRef, plan, i),
  }));
  expect(captured).toEqual(expected);
  captured.length = 0;
  f.executeBatchChild.mockResolvedValue({ state: "not-submitted" });
  await f.batch.execute(
    principal,
    { batchRef: reviewed.batchRef, planDigest: reviewed.planDigest },
    access,
  );
  expect(captured).toEqual(expected);
  captured.length = 0;
  const recovered = fixture();
  const recoveredAccess: SeriesAdditionBatchAccess = async (
    source,
    work,
    child,
  ) => {
    captured.push(child);
    return recovered.access(source, work, child);
  };
  await recovered.batch.readReceipts(
    principal,
    { plan, batchRef: reviewed.batchRef },
    recoveredAccess,
  );
  expect(captured).toEqual(expected);
  expect(recovered.executeBatchChild).not.toHaveBeenCalled();
});
