import { createLocalMcpAdminConsentCatalogue } from "./local-mcp-private-arr.js";
import type { AuthInfo } from "@modelcontextprotocol/server";
import {
  activeArrInput,
  createActiveArrConnections,
} from "./active-arr-connection.js";
import { expect, test, vi } from "vitest";
const productionPolicyAuth = vi.hoisted(() =>
  Object.freeze({ kind: "production-native-policy" }),
);
const otherPolicyAuth = vi.hoisted(() =>
  Object.freeze({ kind: "production-native-policy", other: true }),
);
vi.mock("@arrpilot/database", async (original) => ({
  ...(await original<typeof import("@arrpilot/database")>()),
  isProductionNativePolicyAuthority: (v: unknown) =>
    v === productionPolicyAuth || v === otherPolicyAuth,
  productionNativePolicyStamp: (v: unknown) =>
    v === productionPolicyAuth
      ? "original-grant"
      : v === otherPolicyAuth
        ? "foreign-grant"
        : null,
}));
import type { ProductionNativePolicyCapability } from "./native-policy-credential.js";

import { createWebSessionToken } from "@arrpilot/security";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createActiveSeasonMonitoringPolicyAccess } from "./active-season-monitoring-policy-access.js";
import { createActiveSeasonMonitoringPolicyExecution } from "./active-season-monitoring-policy-execution.js";
import type { SonarrSeasonMonitoringPolicyIntent } from "./sonarr-season-monitoring-policy-contract.js";
import type { VerifiedArrConnect } from "./verified-arr-status.js";
import type { SeasonMonitoringPolicyReceipt } from "@arrpilot/database";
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
  change: { seasonNumber: 1, monitored: true, includeSpecials: false },
};
type Options = Parameters<
  typeof createActiveSeasonMonitoringPolicyExecution
>[0];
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
    state: SeasonMonitoringPolicyReceipt["state"] = "reserved",
    lost = false;
  let plan:
    | {
        intent: SonarrSeasonMonitoringPolicyIntent;
        beforeEnabled: boolean;
        expectedObservationDigest: string;
      }
    | undefined;
  const token = createWebSessionToken(),
    signedIn = vi.fn(async () => true);
  const cap = {
    actor: "owner",
    scope: "web-exact-season-policy",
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
  const receipt = (): SeasonMonitoringPolicyReceipt => ({
    operationId: plan!.intent.operationId,
    source,
    seriesId: 81,
    tvdbId: 420,
    seasonNumber: plan!.intent.change.seasonNumber,
    beforeEnabled: plan!.beforeEnabled,
    enabled: plan!.intent.change.monitored,
    channel: plan!.intent.channel,
    state,
    reason:
      state === "change-observed"
        ? "change-observed"
        : state === "reported"
          ? "native-reported"
          : state === "outcome-unknown"
            ? "transport-unknown"
            : "confirmed",
    createdAtMs: 1000,
    updatedAtMs: 1001,
    searchRequested: false,
    download: "not-verified",
  });
  const run = vi.fn<Store["runArrSeasonMonitoringPolicyLedger"]>(
    async (_actor, action, value) => {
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
                  receipt: receipt(),
                  undoOf: null,
                  events: [
                    { observedAtMs: 1001, state, reason: receipt().reason },
                  ],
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
    runArrSeasonMonitoringPolicyLedger: run,
    readActiveArrBinding: vi.fn<Store["readActiveArrBinding"]>(async () => ({
      id: source,
      kind: "sonarr",
      baseUrl,
      revision: rev,
    })),
    readActiveArrKey: vi.fn<Store["readActiveArrKey"]>(async () =>
      Buffer.from("fictional-key"),
    ),
    readActiveSeasonMonitoringPolicyBinding: vi.fn<
      Store["readActiveSeasonMonitoringPolicyBinding"]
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
    readActiveSeasonMonitoringPolicyKey: vi.fn<
      Store["readActiveSeasonMonitoringPolicyKey"]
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
    expect(q.path).toBe("/arr/api/v3/seasonpass");
    const expected = plan!.intent.change;
    expect(q.command).toEqual({
      series: [
        {
          id: 81,
          seasons: [
            {
              seasonNumber: expected.seasonNumber,
              monitored: expected.monitored,
            },
          ],
        },
      ],
    });
    series.seasons.find(
      (v) => v.seasonNumber === expected.seasonNumber,
    )!.monitored = expected.monitored;
    if (lost) throw Error("Lost response after write");
    return response({}, 202);
  });
  const options: Options = {
    store,
    approval,
    openEnvelope: () => null,
    nativeQualified: () => qualified,
    connect: async () => ({ peer, exchange, close: () => {} }),
    monitorConnect: async () => ({ peer, dispatch, close: () => {} }),
  };
  const route = createActiveArrConnections({
    approval,
    openEnvelope: options.openEnvelope,
    store: store as unknown as Parameters<
      typeof createActiveArrConnections
    >[0]["store"],
    connect: options.connect!,
    seasonPolicyConnect: options.monitorConnect!,
  });
  const web = (input: unknown, session = token.token) =>
    route(
      cap.actor,
      session,
      cap.scope,
      activeArrInput.parse(input),
      cap.permission,
    );
  return {
    options,
    web,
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
    access: createActiveSeasonMonitoringPolicyAccess(options, () => now),
    service: createActiveSeasonMonitoringPolicyExecution(options, () => now),
  };
}

test("season policy is independently gated, explicit review is bound to the exact session, one POST and exact GET result", async () => {
  const f = fixture();
  expect(await f.service.prepare(f.cap, query)).toEqual({
    state: "not-submitted",
  });
  f.qualify();
  expect(await f.service.inspect(f.cap, query)).toEqual({
    state: "not-submitted",
  });
  f.enable();
  expect(
    await f.service.prepare(f.cap, {
      ...query,
      change: {
        seasonNumber: 1,
        monitored: true,
        includeSpecials: false,
        monitorNewItems: "all",
      },
    }),
  ).toEqual({ state: "not-submitted" });
  const review = await f.service.prepare(f.cap, query);
  expect(review).toMatchObject({
    state: "season-policy-review",
    before: {
      seriesMonitored: true,
      monitorNewItems: "none",
      seasonConfigured: false,
      seasonNumber: 1,
    },
    after: {
      seriesMonitored: true,
      monitorNewItems: "none",
      seasonConfigured: true,
      seasonNumber: 1,
    },
    episodeFlagsChanged: false,
    seriesFlagChanged: false,
    futureSeasonPolicyChanged: false,
    fileMoveRequested: false,
    searchRequested: false,
  });
  if (review.state !== "season-policy-review") throw Error("review");
  expect(JSON.stringify(review)).not.toContain("/fixture/series");
  expect(f.dispatch).not.toHaveBeenCalled();
  for (const cap of [
    { ...f.cap, actor: "foreign" },
    { ...f.cap, scope: "another" },
    { ...f.cap, channel: "mcp" as const },
    { ...f.cap, sessionDigest: new Uint8Array(32) },
  ]) {
    expect(
      await f.service.execute(cap, { source, proof: review.proof }),
    ).toEqual({ state: "not-submitted" });
  }
  expect(
    await f.service.execute(f.cap, { source, proof: review.proof }),
  ).toMatchObject({
    state: "journal-result",
    result: {
      receipt: {
        state: "change-observed",
        seasonNumber: 1,
        beforeEnabled: false,
        enabled: true,
      },
    },
  });
  expect(
    await f.service.execute(f.cap, { source, proof: review.proof }),
  ).toEqual({ state: "not-submitted" });
  expect(f.dispatch).toHaveBeenCalledOnce();
  expect(f.episodes.every((p) => !p.monitored)).toBe(true);
  expect(await f.service.prepare(f.cap, query)).toMatchObject({
    state: "already-configured",
  });
  expect(
    await f.service.readReceipt(f.cap, { source, operationId: review.proof }),
  ).toMatchObject({ receipt: { state: "change-observed" } });
  expect(
    await f.service.history(f.cap, { source, limit: 5, before: null }),
  ).toMatchObject({
    state: "season-policy-history",
    entries: [{ receipt: { state: "change-observed" } }],
  });
});
test("special season flag remains independent, lost response recovered by GET after revocation, stale review expires", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  f.lose();
  const future = {
    ...query,
    change: { seasonNumber: 0, monitored: true, includeSpecials: true },
  };
  const review = await f.service.prepare(f.cap, future);
  if (review.state !== "season-policy-review") throw Error("review");
  expect(
    await f.service.execute(f.cap, { source, proof: review.proof }),
  ).toMatchObject({
    result: {
      receipt: { state: "outcome-unknown", seasonNumber: 0 },
    },
  });
  expect(f.series.monitored).toBe(true);
  f.revoke();
  expect(
    await f.service.readReceipt(f.cap, { source, operationId: review.proof }),
  ).toMatchObject({ receipt: { state: "outcome-unknown" } });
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
  expect(f.dispatch).toHaveBeenCalledOnce();
  const expired = fixture();
  expired.qualify();
  expired.enable();
  const r = await expired.service.prepare(expired.cap, query);
  if (r.state !== "season-policy-review") throw Error("review");
  expired.advance(120001);
  expect(
    await expired.service.execute(expired.cap, { source, proof: r.proof }),
  ).toEqual({ state: "not-submitted" });
  expect(expired.dispatch).not.toHaveBeenCalled();
});
test("source policy grant has independent review, bound to session and revision, no native write", async () => {
  const f = fixture();
  const status = {
    action: "season-policy-access-status" as const,
    draftId: source,
  };
  const prepare = {
    action: "season-policy-access-prepare" as const,
    draftId: source,
    enable: true,
  };
  const call = (input: Parameters<typeof f.access>[3], scope = f.cap.scope) =>
    f.access(f.cap.actor, f.token.token, scope, input, f.cap.permission);
  expect(await call(status)).toMatchObject({
    state: "season-policy-access-status",
    enabled: false,
    nativeQualified: false,
  });
  expect(await call(prepare)).toEqual({ state: "stale" });
  f.qualify();
  const p = await call(prepare);
  if (p.state !== "season-policy-access-preview") throw Error("review");
  expect(p.effect).toBe("allow-explicit-exact-season-policy-only");
  const confirm = {
    action: "season-policy-access-confirm" as const,
    draftId: source,
    enable: true,
    proof: p.proof,
  };
  expect(await call(confirm, "other-scope")).toEqual({ state: "stale" });
  expect(await call(confirm)).toEqual({
    state: "season-policy-access-changed",
    enabled: true,
  });
  expect(await call(confirm)).toEqual({ state: "stale" });
  const off = await call({ ...prepare, enable: false });
  if (off.state !== "season-policy-access-preview") throw Error("review");
  expect(off.effect).toBe("revoke-season-policy-no-native-change");
  expect(await call({ ...confirm, enable: false, proof: off.proof })).toEqual({
    state: "season-policy-access-changed",
    enabled: false,
  });
  expect(f.exchange).not.toHaveBeenCalled();
  expect(f.dispatch).not.toHaveBeenCalled();
});

test("policy inspect, receipt and history reject malformed inputs, invalid capabilities, foreign source and missing approval", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  const exact = { source, seriesId: 81, tvdbId: 420, seasonNumber: 1 },
    ref = "11111111-2222-4333-8444-555555555555",
    rq = { source, operationId: ref },
    hq = { source, limit: 10, before: null },
    denied = { state: "not-submitted" };
  expect(await f.service.inspect(f.cap, exact)).toMatchObject({
    state: "season-policy-inspection",
    flags: { seriesMonitored: true },
  });
  const methods = [
    [f.service.inspect, exact],
    [f.service.prepare, query],
    [f.service.readReceipt, rq],
    [f.service.reconcileReceipt, rq],
    [f.service.history, hq],
    [f.service.prepareUndo, rq],
    [f.service.execute, { source, proof: ref }],
  ] as const;
  const aborted = new AbortController();
  aborted.abort();
  for (const [method, input] of methods) {
    expect(await method(f.cap, {})).toEqual(denied);
    for (const cap of [
      { ...f.cap, actor: "" },
      { ...f.cap, scope: "" },
      { ...f.cap, sessionDigest: new Uint8Array(31) },
      { ...f.cap, sessionDigest: undefined as never },
      { ...f.cap, permission: { ...f.cap.permission, signal: aborted.signal } },
      {
        ...f.cap,
        permission: { ...f.cap.permission, stillSignedIn: async () => false },
      },
    ])
      expect(await method(cap, input)).toEqual(denied);
  }
  const foreign = "arr-22222222-2222-4333-8444-555555555555";
  for (const [method, input] of methods)
    expect(await method(f.cap, { ...input, source: foreign })).toEqual(denied);
  expect(await f.service.history(f.cap, hq)).toMatchObject({
    state: "season-policy-history",
    entries: [],
  });
  expect(await f.service.prepareUndo(f.cap, rq)).toEqual(denied);
  expect(f.dispatch).not.toHaveBeenCalled();
});
test("season flag inverse has its own confirmation, stale context cannot undo", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  const r = await f.service.prepare(f.cap, query);
  if (r.state !== "season-policy-review") throw Error("review");
  expect(
    await f.service.executeUndo(f.cap, { source, proof: r.proof }),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.service.execute(f.cap, { source, proof: r.proof }),
  ).toMatchObject({ result: { receipt: { state: "change-observed" } } });
  const q = { source, operationId: r.proof };
  f.episodes[0]!.monitored = true;
  expect(await f.service.prepareUndo(f.cap, q)).toEqual({
    state: "not-submitted",
  });
  f.episodes[0]!.monitored = false;
  const u = await f.service.prepareUndo(f.cap, q);
  expect(u).toMatchObject({
    state: "season-policy-undo-review",
    undoOf: r.proof,
    change: { seasonNumber: 1, monitored: false, includeSpecials: false },
    downloadCancellation: false,
  });
  if (u.state !== "season-policy-undo-review") throw Error("inverse");
  expect(await f.service.execute(f.cap, { source, proof: u.proof })).toEqual({
    state: "not-submitted",
  });
  expect(
    await f.service.executeUndo(f.cap, { source, proof: u.proof }),
  ).toMatchObject({
    result: { receipt: { state: "change-observed", enabled: false } },
  });
  expect(f.dispatch).toHaveBeenCalledTimes(2);
});
test("special season flag inverse preserves global and individual flags, proof is invalidated on source reset", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  f.series.seasons[1]!.monitored = true;
  const q = {
    ...query,
    change: { seasonNumber: 0, monitored: false, includeSpecials: true },
  };
  const first = await f.service.prepare(f.cap, q);
  if (first.state !== "season-policy-review") throw Error("review");
  f.service.clearSource(source);
  expect(
    await f.service.execute(f.cap, { source, proof: first.proof }),
  ).toEqual({ state: "not-submitted" });
  const r = await f.service.prepare(f.cap, q);
  if (r.state !== "season-policy-review") throw Error("review");
  expect(
    await f.service.execute(f.cap, { source, proof: r.proof }),
  ).toMatchObject({ result: { receipt: { state: "change-observed" } } });
  const u = await f.service.prepareUndo(f.cap, {
    source,
    operationId: r.proof,
  });
  if (u.state !== "season-policy-undo-review") throw Error("inverse");
  expect(u.change).toEqual({
    seasonNumber: 0,
    monitored: true,
    includeSpecials: true,
  });
  expect(
    await f.service.executeUndo(f.cap, { source, proof: u.proof }),
  ).toMatchObject({ result: { receipt: { state: "change-observed" } } });
  expect(f.series.monitored).toBe(true);
  expect(f.episodes.every((p) => !p.monitored)).toBe(true);
});
test("live binding, native evidence, and receipt guards fail closed on changed identities and store errors", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  const denial = { state: "not-submitted" };
  const q = { source, seriesId: 81, tvdbId: 420, seasonNumber: 1 };
  const normal = {
    id: source,
    kind: "sonarr" as const,
    baseUrl,
    revision,
    activationId,
    writeEpoch,
  };
  const binding = vi.mocked(f.store.readActiveSeasonMonitoringPolicyBinding);
  for (const bad of [
    { ...normal, kind: "radarr" as const },
    { ...normal, id: "other" },
    { ...normal, baseUrl: "https://other.invalid" },
    null,
  ]) {
    binding.mockResolvedValueOnce(bad as never);
    expect(await f.service.inspect(f.cap, q)).toEqual(denial);
  }
  binding.mockRejectedValueOnce(Error("store"));
  expect(await f.service.inspect(f.cap, q)).toEqual(denial);
  for (const bad of [
    { ...normal, revision: "b".repeat(64) },
    { ...normal, activationId: "other" },
    { ...normal, writeEpoch: "other" },
    null,
  ]) {
    binding.mockResolvedValueOnce(normal).mockResolvedValueOnce(bad);
    expect(await f.service.inspect(f.cap, q)).toEqual(denial);
  }
  const r = await f.service.prepare(f.cap, query);
  if (r.state !== "season-policy-review") throw Error("review");
  f.setRevision("b".repeat(64));
  expect(await f.service.execute(f.cap, { source, proof: r.proof })).toEqual(
    denial,
  );
  f.setRevision(revision);
  const r2 = await f.service.prepare(f.cap, query);
  if (r2.state !== "season-policy-review") throw Error("review");
  expect(
    await f.service.execute(f.cap, { source, proof: r2.proof }),
  ).toMatchObject({ result: { receipt: { state: "change-observed" } } });
  const rq = { source, operationId: r2.proof },
    hq = { source, limit: 10, before: null };
  const observed = await f.store.runArrSeasonMonitoringPolicyLedger(
    "owner",
    "read",
    rq,
    f.cap.sessionDigest,
  );
  if (observed.state !== "observed") throw Error("receipt");
  f.run.mockResolvedValueOnce({
    ...observed,
    receipt: { ...observed.receipt, source: "foreign" },
  });
  expect(await f.service.readReceipt(f.cap, rq)).toEqual(denial);
  f.run.mockRejectedValueOnce(Error("store"));
  expect(await f.service.readReceipt(f.cap, rq)).toEqual(denial);
  const rb = vi.mocked(f.store.readActiveArrBinding);
  for (const bad of [
    null,
    { ...normal, id: "foreign" },
    { ...normal, kind: "radarr" as const },
    { ...normal, baseUrl: "https://other.invalid" },
  ]) {
    rb.mockResolvedValueOnce(bad);
    expect(await f.service.history(f.cap, hq)).toEqual(denial);
  }
  rb.mockRejectedValueOnce(Error("store"));
  expect(await f.service.history(f.cap, hq)).toEqual(denial);
  f.run.mockResolvedValueOnce({
    state: "history",
    source,
    entries: [
      {
        actor: "foreign",
        receipt: observed.receipt,
        undoOf: null,
        events: [
          {
            observedAtMs: 1001,
            state: "change-observed",
            reason: "change-observed",
          },
        ],
      },
    ],
    next: null,
  });
  expect(await f.service.history(f.cap, hq)).toEqual(denial);
  f.run.mockResolvedValueOnce({
    state: "history",
    source: "foreign",
    entries: [],
    next: null,
  });
  expect(await f.service.history(f.cap, hq)).toEqual(denial);
  expect(f.dispatch).toHaveBeenCalledOnce();
});
test("source access review refuses missing session, unmatched source, changed epoch and expired proofs", async () => {
  const f = fixture();
  f.qualify();
  const denied = { state: "denied" },
    stale = { state: "stale" };
  const status = {
      action: "season-policy-access-status" as const,
      draftId: source,
    },
    prepare = {
      action: "season-policy-access-prepare" as const,
      draftId: source,
      enable: true,
    };
  const call = (
    i: Parameters<typeof f.access>[3],
    scope = f.cap.scope,
    token = f.token.token,
    permission = f.cap.permission,
  ) => f.access("owner", token, scope, i, permission);
  expect(await call(status, "", f.token.token)).toEqual(denied);
  expect(await call(status, f.cap.scope, "bad")).toEqual(denied);
  const aborted = new AbortController();
  aborted.abort();
  expect(
    await call(status, f.cap.scope, f.token.token, {
      ...f.cap.permission,
      signal: aborted.signal,
    }),
  ).toEqual(denied);
  expect(
    await call({
      ...status,
      draftId: "arr-22222222-2222-4333-8444-555555555555",
    }),
  ).toEqual(denied);
  f.run.mockRejectedValueOnce(Error("store"));
  expect(await call(status)).toEqual(denied);
  f.run.mockResolvedValueOnce({ state: "denied" });
  expect(await call(status)).toEqual(denied);
  const p = await call(prepare);
  if (p.state !== "season-policy-access-preview") throw Error("review");
  const c = {
    action: "season-policy-access-confirm" as const,
    draftId: source,
    enable: true,
    proof: p.proof,
  };
  expect(await call({ ...c, enable: false })).toEqual(stale);
  f.setRevision("b".repeat(64));
  expect(await call(c)).toEqual(stale);
  f.setRevision(revision);
  const p2 = await call(prepare);
  if (p2.state !== "season-policy-access-preview") throw Error("review");
  f.advance(120001);
  expect(await call({ ...c, proof: p2.proof })).toEqual(stale);
  expect(f.exchange).not.toHaveBeenCalled();
});

test("Web route dispatch applies strict independent season policy contracts, all exact operation paths and invalid projections", async () => {
  const f = fixture();
  f.qualify();
  const exact = { source, seriesId: 81, tvdbId: 420, seasonNumber: 1 };
  const web = (action: string, query: unknown) =>
    f.web({ action, draftId: source, query });
  const denied = { state: "not-submitted" };
  const ref = "11111111-2222-4333-8444-555555555555";
  const h = { source, limit: 10, before: null },
    rq = { source, operationId: ref };
  for (const [action, q] of [
    ["season-policy-inspect", exact],
    ["season-policy-prepare", query],
    ["season-policy-history", h],
    ["season-policy-undo-prepare", rq],
    ["season-policy-confirm", { source, proof: ref }],
    ["season-policy-undo-confirm", { source, proof: ref }],
    ["season-policy-receipt", rq],
    ["season-policy-reconcile", rq],
  ] as const) {
    expect(
      activeArrInput.safeParse({
        action,
        draftId: "arr-22222222-2222-4333-8444-555555555555",
        query: q,
      }).success,
    ).toBe(false);
    expect(await f.web({ action, draftId: source, query: q }, "bad")).toEqual(
      denied,
    );
  }
  expect(await web("season-policy-inspect", exact)).toEqual(denied);
  expect(
    await f.web({ action: "season-policy-access-status", draftId: source }),
  ).toMatchObject({ state: "season-policy-access-status", enabled: false });
  const p = await f.web({
    action: "season-policy-access-prepare",
    draftId: source,
    enable: true,
  });
  if (p.state !== "season-policy-access-preview") throw Error("access");
  expect(
    await f.web({
      action: "season-policy-access-confirm",
      draftId: source,
      enable: true,
      proof: p.proof,
    }),
  ).toMatchObject({ state: "season-policy-access-changed", enabled: true });
  expect(await web("season-policy-inspect", exact)).toMatchObject({
    state: "season-policy-inspection",
    flags: { seriesMonitored: true },
  });
  const r = await web("season-policy-prepare", query);
  if (r.state !== "season-policy-review") throw Error("review");
  expect(
    await web("season-policy-confirm", { source, proof: r.proof }),
  ).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "change-observed" } },
  });
  const actual = { source, operationId: r.proof };
  expect(await web("season-policy-receipt", actual)).toMatchObject({
    state: "season-policy-receipt",
  });
  expect(await web("season-policy-history", h)).toMatchObject({
    state: "season-policy-history",
    entries: [{ receipt: { state: "change-observed" } }],
  });
  const u = await web("season-policy-undo-prepare", actual);
  if (u.state !== "season-policy-undo-review") throw Error("undo");
  expect(
    await web("season-policy-undo-confirm", { source, proof: u.proof }),
  ).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "change-observed" } },
  });
  expect(
    await web("season-policy-confirm", { source, proof: u.proof }),
  ).toEqual(denied);
  expect(await web("season-policy-reconcile", actual)).toEqual(denied);
  const rec = await f.store.runArrSeasonMonitoringPolicyLedger(
    "owner",
    "read",
    actual,
    f.cap.sessionDigest,
  );
  if (rec.state !== "observed") throw Error("receipt");
  f.run.mockResolvedValueOnce({
    ...rec,
    receipt: { ...rec.receipt, reason: "unexpected" },
  });
  expect(
    await web("season-policy-receipt", { source, operationId: u.proof }),
  ).toEqual(denied);
});

test("MCP catalogue binds season policy to exact source, OAuth consent, session and source grant; no episode scope substitution", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  const store = {
    ...f.store,
    readPrivateArrDraftBinding: vi.fn(async () => ({
      id: source,
      kind: "sonarr",
      baseUrl,
      revision,
    })),
    listActiveArrSources: vi.fn(async () => [
      { id: source, kind: "sonarr", seasonMonitoringPolicyEnabled: true },
    ]),
  };
  type CatArgs = Parameters<typeof createLocalMcpAdminConsentCatalogue>;
  const auth: AuthInfo = {
    token: "fixture",
    clientId: "local",
    scopes: ["library:read", "season:policy"],
    expiresAt: Math.floor(Date.now() / 1000) + 600,
    extra: { accountId: "owner", consentId: "grant" },
  };
  const cat = createLocalMcpAdminConsentCatalogue(
    {
      approval,
      openEnvelope: f.options.openEnvelope,
      connect: f.options.connect!,
      store: store as unknown as CatArgs[0]["store"],
    },
    [source],
    async (a) => a,
    false,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    async (actor) => actor === "owner",
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    store as unknown as CatArgs[21],
    f.options.monitorConnect,
  );
  const sig = new AbortController().signal,
    exact = { source, seriesId: 81, tvdbId: 420, seasonNumber: 1 };
  try {
    expect(await cat.readSeasonMonitoringPolicyScope("foreign")).toEqual(
      new Set(),
    );
    expect(await cat.readSeasonMonitoringPolicyScope("owner")).toEqual(
      new Set([source]),
    );
    store.listActiveArrSources.mockResolvedValueOnce([
      { id: source, kind: "radarr", seasonMonitoringPolicyEnabled: true },
    ]);
    expect(await cat.readSeasonMonitoringPolicyScope("owner")).toEqual(
      new Set(),
    );
    store.listActiveArrSources.mockResolvedValueOnce([
      { id: source, kind: "sonarr", seasonMonitoringPolicyEnabled: false },
    ]);
    expect(await cat.readSeasonMonitoringPolicyScope("owner")).toEqual(
      new Set(),
    );
    expect(
      await cat.readPage.inspectSeasonMonitoringPolicy(auth, exact, sig),
    ).toBeNull();
    expect(
      await cat.consent.activate({
        id: "grant",
        accountId: "owner",
        clientId: "local",
        sources: [source],
        seasonPolicy: true,
        sessionDigest: () => new Uint8Array(f.cap.sessionDigest),
        stillSignedIn: async () => true,
      }),
    ).toBe(true);
    const badSig = new AbortController();
    badSig.abort();
    expect(
      await cat.readPage.inspectSeasonMonitoringPolicy(
        auth,
        exact,
        badSig.signal,
      ),
    ).toBeNull();
    expect(
      await cat.readPage.inspectSeasonMonitoringPolicy(
        { ...auth, scopes: ["library:read", "series:monitor"] },
        exact,
        sig,
      ),
    ).toBeNull();
    expect(
      await cat.readPage.inspectSeasonMonitoringPolicy(auth, { source }, sig),
    ).toBeNull();
    expect(
      await cat.readPage.inspectSeasonMonitoringPolicy(auth, exact, sig),
    ).toMatchObject({ state: "season-policy-inspection" });
    const r = await cat.readPage.prepareSeasonMonitoringPolicy(
      auth,
      query,
      sig,
    );
    if (r?.state !== "season-policy-review") throw Error("review");
    expect(
      await cat.readPage.executeSeasonMonitoringPolicy(
        auth,
        { source, proof: r.proof },
        sig,
      ),
    ).toMatchObject({
      result: { receipt: { state: "change-observed", channel: "mcp" } },
    });
    const rq = { source, operationId: r.proof };
    expect(
      await cat.readPage.readSeasonMonitoringPolicyReceipt(auth, rq, sig),
    ).toMatchObject({ state: "season-policy-receipt" });
    expect(
      await cat.readPage.readSeasonMonitoringPolicyHistory(
        auth,
        { source, limit: 10, before: null },
        sig,
      ),
    ).toMatchObject({ state: "season-policy-history" });
    expect(
      await cat.readPage.reconcileSeasonMonitoringPolicyReceipt(auth, rq, sig),
    ).toEqual({ state: "not-submitted" });
    const inverse = await cat.readPage.prepareSeasonMonitoringPolicyUndo(
      auth,
      rq,
      sig,
    );
    if (inverse?.state !== "season-policy-undo-review") throw Error("inverse");
    expect(
      await cat.readPage.executeSeasonMonitoringPolicyUndo(
        auth,
        { source, proof: inverse.proof },
        sig,
      ),
    ).toMatchObject({ result: { receipt: { state: "change-observed" } } });
    f.revoke();
    expect(
      await cat.readPage.inspectSeasonMonitoringPolicy(auth, exact, sig),
    ).toBeNull();
    f.enable();
    expect(
      await cat.readPage.inspectSeasonMonitoringPolicy(auth, exact, sig),
    ).toBeNull();
  } finally {
    cat.consent.close();
  }
});

test("production season policy proof and material use only the opaque grant, with GET-only reconciliation", async () => {
  const f = fixture();
  const cap: ProductionNativePolicyCapability = {
    actor: "owner",
    scope: "library:read season:policy",
    channel: "mcp",
    productionAuthority:
      productionPolicyAuth as unknown as ProductionNativePolicyCapability["productionAuthority"],
    permission: {
      signal: new AbortController().signal,
      stillSignedIn: vi.fn(async () => true),
    },
  };
  f.qualify();
  f.enable();
  expect(await f.service.prepare(cap, query)).toEqual({
    state: "not-submitted",
  });
  expect(f.exchange).not.toHaveBeenCalled();
  let live = true;
  const readBinding = vi.fn<
    NonNullable<Store["readProductionSeasonMonitoringPolicyBinding"]>
  >(async (_actor, _id, _url, _address, _digest, credential) =>
    live && credential === cap.productionAuthority
      ? {
          id: source,
          kind: "sonarr",
          baseUrl,
          revision,
          activationId,
          writeEpoch,
        }
      : null,
  );
  const readKey = vi.fn<
    NonNullable<Store["readProductionSeasonMonitoringPolicyKey"]>
  >(async (_actor, _id, _url, _address, _digest, credential) =>
    live && credential === cap.productionAuthority
      ? Buffer.from("fictional-key")
      : null,
  );
  Object.assign(f.store, {
    readProductionSeasonMonitoringPolicyBinding: readBinding,
    readProductionSeasonMonitoringPolicyKey: readKey,
  });
  const review = await f.service.prepare(cap, query);
  expect(review.state).toBe("season-policy-review");
  if (review.state !== "season-policy-review") throw Error("review");
  const proof = { source, proof: review.proof };
  expect(
    await f.service.execute(
      {
        ...cap,
        productionAuthority:
          otherPolicyAuth as unknown as ProductionNativePolicyCapability["productionAuthority"],
      },
      proof,
    ),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.service.execute(
      { ...f.cap, scope: cap.scope, channel: "mcp" },
      proof,
    ),
  ).toEqual({ state: "not-submitted" });
  expect(f.dispatch).not.toHaveBeenCalled();
  f.lose();
  const uncertain = await f.service.execute(cap, proof);
  expect(uncertain).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "outcome-unknown", channel: "mcp" } },
  });
  expect(f.dispatch).toHaveBeenCalledOnce();
  const receiptQuery = { source, operationId: review.proof };
  expect(await f.service.readReceipt(cap, receiptQuery)).toMatchObject({
    receipt: { state: "outcome-unknown" },
  });
  live = false;
  expect(await f.service.reconcileReceipt(cap, receiptQuery)).toEqual({
    state: "not-submitted",
  });
  live = true;
  expect(await f.service.reconcileReceipt(cap, receiptQuery)).toMatchObject({
    receipt: { state: "change-observed" },
  });
  expect(f.dispatch).toHaveBeenCalledOnce();
  expect(await f.service.prepareUndo(cap, receiptQuery)).toMatchObject({
    state: "season-policy-undo-review",
  });
  expect(readBinding).toHaveBeenCalled();
  expect(readKey).toHaveBeenCalled();
  expect(
    f.store.readActiveSeasonMonitoringPolicyBinding,
  ).not.toHaveBeenCalled();
  expect(f.store.readActiveSeasonMonitoringPolicyKey).not.toHaveBeenCalled();
  expect(f.store.readActiveArrBinding).not.toHaveBeenCalled();
  expect(f.store.readActiveArrKey).not.toHaveBeenCalled();
  expect(
    f.run.mock.calls.every((args) => args[3] === cap.productionAuthority),
  ).toBe(true);
  vi.mocked(cap.permission.stillSignedIn).mockResolvedValue(false);
  expect(await f.service.readReceipt(cap, receiptQuery)).toEqual({
    state: "not-submitted",
  });
});
