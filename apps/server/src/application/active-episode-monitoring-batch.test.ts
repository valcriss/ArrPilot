import { expect, test, vi } from "vitest";
import {
  createActiveEpisodeMonitoringBatch,
  matchesEpisodeMonitoringBatchReview,
  matchesEpisodeMonitoringBatchReceipts,
  type EpisodeMonitoringBatchAccess,
} from "./active-episode-monitoring-batch.js";
import {
  episodeMonitoringBatchInput,
  episodeMonitoringBatchChildId,
  matchesEpisodeMonitoringBatchResult,
  episodeMonitoringBatchDigest,
} from "./sonarr-episode-monitoring-batch-contract.js";
import type { EpisodeMonitoringCapability } from "./active-episode-monitoring-execution.js";
const source = "arr-11111111-2222-4333-8444-555555555555",
  other = "arr-66666666-7777-4888-8999-aaaaaaaaaaaa";
const principal = {
  actor: "owner",
  scope: "web-session",
  channel: "web" as const,
};
const plan = {
  items: [
    {
      source,
      tvdbId: 401,
      seriesId: 81,
      operation: "add-only" as const,
      includeSpecials: false,
      positions: [
        { seasonNumber: 1, episodeNumber: 1 },
        { seasonNumber: 1, episodeNumber: 2 },
      ],
    },
    {
      source: other,
      tvdbId: 401,
      seriesId: 81,
      operation: "remove-only" as const,
      includeSpecials: true,
      positions: [{ seasonNumber: 0, episodeNumber: 1 }],
    },
    {
      source,
      tvdbId: 402,
      seriesId: 82,
      operation: "add-only" as const,
      includeSpecials: false,
      positions: [
        { seasonNumber: 1, episodeNumber: 1 },
        { seasonNumber: 1, episodeNumber: 2 },
      ],
    },
    {
      source,
      tvdbId: 403,
      seriesId: 83,
      operation: "remove-only" as const,
      includeSpecials: true,
      positions: [{ seasonNumber: 0, episodeNumber: 1 }],
    },
  ],
};
type Entry = (typeof plan.items)[number];
const singletonIdentity = (e: Entry) => ({
  source: e.source,
  seriesId: e.seriesId,
  tvdbId: e.tvdbId,
  operation: e.operation,
});
function fixture() {
  let now = 1000,
    allowed = true;
  const cap: EpisodeMonitoringCapability = {
    ...principal,
    sessionDigest: new Uint8Array(32),
    permission: {
      signal: new AbortController().signal,
      stillSignedIn: async () => allowed,
    },
  };
  type Execution = Parameters<typeof createActiveEpisodeMonitoringBatch>[0];
  const prepareBatchChild = vi
    .fn<Execution["prepareBatchChild"]>()
    .mockImplementation(async (_cap, raw, proof) => {
      const e = raw as Entry;
      return {
        state: "episode-monitoring-review",
        seriesMonitored: true,
        source: e.source,
        seriesId: e.seriesId,
        tvdbId: e.tvdbId,
        operation: e.operation,
        includeSpecials: e.includeSpecials,
        proof,
        expiresInMs: 120000,
        episodes: e.positions.map((p) => ({
          ...p,
          before: e.operation !== "add-only",
          after: e.operation === "add-only",
          hasFile: false,
        })),
        searchRequested: false,
        seriesActivationRequested: false,
        seasonFlagsChanged: false,
        futurePolicyChanged: false,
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
  const access: EpisodeMonitoringBatchAccess = async (_source, work) =>
    work(cap);
  const batch = createActiveEpisodeMonitoringBatch(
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
    source: e.source,
    seriesId: e.seriesId,
    tvdbId: e.tvdbId,
    operation: e.operation,
    targets: e.positions.map((p, i) => ({ ...p, id: i + 11, tvdbId: i + 101 })),
    changedIds: [11],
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
    seriesActivationRequested: false as const,
  };
}
async function review(f: ReturnType<typeof fixture>) {
  const r = await f.batch.prepare(principal, plan, f.access);
  if (r.state !== "batch-review") throw Error("review required");
  expect(matchesEpisodeMonitoringBatchReview(r, plan)).toBe(true);
  return r;
}
test("ordered group identity includes both IDs and requested flag, rejects duplicates and bounded 100 entries", () => {
  expect(episodeMonitoringBatchInput.safeParse(plan).success).toBe(true);
  expect(
    episodeMonitoringBatchInput.safeParse({
      items: [...plan.items, { ...plan.items[0]!, seriesId: 99 }],
    }).success,
  ).toBe(false);
  expect(
    episodeMonitoringBatchInput.safeParse({
      items: [...plan.items, { ...plan.items[0]!, tvdbId: 999 }],
    }).success,
  ).toBe(false);
  expect(
    episodeMonitoringBatchInput.safeParse({
      items: Array.from({ length: 101 }, (_, i) => ({
        source,
        tvdbId: i + 1,
        seriesId: i + 1,
        operation: "add-only" as const,
        includeSpecials: false,
        positions: [
          { seasonNumber: 1, episodeNumber: 1 },
          { seasonNumber: 1, episodeNumber: 2 },
        ],
      })),
    }).success,
  ).toBe(false);
  expect(
    episodeMonitoringBatchInput.safeParse({
      items: [
        {
          ...plan.items[0]!,
          positions: Array.from({ length: 100 }, (_, i) => ({
            seasonNumber: 1,
            episodeNumber: i + 1,
          })),
        },
        plan.items[1]!,
      ],
    }).success,
  ).toBe(false);
  expect(episodeMonitoringBatchDigest(plan)).not.toBe(
    episodeMonitoringBatchDigest({ items: [...plan.items].reverse() }),
  );
  expect(episodeMonitoringBatchDigest(plan)).not.toBe(
    episodeMonitoringBatchDigest({
      items: plan.items.map((e, i) =>
        i === 0 ? { ...e, operation: "remove-only" } : e,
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
      episodeMonitoringBatchChildId(r.batchRef, plan, i),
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
        episodeMonitoringBatchChildId(r.batchRef, plan, index) === q.proof,
    );
    return {
      state: "journal-result",
      result: { state: "recorded", receipt: receipt(q.proof, plan.items[i]!) },
    };
  });
  const result = await f.batch.execute(principal, confirmation, f.access);
  expect(matchesEpisodeMonitoringBatchResult(result, plan, r.batchRef)).toBe(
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
      seriesMonitored: true,
      ...singletonIdentity(plan.items[0]!),
    });
    f.prepareBatchChild.mockResolvedValueOnce({ state: "not-submitted" });
    const r = await review(f);
    f.observeBatchConfigured.mockResolvedValueOnce(true);
    const child = episodeMonitoringBatchChildId(r.batchRef, plan, 2)!;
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
    expect(matchesEpisodeMonitoringBatchResult(result, plan, r.batchRef)).toBe(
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
            state: "episode-monitoring-receipt",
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
      matchesEpisodeMonitoringBatchReceipts(snapshot, {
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
    limited: EpisodeMonitoringBatchAccess = async (s, work) =>
      s === other ? null : work(f.cap);
  const r = await f.batch.prepare(principal, plan, limited);
  if (r.state !== "batch-review") throw Error("review");
  expect(r.entries[1]!.outcome).toBe("refused");
  const child = episodeMonitoringBatchChildId(r.batchRef, plan, 0)!;
  f.executeBatchChild.mockResolvedValueOnce({
    state: "journal-result",
    result: {
      state: "recorded",
      receipt: { ...receipt(child, plan.items[0]!), seriesId: 99 },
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
    seriesMonitored: true,
    ...singletonIdentity(e as Entry),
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
  const wrong: EpisodeMonitoringBatchAccess = async (_s, work) =>
    work({ ...f.cap, actor: "wrong" });
  expect(await f.batch.prepare(principal, plan, wrong)).toMatchObject({
    confirmable: false,
    entries: plan.items.map(() => ({ outcome: "refused" })),
  });
  const throwing: EpisodeMonitoringBatchAccess = async () => {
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
            episodeMonitoringBatchChildId(r.batchRef, plan, 3)!,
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
  const accessFailure: EpisodeMonitoringBatchAccess = async (s, work) => {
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
    seriesMonitored: true,
    ...singletonIdentity(plan.items[0]!),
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
  const a2: EpisodeMonitoringBatchAccess = async (_s, work) =>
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
  expect(matchesEpisodeMonitoringBatchReview({}, plan)).toBe(false);
  expect(
    matchesEpisodeMonitoringBatchReview({ state: "not-submitted" }, plan),
  ).toBe(true);
  expect(matchesEpisodeMonitoringBatchReceipts({}, {})).toBe(false);
  expect(
    matchesEpisodeMonitoringBatchReceipts(
      { state: "not-submitted" },
      { batchRef: r.batchRef, plan },
    ),
  ).toBe(true);
});

test("configured flags do not imply effective monitoring on globally disabled series", async () => {
  const f = fixture();
  const original = f.prepareBatchChild.getMockImplementation()!;
  f.prepareBatchChild.mockImplementationOnce(async (...args) => ({
    ...(await original(...args)),
    seriesMonitored: false,
  }));
  f.prepareBatchChild.mockImplementationOnce(async (...args) => ({
    ...(await original(...args)),
    seriesMonitored: false,
  }));
  const r = await review(f);
  expect(r.entries[0]).toMatchObject({ outcome: "refused" });
  expect(r.entries[1]).toMatchObject({
    outcome: "ready",
    seriesMonitored: false,
  });
  expect(f.executeBatchChild).not.toHaveBeenCalled();
});

test("the trusted access seam receives the same exact parent and deterministic child through prepare, execute and recovered receipts", async () => {
  const f = fixture();
  const captured: Parameters<EpisodeMonitoringBatchAccess>[2][] = [];
  const access: EpisodeMonitoringBatchAccess = async (source, work, child) => {
    captured.push(child);
    return f.access(source, work, child);
  };
  const reviewed = await f.batch.prepare(principal, plan, access);
  if (reviewed.state !== "batch-review") throw Error("review required");
  const expected = plan.items.map((_, i) => ({
    batchRef: reviewed.batchRef,
    planDigest: reviewed.planDigest,
    childId: episodeMonitoringBatchChildId(reviewed.batchRef, plan, i),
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
  const recoveredAccess: EpisodeMonitoringBatchAccess = async (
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
