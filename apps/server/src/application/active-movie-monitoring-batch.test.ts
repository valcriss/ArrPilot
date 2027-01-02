import { expect, test, vi } from "vitest";
import {
  createActiveMovieMonitoringBatch,
  matchesMovieMonitoringBatchReview,
  matchesMovieMonitoringBatchReceipts,
  type MovieMonitoringBatchAccess,
} from "./active-movie-monitoring-batch.js";
import {
  movieMonitoringBatchInput,
  movieMonitoringBatchChildId,
  matchesMovieMonitoringBatchResult,
  movieMonitoringBatchDigest,
} from "./radarr-movie-monitoring-batch-contract.js";
import type { MovieMonitoringCapability } from "./active-movie-monitoring-execution.js";
const source = "arr-11111111-2222-4333-8444-555555555555",
  other = "arr-66666666-7777-4888-8999-aaaaaaaaaaaa";
const principal = {
  actor: "owner",
  scope: "web-session",
  channel: "web" as const,
};
const plan = {
  items: [
    { source, tmdbId: 401, nativeMovieId: 81, monitored: true },
    { source: other, tmdbId: 401, nativeMovieId: 81, monitored: false },
    { source, tmdbId: 402, nativeMovieId: 82, monitored: true },
    { source, tmdbId: 403, nativeMovieId: 83, monitored: false },
  ],
};
type Entry = (typeof plan.items)[number];
function fixture() {
  let now = 1000,
    allowed = true;
  const cap: MovieMonitoringCapability = {
    ...principal,
    sessionDigest: new Uint8Array(32),
    permission: {
      signal: new AbortController().signal,
      stillSignedIn: async () => allowed,
    },
  };
  type Execution = Parameters<typeof createActiveMovieMonitoringBatch>[0];
  const prepareBatchChild = vi
    .fn<Execution["prepareBatchChild"]>()
    .mockImplementation(async (_cap, raw, proof) => {
      const e = raw as Entry;
      return {
        state: "movie-monitoring-review",
        source: e.source,
        nativeMovieId: e.nativeMovieId,
        tmdbId: e.tmdbId,
        title: "Fiction",
        year: 2025,
        proof,
        expiresInMs: 120000,
        before: !e.monitored,
        after: e.monitored,
        hasFile: false,
        futureAutomaticSearchPossible: e.monitored,
        searchRequested: false,
        otherSettingsChanged: false,
        authorization: "confirmation-required",
      };
    });
  const executeBatchChild = vi.fn<Execution["executeBatchChild"]>();
  const discardBatchChildren = vi.fn<Execution["discardBatchChildren"]>();
  const observeBatchConfigured = vi
    .fn<Execution["observeBatchConfigured"]>()
    .mockResolvedValue(false);
  const readReceipt = vi
    .fn<Execution["readReceipt"]>()
    .mockResolvedValue({ state: "not-submitted" });
  const access: MovieMonitoringBatchAccess = async (_source, work) => work(cap);
  const batch = createActiveMovieMonitoringBatch(
    {
      prepareBatchChild,
      executeBatchChild,
      discardBatchChildren,
      observeBatchConfigured,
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
    observeBatchConfigured,
    readReceipt,
    advance: (ms: number) => {
      now += ms;
    },
    revoke: () => {
      allowed = false;
    },
  };
}
function receipt(
  operationId: string,
  e: Entry,
  state: "change-observed" | "reported" | "outcome-unknown" = "change-observed",
) {
  return {
    operationId,
    ...e,
    channel: "web" as const,
    beforeMonitored: !e.monitored,
    state,
    reason:
      state === "change-observed"
        ? "change-observed"
        : state === "reported"
          ? "native-reported"
          : "transport-unknown",
    createdAtMs: 1000,
    updatedAtMs: 1001,
    searchRequested: false as const,
    download: "not-verified" as const,
  };
}
async function review(f: ReturnType<typeof fixture>) {
  const r = await f.batch.prepare(principal, plan, f.access);
  if (r.state !== "batch-review") throw Error("review required");
  expect(matchesMovieMonitoringBatchReview(r, plan)).toBe(true);
  return r;
}
test("ordered group identity includes both IDs and requested flag, rejects duplicates and bounded 100 entries", () => {
  expect(movieMonitoringBatchInput.safeParse(plan).success).toBe(true);
  expect(
    movieMonitoringBatchInput.safeParse({
      items: [...plan.items, { ...plan.items[0]!, nativeMovieId: 99 }],
    }).success,
  ).toBe(false);
  expect(
    movieMonitoringBatchInput.safeParse({
      items: [...plan.items, { ...plan.items[0]!, tmdbId: 999 }],
    }).success,
  ).toBe(false);
  expect(
    movieMonitoringBatchInput.safeParse({
      items: Array.from({ length: 101 }, (_, i) => ({
        source,
        tmdbId: i + 1,
        nativeMovieId: i + 1,
        monitored: true,
      })),
    }).success,
  ).toBe(false);
  expect(movieMonitoringBatchDigest(plan)).not.toBe(
    movieMonitoringBatchDigest({ items: [...plan.items].reverse() }),
  );
  expect(movieMonitoringBatchDigest(plan)).not.toBe(
    movieMonitoringBatchDigest({
      items: plan.items.map((e, i) =>
        i === 0 ? { ...e, monitored: !e.monitored } : e,
      ),
    }),
  );
});
test("one explicit review and confirmation across sources, hidden children, exact ordered receipts, no replay", async () => {
  const f = fixture(),
    r = await review(f);
  expect(r.confirmable).toBe(true);
  expect(r.entries.every((e) => !("proof" in e))).toBe(true);
  expect(f.executeBatchChild).not.toHaveBeenCalled();
  expect(f.prepareBatchChild.mock.calls.map(([, e, id]) => [e, id])).toEqual(
    plan.items.map((e, i) => [
      e,
      movieMonitoringBatchChildId(r.batchRef, plan, i),
    ]),
  );
  const confirmation = { batchRef: r.batchRef, planDigest: r.planDigest };
  expect(
    await f.batch.execute(
      { ...principal, actor: "foreign" },
      confirmation,
      f.access,
    ),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.batch.execute(
      principal,
      { ...confirmation, planDigest: "0".repeat(64) },
      f.access,
    ),
  ).toEqual({ state: "not-submitted" });
  f.executeBatchChild.mockImplementation(async (_cap, raw) => {
    const q = raw as { proof: string };
    const i = plan.items.findIndex(
      (_, index) =>
        movieMonitoringBatchChildId(r.batchRef, plan, index) === q.proof,
    );
    return {
      state: "journal-result",
      result: { state: "recorded", receipt: receipt(q.proof, plan.items[i]!) },
    };
  });
  const result = await f.batch.execute(principal, confirmation, f.access);
  expect(matchesMovieMonitoringBatchResult(result, plan, r.batchRef)).toBe(
    true,
  );
  expect(result).toMatchObject({
    state: "batch-result",
    entries: plan.items.map((e) => ({
      ...e,
      outcome: "change-observed",
      searchRequested: false,
      download: "not-verified",
    })),
  });
  expect(await f.batch.execute(principal, confirmation, f.access)).toEqual({
    state: "not-submitted",
  });
  expect(f.executeBatchChild).toHaveBeenCalledTimes(4);
});
test.each(["reported", "outcome-unknown"] as const)(
  "known configuration is reobserved, %s stops remaining children, durable receipts recover without writes",
  async (state) => {
    const f = fixture();
    f.prepareBatchChild.mockResolvedValueOnce({
      state: "already-configured",
      ...plan.items[0]!,
    });
    f.prepareBatchChild.mockResolvedValueOnce({ state: "not-submitted" });
    const r = await review(f);
    f.observeBatchConfigured.mockResolvedValueOnce(true);
    const child = movieMonitoringBatchChildId(r.batchRef, plan, 2)!;
    f.executeBatchChild.mockResolvedValueOnce({
      state: "journal-result",
      result: {
        state: "recorded",
        receipt: receipt(child, plan.items[2]!, state),
      },
    });
    const result = await f.batch.execute(
      principal,
      { batchRef: r.batchRef, planDigest: r.planDigest },
      f.access,
    );
    expect(matchesMovieMonitoringBatchResult(result, plan, r.batchRef)).toBe(
      true,
    );
    expect(result).toMatchObject({
      entries: [
        { outcome: "already-configured" },
        { outcome: "refused" },
        { outcome: state },
        { outcome: "not-attempted" },
      ],
    });
    expect(f.executeBatchChild).toHaveBeenCalledOnce();
    const recovered = fixture();
    recovered.readReceipt.mockImplementation(async (_cap, raw) => {
      const q = raw as { operationId: string };
      return q.operationId === child
        ? {
            state: "movie-monitoring-receipt",
            receipt: receipt(child, plan.items[2]!, state),
          }
        : { state: "not-submitted" };
    });
    const snapshot = await recovered.batch.readReceipts(
      principal,
      { batchRef: r.batchRef, plan },
      recovered.access,
    );
    expect(
      matchesMovieMonitoringBatchReceipts(snapshot, {
        batchRef: r.batchRef,
        plan,
      }),
    ).toBe(true);
    expect(snapshot).toMatchObject({
      entries: [
        { state: "not-visible" },
        { state: "not-visible" },
        { state: "visible", receipt: { state } },
        { state: "not-visible" },
      ],
      absence: "not-established",
    });
    expect(recovered.executeBatchChild).not.toHaveBeenCalled();
  },
);
test("draft replacement, expiry, cancellation and authorization withdrawal prevent dispatch", async () => {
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
  expect(
    f.batch.cancel(principal, {
      batchRef: second.batchRef,
      planDigest: second.planDigest,
    }),
  ).toEqual({ state: "batch-cancelled", batchRef: second.batchRef });
  expect(
    await f.batch.execute(
      principal,
      { batchRef: second.batchRef, planDigest: second.planDigest },
      f.access,
    ),
  ).toEqual({ state: "not-submitted" });
  const third = await review(f);
  f.advance(120001);
  expect(
    await f.batch.execute(
      principal,
      { batchRef: third.batchRef, planDigest: third.planDigest },
      f.access,
    ),
  ).toEqual({ state: "not-submitted" });
  const fourth = await review(f);
  f.revoke();
  expect(
    await f.batch.execute(
      principal,
      { batchRef: fourth.batchRef, planDigest: fourth.planDigest },
      f.access,
    ),
  ).toMatchObject({ entries: plan.items.map(() => ({ outcome: "refused" })) });
  expect(f.executeBatchChild).not.toHaveBeenCalled();
});
test("source denial, malformed child receipt or thrown write never becomes a success", async () => {
  const f = fixture(),
    limited: MovieMonitoringBatchAccess = async (s, work) =>
      s === other ? null : work(f.cap);
  const r = await f.batch.prepare(principal, plan, limited);
  if (r.state !== "batch-review") throw Error("review");
  expect(r.entries[1]!.outcome).toBe("refused");
  const child = movieMonitoringBatchChildId(r.batchRef, plan, 0)!;
  f.executeBatchChild.mockResolvedValueOnce({
    state: "journal-result",
    result: {
      state: "recorded",
      receipt: { ...receipt(child, plan.items[0]!), nativeMovieId: 99 },
    },
  });
  expect(
    await f.batch.execute(
      principal,
      { batchRef: r.batchRef, planDigest: r.planDigest },
      limited,
    ),
  ).toMatchObject({
    entries: [
      { outcome: "outcome-unknown" },
      { outcome: "not-attempted" },
      { outcome: "not-attempted" },
      { outcome: "not-attempted" },
    ],
  });
  expect(f.executeBatchChild).toHaveBeenCalledOnce();
});

test("all configured, no access, wrong principal, and expired review cannot create confirmable group", async () => {
  const f = fixture();
  expect(await f.batch.prepare(principal, { items: [] }, f.access)).toEqual({
    state: "not-submitted",
  });
  expect(
    await f.batch.prepare({ ...principal, actor: "" }, plan, f.access),
  ).toEqual({ state: "not-submitted" });
  f.prepareBatchChild.mockImplementation(async (_c, e) => ({
    state: "already-configured",
    ...(e as Entry),
  }));
  const all = await review(f);
  expect(all.confirmable).toBe(false);
  expect(all.expiresInMs).toBe(0);
  expect(
    await f.batch.execute(
      principal,
      { batchRef: all.batchRef, planDigest: all.planDigest },
      f.access,
    ),
  ).toEqual({ state: "not-submitted" });
  const wrong: MovieMonitoringBatchAccess = async (_s, work) =>
    work({ ...f.cap, actor: "wrong" });
  expect(await f.batch.prepare(principal, plan, wrong)).toMatchObject({
    confirmable: false,
    entries: plan.items.map(() => ({ outcome: "refused" })),
  });
  const throwing: MovieMonitoringBatchAccess = async () => {
    throw Error("unavailable");
  };
  expect(await f.batch.prepare(principal, plan, throwing)).toMatchObject({
    confirmable: false,
    entries: plan.items.map(() => ({ outcome: "refused" })),
  });
  const g = fixture(),
    original = g.prepareBatchChild.getMockImplementation()!;
  g.prepareBatchChild.mockImplementationOnce(async (...args) => {
    const r = await original(...args);
    g.advance(120001);
    return r;
  });
  expect(await g.batch.prepare(principal, plan, g.access)).toMatchObject({
    confirmable: false,
    entries: [
      { outcome: "refused" },
      { outcome: "not-attempted" },
      { outcome: "not-attempted" },
      { outcome: "not-attempted" },
    ],
  });
  expect(g.discardBatchChildren).toHaveBeenCalledOnce();
});
test("independent refusals and errors before dispatch continue; no receipt or source capability is invented", async () => {
  const f = fixture(),
    r = await review(f),
    q = { batchRef: r.batchRef, planDigest: r.planDigest };
  f.executeBatchChild
    .mockResolvedValueOnce({ state: "not-submitted" })
    .mockResolvedValueOnce({
      state: "journal-result",
      result: { state: "unavailable" },
    })
    .mockResolvedValueOnce({
      state: "journal-result",
      result: { state: "conflict" },
    })
    .mockResolvedValueOnce({
      state: "journal-result",
      result: {
        state: "recorded",
        receipt: {
          ...receipt(
            movieMonitoringBatchChildId(r.batchRef, plan, 3)!,
            plan.items[3]!,
          ),
          state: "refused",
          reason: "preflight-refused",
        },
      },
    });
  expect(await f.batch.execute(principal, q, f.access)).toMatchObject({
    entries: [
      { outcome: "refused" },
      { outcome: "error-before-dispatch" },
      { outcome: "refused" },
      { outcome: "refused" },
    ],
  });
  const g = fixture(),
    r2 = await review(g);
  const accessFailure: MovieMonitoringBatchAccess = async (s, work) => {
    if (s === other) throw Error("before callback");
    return work(g.cap);
  };
  g.executeBatchChild.mockResolvedValue({ state: "not-submitted" });
  expect(
    await g.batch.execute(
      principal,
      { batchRef: r2.batchRef, planDigest: r2.planDigest },
      accessFailure,
    ),
  ).toMatchObject({
    entries: [
      { outcome: "refused" },
      { outcome: "error-before-dispatch" },
      { outcome: "refused" },
      { outcome: "refused" },
    ],
  });
});
test("expiry mid-execution stops tail, stale already-configured is refused, no additional dispatch", async () => {
  const f = fixture();
  f.prepareBatchChild.mockResolvedValueOnce({
    state: "already-configured",
    ...plan.items[0]!,
  });
  const r = await review(f);
  f.observeBatchConfigured.mockResolvedValueOnce(false);
  f.executeBatchChild.mockImplementationOnce(async () => {
    f.advance(60001);
    return { state: "not-submitted" };
  });
  expect(
    await f.batch.execute(
      principal,
      { batchRef: r.batchRef, planDigest: r.planDigest },
      f.access,
    ),
  ).toMatchObject({
    entries: [
      { outcome: "refused" },
      { outcome: "refused" },
      { outcome: "not-attempted" },
      { outcome: "not-attempted" },
    ],
  });
  expect(f.executeBatchChild).toHaveBeenCalledOnce();
});
test("bounded parent groups isolate principals and source removal discards child proofs", async () => {
  const f = fixture(),
    r = await review(f);
  const second = { ...principal, actor: "second" };
  const a2: MovieMonitoringBatchAccess = async (_s, work) =>
    work({ ...f.cap, actor: second.actor });
  const s = await f.batch.prepare(second, plan, a2);
  expect(s.state).toBe("batch-review");
  const third = { ...principal, actor: "third" };
  expect(
    await f.batch.prepare(third, plan, async (_s, w) =>
      w({ ...f.cap, actor: third.actor }),
    ),
  ).toEqual({ state: "not-submitted" });
  expect(
    f.batch.cancel(second, { batchRef: r.batchRef, planDigest: r.planDigest }),
  ).toEqual({ state: "not-submitted" });
  expect(f.batch.cancel(principal, {})).toEqual({ state: "not-submitted" });
  f.batch.clearSource("arr-00000000-0000-0000-0000-000000000001");
  expect(f.discardBatchChildren).not.toHaveBeenCalled();
  f.batch.clearSource(source);
  expect(f.discardBatchChildren).toHaveBeenCalledTimes(2);
  expect(
    await f.batch.execute(
      principal,
      { batchRef: r.batchRef, planDigest: r.planDigest },
      f.access,
    ),
  ).toEqual({ state: "not-submitted" });
  expect(await f.batch.readReceipts(principal, {}, f.access)).toEqual({
    state: "not-submitted",
  });
  expect(matchesMovieMonitoringBatchReview({}, plan)).toBe(false);
  expect(
    matchesMovieMonitoringBatchReview({ state: "not-submitted" }, plan),
  ).toBe(true);
  expect(matchesMovieMonitoringBatchReceipts({}, {})).toBe(false);
  expect(
    matchesMovieMonitoringBatchReceipts(
      { state: "not-submitted" },
      { batchRef: r.batchRef, plan },
    ),
  ).toBe(true);
});

test("bounded group child retains exact custom role proof inside deadline; wrong source-bound principal cannot confirm", async () => {
  const f = fixture();
  const customRead = {
    sessionDigest: f.cap.sessionDigest,
    roleKey: "custom:monitor",
    roleRevision: 2,
    assignmentRevision: 3,
    permissions: ["library:read", "movie:monitor"] as const,
  };
  const sourcePrincipal = {
    ...principal,
    scope: JSON.stringify([principal.scope, source, "movie-monitoring-group"]),
  };
  const selected = {
    items: plan.items.filter((i) => i.source === source).slice(0, 2),
  };
  const access: MovieMonitoringBatchAccess = async (id, work) =>
    id === source
      ? work({
          ...f.cap,
          ...sourcePrincipal,
          permission: { ...f.cap.permission, customRead },
        })
      : null;
  const r = await f.batch.prepare(sourcePrincipal, selected, access);
  if (r.state !== "batch-review") throw Error("review required");
  expect(r.confirmable).toBe(true);
  for (const [cap] of f.prepareBatchChild.mock.calls)
    expect(cap.permission.customRead).toBe(customRead);
  const ref = { batchRef: r.batchRef, planDigest: r.planDigest };
  expect(
    await f.batch.execute(
      {
        ...sourcePrincipal,
        scope: JSON.stringify([
          principal.scope,
          other,
          "movie-monitoring-group",
        ]),
      },
      ref,
      access,
    ),
  ).toEqual({ state: "not-submitted" });
  expect(f.executeBatchChild).not.toHaveBeenCalled();
  f.executeBatchChild.mockImplementation(async (cap, raw) => {
    expect(cap.permission.customRead).toBe(customRead);
    const q = raw as { proof: string };
    const idx = selected.items.findIndex(
      (_, n) =>
        movieMonitoringBatchChildId(ref.batchRef, selected, n) === q.proof,
    );
    return {
      state: "journal-result",
      result: {
        state: "recorded",
        receipt: receipt(q.proof, selected.items[idx]!),
      },
    };
  });
  const result = await f.batch.execute(sourcePrincipal, ref, access);
  expect(result).toMatchObject({
    state: "batch-result",
    entries: [{ outcome: "change-observed" }, { outcome: "change-observed" }],
  });
  expect(f.executeBatchChild).toHaveBeenCalledTimes(2);
});

test("the trusted access seam receives the same exact parent and deterministic child through prepare, execute and recovered receipts", async () => {
  const f = fixture();
  const captured: Parameters<MovieMonitoringBatchAccess>[2][] = [];
  const access: MovieMonitoringBatchAccess = async (source, work, child) => {
    captured.push(child);
    return f.access(source, work, child);
  };
  const reviewed = await f.batch.prepare(principal, plan, access);
  if (reviewed.state !== "batch-review") throw Error("review required");
  const expected = plan.items.map((_, i) => ({
    batchRef: reviewed.batchRef,
    planDigest: reviewed.planDigest,
    childId: movieMonitoringBatchChildId(reviewed.batchRef, plan, i),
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
  const recoveredAccess: MovieMonitoringBatchAccess = async (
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
