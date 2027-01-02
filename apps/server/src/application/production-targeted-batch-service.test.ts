import { expect, test, vi } from "vitest";
import { createProductionTargetedBatchService } from "./production-targeted-batch-service.js";
import {
  nativeTargetedBatchPlanDigest,
  targetedBatchChildId,
} from "./active-arr-targeted-batch-execution.js";
import { createTargetedSearchPlans } from "./private-targeted-search-plan.js";
import {
  attachPrivateWantedSelection,
  attachPrivateWantedTriage,
  projectPrivateWanted,
  wantedQueueCoverage,
  type PrivateWantedInput,
} from "./private-arr-wanted.js";
import { projectPrivateQueue } from "./private-arr-queue.js";
const mock = vi.hoisted(() => ({
  binding: vi.fn(),
  context: vi.fn(),
  stamp: vi.fn(),
  inspect: vi.fn(),
  execute: vi.fn(),
  observe: vi.fn(),
  reconcile: vi.fn(),
}));
vi.mock("@arrpilot/database", async (original) => ({
  ...(await original<typeof import("@arrpilot/database")>()),
  productionNativeTargetedBatchBinding: mock.binding,
  productionNativeTargetedBatchContext: mock.context,
  productionNativeTargetedBatchStamp: mock.stamp,
}));
vi.mock("./private-arr-draft-inspection.js", async (original) => ({
  ...(await original<typeof import("./private-arr-draft-inspection.js")>()),
  createPrivateArrDraftInspection: () => ({ inspectWanted: mock.inspect }),
}));
vi.mock("./active-arr-targeted-batch-execution.js", async (original) => ({
  ...(await original<
    typeof import("./active-arr-targeted-batch-execution.js")
  >()),
  createTargetedSearchBatchExecution: () => mock.execute,
}));
vi.mock("./private-command-observation.js", () => ({
  createPrivateCommandObservation: () => mock.observe,
}));
vi.mock("./private-command-reconciliation.js", async (original) => ({
  ...(await original<typeof import("./private-command-reconciliation.js")>()),
  createPrivateCommandReconciliation: () => mock.reconcile,
}));
const source = "arr-11111111-1111-4111-8111-111111111111",
  foreign = "arr-22222222-2222-4222-8222-222222222222",
  ref = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001",
  epoch = "aaaaaaaa-bbbb-4ccc-8ddd-000000000002";
const targets = [
  { kind: "film" as const, movieId: 42, tmdbId: 12345 },
  { kind: "film" as const, movieId: 43, tmdbId: 12348 },
];
const binding = {
  actor: "owner",
  source,
  operation: "targeted-search",
  revision: "a".repeat(64),
  activationId: ref,
  writeEpoch: epoch,
};
const query = { source, targets, page: 1 };
const page = (records: unknown[]) => ({
  page: 1,
  pageSize: 25,
  totalRecords: records.length,
  records,
});
function fixture() {
  vi.resetAllMocks();
  mock.binding.mockReturnValue(binding);
  mock.context.mockReturnValue({ stage: "review" });
  mock.stamp.mockReturnValue("stamp");
  const pin = vi.fn(() => ({
    baseUrl: "https://fictional.invalid/",
    address: "192.168.244.1",
    keySha256: "a".repeat(64),
  }));
  const readBinding = vi.fn(async () => binding),
    journal = vi.fn(async () => ({ state: "not-visible" }));
  const service = createProductionTargetedBatchService({
    store: {
      readProductionNativeTargetedBatchBinding: readBinding,
      runProductionNativeTargetedBatchLedger: journal,
    },
    approval: { find: pin },
    openEnvelope: vi.fn(),
  } as unknown as Parameters<typeof createProductionTargetedBatchService>[0]);
  const authority = {} as Parameters<typeof service>[0]["authority"],
    signal = AbortSignal.timeout(10000),
    stillAuthorized = vi.fn(async () => true),
    mintChild = vi.fn(async () => null);
  const cap = { actor: "owner", authority, signal, stillAuthorized, mintChild };
  const plans = createTargetedSearchPlans();
  mock.inspect.mockImplementation(
    async (_actor, q: PrivateWantedInput, permission) => {
      const at = new Date(),
        queue = page([]);
      const movies = targets.map((t) => ({
        id: t.movieId,
        tmdbId: t.tmdbId,
        title: "Fictional " + t.movieId,
        monitored: true,
        hasFile: false,
        isAvailable: true,
        qualityProfileId: 9,
      }));
      const output = attachPrivateWantedSelection(
        attachPrivateWantedTriage(
          projectPrivateWanted("Radarr", q, page(movies), at),
          queue,
          projectPrivateQueue("Radarr", 1, queue, at),
        ),
        q.selection!,
      );
      if (output.state !== "observed") throw Error("fixture");
      return {
        ...output,
        targetedSearchPlan: plans(
          {
            actor: "owner",
            scope: permission.selectionScope,
            source,
            revision: binding.revision,
            writeEpoch: binding.writeEpoch,
          },
          output,
          wantedQueueCoverage(output, queue),
          q.selection!.map(() => "none-observed"),
          q.targetedSearch!,
          q.selection!.map(() => "none"),
        ),
      };
    },
  );
  return { service, cap, pin, readBinding, journal };
}
test("review, confirmation and execution use only the exact opaque grant and unchanged digest", async () => {
  const f = fixture();
  expect(
    await f.service({ ...f.cap, actor: "foreign" }, "review", query),
  ).toBeNull();
  expect(
    await f.service(f.cap, "review", { ...query, source: foreign }),
  ).toBeNull();
  expect(
    await f.service({ ...f.cap, signal: AbortSignal.abort() }, "review", query),
  ).toBeNull();
  mock.binding.mockReturnValueOnce(null);
  expect(await f.service(f.cap, "review", query)).toBeNull();
  mock.context.mockReturnValueOnce(null);
  expect(await f.service(f.cap, "review", query)).toBeNull();
  mock.stamp.mockReturnValueOnce(null);
  expect(await f.service(f.cap, "review", query)).toBeNull();
  f.pin.mockReturnValueOnce(null as never);
  expect(await f.service(f.cap, "review", query)).toBeNull();
  f.pin.mockReturnValueOnce({
    baseUrl: "http://fictional.invalid/",
    address: "192.168.244.1",
    keySha256: "a".repeat(64),
  });
  expect(await f.service(f.cap, "review", query)).toBeNull();
  f.cap.stillAuthorized.mockResolvedValueOnce(false);
  expect(await f.service(f.cap, "review", query)).toBeNull();
  for (const wrong of [
    null,
    { ...binding, revision: "b".repeat(64) },
    { ...binding, activationId: epoch },
    { ...binding, writeEpoch: ref },
  ]) {
    f.readBinding.mockResolvedValueOnce(wrong as never);
    expect(await f.service(f.cap, "review", query)).toBeNull();
  }
  mock.context.mockReturnValueOnce({ stage: "receipt" });
  expect(await f.service(f.cap, "review", query)).toBeNull();
  mock.inspect.mockResolvedValueOnce({ state: "bad" });
  expect(await f.service(f.cap, "review", query)).toBeNull();
  mock.inspect.mockResolvedValueOnce({ state: "unavailable" });
  expect(await f.service(f.cap, "review", query)).toEqual({
    state: "batch-review",
    page: { state: "unavailable" },
    planDigest: null,
  });
  const prepared = (await f.service(f.cap, "review", query)) as {
    page: { targetedSearchPlan: { state: string; preparationRef: string } };
    planDigest: unknown;
  };
  expect(prepared.page.targetedSearchPlan.state).toBe("prepared");
  expect(prepared.planDigest).toBeNull();
  const preparationRef = prepared.page.targetedSearchPlan.preparationRef;
  const confirmed = (await f.service(f.cap, "review", {
    ...query,
    preparationRef,
  })) as {
    page: {
      targetedSearchPlan: {
        state: string;
        items: Parameters<typeof nativeTargetedBatchPlanDigest>[3];
      };
    };
    planDigest: string;
  };
  expect(confirmed.page.targetedSearchPlan.state).toBe("confirmed-preview");
  expect(confirmed.planDigest).toBe(
    nativeTargetedBatchPlanDigest(
      "owner",
      { id: source, revision: binding.revision, writeEpoch: epoch },
      preparationRef,
      confirmed.page.targetedSearchPlan.items,
    ),
  );
  const launch = {
    ...query,
    preparationRef,
    planDigest: confirmed.planDigest,
    confirmedByUser: true,
  };
  expect(
    await f.service(f.cap, "execute", { ...launch, confirmedByUser: false }),
  ).toBeNull();
  expect(mock.execute).not.toHaveBeenCalled();
  mock.execute.mockResolvedValueOnce({ state: "not-submitted" });
  expect(await f.service(f.cap, "execute", launch)).toEqual({
    state: "not-submitted",
  });
  expect(mock.execute).toHaveBeenCalledWith(
    "owner",
    "production-native-targeted-batch:stamp",
    expect.objectContaining({ selection: targets }),
    "mcp",
    expect.objectContaining({ productionCommandAuthority: f.cap.authority }),
    { expectedPlanDigest: confirmed.planDigest, mintChild: f.cap.mintChild },
  );
  mock.execute.mockResolvedValueOnce({
    state: "batch-result",
    source,
    batchRef: preparationRef,
    entries: [],
  });
  expect(await f.service(f.cap, "execute", launch)).toMatchObject({
    state: "batch-result",
    planDigest: confirmed.planDigest,
  });
  mock.execute.mockImplementationOnce(async () => {
    f.cap.stillAuthorized.mockResolvedValueOnce(false);
    return { state: "batch-result" };
  });
  expect(await f.service(f.cap, "execute", launch)).toBeNull();
});
test("receipt and reconciliation are restricted to original context and live exact source", async () => {
  const f = fixture(),
    planDigest = "d".repeat(64),
    target = targets[0]!,
    operationId = targetedBatchChildId(ref, source, 0, target);
  const q = { source, batchRef: ref, planDigest, position: 1, size: 2, target };
  const context = {
    stage: "receipt",
    batchRef: ref,
    planDigest,
    position: 1,
    size: 2,
    target,
    childId: operationId,
  };
  expect(await f.service(f.cap, "receipt", q)).toBeNull();
  expect(f.journal).not.toHaveBeenCalled();
  for (const wrong of [
    { ...context, childId: epoch },
    { ...context, batchRef: epoch },
    { ...context, planDigest: "e".repeat(64) },
    { ...context, position: 2 },
    { ...context, size: 3 },
    { ...context, target: targets[1] },
  ]) {
    mock.context.mockReturnValueOnce(wrong);
    expect(await f.service(f.cap, "receipt", q)).toBeNull();
  }
  expect(f.journal).not.toHaveBeenCalled();
  mock.context.mockReturnValue(context);
  expect(await f.service(f.cap, "receipt", q)).toBeNull();
  const at = "2027-01-02T00:00:00.000Z";
  const row = {
    operationId,
    sourceId: source,
    sourceBinding: "current-activation",
    operation: "targeted-search",
    channel: "mcp",
    target,
    state: "accepted",
    reason: "adapter-accepted",
    createdAt: at,
    updatedAt: at,
    dispatchAdmittedAt: at,
    nativeCommandId: 101,
    batch: { reference: ref, position: 1, size: 2 },
    transfer: "not-checked",
    file: "not-checked",
    events: [
      {
        sequence: 1,
        state: "accepted",
        reason: "adapter-accepted",
        origin: "adapter",
        observedAt: at,
      },
    ],
  };
  f.journal.mockResolvedValueOnce({
    state: "visible",
    receipt: { ...row, channel: "web" },
  } as never);
  expect(await f.service(f.cap, "receipt", q)).toBeNull();
  f.journal.mockResolvedValue({ state: "visible", receipt: row } as never);
  expect(await f.service(f.cap, "receipt", q)).toEqual({
    state: "visible",
    receipt: row,
  });
  expect(f.journal).toHaveBeenLastCalledWith(
    "owner",
    "read",
    { sourceId: source, operationId },
    f.cap.authority,
  );
  mock.reconcile.mockResolvedValueOnce({
    state: "not-reconciled",
    reason: "not-terminal",
  });
  expect(await f.service(f.cap, "reconcile", q)).toEqual({
    state: "not-reconciled",
    reason: "not-terminal",
  });
  expect(mock.reconcile).toHaveBeenCalledWith(
    "owner",
    { source, operationId },
    expect.objectContaining({ productionCommandAuthority: f.cap.authority }),
  );
  mock.reconcile.mockImplementationOnce(async () => {
    f.cap.stillAuthorized.mockResolvedValueOnce(false);
    return { state: "not-reconciled", reason: "not-terminal" };
  });
  expect(await f.service(f.cap, "reconcile", q)).toBeNull();
});
