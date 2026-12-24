import { expect, test, vi } from "vitest";
import { createWebSessionToken } from "@arrpilot/security";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createActiveSeriesMonitoringPolicyAccess } from "./active-series-monitoring-policy-access.js";
import { createActiveSeriesMonitoringPolicyExecution } from "./active-series-monitoring-policy-execution.js";
import type { SonarrSeriesMonitoringPolicyIntent } from "./sonarr-series-monitoring-policy-contract.js";
import type { VerifiedArrConnect } from "./verified-arr-status.js";
import type { SeriesMonitoringPolicyReceipt } from "@arrpilot/database";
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
  change: { kind: "series", monitored: false },
};
type Options = Parameters<
  typeof createActiveSeriesMonitoringPolicyExecution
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
    state: SeriesMonitoringPolicyReceipt["state"] = "reserved",
    lost = false;
  let plan:
    | {
        intent: SonarrSeriesMonitoringPolicyIntent;
        beforeEnabled: boolean;
        expectedObservationDigest: string;
      }
    | undefined;
  const token = createWebSessionToken(),
    signedIn = vi.fn(async () => true);
  const cap = {
    actor: "owner",
    scope: "web-exact-series-policy",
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
  const receipt = (): SeriesMonitoringPolicyReceipt => ({
    operationId: plan!.intent.operationId,
    source,
    seriesId: 81,
    tvdbId: 420,
    policyKind: plan!.intent.change.kind,
    beforeEnabled: plan!.beforeEnabled,
    enabled:
      plan!.intent.change.kind === "series"
        ? plan!.intent.change.monitored
        : plan!.intent.change.monitorNewItems === "all",
    channel: plan!.intent.channel,
    state,
    reason: "fixture",
    createdAtMs: 1000,
    updatedAtMs: 1001,
    searchRequested: false,
    download: "not-verified",
  });
  const run = vi.fn<Store["runArrSeriesMonitoringPolicyLedger"]>(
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
    runArrSeriesMonitoringPolicyLedger: run,
    readActiveArrBinding: vi.fn<Store["readActiveArrBinding"]>(async () => ({
      id: source,
      kind: "sonarr",
      baseUrl,
      revision: rev,
    })),
    readActiveArrKey: vi.fn<Store["readActiveArrKey"]>(async () =>
      Buffer.from("fictional-key"),
    ),
    readActiveSeriesMonitoringPolicyBinding: vi.fn<
      Store["readActiveSeriesMonitoringPolicyBinding"]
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
    readActiveSeriesMonitoringPolicyKey: vi.fn<
      Store["readActiveSeriesMonitoringPolicyKey"]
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
    expect(q.path).toBe("/arr/api/v3/series/editor");
    const expected = plan!.intent.change;
    if (expected.kind === "series") {
      expect(q.command).toEqual({
        seriesIds: [81],
        moveFiles: false,
        monitored: expected.monitored,
      });
      series.monitored = expected.monitored;
    } else {
      expect(q.command).toEqual({
        seriesIds: [81],
        moveFiles: false,
        monitorNewItems: expected.monitorNewItems,
      });
      series.monitorNewItems = expected.monitorNewItems;
    }
    if (lost) throw Error("Lost response after write");
    return response([series], 202);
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
    access: createActiveSeriesMonitoringPolicyAccess(options, () => now),
    service: createActiveSeriesMonitoringPolicyExecution(options, () => now),
  };
}

test("series policy is independently gated, explicit review is bound to the exact session, one PUT and exact GET result", async () => {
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
      change: { kind: "series", monitored: false, monitorNewItems: "all" },
    }),
  ).toEqual({ state: "not-submitted" });
  const review = await f.service.prepare(f.cap, query);
  expect(review).toMatchObject({
    state: "series-policy-review",
    before: { seriesMonitored: true, monitorNewItems: "none" },
    after: { seriesMonitored: false, monitorNewItems: "none" },
    episodeFlagsChanged: false,
    seasonFlagsChanged: false,
    fileMoveRequested: false,
    searchRequested: false,
  });
  if (review.state !== "series-policy-review") throw Error("review");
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
        policyKind: "series",
        beforeEnabled: true,
        enabled: false,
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
    state: "series-policy-history",
    entries: [{ receipt: { state: "change-observed" } }],
  });
});
test("future policy remains independent, lost response recovered by GET after revocation, stale review expires", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  f.lose();
  const future = {
    ...query,
    change: { kind: "future-seasons", monitorNewItems: "all" },
  };
  const review = await f.service.prepare(f.cap, future);
  if (review.state !== "series-policy-review") throw Error("review");
  expect(
    await f.service.execute(f.cap, { source, proof: review.proof }),
  ).toMatchObject({
    result: {
      receipt: { state: "outcome-unknown", policyKind: "future-seasons" },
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
  if (r.state !== "series-policy-review") throw Error("review");
  expired.advance(120001);
  expect(
    await expired.service.execute(expired.cap, { source, proof: r.proof }),
  ).toEqual({ state: "not-submitted" });
  expect(expired.dispatch).not.toHaveBeenCalled();
});
test("source policy grant has independent review, bound to session and revision, no native write", async () => {
  const f = fixture();
  const status = {
    action: "series-policy-access-status" as const,
    draftId: source,
  };
  const prepare = {
    action: "series-policy-access-prepare" as const,
    draftId: source,
    enable: true,
  };
  const call = (input: Parameters<typeof f.access>[3], scope = f.cap.scope) =>
    f.access(f.cap.actor, f.token.token, scope, input, f.cap.permission);
  expect(await call(status)).toMatchObject({
    state: "series-policy-access-status",
    enabled: false,
    nativeQualified: false,
  });
  expect(await call(prepare)).toEqual({ state: "stale" });
  f.qualify();
  const p = await call(prepare);
  if (p.state !== "series-policy-access-preview") throw Error("review");
  expect(p.effect).toBe("allow-explicit-exact-series-policy-only");
  const confirm = {
    action: "series-policy-access-confirm" as const,
    draftId: source,
    enable: true,
    proof: p.proof,
  };
  expect(await call(confirm, "other-scope")).toEqual({ state: "stale" });
  expect(await call(confirm)).toEqual({
    state: "series-policy-access-changed",
    enabled: true,
  });
  expect(await call(confirm)).toEqual({ state: "stale" });
  const off = await call({ ...prepare, enable: false });
  if (off.state !== "series-policy-access-preview") throw Error("review");
  expect(off.effect).toBe("revoke-series-policy-no-native-change");
  expect(await call({ ...confirm, enable: false, proof: off.proof })).toEqual({
    state: "series-policy-access-changed",
    enabled: false,
  });
  expect(f.exchange).not.toHaveBeenCalled();
  expect(f.dispatch).not.toHaveBeenCalled();
});
