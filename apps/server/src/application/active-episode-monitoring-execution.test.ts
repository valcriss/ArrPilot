import { expect, test, vi } from "vitest";
import { createWebSessionToken } from "@arrpilot/security";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createActiveEpisodeMonitoringAccess } from "./active-episode-monitoring-access.js";
import { createActiveEpisodeMonitoringExecution } from "./active-episode-monitoring-execution.js";
import {
  nativeEpisodeMonitoringPayload,
  type EpisodeMonitoringIntent,
} from "./sonarr-episode-monitoring-contract.js";
import type { VerifiedArrConnect } from "./verified-arr-status.js";
import type { EpisodeMonitoringReceipt } from "@arrpilot/database";
const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555",
  writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision = "a".repeat(64),
  baseUrl = "https://sonarr.lan:9443/arr/",
  address = "10.8.4.2";
const approval = parsePrivateArrApproval({
  version: 1,
  sources: [{ draftId: source, baseUrl, address, keySha256: "ab".repeat(32) }],
});
const query = {
  source,
  seriesId: 81,
  tvdbId: 420,
  operation: "add-only",
  includeSpecials: false,
  positions: [{ seasonNumber: 1, episodeNumber: 1 }],
};
type Options = Parameters<typeof createActiveEpisodeMonitoringExecution>[0];
type Store = Options["store"];
type WriteChannel = Awaited<ReturnType<NonNullable<Options["monitorConnect"]>>>;
type ReadChannel = Awaited<ReturnType<VerifiedArrConnect>>;
const response = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: Buffer.from(JSON.stringify(body)),
});
function fixture() {
  let qualified = false,
    enabled = false,
    rev = revision,
    now = 1000,
    state: EpisodeMonitoringReceipt["state"] = "reserved",
    lost = false,
    fence = "e".repeat(64);
  let plan:
    | {
        intent: EpisodeMonitoringIntent;
        changedIds: number[];
        expectedObservationDigest: string;
      }
    | undefined;
  const token = createWebSessionToken(),
    signedIn = vi.fn(async () => true);
  const cap = {
    actor: "owner",
    scope: "web-exact-episode",
    channel: "web" as const,
    sessionDigest: token.digest,
    permission: {
      signal: new AbortController().signal,
      stillSignedIn: signedIn,
    },
  };
  const series = {
    id: 81,
    tvdbId: 420,
    monitored: true,
    monitorNewItems: "none",
    qualityProfileId: 2,
    seriesType: "standard",
    seasonFolder: true,
    path: "/fixture/series",
    seasons: [
      { seasonNumber: 1, monitored: false },
      { seasonNumber: 0, monitored: false },
    ],
    tags: [],
  };
  const episodes = [
    {
      id: 12,
      tvdbId: 101,
      seriesId: 81,
      seasonNumber: 1,
      episodeNumber: 1,
      monitored: false,
      hasFile: false,
      episodeFileId: 0,
    },
    {
      id: 13,
      tvdbId: 102,
      seriesId: 81,
      seasonNumber: 0,
      episodeNumber: 1,
      monitored: false,
      hasFile: false,
      episodeFileId: 0,
    },
  ];
  const receipt = (): EpisodeMonitoringReceipt => ({
    operationId: plan!.intent.operationId,
    source,
    seriesId: 81,
    tvdbId: 420,
    operation: plan!.intent.operation,
    targets: plan!.intent.targets,
    changedIds: plan!.changedIds,
    state,
    reason: "fixture",
    createdAtMs: 1000,
    updatedAtMs: 1001,
    searchRequested: false,
    seriesActivationRequested: false,
  });
  const run = vi.fn<Store["runArrEpisodeMonitoringLedger"]>(
    async (_actor, action, value) => {
      if (action === "mode-fence")
        return enabled
          ? { state: "mode-fence", digest: fence }
          : { state: "denied" };
      if (action === "access")
        return {
          state: "access",
          enabled,
          writeHeld: false,
          activationId,
          revision: rev,
          writeEpoch: enabled ? writeEpoch : null,
        };
      if (action === "grant") {
        enabled = true;
        return { state: "granted", activationId, writeEpoch };
      }
      if (action === "revoke") {
        enabled = false;
        return { state: "revoked" };
      }
      if (action === "undo-check")
        return enabled &&
          plan &&
          state === "change-observed" &&
          (value as { operationId: string }).operationId ===
            plan.intent.operationId
          ? {
              state: "undo-ready",
              receipt: receipt(),
              expectedObservationDigest: plan.expectedObservationDigest,
            }
          : { state: "denied" };
      if (action === "history")
        return {
          state: "history",
          source,
          entries: plan
            ? [
                {
                  actor: "owner",
                  channel: plan.intent.channel,
                  receipt: receipt(),
                  undoOf: null,
                  events: [{ observedAtMs: 1001, state, reason: "fixture" }],
                },
              ]
            : [],
          next: null,
        };
      if (action === "reserve") {
        plan = value as typeof plan;
        state = "reserved";
        return { state: "reserved", receipt: receipt() };
      }
      if (action === "claim") {
        state = "dispatching";
        return {
          state: "claimed",
          claimId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
          receipt: receipt(),
        };
      }
      if (action === "admit") return { state: "admitted" };
      if (action === "settle") {
        const v = value as { outcome: string };
        state =
          v.outcome === "reported"
            ? "reported"
            : v.outcome === "refused"
              ? "refused"
              : "outcome-unknown";
        return { state: "recorded", receipt: receipt() };
      }
      if (action === "read") return { state: "observed", receipt: receipt() };
      if (
        action === "reconcile-check" &&
        plan &&
        ["reported", "outcome-unknown"].includes(state)
      )
        return {
          state: "observation-ready",
          intent: plan.intent,
          expectedObservationDigest: plan.expectedObservationDigest,
        };
      if (action === "reconcile") {
        state = "change-observed";
        return { state: "recorded", receipt: receipt() };
      }
      return { state: "denied" };
    },
  );
  const store: Store = {
    runArrEpisodeMonitoringLedger: run,
    readActiveArrBinding: vi.fn<Store["readActiveArrBinding"]>(async () => ({
      id: source,
      kind: "sonarr",
      baseUrl,
      revision: rev,
    })),
    readActiveArrKey: vi.fn<Store["readActiveArrKey"]>(async () =>
      Buffer.from("fictional-key"),
    ),
    readActiveEpisodeMonitoringBinding: vi.fn<
      Store["readActiveEpisodeMonitoringBinding"]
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
    readActiveEpisodeMonitoringKey: vi.fn<
      Store["readActiveEpisodeMonitoringKey"]
    >(async () => Buffer.from("fictional-key")),
  };
  const peer = () => ({
    address,
    port: 9443,
    tls: { authorized: true, identity: "sonarr.lan", protocol: "TLSv1.3" },
  });
  const exchange = vi.fn<ReadChannel["exchange"]>(async (q) => {
    if (q.path.endsWith("/system/status"))
      return response({ appName: "Sonarr", version: "4.0.20.3014" });
    if (q.path.endsWith("/series/81")) return response(series);
    if (q.path.endsWith("/episode?seriesId=81")) return response(episodes);
    throw Error("Unexpected native read");
  });
  const dispatch = vi.fn<WriteChannel["dispatch"]>(async (q) => {
    expect(q.path).toBe("/arr/api/v3/episode/monitor");
    const command = nativeEpisodeMonitoringPayload.parse(q.command);
    expect(command.episodeIds).toHaveLength(1);
    const target = episodes.find((e) => e.id === command.episodeIds[0]);
    if (!target) throw Error("unexpected target");
    expect(command.monitored).toBe(!target.monitored);
    target.monitored = command.monitored;
    if (lost) throw Error("Lost response after write");
    return response([target], 202);
  });
  const options: Options = {
    store,
    approval,
    openEnvelope: () => null,
    nativeQualified: () => qualified,
    connect: async () => ({ peer, exchange, close: () => {} }),
    monitorConnect: async () => ({ peer, dispatch, close: () => {} }),
  };
  return {
    run,
    store,
    cap,
    exchange,
    dispatch,
    episodes,
    series,
    enable: () => {
      enabled = true;
    },
    revoke: () => {
      enabled = false;
    },
    qualify: () => {
      qualified = true;
    },
    setFence: (v: string) => {
      fence = v;
    },
    setRevision: (r: string) => {
      rev = r;
    },
    advance: (n: number) => {
      now += n;
    },
    lose: () => {
      lost = true;
    },
    token,
    access: createActiveEpisodeMonitoringAccess(options, () => now),
    service: createActiveEpisodeMonitoringExecution(options, () => now),
  };
}
test("explicit qualification and independent grant; position review returns no native episode IDs, path or digest; exact confirmation once", async () => {
  const f = fixture();
  expect(await f.service.prepare(f.cap, query)).toEqual({
    state: "not-submitted",
  });
  f.qualify();
  expect(await f.service.prepare(f.cap, query)).toEqual({
    state: "not-submitted",
  });
  f.enable();
  expect(
    await f.service.prepare(f.cap, {
      ...query,
      positions: [{ seasonNumber: 0, episodeNumber: 1 }],
    }),
  ).toEqual({ state: "not-submitted" });
  expect(f.exchange).not.toHaveBeenCalled();
  const review = await f.service.prepare(f.cap, query);
  expect(review).toMatchObject({
    state: "episode-monitoring-review",
    episodes: [
      {
        seasonNumber: 1,
        episodeNumber: 1,
        before: false,
        after: true,
        hasFile: false,
      },
    ],
    seriesActivationRequested: false,
    seasonFlagsChanged: false,
    futurePolicyChanged: false,
    searchRequested: false,
  });
  if (review.state !== "episode-monitoring-review")
    throw Error("expected review");
  expect(JSON.stringify(review)).not.toContain("/fixture/series");
  expect(JSON.stringify(review)).not.toContain("evidenceDigest");
  expect(review.episodes[0]).not.toHaveProperty("id");
  expect(f.dispatch).not.toHaveBeenCalled();
  for (const cap of [
    { ...f.cap, actor: "foreign" },
    { ...f.cap, scope: "another" },
    { ...f.cap, channel: "mcp" as const },
    { ...f.cap, sessionDigest: new Uint8Array(32) },
  ])
    expect(
      await f.service.execute(cap, { source, proof: review.proof }),
    ).toEqual({ state: "not-submitted" });
  expect(
    await f.service.execute(f.cap, { source, proof: review.proof }),
  ).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "change-observed" } },
  });
  expect(
    await f.service.execute(f.cap, { source, proof: review.proof }),
  ).toEqual({ state: "not-submitted" });
  expect(f.dispatch).toHaveBeenCalledOnce();
  expect(f.episodes[1]!.monitored).toBe(false);
  expect(await f.service.prepare(f.cap, query)).toMatchObject({
    state: "already-configured",
  });
});
test("stale/expired proof blocks native action, lost reply can be observed via read-only original activation after write revoke", async () => {
  const stale = fixture();
  stale.qualify();
  stale.enable();
  const r = await stale.service.prepare(stale.cap, query);
  if (r.state !== "episode-monitoring-review") throw Error("review");
  stale.series.monitored = false;
  expect(
    await stale.service.execute(stale.cap, { source, proof: r.proof }),
  ).toEqual({ state: "not-submitted" });
  expect(stale.dispatch).not.toHaveBeenCalled();
  const expired = fixture();
  expired.qualify();
  expired.enable();
  const e = await expired.service.prepare(expired.cap, query);
  if (e.state !== "episode-monitoring-review") throw Error("review");
  expired.advance(120001);
  expect(
    await expired.service.execute(expired.cap, { source, proof: e.proof }),
  ).toEqual({ state: "not-submitted" });
  expect(expired.dispatch).not.toHaveBeenCalled();
  const f = fixture();
  f.qualify();
  f.enable();
  f.lose();
  const review = await f.service.prepare(f.cap, query);
  if (review.state !== "episode-monitoring-review") throw Error("review");
  expect(
    await f.service.execute(f.cap, { source, proof: review.proof }),
  ).toMatchObject({ result: { receipt: { state: "outcome-unknown" } } });
  f.revoke();
  expect(
    await f.service.readReceipt(f.cap, { source, operationId: review.proof }),
  ).toMatchObject({ receipt: { state: "outcome-unknown" } });
  const keys = (
    f.store.readActiveEpisodeMonitoringKey as ReturnType<typeof vi.fn>
  ).mock.calls.length;
  f.setRevision("c".repeat(64));
  expect(
    await f.service.reconcileReceipt(f.cap, {
      source,
      operationId: review.proof,
    }),
  ).toEqual({ state: "not-submitted" });
  f.setRevision(revision);
  expect(
    await f.service.reconcileReceipt(f.cap, {
      source,
      operationId: review.proof,
    }),
  ).toMatchObject({ receipt: { state: "change-observed" } });
  expect(
    (f.store.readActiveEpisodeMonitoringKey as ReturnType<typeof vi.fn>).mock
      .calls.length,
  ).toBe(keys);
  expect(f.store.readActiveArrKey).toHaveBeenCalled();
  expect(f.dispatch).toHaveBeenCalledOnce();
});

test("access is an independent per-source review, qualification gated and single-use; revocation never writes native", async () => {
  const f = fixture();
  const status = {
    action: "episode-monitoring-access-status" as const,
    draftId: source,
  };
  const prepare = {
    action: "episode-monitoring-access-prepare" as const,
    draftId: source,
    enable: true,
  };
  const call = (input: Parameters<typeof f.access>[3], scope = f.cap.scope) =>
    f.access(f.cap.actor, f.token.token, scope, input, f.cap.permission);
  expect(await call(status)).toMatchObject({
    state: "episode-monitoring-access-status",
    enabled: false,
    nativeQualified: false,
  });
  expect(await call(prepare)).toEqual({ state: "stale" });
  f.qualify();
  const p = await call(prepare);
  if (p.state !== "episode-monitoring-access-preview") throw Error("review");
  expect(p.effect).toBe("allow-explicit-exact-episode-monitoring-only");
  const confirm = {
    action: "episode-monitoring-access-confirm" as const,
    draftId: source,
    enable: true,
    proof: p.proof,
  };
  expect(await call(confirm, "other-scope")).toEqual({ state: "stale" });
  expect(await call(confirm)).toEqual({
    state: "episode-monitoring-access-changed",
    enabled: true,
  });
  expect(await call(confirm)).toEqual({ state: "stale" });
  const off = await call({ ...prepare, enable: false });
  if (off.state !== "episode-monitoring-access-preview") throw Error("review");
  expect(off.effect).toBe("revoke-episode-monitoring-no-native-change");
  expect(await call({ ...confirm, enable: false, proof: off.proof })).toEqual({
    state: "episode-monitoring-access-changed",
    enabled: false,
  });
  expect(f.exchange).not.toHaveBeenCalled();
  expect(f.dispatch).not.toHaveBeenCalled();
});

test("episode undo targets only the originally changed positions and preserves a selected but already monitored special", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  f.episodes[1]!.monitored = true;
  const r = await f.service.prepare(f.cap, {
    source,
    seriesId: 81,
    tvdbId: 420,
    operation: "add-only",
    includeSpecials: true,
    positions: [
      { seasonNumber: 1, episodeNumber: 1 },
      { seasonNumber: 0, episodeNumber: 1 },
    ],
  });
  if (r.state !== "episode-monitoring-review") throw Error("review");
  expect(r.episodes).toEqual([
    {
      seasonNumber: 1,
      episodeNumber: 1,
      before: false,
      after: true,
      hasFile: false,
    },
    {
      seasonNumber: 0,
      episodeNumber: 1,
      before: true,
      after: true,
      hasFile: false,
    },
  ]);
  await f.service.execute(f.cap, { source, proof: r.proof });
  const reads = f.exchange.mock.calls.length;
  expect(
    await f.service.history(f.cap, { source, limit: 10, before: null }),
  ).toMatchObject({
    state: "episode-monitoring-history",
    entries: [
      {
        actor: "owner",
        channel: "web",
        receipt: { operationId: r.proof, changedIds: [12] },
      },
    ],
  });
  expect(f.exchange.mock.calls.length).toBe(reads);
  f.revoke();
  expect(
    await f.service.history(f.cap, { source, limit: 10, before: null }),
  ).toMatchObject({ state: "episode-monitoring-history" });
  expect(
    await f.service.prepareUndo(f.cap, { source, operationId: r.proof }),
  ).toEqual({ state: "not-submitted" });
  f.enable();
  f.series.qualityProfileId = 42;
  expect(
    await f.service.prepareUndo(f.cap, { source, operationId: r.proof }),
  ).toEqual({ state: "not-submitted" });
  f.series.qualityProfileId = 2;
  const u = await f.service.prepareUndo(f.cap, {
    source,
    operationId: r.proof,
  });
  if (u.state !== "episode-monitoring-undo-review")
    throw Error("inverse review");
  expect(u).toMatchObject({
    undoOf: r.proof,
    operation: "remove-only",
    includeSpecials: false,
    downloadCancellation: false,
    episodes: [
      {
        seasonNumber: 1,
        episodeNumber: 1,
        before: true,
        after: false,
        hasFile: false,
      },
    ],
  });
  expect(f.dispatch).toHaveBeenCalledOnce();
  expect(await f.service.execute(f.cap, { source, proof: u.proof })).toEqual({
    state: "not-submitted",
  });
  expect(
    await f.service.executeUndo(f.cap, { source, proof: u.proof }),
  ).toMatchObject({
    result: {
      receipt: {
        state: "change-observed",
        operation: "remove-only",
        changedIds: [12],
      },
    },
  });
  expect(f.dispatch).toHaveBeenCalledTimes(2);
  expect(f.episodes.map((e) => e.monitored)).toEqual([false, true]);
  expect(f.run).toHaveBeenCalledWith(
    "owner",
    "reserve",
    expect.objectContaining({
      undo: {
        originalOperationId: r.proof,
        currentObservationDigest: expect.stringMatching(/^[0-9a-f]{64}$/u),
      },
    }),
    expect.any(Uint8Array),
  );
  expect(
    await f.service.executeUndo(f.cap, { source, proof: u.proof }),
  ).toEqual({
    state: "not-submitted",
  });
});
test("a new episode or file state after inverse review invalidates it without writing", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  const r = await f.service.prepare(f.cap, {
    source,
    seriesId: 81,
    tvdbId: 420,
    operation: "add-only",
    includeSpecials: false,
    positions: [{ seasonNumber: 1, episodeNumber: 1 }],
  });
  if (r.state !== "episode-monitoring-review") throw Error("review");
  await f.service.execute(f.cap, { source, proof: r.proof });
  const u = await f.service.prepareUndo(f.cap, {
    source,
    operationId: r.proof,
  });
  if (u.state !== "episode-monitoring-undo-review")
    throw Error("inverse review");
  f.episodes[1]!.hasFile = true;
  f.episodes[1]!.episodeFileId = 90;
  expect(
    await f.service.executeUndo(f.cap, { source, proof: u.proof }),
  ).toEqual({
    state: "not-submitted",
  });
  expect(f.dispatch).toHaveBeenCalledOnce();
});

test("deterministic group child cannot be executed as singleton or inverse and rechecks configured state", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  const id = "33333333-3333-4333-8333-333333333333";
  expect(await f.service.prepareBatchChild(f.cap, query, "invalid")).toEqual({
    state: "not-submitted",
  });
  expect(await f.service.observeBatchConfigured(f.cap, query)).toBe(false);
  expect(await f.service.observeBatchConfigured(f.cap, {})).toBe(false);
  const r = await f.service.prepareBatchChild(f.cap, query, id);
  expect(r).toMatchObject({ state: "episode-monitoring-review", proof: id });
  expect(await f.service.prepareBatchChild(f.cap, query, id)).toEqual({
    state: "not-submitted",
  });
  const q = { source, proof: id };
  expect(await f.service.execute(f.cap, q)).toEqual({ state: "not-submitted" });
  expect(await f.service.executeUndo(f.cap, q)).toEqual({
    state: "not-submitted",
  });
  expect(f.dispatch).not.toHaveBeenCalled();
  expect(await f.service.executeBatchChild(f.cap, q)).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "change-observed", operationId: id } },
  });
  expect(await f.service.observeBatchConfigured(f.cap, query)).toBe(true);
  f.series.monitored = false;
  expect(await f.service.observeBatchConfigured(f.cap, query)).toBe(false);
  f.series.monitored = true;
  expect(await f.service.executeBatchChild(f.cap, q)).toEqual({
    state: "not-submitted",
  });
  const q2 = { ...query, operation: "remove-only" };
  expect(await f.service.prepareBatchChild(f.cap, q2, id)).toMatchObject({
    state: "episode-monitoring-review",
  });
  f.service.discardBatchChildren([id]);
  expect(await f.service.executeBatchChild(f.cap, q)).toEqual({
    state: "not-submitted",
  });
  expect(await f.service.prepareBatchChild(f.cap, q2, id)).toMatchObject({
    state: "episode-monitoring-review",
  });
  f.service.clearSource(source);
  expect(await f.service.executeBatchChild(f.cap, q)).toEqual({
    state: "not-submitted",
  });
  expect(f.dispatch).toHaveBeenCalledOnce();
});

const modeQuery = {
  source,
  seriesId: 81,
  tvdbId: 420,
  strategy: "replacement",
  includeSpecials: false,
  mode: { kind: "all" },
};
test("mode review is redacted, exact source/session/actor/channel-bound and one use", async () => {
  const f = fixture();
  expect(await f.service.prepareMode(f.cap, modeQuery)).toEqual({
    state: "not-submitted",
  });
  f.qualify();
  expect(await f.service.prepareMode(f.cap, modeQuery)).toEqual({
    state: "not-submitted",
  });
  f.enable();
  const result = await f.service.prepareMode(f.cap, modeQuery);
  expect(result).toMatchObject({
    state: "episode-mode-review",
    atomic: false,
    summary: { additions: 1, removals: 0, untouchedSpecials: 1 },
    changes: [
      { seasonNumber: 1, episodeNumber: 1, before: false, after: true },
    ],
    steps: [{ operation: "add-only", count: 1 }],
  });
  if (result.state !== "episode-mode-review") throw Error("expected preview");
  expect(JSON.stringify(result)).not.toContain("decisionFence");
  expect(JSON.stringify(result)).not.toContain("evidenceDigest");
  expect(result.changes[0]).not.toHaveProperty("id");
  expect(f.dispatch).not.toHaveBeenCalled();
  expect(
    await f.service.execute(f.cap, { source, proof: result.reviewId }),
  ).toEqual({ state: "not-submitted" });
  const confirm = {
    source,
    reviewId: result.reviewId,
    planDigest: result.planDigest,
    confirmedByUser: true,
  };
  for (const [cap, q] of [
    [{ ...f.cap, actor: "foreign" }, confirm],
    [{ ...f.cap, scope: "another" }, confirm],
    [{ ...f.cap, channel: "mcp" as const }, confirm],
    [{ ...f.cap, sessionDigest: new Uint8Array(32) }, confirm],
    [f.cap, { ...confirm, confirmedByUser: false }],
    [f.cap, { ...confirm, planDigest: "f".repeat(64) }],
  ] as const)
    expect(await f.service.executeMode(cap, q)).toEqual({
      state: "not-submitted",
    });
  const duplicate = await Promise.all([
    f.service.executeMode(f.cap, confirm),
    f.service.executeMode(f.cap, confirm),
  ]);
  expect(duplicate).toContainEqual({ state: "not-submitted" });
  expect(duplicate).toContainEqual(
    expect.objectContaining({
      state: "mode-execution",
      finalObservation: "matched",
      steps: [
        expect.objectContaining({
          operationId: result.steps[0]!.operationId,
          outcome: "change-observed",
        }),
      ],
    }),
  );
  expect(f.dispatch).toHaveBeenCalledOnce();
});
test("mode review denies changed fence, expired proof, cancellation and revocation without dispatch", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  f.run
    .mockImplementationOnce(async () => ({
      state: "mode-fence",
      digest: "e".repeat(64),
    }))
    .mockImplementationOnce(async () => ({
      state: "mode-fence",
      digest: "c".repeat(64),
    }));
  expect(await f.service.prepareMode(f.cap, modeQuery)).toEqual({
    state: "not-submitted",
  });
  const review = async () => {
    const r = await f.service.prepareMode(f.cap, modeQuery);
    if (r.state !== "episode-mode-review") throw Error("preview");
    return { source, reviewId: r.reviewId, planDigest: r.planDigest };
  };
  let q = await review();
  f.setFence("c".repeat(64));
  expect(
    await f.service.executeMode(f.cap, { ...q, confirmedByUser: true }),
  ).toEqual({ state: "not-submitted" });
  q = await review();
  f.advance(120001);
  expect(
    await f.service.executeMode(f.cap, { ...q, confirmedByUser: true }),
  ).toEqual({ state: "not-submitted" });
  q = await review();
  expect(await f.service.cancelMode(f.cap, q)).toMatchObject({
    state: "review-cancelled",
    reviewId: q.reviewId,
  });
  expect(
    await f.service.executeMode(f.cap, { ...q, confirmedByUser: true }),
  ).toEqual({ state: "not-submitted" });
  q = await review();
  f.service.clearSource(source);
  expect(
    await f.service.executeMode(f.cap, { ...q, confirmedByUser: true }),
  ).toEqual({ state: "not-submitted" });
  q = await review();
  f.revoke();
  expect(
    await f.service.executeMode(f.cap, { ...q, confirmedByUser: true }),
  ).toEqual({ state: "not-submitted" });
  expect(f.dispatch).not.toHaveBeenCalled();
});

test("live replacement opens one independent one-shot native transport for each exact admitted child", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  f.episodes[1]!.monitored = true;
  const q = {
    ...modeQuery,
    includeSpecials: true,
    mode: {
      kind: "custom",
      positions: [{ seasonNumber: 1, episodeNumber: 1 }],
    },
  };
  const review = await f.service.prepareMode(f.cap, q);
  if (review.state !== "episode-mode-review") throw Error("review");
  expect(review.steps.map((x) => x.operation)).toEqual([
    "remove-only",
    "add-only",
  ]);
  const result = await f.service.executeMode(f.cap, {
    source,
    reviewId: review.reviewId,
    planDigest: review.planDigest,
    confirmedByUser: true,
  });
  expect(result).toMatchObject({
    state: "mode-execution",
    finalObservation: "matched",
    steps: [{ outcome: "change-observed" }, { outcome: "change-observed" }],
  });
  expect(f.dispatch.mock.calls.map(([r]) => r.command)).toEqual([
    { episodeIds: [13], monitored: false },
    { episodeIds: [12], monitored: true },
  ]);
  expect(f.episodes.map((e) => e.monitored)).toEqual([true, false]);
});
