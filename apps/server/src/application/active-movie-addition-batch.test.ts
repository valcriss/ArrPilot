import { expect, test, vi } from "vitest";
import {
  createActiveMovieAdditionBatch,
  matchesMovieAdditionBatchReceipts,
  matchesMovieAdditionBatchReview,
  type MovieAdditionBatchAccess,
} from "./active-movie-addition-batch.js";
import {
  movieAdditionBatchChildId,
  matchesMovieAdditionBatchResult,
} from "./radarr-movie-addition-batch-contract.js";
import type { MovieAdditionCapability } from "./active-movie-addition-execution.js";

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
  minimumAvailability: "released" as const,
  mode: "unmonitored" as const,
};
const plan = {
  items: [
    { source, tmdbId: 401, selection },
    {
      source: other,
      tmdbId: 401,
      selection: { ...selection, mode: "automatic-search" as const },
    },
    { source, tmdbId: 402, selection },
  ],
};
type Entry = (typeof plan.items)[number];
function fixture() {
  let now = 1000;
  let allowed = true;
  const cap: MovieAdditionCapability = {
    ...principal,
    sessionDigest: new Uint8Array(32),
    permission: {
      signal: new AbortController().signal,
      stillSignedIn: async () => allowed,
    },
  };
  type Execution = Parameters<typeof createActiveMovieAdditionBatch>[0];
  const prepareBatchChild = vi
    .fn<Execution["prepareBatchChild"]>()
    .mockImplementation(async (_cap, raw, proof) => {
      const e = raw as Entry;
      return {
        state: "movie-addition-review",
        source: e.source,
        tmdbId: e.tmdbId,
        proof,
        expiresInMs: 120000,
        movie: { title: "Fiction", year: 2025 },
        settings: {
          profile: { id: e.selection.profileId, label: "HD" },
          folder: { id: e.selection.folderId, label: "Films" },
          tags: e.selection.tagIds.map((id) => ({ id, label: "Tag" })),
          minimumAvailability: e.selection.minimumAvailability,
          mode: e.selection.mode,
          monitored: e.selection.mode !== "unmonitored",
          searchRequested: e.selection.mode === "automatic-search",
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
  const access: MovieAdditionBatchAccess = async (_source, work) => work(cap);
  const batch = createActiveMovieAdditionBatch(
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
function receipt(operationId: string, e: Entry, nativeMovieId: number) {
  return {
    operationId,
    source: e.source,
    tmdbId: e.tmdbId,
    state: "accepted" as const,
    reason: "native-accepted" as const,
    nativeMovieId,
    createdAtMs: 1000,
    updatedAtMs: 1001,
    searchRequested: e.selection.mode === "automatic-search",
    download: "not-verified" as const,
  };
}
async function review(f: ReturnType<typeof fixture>) {
  const r = await f.batch.prepare(principal, plan, f.access);
  expect(r.state).toBe("batch-review");
  if (r.state !== "batch-review") throw Error("review required");
  expect(matchesMovieAdditionBatchReview(r, plan)).toBe(true);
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
      movieAdditionBatchChildId(r.batchRef, plan, i),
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
        movieAdditionBatchChildId(r.batchRef, plan, index) === q.proof,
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
  expect(matchesMovieAdditionBatchResult(result, plan, r.batchRef)).toBe(true);
  expect(result).toMatchObject({
    state: "batch-result",
    entries: [
      { outcome: "accepted", searchRequested: false, nativeMovieId: 10 },
      { outcome: "accepted", searchRequested: true, nativeMovieId: 11 },
      { outcome: "accepted", searchRequested: false, nativeMovieId: 12 },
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
    state: "movie-addition-existing",
    source,
    tmdbId: 401,
    nativeMovieId: 21,
  });
  const r = await review(f);
  expect(r.entries[0]).toEqual({
    source,
    tmdbId: 401,
    outcome: "already-registered",
    nativeMovieId: 21,
  });
  f.observeBatchExisting.mockResolvedValueOnce(21);
  f.executeBatchChild.mockResolvedValueOnce({ state: "needs-reconciliation" });
  const result = await f.batch.execute(
    principal,
    { batchRef: r.batchRef, planDigest: r.planDigest },
    f.access,
  );
  expect(matchesMovieAdditionBatchResult(result, plan, r.batchRef)).toBe(true);
  expect(result).toMatchObject({
    state: "batch-result",
    entries: [
      { outcome: "already-registered", nativeMovieId: 21 },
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
  const limited: MovieAdditionBatchAccess = async (id, work) =>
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
  const child = movieAdditionBatchChildId(r.batchRef, plan, 0)!;
  f.readReceipt.mockResolvedValueOnce({
    state: "movie-addition-receipt",
    receipt: receipt(child, plan.items[0]!, 21),
  });
  const snapshot = await f.batch.readReceipts(
    principal,
    { batchRef: r.batchRef, plan },
    f.access,
  );
  expect(
    matchesMovieAdditionBatchReceipts(snapshot, { batchRef: r.batchRef, plan }),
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
  const flaky: MovieAdditionBatchAccess = async (_source, work) => {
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
  expect(matchesMovieAdditionBatchResult(result, plan, r.batchRef)).toBe(true);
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
  const fake: MovieAdditionBatchAccess = async () => null;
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
  const captured: Parameters<MovieAdditionBatchAccess>[2][] = [];
  const access: MovieAdditionBatchAccess = async (source, work, child) => {
    captured.push(child);
    return f.access(source, work, child);
  };
  const reviewed = await f.batch.prepare(principal, plan, access);
  if (reviewed.state !== "batch-review") throw Error("review required");
  const expected = plan.items.map((_, i) => ({
    batchRef: reviewed.batchRef,
    planDigest: reviewed.planDigest,
    childId: movieAdditionBatchChildId(reviewed.batchRef, plan, i),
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
  const recoveredAccess: MovieAdditionBatchAccess = async (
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
