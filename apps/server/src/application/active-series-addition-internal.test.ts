import { expect, test, vi } from "vitest";
import { createWebSessionToken } from "@arrpilot/security";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import {
  createActiveSeriesAdditionAccess,
  prepareSeriesAdditionAccessInput,
  statusSeriesAdditionAccessInput,
  confirmSeriesAdditionAccessInput,
} from "./active-series-addition-access.js";
import {
  createActiveSeriesAdditionExecution,
  seriesAdditionReviewOutput,
  seriesAdditionExecutionOutput,
  seriesAdditionReceiptOutput,
} from "./active-series-addition-execution.js";
import { type SeriesAdditionIntent } from "./sonarr-addition-contract.js";
import { type VerifiedArrConnect } from "./verified-arr-status.js";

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
const selection = {
  profileId: 2,
  folderId: 3,
  tagIds: [4],
  seriesType: "standard",
  seasonFolder: true,
  mode: "unmonitored",
  seasonSelection: { kind: "none" },
  includeSpecials: false,
  futureSeasons: false,
};
const request = { source, tvdbId: 420, selection };
type Options = Parameters<typeof createActiveSeriesAdditionExecution>[0];
type Store = Options["store"];
type WriteConnect = NonNullable<Options["seriesConnect"]>;
type Channel = Awaited<ReturnType<WriteConnect>>;
type ReadChannel = Awaited<ReturnType<VerifiedArrConnect>>;
type LedgerResult = Awaited<ReturnType<Store["runArrSeriesAdditionLedger"]>>;
const response = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: Buffer.from(JSON.stringify(body)),
});
const binding = {
  id: source,
  kind: "sonarr" as const,
  baseUrl,
  revision,
  activationId,
  writeEpoch,
};
function fixture() {
  let qualified = false,
    enabled = false,
    held = false,
    now = 1000,
    rev = revision,
    operation: SeriesAdditionIntent | undefined;
  const signedIn = vi.fn(async () => true),
    token = createWebSessionToken(),
    cap = {
      actor: "owner",
      scope: "scope",
      channel: "web" as const,
      sessionDigest: token.digest,
      permission: {
        signal: new AbortController().signal,
        stillSignedIn: signedIn,
      },
    };
  const receipt = (
    state:
      | "reserved"
      | "dispatching"
      | "accepted"
      | "outcome-unknown"
      | "registration-observed",
    id: number | null = null,
  ) => ({
    operationId: operation!.operationId,
    source,
    tvdbId: 420,
    state,
    reason:
      state === "accepted"
        ? ("native-accepted" as const)
        : state === "registration-observed"
          ? ("registration-observed" as const)
          : state === "dispatching"
            ? ("claimed" as const)
            : state === "outcome-unknown"
              ? ("transport-unknown" as const)
              : ("confirmed" as const),
    nativeSeriesId: id,
    createdAtMs: 1000,
    updatedAtMs: 1001,
    monitoring:
      state === "accepted"
        ? ("series-reported-unmonitored" as const)
        : ("not-verified" as const),
    episodes: "not-verified" as const,
    searchRequested: false as const,
    download: "not-verified" as const,
  });
  const ledger = vi.fn<Store["runArrSeriesAdditionLedger"]>(
    async (_actor, action, value) => {
      switch (action) {
        case "access":
          return {
            state: "access",
            enabled,
            writeHeld: held,
            revision: rev,
            activationId,
            writeEpoch: enabled ? writeEpoch : null,
          };
        case "grant":
          enabled = true;
          return { state: "granted", activationId, writeEpoch };
        case "revoke":
          enabled = false;
          return { state: "revoked" };
        case "reserve":
          operation = value as SeriesAdditionIntent;
          return { state: "reserved", receipt: receipt("reserved") };
        case "claim":
          return {
            state: "claimed",
            claimId: "claim",
            receipt: receipt("dispatching"),
          };
        case "admit":
          return { state: "admitted" };
        case "settle":
          return { state: "recorded", receipt: receipt("accepted", 81) };
        case "read":
          return { state: "observed", receipt: receipt("accepted", 81) };
        case "reconcile-check":
          return {
            state: "reconcile-ready",
            revision: rev,
            activationId,
            tvdbId: 420,
          };
        case "reconcile":
          return {
            state: "recorded",
            receipt: receipt("registration-observed", 81),
          };
        default:
          return { state: "denied" };
      }
    },
  );
  const store: Store = {
    runArrSeriesAdditionLedger: ledger,
    readActiveArrBinding: vi.fn<Store["readActiveArrBinding"]>(async () => ({
      id: source,
      kind: "sonarr",
      baseUrl,
      revision: rev,
    })),
    readActiveArrKey: vi.fn<Store["readActiveArrKey"]>(async () =>
      Buffer.from("fictional-key"),
    ),
    readActiveSeriesAdditionBinding: vi.fn<
      Store["readActiveSeriesAdditionBinding"]
    >(async () => (enabled && !held ? { ...binding, revision: rev } : null)),
    readActiveSeriesAdditionKey: vi.fn<Store["readActiveSeriesAdditionKey"]>(
      async () => Buffer.from("fictional-key"),
    ),
  };
  const peer = () => ({
    address,
    port: 9443,
    tls: { authorized: true, identity: "sonarr.lan", protocol: "TLSv1.3" },
  });
  let registered = false;
  const exchange = vi.fn<ReadChannel["exchange"]>(async (q) => {
    if (q.path.endsWith("/system/status"))
      return response({ appName: "Sonarr", version: "4.0.20.3014" });
    if (q.path.includes("/series?tvdbId="))
      return response(
        registered
          ? [{ id: 81, tvdbId: 420, title: "Fixture series", monitored: false }]
          : [],
      );
    if (q.path.includes("/series/lookup?"))
      return response([
        {
          id: 0,
          tvdbId: 420,
          title: "Fixture series",
          year: 2025,
          seasons: [{ seasonNumber: 0 }, { seasonNumber: 1 }],
          seriesType: "standard",
        },
      ]);
    if (q.path.endsWith("/qualityprofile"))
      return response([{ id: 2, name: "HD", cutoff: 7 }]);
    if (q.path.endsWith("/rootfolder"))
      return response([{ id: 3, path: "/fixture/series" }]);
    if (q.path.endsWith("/tag")) return response([{ id: 4, label: "family" }]);
    throw Error("Unexpected read");
  });
  const dispatch = vi.fn<Channel["dispatch"]>(async (q) => {
    registered = true;
    return response({ ...q.command, id: 81 }, 201);
  });
  const options = {
    store,
    approval,
    openEnvelope: () => null,
    nativeQualified: () => qualified,
    connect: async () => ({ peer, exchange, close: () => {} }),
    seriesConnect: async () => ({ peer, dispatch, close: () => {} }),
  };
  return {
    cap,
    token,
    signedIn,
    store,
    ledger,
    dispatch,
    exchange,
    options,
    qualify: (value: boolean) => {
      qualified = value;
    },
    enable: (value: boolean) => {
      enabled = value;
    },
    hold: (value: boolean) => {
      held = value;
    },
    advance: () => {
      now += 120001;
    },
    changeRevision: () => {
      rev = "b".repeat(64);
    },
    register: () => {
      registered = true;
    },
    access: createActiveSeriesAdditionAccess(options, () => now),
    execute: createActiveSeriesAdditionExecution(options, () => now),
    receipt,
    getOperation: () => operation,
    result: (r: LedgerResult) => ledger.mockResolvedValueOnce(r),
  };
}
test("internal grant is closed by default, binds session proof, grants once and can revoke without qualification", async () => {
  const f = fixture(),
    prepare = prepareSeriesAdditionAccessInput.parse({
      action: "series-addition-access-prepare",
      draftId: source,
      enable: true,
    }),
    status = statusSeriesAdditionAccessInput.parse({
      action: "series-addition-access-status",
      draftId: source,
    });
  const call = (
    input: Parameters<typeof f.access>[3],
    token = f.token.token,
    scope = "scope",
  ) => f.access("owner", token, scope, input, f.cap.permission);
  expect(await call(status)).toEqual({
    state: "series-addition-access-status",
    enabled: false,
    writeHeld: false,
    nativeQualified: false,
  });
  expect(await call(prepare)).toEqual({ state: "stale" });
  expect(f.ledger.mock.calls.map((c) => c[1])).toEqual(["access", "access"]);
  f.qualify(true);
  f.hold(true);
  expect(await call(prepare)).toEqual({ state: "stale" });
  f.hold(false);
  const review = await call(prepare);
  if (review.state !== "series-addition-access-preview") throw Error("review");
  const confirm = confirmSeriesAdditionAccessInput.parse({
    action: "series-addition-access-confirm",
    draftId: source,
    enable: true,
    proof: review.proof,
  });
  expect(await call(confirm, createWebSessionToken().token)).toEqual({
    state: "stale",
  });
  expect(await call(confirm, f.token.token, "other")).toEqual({
    state: "stale",
  });
  expect(await call(confirm)).toEqual({
    state: "series-addition-access-changed",
    enabled: true,
  });
  expect(await call(confirm)).toEqual({ state: "stale" });
  f.qualify(false);
  const revoke = await call({ ...prepare, enable: false });
  if (revoke.state !== "series-addition-access-preview")
    throw Error("revoke review");
  expect(
    await call({ ...confirm, enable: false, proof: revoke.proof }),
  ).toEqual({ state: "series-addition-access-changed", enabled: false });
  expect(f.dispatch).not.toHaveBeenCalled();
  expect(f.exchange).not.toHaveBeenCalled();
});
test("stale revision, expired proof, invalid session and lost qualification cannot grant", async () => {
  for (const reason of ["expired", "revision", "qualification"]) {
    const f = fixture();
    f.qualify(true);
    const input = prepareSeriesAdditionAccessInput.parse({
      action: "series-addition-access-prepare",
      draftId: source,
      enable: true,
    });
    const call = (i: Parameters<typeof f.access>[3]) =>
      f.access("owner", f.token.token, "scope", i, f.cap.permission);
    const review = await call(input);
    if (review.state !== "series-addition-access-preview")
      throw Error("review");
    if (reason === "expired") f.advance();
    if (reason === "revision") f.changeRevision();
    if (reason === "qualification") f.qualify(false);
    expect(
      await call({
        action: "series-addition-access-confirm",
        draftId: source,
        enable: true,
        proof: review.proof,
      }),
    ).toEqual({ state: "stale" });
    expect(f.ledger.mock.calls.some((c) => c[1] === "grant")).toBe(false);
    expect(
      await f.access("owner", "invalid", "scope", input, f.cap.permission),
    ).toEqual({ state: "denied" });
  }
});
test("qualification and exact source grant protect confirm, preview is read only, cross-session proofs and replay are refused", async () => {
  const f = fixture();
  f.enable(true);
  expect(await f.execute.prepare(f.cap, request)).toEqual({
    state: "not-submitted",
  });
  expect(f.exchange).not.toHaveBeenCalled();
  f.qualify(true);
  f.enable(false);
  expect(await f.execute.prepare(f.cap, request)).toEqual({
    state: "not-submitted",
  });
  f.enable(true);
  expect(
    await f.execute.prepare(f.cap, {
      ...request,
      selection: { ...selection, mode: "monitor-only" },
    }),
  ).toEqual({ state: "not-submitted" });
  const review = await f.execute.prepare(f.cap, request);
  expect(seriesAdditionReviewOutput.parse(review)).toMatchObject({
    state: "series-addition-review",
    settings: {
      monitored: false,
      futureSeasons: false,
      searchRequested: false,
      seasons: [
        { seasonNumber: 0, monitored: false },
        { seasonNumber: 1, monitored: false },
      ],
    },
  });
  if (review.state !== "series-addition-review") throw Error("review");
  expect(f.dispatch).not.toHaveBeenCalled();
  expect(f.ledger).not.toHaveBeenCalled();
  const confirm = { source, proof: review.proof };
  for (const cap of [
    { ...f.cap, actor: "other" },
    { ...f.cap, scope: "another" },
    { ...f.cap, channel: "mcp" as const },
    { ...f.cap, sessionDigest: createWebSessionToken().digest },
  ]) {
    expect(await f.execute.execute(cap, confirm)).toEqual({
      state: "not-submitted",
    });
  }
  const result = await f.execute.execute(f.cap, confirm);
  expect(seriesAdditionExecutionOutput.parse(result)).toMatchObject({
    state: "journal-result",
    result: {
      state: "recorded",
      receipt: {
        tvdbId: 420,
        monitoring: "series-reported-unmonitored",
        episodes: "not-verified",
      },
    },
  });
  expect(f.dispatch).toHaveBeenCalledOnce();
  expect(f.ledger.mock.calls.map((c) => c[1])).toEqual([
    "reserve",
    "claim",
    "admit",
    "settle",
  ]);
  expect(await f.execute.execute(f.cap, confirm)).toEqual({
    state: "not-submitted",
  });
  expect(f.dispatch).toHaveBeenCalledOnce();
  const receipt = await f.execute.readReceipt(f.cap, {
    source,
    operationId: review.proof,
  });
  expect(seriesAdditionReceiptOutput.parse(receipt)).toMatchObject({
    state: "series-addition-receipt",
    receipt: { state: "accepted" },
  });
  f.qualify(false);
  f.enable(false);
  const reconciliation = await f.execute.reconcileReceipt(f.cap, {
    source,
    operationId: review.proof,
  });
  expect(seriesAdditionReceiptOutput.parse(reconciliation)).toMatchObject({
    state: "series-addition-receipt",
    receipt: { state: "registration-observed", monitoring: "not-verified" },
  });
  expect(f.dispatch).toHaveBeenCalledOnce();
});
test("expired proof, source reactivation, grant loss, duplicate and qualification loss prevent native POST", async () => {
  for (const reason of [
    "expiry",
    "revision",
    "grant",
    "duplicate",
    "qualification",
    "clear",
  ]) {
    const f = fixture();
    f.qualify(true);
    f.enable(true);
    const review = await f.execute.prepare(f.cap, request);
    if (review.state !== "series-addition-review") throw Error("review");
    if (reason === "expiry") f.advance();
    if (reason === "revision") f.changeRevision();
    if (reason === "grant") f.enable(false);
    if (reason === "duplicate") f.register();
    if (reason === "qualification") f.qualify(false);
    if (reason === "clear") f.execute.clearSource(source);
    expect(
      await f.execute.execute(f.cap, { source, proof: review.proof }),
    ).toEqual({ state: "not-submitted" });
    expect(f.dispatch).not.toHaveBeenCalled();
  }
});

test("group child proof is deterministic, sealed from singleton confirmation, and cannot be replayed", async () => {
  const f = fixture();
  f.qualify(true);
  f.enable(true);
  const proof = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const review = await f.execute.prepareBatchChild(f.cap, request, proof);
  expect(review).toMatchObject({
    state: "series-addition-review",
    proof,
    tvdbId: 420,
    settings: {
      monitored: false,
      futureSeasons: false,
      searchRequested: false,
    },
  });
  const confirm = { source, proof };
  expect(await f.execute.prepareBatchChild(f.cap, request, proof)).toEqual({
    state: "not-submitted",
  });
  expect(await f.execute.execute(f.cap, confirm)).toEqual({
    state: "not-submitted",
  });
  expect(f.dispatch).not.toHaveBeenCalled();
  expect(
    await f.execute.executeBatchChild({ ...f.cap, scope: "foreign" }, confirm),
  ).toEqual({ state: "not-submitted" });
  expect(await f.execute.executeBatchChild(f.cap, confirm)).toMatchObject({
    state: "journal-result",
    result: { state: "recorded", receipt: { operationId: proof, tvdbId: 420 } },
  });
  expect(f.dispatch).toHaveBeenCalledOnce();
  expect(await f.execute.executeBatchChild(f.cap, confirm)).toEqual({
    state: "not-submitted",
  });
  expect(await f.execute.observeBatchExisting(f.cap, request)).toBe(81);
  const second = "aaaaaaaa-bbbb-4ccc-8ddd-ffffffffffff";
  expect(await f.execute.prepareBatchChild(f.cap, request, second)).toEqual({
    state: "series-addition-existing",
    source,
    tvdbId: 420,
    nativeSeriesId: 81,
  });
  expect(
    await f.execute.executeBatchChild(f.cap, { source, proof: second }),
  ).toEqual({ state: "not-submitted" });
  expect(f.dispatch).toHaveBeenCalledOnce();
});

test("clearing or discarding group child proofs prevents later confirmation", async () => {
  for (const kind of ["discard", "clear", "expiry"] as const) {
    const f = fixture();
    f.qualify(true);
    f.enable(true);
    const proof = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    expect(
      (await f.execute.prepareBatchChild(f.cap, request, proof)).state,
    ).toBe("series-addition-review");
    if (kind === "discard") f.execute.discardBatchChildren([proof]);
    if (kind === "clear") f.execute.clearSource(source);
    if (kind === "expiry") f.advance();
    expect(await f.execute.executeBatchChild(f.cap, { source, proof })).toEqual(
      { state: "not-submitted" },
    );
    expect(f.dispatch).not.toHaveBeenCalled();
  }
});
