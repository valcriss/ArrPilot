import { expect, test, vi } from "vitest";
import { createWebSessionToken } from "@arrpilot/security";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createActiveMovieMonitoringAccess } from "./active-movie-monitoring-access.js";
import { createActiveMovieMonitoringExecution } from "./active-movie-monitoring-execution.js";
import type { MovieMonitoringIntent } from "./radarr-movie-monitoring-contract.js";
import type { VerifiedArrConnect } from "./verified-arr-status.js";
import type { MovieMonitoringReceipt } from "@arrpilot/database";
const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555",
  writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision = "a".repeat(64),
  baseUrl = "https://radarr.lan:9443/arr/",
  address = "10.8.4.2";
const approval = parsePrivateArrApproval({
  version: 1,
  sources: [{ draftId: source, baseUrl, address, keySha256: "ab".repeat(32) }],
});
const query = { source, tmdbId: 420, nativeMovieId: 81, monitored: true };
type Options = Parameters<typeof createActiveMovieMonitoringExecution>[0];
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
    state: MovieMonitoringReceipt["state"] = "reserved",
    lost = false;
  let plan:
    | {
        intent: MovieMonitoringIntent;
        beforeMonitored: boolean;
        expectedObservationDigest: string;
      }
    | undefined;
  const token = createWebSessionToken(),
    signedIn = vi.fn(async () => true);
  const cap = {
    actor: "owner",
    scope: "web-exact-movie",
    channel: "web" as const,
    sessionDigest: token.digest,
    permission: {
      signal: new AbortController().signal,
      stillSignedIn: signedIn,
    },
  };
  const movie = {
    id: 81,
    tmdbId: 420,
    title: "Fictional movie",
    year: 2020,
    monitored: false,
    qualityProfileId: 2,
    minimumAvailability: "released",
    path: "/fixture/movie",
    rootFolderPath: "/fixture",
    hasFile: false,
    tags: [],
  };
  const receipt = (): MovieMonitoringReceipt => ({
    operationId: plan!.intent.operationId,
    source,
    nativeMovieId: 81,
    tmdbId: 420,
    channel: plan!.intent.channel,
    beforeMonitored: plan!.beforeMonitored,
    monitored: plan!.intent.monitored,
    state,
    reason: "fixture",
    createdAtMs: 1000,
    updatedAtMs: 1001,
    searchRequested: false,
    download: "not-verified",
  });
  const run = vi.fn<Store["runArrMovieMonitoringLedger"]>(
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
      if (action === "undo-check") {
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
      }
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
    runArrMovieMonitoringLedger: run,
    readActiveArrBinding: vi.fn<Store["readActiveArrBinding"]>(async () => ({
      id: source,
      kind: "radarr",
      baseUrl,
      revision: rev,
    })),
    readActiveArrKey: vi.fn<Store["readActiveArrKey"]>(async () =>
      Buffer.from("fictional-key"),
    ),
    readActiveMovieMonitoringBinding: vi.fn<
      Store["readActiveMovieMonitoringBinding"]
    >(async () =>
      enabled
        ? {
            id: source,
            kind: "radarr",
            baseUrl,
            revision: rev,
            activationId,
            writeEpoch,
          }
        : null,
    ),
    readActiveMovieMonitoringKey: vi.fn<Store["readActiveMovieMonitoringKey"]>(
      async () => Buffer.from("fictional-key"),
    ),
  };
  const peer = () => ({
    address,
    port: 9443,
    tls: { authorized: true, identity: "radarr.lan", protocol: "TLSv1.3" },
  });
  const exchange = vi.fn<ReadChannel["exchange"]>(async (q) => {
    if (q.path.endsWith("/system/status"))
      return response({ appName: "Radarr", version: "7.0.3.10918" });
    if (q.path.endsWith("/movie?tmdbId=420")) return response([movie]);
    throw Error("Unexpected native read");
  });
  const dispatch = vi.fn<WriteChannel["dispatch"]>(async (q) => {
    expect(q.path).toBe("/arr/api/v3/movie/editor");
    expect(q.command).toEqual({
      movieIds: [81],
      monitored: !movie.monitored,
      moveFiles: false,
    });
    movie.monitored = !movie.monitored;
    if (lost) throw Error("Lost response after write");
    return response([movie], 200);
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
    movie,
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
    access: createActiveMovieMonitoringAccess(options, () => now),
    service: createActiveMovieMonitoringExecution(options, () => now),
  };
}
test("explicit qualification and independent grant; exact movie review returns no private path or digest; exact confirmation once", async () => {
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
    await f.service.prepare(f.cap, { ...query, nativeMovieId: 82 }),
  ).toEqual({ state: "not-submitted" });
  expect(f.dispatch).not.toHaveBeenCalled();
  const review = await f.service.prepare(f.cap, query);
  expect(review).toMatchObject({
    state: "movie-monitoring-review",
    before: false,
    after: true,
    hasFile: false,
    futureAutomaticSearchPossible: true,
    otherSettingsChanged: false,
    searchRequested: false,
  });
  if (review.state !== "movie-monitoring-review")
    throw Error("expected review");
  expect(JSON.stringify(review)).not.toContain("/fixture/movie");
  expect(JSON.stringify(review)).not.toContain("evidenceDigest");
  expect(review.nativeMovieId).toBe(81);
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
  expect(f.movie.qualityProfileId).toBe(2);
  expect(await f.service.prepare(f.cap, query)).toMatchObject({
    state: "already-configured",
  });
});
test("stale/expired proof blocks native action, lost reply can be observed via read-only original activation after write revoke", async () => {
  const stale = fixture();
  stale.qualify();
  stale.enable();
  const r = await stale.service.prepare(stale.cap, query);
  if (r.state !== "movie-monitoring-review") throw Error("review");
  stale.movie.qualityProfileId = 99;
  expect(
    await stale.service.execute(stale.cap, { source, proof: r.proof }),
  ).toEqual({ state: "not-submitted" });
  expect(stale.dispatch).not.toHaveBeenCalled();
  const expired = fixture();
  expired.qualify();
  expired.enable();
  const e = await expired.service.prepare(expired.cap, query);
  if (e.state !== "movie-monitoring-review") throw Error("review");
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
  if (review.state !== "movie-monitoring-review") throw Error("review");
  expect(
    await f.service.execute(f.cap, { source, proof: review.proof }),
  ).toMatchObject({ result: { receipt: { state: "outcome-unknown" } } });
  f.revoke();
  expect(
    await f.service.readReceipt(f.cap, { source, operationId: review.proof }),
  ).toMatchObject({ receipt: { state: "outcome-unknown" } });
  const keys = (
    f.store.readActiveMovieMonitoringKey as ReturnType<typeof vi.fn>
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
    (f.store.readActiveMovieMonitoringKey as ReturnType<typeof vi.fn>).mock
      .calls.length,
  ).toBe(keys);
  expect(f.store.readActiveArrKey).toHaveBeenCalled();
  expect(f.dispatch).toHaveBeenCalledOnce();
});

test("access is an independent per-source review, qualification gated and single-use; revocation never writes native", async () => {
  const f = fixture();
  const status = {
    action: "movie-monitoring-access-status" as const,
    draftId: source,
  };
  const prepare = {
    action: "movie-monitoring-access-prepare" as const,
    draftId: source,
    enable: true,
  };
  const call = (input: Parameters<typeof f.access>[3], scope = f.cap.scope) =>
    f.access(f.cap.actor, f.token.token, scope, input, f.cap.permission);
  expect(await call(status)).toMatchObject({
    state: "movie-monitoring-access-status",
    enabled: false,
    nativeQualified: false,
  });
  expect(await call(prepare)).toEqual({ state: "stale" });
  f.qualify();
  const p = await call(prepare);
  if (p.state !== "movie-monitoring-access-preview") throw Error("review");
  expect(p.effect).toBe("allow-explicit-exact-movie-monitoring-only");
  const confirm = {
    action: "movie-monitoring-access-confirm" as const,
    draftId: source,
    enable: true,
    proof: p.proof,
  };
  expect(await call(confirm, "other-scope")).toEqual({ state: "stale" });
  expect(await call(confirm)).toEqual({
    state: "movie-monitoring-access-changed",
    enabled: true,
  });
  expect(await call(confirm)).toEqual({ state: "stale" });
  const off = await call({ ...prepare, enable: false });
  if (off.state !== "movie-monitoring-access-preview") throw Error("review");
  expect(off.effect).toBe("revoke-movie-monitoring-no-native-change");
  expect(await call({ ...confirm, enable: false, proof: off.proof })).toEqual({
    state: "movie-monitoring-access-changed",
    enabled: false,
  });
  expect(f.exchange).not.toHaveBeenCalled();
  expect(f.dispatch).not.toHaveBeenCalled();
});

test("history performs no native reads; inverse review compares the original observed digest and requires its own one-use confirmation", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  const r = await f.service.prepare(f.cap, query);
  if (r.state !== "movie-monitoring-review") throw Error("review");
  await f.service.execute(f.cap, { source, proof: r.proof });
  const readCount = f.exchange.mock.calls.length;
  const h = await f.service.history(f.cap, { source, limit: 10, before: null });
  expect(h).toMatchObject({
    state: "movie-monitoring-history",
    entries: [
      {
        actor: "owner",
        receipt: { operationId: r.proof, state: "change-observed" },
      },
    ],
  });
  expect(f.exchange.mock.calls.length).toBe(readCount);
  f.revoke();
  expect(
    await f.service.history(f.cap, { source, limit: 10, before: null }),
  ).toMatchObject({ state: "movie-monitoring-history" });
  expect(
    await f.service.prepareUndo(f.cap, { source, operationId: r.proof }),
  ).toEqual({ state: "not-submitted" });
  f.enable();
  f.movie.qualityProfileId = 42;
  expect(
    await f.service.prepareUndo(f.cap, { source, operationId: r.proof }),
  ).toEqual({ state: "not-submitted" });
  f.movie.qualityProfileId = 2;
  const review = await f.service.prepareUndo(f.cap, {
    source,
    operationId: r.proof,
  });
  if (review.state !== "movie-monitoring-undo-review")
    throw Error("undo review");
  expect(review).toMatchObject({
    undoOf: r.proof,
    before: true,
    after: false,
    downloadCancellation: false,
    searchRequested: false,
  });
  expect(f.dispatch).toHaveBeenCalledOnce();
  expect(JSON.stringify(review)).not.toMatch(/Digest|fixture\/movie/u);
  expect(
    await f.service.execute(f.cap, { source, proof: review.proof }),
  ).toMatchObject({
    result: { receipt: { state: "change-observed", monitored: false } },
  });
  expect(f.dispatch).toHaveBeenCalledTimes(2);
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
    await f.service.execute(f.cap, { source, proof: review.proof }),
  ).toEqual({ state: "not-submitted" });
  expect(f.dispatch).toHaveBeenCalledTimes(2);
});
test("an external configuration change after undo review prevents reservation and inverse PUT", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  const r = await f.service.prepare(f.cap, query);
  if (r.state !== "movie-monitoring-review") throw Error("review");
  await f.service.execute(f.cap, { source, proof: r.proof });
  const u = await f.service.prepareUndo(f.cap, {
    source,
    operationId: r.proof,
  });
  if (u.state !== "movie-monitoring-undo-review") throw Error("undo review");
  f.movie.path = "/fixture/changed";
  expect(await f.service.execute(f.cap, { source, proof: u.proof })).toEqual({
    state: "not-submitted",
  });
  expect(f.dispatch).toHaveBeenCalledOnce();
  expect(f.run.mock.calls.filter((x) => x[1] === "reserve")).toHaveLength(1);
});

test("batch child review is isolated from singleton and inverse confirmation paths", async () => {
  const f = fixture();
  f.qualify();
  f.enable();
  const child = "88888888-8888-4888-8888-888888888888";
  const r = await f.service.prepareBatchChild(f.cap, query, child);
  expect(r).toMatchObject({ state: "movie-monitoring-review", proof: child });
  expect(await f.service.execute(f.cap, { source, proof: child })).toEqual({
    state: "not-submitted",
  });
  expect(f.dispatch).not.toHaveBeenCalled();
  expect(
    await f.service.executeBatchChild(f.cap, { source, proof: child }),
  ).toMatchObject({
    result: { receipt: { operationId: child, state: "change-observed" } },
  });
  expect(
    await f.service.executeBatchChild(f.cap, { source, proof: child }),
  ).toEqual({ state: "not-submitted" });
  expect(f.dispatch).toHaveBeenCalledOnce();
});
