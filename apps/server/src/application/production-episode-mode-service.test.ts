import { expect, test, vi } from "vitest";
import type {
  NativeEpisodeModeContext,
  ProductionNativeEpisodeModeAuthority,
  EpisodeMonitoringReceipt,
} from "@arrpilot/database";
import { createProductionEpisodeModeService } from "./production-episode-mode-service.js";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import {
  nativeEpisodeMonitoringPayload,
  type EpisodeMonitoringIntent,
} from "./sonarr-episode-monitoring-contract.js";
import { sonarrModeChildId } from "./sonarr-episode-mode-execution.js";
import type { VerifiedArrConnect } from "./verified-arr-status.js";
const authorities = vi.hoisted(
  () => new WeakMap<object, { context: unknown; stamp: string }>(),
);
vi.mock("@arrpilot/database", async (original) => ({
  ...(await original<typeof import("@arrpilot/database")>()),
  isProductionNativeEpisodeModeAuthority: (x: unknown) =>
    !!x && typeof x === "object" && authorities.has(x),
  productionNativeEpisodeModeContext: (x: unknown) =>
    x && typeof x === "object" ? (authorities.get(x)?.context ?? null) : null,
  productionNativeEpisodeModeStamp: (x: unknown) =>
    x && typeof x === "object" ? (authorities.get(x)?.stamp ?? null) : null,
}));
const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555",
  writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision = "a".repeat(64),
  baseUrl = "https://sonarr.lan:9443/arr/",
  address = "10.8.4.2";
const exact = { source, seriesId: 81, tvdbId: 420 };
const approval = parsePrivateArrApproval({
  version: 1,
  sources: [{ draftId: source, baseUrl, address, keySha256: "ab".repeat(32) }],
});
const query = {
  ...exact,
  strategy: "replacement",
  includeSpecials: false,
  mode: { kind: "missing-file" },
};
const denied = { state: "not-submitted" };
type Options = Parameters<typeof createProductionEpisodeModeService>[0];
type Store = Options["store"];
type ReadChannel = Awaited<ReturnType<VerifiedArrConnect>>;
type WriteChannel = Awaited<ReturnType<NonNullable<Options["monitorConnect"]>>>;
function makeAuthority(context: NativeEpisodeModeContext, stamp: string) {
  const a = {} as ProductionNativeEpisodeModeAuthority;
  authorities.set(a, { context, stamp });
  return a;
}
function fixture() {
  let qualified = true,
    enabled = true,
    lostAt = 0,
    now = 1000,
    fence = "e".repeat(64),
    rev = revision;
  const series = {
    id: 81,
    tvdbId: 420,
    monitored: true,
    monitorNewItems: "none",
    qualityProfileId: 2,
    seriesType: "standard",
    seasonFolder: true,
    path: "/private/fixture",
    seasons: [{ seasonNumber: 1, monitored: true }],
    tags: [],
  };
  const episodes = [
    {
      id: 12,
      tvdbId: 101,
      seriesId: 81,
      seasonNumber: 1,
      episodeNumber: 1,
      monitored: true,
      hasFile: true,
      episodeFileId: 21,
      airDateUtc: "2026-01-01T00:00:00Z",
    },
    {
      id: 13,
      tvdbId: 102,
      seriesId: 81,
      seasonNumber: 1,
      episodeNumber: 2,
      monitored: false,
      hasFile: false,
      episodeFileId: 0,
      airDateUtc: "2026-01-02T00:00:00Z",
    },
  ];
  const entries = new Map<
    string,
    {
      intent: EpisodeMonitoringIntent;
      expectedObservationDigest: string;
      receipt: EpisodeMonitoringReceipt;
    }
  >();
  const run = vi.fn<Store["runArrEpisodeMonitoringLedger"]>(
    async (_actor, action, raw, authority) => {
      const context = authorities.get(authority as object)?.context as
        NativeEpisodeModeContext | undefined;
      if (!context || !enabled) return { state: "denied" };
      if (action === "mode-fence")
        return context.stage === "review"
          ? { state: "mode-fence", digest: fence }
          : { state: "denied" };
      if (context.stage === "review") return { state: "denied" };
      const id = context.childId;
      if (action === "reserve") {
        if (context.stage !== "child") return { state: "denied" };
        const plan = raw as {
          intent: EpisodeMonitoringIntent;
          changedIds: number[];
          expectedObservationDigest: string;
        };
        expect(plan.intent.operationId).toBe(id);
        const receipt: EpisodeMonitoringReceipt = {
          operationId: id,
          source,
          seriesId: 81,
          tvdbId: 420,
          operation: plan.intent.operation,
          targets: plan.intent.targets,
          changedIds: plan.changedIds,
          state: "reserved",
          reason: "confirmed",
          createdAtMs: 1000,
          updatedAtMs: 1001,
          searchRequested: false,
          seriesActivationRequested: false,
        };
        entries.set(id, { ...plan, receipt });
        return { state: "reserved", receipt };
      }
      const e = entries.get(id);
      if (!e) return { state: "denied" };
      const state = (
        state: EpisodeMonitoringReceipt["state"],
        reason: string,
      ) => {
        e.receipt = { ...e.receipt, state, reason };
        return e.receipt;
      };
      if (action === "claim")
        return {
          state: "claimed",
          claimId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
          receipt: state("dispatching", "claimed"),
        };
      if (action === "admit") return { state: "admitted" };
      if (action === "settle")
        return {
          state: "recorded",
          receipt:
            (raw as { outcome: string }).outcome === "reported"
              ? state("reported", "native-reported")
              : state("outcome-unknown", "transport-unknown"),
        };
      if (action === "read") return { state: "observed", receipt: e.receipt };
      if (action === "reconcile-check")
        return {
          state: "observation-ready",
          intent: e.intent,
          expectedObservationDigest: e.expectedObservationDigest,
        };
      if (action === "reconcile")
        return {
          state: "recorded",
          receipt: state("change-observed", "change-observed"),
        };
      return { state: "denied" };
    },
  );
  const store: Store = {
    runArrEpisodeMonitoringLedger: run,
    readProductionEpisodeModeBinding: vi.fn<
      Store["readProductionEpisodeModeBinding"]
    >(async () =>
      enabled
        ? {
            id: source,
            kind: "sonarr",
            baseUrl,
            revision: rev,
            activationId,
            writeEpoch,
          }
        : null,
    ),
    readProductionEpisodeModeKey: vi.fn<Store["readProductionEpisodeModeKey"]>(
      async () => Buffer.from("fixture-key"),
    ),
  };
  const peer = () => ({
    address,
    port: 9443,
    tls: { authorized: true, identity: "sonarr.lan", protocol: "TLSv1.3" },
  });
  const response = (body: unknown, status = 200) => ({
    status,
    contentType: "application/json",
    body: Buffer.from(JSON.stringify(body)),
  });
  const exchange = vi.fn<ReadChannel["exchange"]>(async (q) => {
    if (q.path.endsWith("/system/status"))
      return response({ appName: "Sonarr", version: "4.0.20.3014" });
    if (q.path.endsWith("/series/81")) return response(series);
    if (q.path.endsWith("/episode?seriesId=81")) return response(episodes);
    throw Error("unexpected read");
  });
  const dispatch = vi.fn<WriteChannel["dispatch"]>(async (q) => {
    expect(q.path).toBe("/arr/api/v3/episode/monitor");
    const payload = nativeEpisodeMonitoringPayload.parse(q.command);
    const changed = episodes.filter((e) => payload.episodeIds.includes(e.id));
    for (const e of changed) e.monitored = payload.monitored;
    if (dispatch.mock.calls.length === lostAt) throw Error("lost after write");
    return response(changed, 202);
  });
  const service = createProductionEpisodeModeService(
    {
      store,
      approval,
      openEnvelope: () => null,
      nativeQualified: () => qualified,
      connect: async () => ({ peer, exchange, close: () => {} }),
      monitorConnect: async () => ({ peer, dispatch, close: () => {} }),
    },
    () => now,
  );
  const cap = (
    context: NativeEpisodeModeContext = {
      stage: "review",
      seriesId: 81,
      tvdbId: 420,
    },
    stamp = "grant",
  ) => ({
    actor: "owner",
    scope: "library:read monitoring:write monitoring:mode",
    authority: makeAuthority(context, stamp),
    signal: new AbortController().signal,
    stillAuthorized: vi.fn(async () => enabled),
    mintChild: vi.fn(async (child: NativeEpisodeModeContext) =>
      makeAuthority(child, stamp),
    ),
  });
  return {
    service,
    cap,
    episodes,
    series,
    run,
    dispatch,
    exchange,
    store,
    advance: () => (now += 120001),
    unqualify: () => (qualified = false),
    revoke: () => (enabled = false),
    changeFence: () => (fence = "f".repeat(64)),
    changeRevision: () => (rev = "b".repeat(64)),
    lose: (n: number) => (lostAt = n),
  };
}
const proof = (r: { reviewId: string; planDigest: string }) => ({
  ...exact,
  reviewId: r.reviewId,
  planDigest: r.planDigest,
});
function receiptContext(
  r: { reviewId: string; planDigest: string },
  step: 1 | 2,
): NativeEpisodeModeContext {
  return {
    stage: "receipt",
    seriesId: 81,
    tvdbId: 420,
    reviewId: r.reviewId,
    planDigest: r.planDigest,
    step,
    childId: sonarrModeChildId(r.reviewId, r.planDigest, step - 1)!,
  };
}
test("explicit scope, source, grant, proof and immutable child authorities protect the two-step execution", async () => {
  const f = fixture(),
    cap = f.cap();
  expect(await f.service.prepare(cap, { ...query, tvdbId: 421 })).toEqual(
    denied,
  );
  expect(
    await f.service.prepare(cap, {
      ...query,
      source: "arr-22222222-2222-4222-8222-222222222222",
    }),
  ).toEqual(denied);
  expect(f.exchange).not.toHaveBeenCalled();
  const review = await f.service.prepare(cap, query);
  if (review.state !== "episode-mode-review")
    throw Error(JSON.stringify(review));
  expect(review.steps.map((x) => x.operation)).toEqual([
    "remove-only",
    "add-only",
  ]);
  expect(
    await f.service.execute(f.cap(undefined, "foreign"), {
      ...proof(review),
      confirmedByUser: true,
    }),
  ).toEqual(denied);
  expect(
    await f.service.execute(cap, { ...proof(review), confirmedByUser: false }),
  ).toEqual(denied);
  const result = await f.service.execute(cap, {
    ...proof(review),
    confirmedByUser: true,
  });
  expect(result).toMatchObject({
    state: "mode-execution",
    finalObservation: "matched",
  });
  expect(f.episodes.map((e) => e.monitored)).toEqual([false, true]);
  expect(f.dispatch).toHaveBeenCalledTimes(2);
  expect(cap.mintChild).toHaveBeenCalledTimes(2);
  const childKeys = f.store.readProductionEpisodeModeKey as ReturnType<
    typeof vi.fn
  >;
  expect(
    childKeys.mock.calls.filter(
      (call) =>
        (
          authorities.get(call[5] as object)
            ?.context as NativeEpisodeModeContext
        )?.stage === "child",
    ),
  ).toHaveLength(2);
  expect(
    await f.service.execute(cap, { ...proof(review), confirmedByUser: true }),
  ).toEqual(denied);
  const r = await f.service.receipt(f.cap(receiptContext(review, 1)), {
    ...proof(review),
    step: 1,
  });
  expect(r).toMatchObject({
    state: "episode-mode-receipt",
    channel: "mcp",
    receipt: { state: "change-observed" },
  });
  expect(await f.service.prepare(cap, query)).toMatchObject({
    state: "already-configured",
  });
});
test("lost first response stops remaining child, only independent reconciliation records matching native observation", async () => {
  const f = fixture(),
    cap = f.cap();
  f.lose(1);
  const r = await f.service.prepare(cap, query);
  if (r.state !== "episode-mode-review") throw Error("review");
  const result = await f.service.execute(cap, {
    ...proof(r),
    confirmedByUser: true,
  });
  expect(result).toMatchObject({
    state: "mode-execution",
    finalObservation: "not-complete",
    steps: [{ outcome: "needs-reconciliation" }, { outcome: "not-attempted" }],
  });
  expect(f.dispatch).toHaveBeenCalledTimes(1);
  const receiptCap = f.cap(receiptContext(r, 1));
  expect(
    await f.service.receipt(receiptCap, { ...proof(r), step: 1 }),
  ).toMatchObject({ receipt: { state: "outcome-unknown" } });
  expect(
    await f.service.receipt(f.cap(receiptContext(r, 2)), {
      ...proof(r),
      step: 2,
    }),
  ).toEqual(denied);
  expect(
    await f.service.reconcile(receiptCap, { ...proof(r), step: 1 }),
  ).toMatchObject({ receipt: { state: "change-observed" } });
  expect(f.dispatch).toHaveBeenCalledTimes(1);
  f.revoke();
  expect(await f.service.receipt(receiptCap, { ...proof(r), step: 1 })).toEqual(
    denied,
  );
});
test("cancelled, expired, changed fence/revision and unqualified plans cannot dispatch", async () => {
  for (const action of [
    "cancel",
    "expired",
    "fence",
    "revision",
    "unqualified",
  ]) {
    const f = fixture(),
      cap = f.cap();
    const review = await f.service.prepare(cap, query);
    if (review.state !== "episode-mode-review") throw Error("review");
    if (action === "cancel")
      expect(await f.service.cancel(cap, proof(review))).toMatchObject({
        state: "review-cancelled",
      });
    if (action === "expired") f.advance();
    if (action === "fence") f.changeFence();
    if (action === "revision") f.changeRevision();
    if (action === "unqualified") f.unqualify();
    expect(
      await f.service.execute(cap, { ...proof(review), confirmedByUser: true }),
    ).toEqual(denied);
    expect(f.dispatch).not.toHaveBeenCalled();
  }
});
