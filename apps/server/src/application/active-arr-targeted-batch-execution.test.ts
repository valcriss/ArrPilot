import { expect, test, vi } from "vitest";
import type {
  CommandReceipt,
  CommandTarget,
  NativeTargetedBatchContext,
  ProductionNativeTargetedBatchAuthority,
} from "@arrpilot/database";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import {
  createTargetedSearchBatchExecution,
  targetedBatchChildId,
  nativeTargetedBatchPlanDigest,
  targetedBatchOutput,
} from "./active-arr-targeted-batch-execution.js";
import {
  createTargetedSearchPlans,
  wantedTargetKey,
} from "./private-targeted-search-plan.js";
import {
  attachPrivateWantedSelection,
  attachPrivateWantedTriage,
  privateWantedInput,
  projectPrivateWanted,
  wantedQueueCoverage,
} from "./private-arr-wanted.js";
import { projectPrivateQueue } from "./private-arr-queue.js";

const nativeAuthorities = vi.hoisted(
  () => new WeakMap<object, { context: unknown; identity: unknown }>(),
);
vi.mock("@arrpilot/database", async (original) => ({
  ...(await original<typeof import("@arrpilot/database")>()),
  isProductionNativeTargetedBatchAuthority: (x: unknown) =>
    !!x && typeof x === "object" && nativeAuthorities.has(x),
  productionNativeTargetedBatchBinding: (x: unknown) =>
    x && typeof x === "object"
      ? (nativeAuthorities.get(x)?.identity ?? null)
      : null,
  productionNativeTargetedBatchContext: (x: unknown) =>
    x && typeof x === "object"
      ? (nativeAuthorities.get(x)?.context ?? null)
      : null,
}));
const source = "arr-12345678-1234-1234-1234-123456789abc",
  baseUrl = "https://arr.fixture.invalid/",
  address = "192.168.10.2";
const revision = "a".repeat(64),
  writeEpoch = "a28aa3bb-85ac-4a2e-901e-aa1a7f6dbe80",
  scope = "web-test";
const approval = parsePrivateArrApproval({
  version: 1,
  sources: [{ draftId: source, baseUrl, address, keySha256: "ab".repeat(32) }],
});
const binding = {
  id: source,
  kind: "radarr" as const,
  baseUrl,
  revision,
  writeEpoch,
};
function mint(context: NativeTargetedBatchContext) {
  const authority = {} as ProductionNativeTargetedBatchAuthority;
  nativeAuthorities.set(authority, {
    context,
    identity: {
      actor: "alice",
      source,
      operation: "targeted-search",
      revision,
      writeEpoch,
      activationId: writeEpoch,
    },
  });
  return authority;
}
const target = (id: number) => ({
  kind: "film" as const,
  movieId: id,
  tmdbId: 400 + id,
});
const targets = [target(1), target(2), target(3)],
  at = new Date();
const page = (records: unknown[]) => ({
  page: 1,
  pageSize: 25,
  totalRecords: records.length,
  records,
});
type Options = Parameters<typeof createTargetedSearchBatchExecution>[0];
type Attempt = NonNullable<
  Parameters<typeof createTargetedSearchBatchExecution>[1]
>;
function fixture(advanceMs = 0) {
  let fakeTime = 0;
  const plans = createTargetedSearchPlans();
  const reserved = new Set<string>(),
    changed = new Set<number>();
  const stamp = vi.fn(async () => binding as typeof binding | null);
  const signedIn = vi.fn(async () => true);
  const permission = {
    signal: new AbortController().signal,
    stillSignedIn: signedIn,
  };
  const inspect: Options["inspectWanted"] = async (actor, raw, p) => {
    const q = privateWantedInput.parse(raw);
    const rows = targets.map((t) => ({
      id: t.movieId,
      tmdbId: t.tmdbId,
      title: "Fixture " + t.movieId,
      monitored: true,
      hasFile: false,
      isAvailable: true,
      qualityProfileId: changed.has(t.movieId) ? 8 : 7,
    }));
    const queue = page([]);
    const wanted = projectPrivateWanted("Radarr", q, page(rows), at);
    const result = attachPrivateWantedSelection(
      attachPrivateWantedTriage(
        wanted,
        queue,
        projectPrivateQueue("Radarr", 1, queue, at),
      ),
      q.selection!,
    );
    if (result.state !== "observed") throw Error("fixture");
    const plan = plans(
      {
        actor,
        source,
        revision,
        scope: p.selectionScope!,
        writeEpoch: p.planWriteEpoch!,
      },
      result,
      wantedQueueCoverage(result, queue),
      q.selection!.map((t) =>
        reserved.has(wantedTargetKey(t)) ? "own-unresolved" : "none-observed",
      ),
      q.targetedSearch!,
      q.selection!.map(() => "none"),
      p.targetedExecutionReview,
    );
    return { ...result, targetedSearchPlan: plan! };
  };
  const draft = {
    source,
    mode: "missing" as const,
    monitored: true,
    page: 1,
    triage: true as const,
    selection: targets,
    targetedSearch: { stage: "prepare" as const },
  };
  const observePermission = {
    ...permission,
    selectionScope: scope,
    planWriteEpoch: writeEpoch,
    planPreferences: true as const,
  };
  const prepare = async () => {
    const result = await inspect("alice", draft, observePermission);
    if (
      result.state !== "observed" ||
      result.targetedSearchPlan?.state !== "prepared"
    )
      throw Error("fixture not prepared");
    return {
      ...draft,
      targetedSearch: {
        stage: "confirm" as const,
        preparationRef: result.targetedSearchPlan.preparationRef,
      },
    };
  };
  const confirm = async () => {
    const q = await prepare();
    const result = await inspect("alice", q, observePermission);
    if (
      result.state !== "observed" ||
      result.targetedSearchPlan?.state !== "confirmed-preview"
    )
      throw Error("fixture not confirmed");
    return q;
  };
  let failAt: number | null = null,
    changeAfterFirst = false,
    revokeAfterFirst = false;
  const dispatch = vi.fn<Attempt>(async (_actor, raw, permit) => {
    const x = raw as {
      sourceId: string;
      operationId: string;
      target: CommandTarget;
      channel: "web" | "mcp";
      batch: NonNullable<CommandReceipt["batch"]>;
    };
    const key = wantedTargetKey(x.target);
    reserved.add(key);
    expect(await permit.stillAuthorized()).toBe(true);
    expect(await permit.beforeDispatch()).toBe(true);
    const n = x.target.kind === "film" ? x.target.movieId : 0;
    if (failAt === n) return { state: "needs-reconciliation" };
    const receipt: CommandReceipt = {
      sourceId: x.sourceId,
      operationId: x.operationId,
      target: x.target,
      channel: x.channel,
      batch: x.batch,
      sourceBinding: "current-activation",
      operation: "targeted-search",
      state: "accepted",
      reason: "adapter-accepted",
      createdAt: at.toISOString(),
      updatedAt: at.toISOString(),
      dispatchAdmittedAt: at.toISOString(),
      nativeCommandId: 70 + n,
      file: "not-checked",
      transfer: "not-checked",
      events: [
        {
          sequence: 1,
          state: "reserved",
          origin: "actor",
          reason: "confirmed-intent",
          observedAt: at.toISOString(),
        },
      ],
    };
    if (n === 1 && changeAfterFirst) changed.add(2);
    if (n === 1 && revokeAfterFirst) stamp.mockResolvedValue(null);
    fakeTime += advanceMs;
    return { state: "journal-result", result: { state: "recorded", receipt } };
  });
  const execute = createTargetedSearchBatchExecution(
    {
      approval,
      store: {
        readActiveArrWriteBinding: stamp,
        readProductionNativeTargetedBatchBinding: async () => {
          const v = await stamp();
          return v
            ? {
                ...v,
                activationId: writeEpoch,
                operation: "targeted-search" as const,
              }
            : null;
        },
        readActiveArrWriteKey: vi.fn(async () => null),
        runArrCommandLedger: vi.fn(async () => ({
          state: "unavailable" as const,
        })),
      },
      openEnvelope: () => null,
      inspectWanted: inspect,
    },
    dispatch,
    advanceMs > 0 ? () => fakeTime : undefined,
  );
  return {
    execute,
    dispatch,
    prepare,
    confirm,
    permission,
    stamp,
    setFail: (n: number) => {
      failAt = n;
    },
    setChange: () => {
      changeAfterFirst = true;
    },
    setRevoke: () => {
      revokeAfterFirst = true;
    },
  };
}
test("a real confirmed group review is consumed once and executes distinct singleton identities in order", async () => {
  const f = fixture(),
    unconfirmed = await f.prepare();
  expect(
    await f.execute("alice", scope, unconfirmed, "web", f.permission),
  ).toEqual({ state: "not-submitted" });
  expect(f.dispatch).not.toHaveBeenCalled();
  const q = await f.confirm();
  const result = targetedBatchOutput.parse(
    await f.execute("alice", scope, q, "web", f.permission),
  );
  expect(result.state).toBe("batch-result");
  if (result.state !== "batch-result") throw Error("fixture");
  expect(result.entries.map((e) => e.outcome)).toEqual([
    "accepted",
    "accepted",
    "accepted",
  ]);
  expect(result.entries.map((e) => e.operationId)).toEqual(
    targets.map((t, i) =>
      targetedBatchChildId(q.targetedSearch.preparationRef, source, i, t),
    ),
  );
  expect(new Set(result.entries.map((e) => e.operationId)).size).toBe(3);
  expect(result.entries.map((e) => e.nativeCommandId)).toEqual([71, 72, 73]);
  expect(result.file).toBe("not-checked");
  expect(await f.execute("alice", scope, q, "web", f.permission)).toEqual({
    state: "not-submitted",
  });
  expect(f.dispatch).toHaveBeenCalledTimes(3);
});
test("a changed item is skipped, an uncertain result stops the remainder, and revocation stops before the next dispatch", async () => {
  const changed = fixture();
  changed.setChange();
  const a = await changed.execute(
    "alice",
    scope,
    await changed.confirm(),
    "mcp",
    changed.permission,
  );
  expect(a).toMatchObject({
    state: "batch-result",
    entries: [
      { outcome: "accepted" },
      { outcome: "skipped" },
      { outcome: "accepted" },
    ],
  });
  expect(changed.dispatch).toHaveBeenCalledTimes(2);
  const uncertain = fixture();
  uncertain.setFail(2);
  const b = await uncertain.execute(
    "alice",
    scope,
    await uncertain.confirm(),
    "mcp",
    uncertain.permission,
  );
  expect(b).toMatchObject({
    state: "batch-result",
    entries: [
      { outcome: "accepted" },
      { outcome: "outcome-unknown" },
      { outcome: "not-attempted" },
    ],
  });
  expect(uncertain.dispatch).toHaveBeenCalledTimes(2);
  const revoked = fixture();
  revoked.setRevoke();
  const c = await revoked.execute(
    "alice",
    scope,
    await revoked.confirm(),
    "web",
    revoked.permission,
  );
  expect(c).toMatchObject({
    state: "batch-result",
    entries: [
      { outcome: "accepted" },
      { outcome: "not-attempted" },
      { outcome: "not-attempted" },
    ],
  });
  expect(revoked.dispatch).toHaveBeenCalledOnce();
});
test("native distinct group plan admits exact child capabilities, has its bounded minute budget without expanding Web", async () => {
  const f = fixture(20000),
    q = await f.confirm(),
    ref = q.targetedSearch.preparationRef,
    planDigest = nativeTargetedBatchPlanDigest(
      "alice",
      binding,
      ref,
      targets.map((target) => ({
        target,
        qualityProfileId: 7,
        lastSearchAt: null,
      })),
    ),
    permission = {
      ...f.permission,
      productionCommandAuthority: mint({ stage: "review" }),
    },
    children = vi.fn(async (c: NativeTargetedBatchContext) => mint(c));
  const options = { expectedPlanDigest: planDigest, mintChild: children };
  expect(
    await f.execute("alice", scope, q, "web", permission, options),
  ).toEqual({ state: "not-submitted" });
  expect(await f.execute("alice", scope, q, "mcp", permission)).toEqual({
    state: "not-submitted",
  });
  expect(
    await f.execute("alice", scope, q, "mcp", f.permission, options),
  ).toEqual({ state: "not-submitted" });
  expect(f.dispatch).not.toHaveBeenCalled();
  expect(children).not.toHaveBeenCalled();
  const result = await f.execute("alice", scope, q, "mcp", permission, options);
  expect(result).toMatchObject({
    state: "batch-result",
    entries: targets.map(() => ({ outcome: "accepted" })),
  });
  expect(children.mock.calls.map(([c]) => c)).toEqual(
    targets.map((target, i) => ({
      stage: "child",
      batchRef: ref,
      planDigest,
      childId: targetedBatchChildId(ref, source, i, target),
      position: i + 1,
      size: 3,
      target,
    })),
  );
  for (const [i, call] of f.dispatch.mock.calls.entries()) {
    const actual = call[2].productionAuthority as object;
    expect(nativeAuthorities.get(actual)?.context).toEqual(
      children.mock.calls[i]![0],
    );
  }
  expect(
    await f.execute("alice", scope, q, "mcp", permission, options),
  ).toEqual({ state: "not-submitted" });
  const web = fixture(20000);
  expect(
    await web.execute(
      "alice",
      scope,
      await web.confirm(),
      "web",
      web.permission,
    ),
  ).toMatchObject({
    entries: [
      { outcome: "accepted" },
      { outcome: "not-attempted" },
      { outcome: "not-attempted" },
    ],
  });
  const expired = fixture(31000),
    q2 = await expired.confirm(),
    ref2 = q2.targetedSearch.preparationRef;
  const d2 = nativeTargetedBatchPlanDigest(
    "alice",
    binding,
    ref2,
    targets.map((target) => ({
      target,
      qualityProfileId: 7,
      lastSearchAt: null,
    })),
  );
  expect(
    await expired.execute(
      "alice",
      scope,
      q2,
      "mcp",
      {
        ...expired.permission,
        productionCommandAuthority: mint({ stage: "review" }),
      },
      { expectedPlanDigest: d2, mintChild: children },
    ),
  ).toMatchObject({
    entries: [
      { outcome: "accepted" },
      { outcome: "accepted" },
      { outcome: "not-attempted" },
    ],
  });
});
test("wrong exact plan digest consumes no command; denied child stops without borrowing singleton authority", async () => {
  const f = fixture(),
    q = await f.confirm(),
    permission = {
      ...f.permission,
      productionCommandAuthority: mint({ stage: "review" }),
    },
    child = vi.fn(async (c: NativeTargetedBatchContext) => mint(c));
  expect(
    await f.execute("alice", scope, q, "mcp", permission, {
      expectedPlanDigest: "f".repeat(64),
      mintChild: child,
    }),
  ).toEqual({ state: "not-submitted" });
  expect(child).not.toHaveBeenCalled();
  expect(f.dispatch).not.toHaveBeenCalled();
  const g = fixture(),
    q2 = await g.confirm(),
    planDigest = nativeTargetedBatchPlanDigest(
      "alice",
      binding,
      q2.targetedSearch.preparationRef,
      targets.map((target) => ({
        target,
        qualityProfileId: 7,
        lastSearchAt: null,
      })),
    );
  const mintChild = vi.fn(async (c: NativeTargetedBatchContext) =>
    c.stage === "child" && c.position === 1 ? mint(c) : null,
  );
  expect(
    await g.execute(
      "alice",
      scope,
      q2,
      "mcp",
      {
        ...g.permission,
        productionCommandAuthority: mint({ stage: "review" }),
      },
      { expectedPlanDigest: planDigest, mintChild },
    ),
  ).toMatchObject({
    entries: [
      { outcome: "accepted" },
      { outcome: "not-attempted" },
      { outcome: "not-attempted" },
    ],
  });
  expect(g.dispatch).toHaveBeenCalledOnce();
});
