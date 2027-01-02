import { expect, test, vi } from "vitest";
import { createProductionReleaseGroupService } from "./production-release-group-service.js";
import {
  projectPrivateReleaseObservation,
  createPrivateReleasePages,
  privateReleaseSearchInput,
} from "./private-arr-release-search.js";
import { productionReleaseGroupResultMatches } from "./production-release-group-contract.js";
import type { NativeReleaseGroupContext } from "@arrpilot/database";
import type { ReleaseGroupSelection } from "./production-release-group-plan.js";
const mock = vi.hoisted(() => ({
  binding: vi.fn(),
  context: vi.fn(),
  stamp: vi.fn(),
  proof: vi.fn(),
  stage: vi.fn(),
  review: vi.fn(),
  grab: vi.fn(),
  observe: vi.fn(),
}));
vi.mock("@arrpilot/database", async (original) => ({
  ...(await original<typeof import("@arrpilot/database")>()),
  productionNativeReleaseGroupBinding: mock.binding,
  productionNativeReleaseGroupContext: mock.context,
  productionNativeReleaseGroupReviewStamp: mock.stamp,
}));
vi.mock("./private-arr-draft-inspection.js", async (original) => ({
  ...(await original<typeof import("./private-arr-draft-inspection.js")>()),
  createPrivateArrDraftInspection: () => ({
    readReleaseGroupSelection: mock.proof,
    stageReleaseGrab: mock.stage,
    inspectReleases: mock.review,
  }),
}));
vi.mock("./active-release-grab-execution.js", () => ({
  createActiveReleaseGrabExecution: () => mock.grab,
}));
vi.mock("./private-command-observation.js", () => ({
  createPrivateCommandObservation: () => mock.observe,
}));
const source = "arr-11111111-1111-4111-8111-111111111111",
  ref = (n: number) => "aaaaaaaa-bbbb-4ccc-8ddd-" + String(n).padStart(12, "0");
const binding = {
  actor: "owner",
  source,
  operation: "release-grab",
  revision: "a".repeat(64),
  activationId: ref(1),
  writeEpoch: ref(2),
};
const items: ReleaseGroupSelection[] = [1, 2].map((n) => ({
  target: { kind: "film", movieId: n + 40, tmdbId: n + 120 },
  sessionId: ref(n + 3),
  preparationRef: ref(n + 6),
  rank: 1,
}));
function fixture(lost = false) {
  vi.resetAllMocks();
  mock.binding.mockReturnValue(binding);
  mock.context.mockImplementation(
    (authority: { context: NativeReleaseGroupContext }) => authority.context,
  );
  mock.stamp.mockImplementation(
    (authority: { stamp?: string }) => authority.stamp ?? "group",
  );
  const readBinding = vi.fn(async () => binding),
    journal = vi.fn();
  const pin = vi.fn(() => ({
    baseUrl: "https://fixture.invalid/",
    address: "192.168.244.1",
    keySha256: "a".repeat(64),
  }));

  const service = createProductionReleaseGroupService({
    store: {
      readProductionNativeReleaseGroupBinding: readBinding,
      runProductionNativeReleaseGroupLedger: journal,
    },
    approval: { find: pin },
    openEnvelope: vi.fn(),
    fingerprints: {},
  } as unknown as Parameters<typeof createProductionReleaseGroupService>[0]);
  type Cap = Parameters<typeof service>[0];
  const authority = {
      context: { stage: "review" },
    } as unknown as Cap["authority"],
    mintChild = vi.fn(
      async (context: NativeReleaseGroupContext) =>
        ({ context }) as unknown as Cap["authority"],
    ),
    admitChildWrite = vi.fn(() => true),
    stillAuthorized = vi.fn(async () => true);
  const cap: Cap = {
    actor: "owner",
    authority,
    signal: AbortSignal.timeout(10000),
    stillAuthorized,
    mintChild,
    admitChildWrite,
  };
  const at = new Date().toISOString(),
    expiry = new Date(Date.now() + 60000).toISOString();
  mock.proof.mockImplementation(
    async (_actor, _input, _permission, selection: ReleaseGroupSelection) => {
      const target = selection.target;
      if (target.kind !== "film") return null;
      const candidate = projectPrivateReleaseObservation(target, [
        {
          approved: true,
          rejected: false,
          temporarilyRejected: false,
          downloadAllowed: true,
          mappedMovieId: target.movieId,
          tmdbId: target.tmdbId,
          title: "Synthetic exact release",
          quality: { quality: { id: 5, name: "HDTV", resolution: 1080 } },
          size: 1024,
          protocol: "torrent",
          age: 2,
          customFormatScore: 4,
          customFormats: [{ name: "Example" }],
          indexer: "Synthetic indexer",
          indexerId: 21,
          guid: "hidden-" + target.movieId,
          rejections: [],
        },
      ])?.rows[0];
      return {
        selection,
        expiresAt: expiry,
        evidenceDigest: "a".repeat(64),
        releaseIdentityDigest: String(target.movieId % 10).repeat(64),
        candidate,
      };
    },
  );
  const receipts = new Map<string, unknown>();
  mock.grab.mockImplementation(
    async (
      _cap,
      selection: {
        operationId: string;
        target: ReleaseGroupSelection["target"];
      },
    ) => {
      const state = lost ? "outcome-unknown" : "accepted",
        reason = lost ? "ambiguous-response" : "adapter-accepted";
      const receipt = {
        operationId: selection.operationId,
        sourceId: source,
        sourceBinding: "current-activation",
        operation: "release-grab",
        channel: "mcp",
        target: selection.target,
        state,
        reason,
        createdAt: at,
        updatedAt: at,
        dispatchAdmittedAt: at,
        nativeCommandId: null,
        transfer: "not-checked",
        file: "not-checked",
        events: [
          { sequence: 1, state, reason, origin: "adapter", observedAt: at },
        ],
      };
      receipts.set(selection.operationId, receipt);
      return {
        state: "journal-result",
        result: { state: "recorded", receipt },
      };
    },
  );
  mock.stage.mockImplementation(
    async (_actor, _input, permission, _authority, callback) => {
      const c = mock.context(permission.productionCommandAuthority) as Extract<
        NativeReleaseGroupContext,
        { stage: "child" | "receipt" }
      >;
      const cap = {
        operationId: c.childId,
        sourceId: source,
        target: c.selection.target,
      };
      return {
        state: "staged",
        operationId: c.childId,
        outcome: await callback(cap, () => true, binding.revision),
      };
    },
  );
  journal.mockImplementation(
    async (_actor, _action, q: { operationId: string }) => ({
      state: "visible",
      receipt: receipts.get(q.operationId),
    }),
  );
  return {
    service,
    cap,
    mintChild,
    admitChildWrite,
    stillAuthorized,
    journal,
    pin,
    readBinding,
  };
}
async function prepare(f: ReturnType<typeof fixture>) {
  const result = await f.service(f.cap, "prepare", { source, items });
  expect(result).toMatchObject({ state: "prepared" });
  return (
    result as {
      plan: { groupRef: string; planDigest: string; childIds: string[] };
    }
  ).plan;
}
test("group uses exact one-use plan, two independently admitted children and exact receipt", async () => {
  const f = fixture(),
    plan = await prepare(f);
  const request = {
    source,
    items,
    groupRef: plan.groupRef,
    planDigest: plan.planDigest,
    confirmedByUser: true,
  };
  expect(
    await f.service(f.cap, "execute", { ...request, confirmedByUser: false }),
  ).toBeNull();
  expect(
    await f.service(f.cap, "execute", {
      ...request,
      items: [...items].reverse(),
    }),
  ).toBeNull();
  expect(
    await f.service(f.cap, "execute", {
      ...request,
      planDigest: "b".repeat(64),
    }),
  ).toBeNull();
  expect(mock.stage).not.toHaveBeenCalled();
  const result = await f.service(f.cap, "execute", request);
  expect(result).toMatchObject({
    state: "complete",
    children: [{ status: "accepted" }, { status: "accepted" }],
  });
  expect(f.mintChild).toHaveBeenCalledTimes(2);
  expect(f.admitChildWrite).toHaveBeenCalledTimes(2);
  expect(await f.service(f.cap, "execute", request)).toBeNull();
  expect(mock.grab).toHaveBeenCalledTimes(2);
  const selection = items[0]!,
    operationId = plan.childIds[0]!;
  const query = {
    source,
    groupRef: plan.groupRef,
    planDigest: plan.planDigest,
    position: 1,
    size: 2,
    selection,
    operationId,
  };
  expect(await f.service(f.cap, "receipt", query)).toBeNull();
  const authority = {
    context: {
      stage: "receipt",
      groupRef: plan.groupRef,
      planDigest: plan.planDigest,
      position: 1,
      size: 2,
      selection,
      childId: operationId,
    },
  } as unknown as typeof f.cap.authority;
  expect(
    await f.service({ ...f.cap, authority }, "receipt", query),
  ).toMatchObject({
    state: "visible",
    receipt: { operationId, state: "accepted" },
  });
  expect(
    await f.service({ ...f.cap, authority }, "receipt", {
      ...query,
      planDigest: "f".repeat(64),
    }),
  ).toBeNull();
});
test("group stops on lost reply, quota refusal or changed cached evidence; cancelled plans do not dispatch", async () => {
  const f = fixture(true),
    plan = await prepare(f),
    request = {
      source,
      items,
      groupRef: plan.groupRef,
      planDigest: plan.planDigest,
      confirmedByUser: true,
    };
  const result = await f.service(f.cap, "execute", request);
  expect(result).toMatchObject({
    state: "stopped",
    children: [{ status: "needs-reconciliation" }, { status: "not-attempted" }],
  });
  expect(mock.grab).toHaveBeenCalledTimes(1);
  const g = fixture(),
    p = await prepare(g);
  g.admitChildWrite.mockReturnValue(false);
  expect(
    await g.service(g.cap, "execute", {
      ...request,
      groupRef: p.groupRef,
      planDigest: p.planDigest,
    }),
  ).toMatchObject({
    state: "stopped",
    children: [{ status: "not-submitted" }, { status: "not-attempted" }],
  });
  expect(mock.stage).not.toHaveBeenCalled();
  const h = fixture(),
    pp = await prepare(h);
  mock.proof.mockResolvedValue(null);
  expect(
    await h.service(h.cap, "execute", {
      ...request,
      groupRef: pp.groupRef,
      planDigest: pp.planDigest,
    }),
  ).toMatchObject({
    state: "stopped",
    children: [{ status: "not-qualified" }, { status: "not-attempted" }],
  });
  expect(mock.stage).not.toHaveBeenCalled();
  const j = fixture(),
    pj = await prepare(j);
  expect(
    await j.service(j.cap, "cancel", {
      source,
      groupRef: pj.groupRef,
      planDigest: pj.planDigest,
    }),
  ).toMatchObject({ state: "cancelled" });
  expect(
    await j.service(j.cap, "execute", {
      ...request,
      groupRef: pj.groupRef,
      planDigest: pj.planDigest,
    }),
  ).toBeNull();
  expect(mock.stage).not.toHaveBeenCalled();
});

test("group review and aggregate output expose only exact redacted current evidence", async () => {
  const f = fixture(),
    target = items[0]!.target,
    query = privateReleaseSearchInput.parse({ source, target });
  const pages = createPrivateReleasePages();
  const native = {
    approved: true,
    rejected: false,
    temporarilyRejected: false,
    downloadAllowed: true,
    mappedMovieId: 41,
    tmdbId: 121,
    title: "Synthetic exact release",
    quality: { quality: { id: 5, name: "HDTV", resolution: 1080 } },
    size: 1024,
    protocol: "torrent",
    age: 2,
    customFormatScore: 4,
    customFormats: [{ name: "Example" }],
    indexer: "Synthetic indexer",
    indexerId: 21,
    guid: "private-native-guid",
    rejections: [],
  };
  const observation = projectPrivateReleaseObservation(target, [native])!;
  const page = pages.save(
    query,
    "owner",
    "production-native-release-group:group",
    binding.revision,
    target,
    observation,
  );
  mock.review.mockResolvedValue(page);
  expect(await f.service(f.cap, "review", query)).toEqual(page);
  expect(productionReleaseGroupResultMatches("review", query, page)).toBe(true);
  expect(
    productionReleaseGroupResultMatches(
      "review",
      { ...query, guid: "forbidden" },
      page,
    ),
  ).toBe(false);
  expect(
    productionReleaseGroupResultMatches("review", query, {
      ...page,
      source: "arr-22222222-2222-4222-8222-222222222222",
    }),
  ).toBe(false);
  expect(
    await f.service(f.cap, "review", {
      ...query,
      source: "arr-22222222-2222-4222-8222-222222222222",
    }),
  ).toBeNull();
  mock.review.mockResolvedValue({
    state: "raw-payload",
    guid: "private-native-guid",
  });
  expect(await f.service(f.cap, "review", query)).toBeNull();
  const prepared = await f.service(f.cap, "prepare", { source, items });
  expect(
    productionReleaseGroupResultMatches("prepare", { source, items }, prepared),
  ).toBe(true);
  expect(
    productionReleaseGroupResultMatches(
      "prepare",
      { source, items: items.slice(0, 1) },
      prepared,
    ),
  ).toBe(false);
  expect(
    productionReleaseGroupResultMatches(
      "prepare",
      { source, items: [...items].reverse() },
      prepared,
    ),
  ).toBe(false);
  expect(
    productionReleaseGroupResultMatches("prepare", { source, items }, null),
  ).toBe(false);
  expect(
    productionReleaseGroupResultMatches(
      "prepare",
      { source: "arr-22222222-2222-4222-8222-222222222222", items },
      prepared,
    ),
  ).toBe(false);
  const plan = (
    prepared as {
      plan: { groupRef: string; planDigest: string; childIds: string[] };
    }
  ).plan;
  const cancel = {
    source,
    groupRef: plan.groupRef,
    planDigest: plan.planDigest,
  };
  const cancelled = await f.service(f.cap, "cancel", cancel);
  expect(productionReleaseGroupResultMatches("cancel", cancel, cancelled)).toBe(
    true,
  );
  expect(
    productionReleaseGroupResultMatches(
      "cancel",
      { ...cancel, planDigest: "b".repeat(64) },
      cancelled,
    ),
  ).toBe(false);
  expect(
    productionReleaseGroupResultMatches(
      "cancel",
      { ...cancel, groupRef: ref(20) },
      cancelled,
    ),
  ).toBe(false);
  expect(
    productionReleaseGroupResultMatches(
      "cancel",
      { ...cancel, source: "arr-22222222-2222-4222-8222-222222222222" },
      cancelled,
    ),
  ).toBe(false);
  expect(productionReleaseGroupResultMatches("cancel", {}, cancelled)).toBe(
    false,
  );
  expect(productionReleaseGroupResultMatches("cancel", cancel, null)).toBe(
    false,
  );
  expect(mock.stage).not.toHaveBeenCalled();
});
test("group receipt and observation refuse different identities, revoked access, raw results or targeted command observations", async () => {
  const f = fixture(),
    p = await prepare(f);
  await f.service(f.cap, "execute", {
    source,
    items,
    groupRef: p.groupRef,
    planDigest: p.planDigest,
    confirmedByUser: true,
  });
  const selection = items[0]!,
    operationId = p.childIds[0]!;
  const query = {
    source,
    groupRef: p.groupRef,
    planDigest: p.planDigest,
    position: 1,
    size: 2,
    selection,
    operationId,
  };
  const context = {
    stage: "receipt",
    groupRef: p.groupRef,
    planDigest: p.planDigest,
    position: 1,
    size: 2,
    selection,
    childId: operationId,
  };
  const authority = { context } as unknown as typeof f.cap.authority,
    cap = { ...f.cap, authority };
  const r = await f.service(cap, "receipt", query);
  expect(productionReleaseGroupResultMatches("receipt", query, r)).toBe(true);
  expect(productionReleaseGroupResultMatches("receipt", {}, r)).toBe(false);
  expect(productionReleaseGroupResultMatches("receipt", query, null)).toBe(
    false,
  );
  const receipt = (r as { receipt: Record<string, unknown> }).receipt;
  expect(
    productionReleaseGroupResultMatches("receipt", query, {
      state: "visible",
      receipt: { ...receipt, operation: "targeted-search", nativeCommandId: 1 },
    }),
  ).toBe(false);
  expect(
    productionReleaseGroupResultMatches("receipt", query, {
      state: "visible",
      receipt: { ...receipt, target: items[1]!.target },
    }),
  ).toBe(false);
  const observation = {
    state: "unverified",
    reason: "native-history-unverified",
    source,
    operationId,
    transfer: "not-checked",
    file: "not-checked",
  };
  mock.observe.mockResolvedValue(observation);
  expect(await f.service(cap, "observe", query)).toEqual(observation);
  expect(
    productionReleaseGroupResultMatches("observe", query, observation),
  ).toBe(true);
  expect(
    productionReleaseGroupResultMatches("observe", query, {
      ...observation,
      source: "arr-22222222-2222-4222-8222-222222222222",
    }),
  ).toBe(false);
  expect(
    productionReleaseGroupResultMatches("observe", query, {
      ...observation,
      operationId: ref(20),
    }),
  ).toBe(false);
  expect(productionReleaseGroupResultMatches("observe", query, null)).toBe(
    false,
  );
  expect(
    productionReleaseGroupResultMatches("observe", query, {
      state: "observed",
      source,
      operationId,
      transfer: "not-checked",
      file: "not-checked",
      nativeCommandId: 1,
      status: "completed",
      queuedAt: new Date().toISOString(),
      observedAt: new Date().toISOString(),
      identity: "current-activation-command-target",
    }),
  ).toBe(false);
  expect(
    await f.service(
      {
        ...cap,
        authority: {
          context: { ...context, size: 3 },
        } as unknown as typeof authority,
      },
      "observe",
      query,
    ),
  ).toBeNull();
  expect(
    await f.service({ ...cap, actor: "foreign" }, "observe", query),
  ).toBeNull();
  expect(
    await f.service({ ...cap, signal: AbortSignal.abort() }, "observe", query),
  ).toBeNull();
  f.stillAuthorized.mockResolvedValue(false);
  expect(await f.service(cap, "observe", query)).toBeNull();
  expect(await f.service(cap, "receipt", query)).toBeNull();
  expect(mock.grab).toHaveBeenCalledTimes(2);
});

test("group fails closed before review when the opaque principal or current pinned binding is absent or altered", async () => {
  const f = fixture(),
    query = { source, target: items[0]!.target };
  mock.binding.mockReturnValueOnce(null);
  expect(await f.service(f.cap, "review", query)).toBeNull();
  mock.context.mockReturnValueOnce(null);
  expect(await f.service(f.cap, "review", query)).toBeNull();
  mock.stamp.mockReturnValueOnce(null);
  expect(await f.service(f.cap, "review", query)).toBeNull();
  mock.binding.mockReturnValueOnce({
    ...binding,
    operation: "targeted-search",
  });
  expect(await f.service(f.cap, "review", query)).toBeNull();
  f.pin.mockReturnValueOnce(null as unknown as ReturnType<typeof f.pin>);
  expect(await f.service(f.cap, "review", query)).toBeNull();
  f.pin.mockReturnValueOnce({
    baseUrl: "http://fixture.invalid/",
    address: "192.168.244.1",
    keySha256: "a".repeat(64),
  });
  expect(await f.service(f.cap, "review", query)).toBeNull();
  f.pin.mockReturnValueOnce({ ...f.pin(), allowPlainHttp: true } as ReturnType<
    typeof f.pin
  >);
  expect(await f.service(f.cap, "review", query)).toBeNull();
  f.readBinding.mockResolvedValueOnce(null as unknown as typeof binding);
  expect(await f.service(f.cap, "review", query)).toBeNull();
  for (const altered of [
    { ...binding, revision: "b".repeat(64) },
    { ...binding, activationId: ref(20) },
    { ...binding, writeEpoch: ref(21) },
  ]) {
    f.readBinding.mockResolvedValueOnce(altered);
    expect(await f.service(f.cap, "review", query)).toBeNull();
  }
  expect(mock.review).not.toHaveBeenCalled();
  expect(mock.stage).not.toHaveBeenCalled();
});
