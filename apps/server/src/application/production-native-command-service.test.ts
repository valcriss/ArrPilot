import { expect, test, vi } from "vitest";
import { createProductionNativeCommandService } from "./production-native-command-service.js";
import { matchesProductionCommandTarget } from "./production-native-command-contract.js";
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
  stamp: vi.fn(),
  inspect: vi.fn(),
  releases: vi.fn(),
  stage: vi.fn(),
  target: vi.fn(),
  grab: vi.fn(),
  observe: vi.fn(),
  reconcile: vi.fn(),
}));
vi.mock("@arrpilot/database", async (original) => ({
  ...(await original<typeof import("@arrpilot/database")>()),
  productionNativeCommandBinding: mock.binding,
  productionNativeCommandStamp: mock.stamp,
}));
vi.mock("./private-arr-draft-inspection.js", async (original) => ({
  ...(await original<typeof import("./private-arr-draft-inspection.js")>()),
  createPrivateArrDraftInspection: () => ({
    inspectWanted: mock.inspect,
    inspectReleases: mock.releases,
    stageReleaseGrab: mock.stage,
  }),
}));
vi.mock("./active-arr-targeted-search-execution.js", async (original) => ({
  ...(await original<
    typeof import("./active-arr-targeted-search-execution.js")
  >()),
  createTargetedSearchExecution: () => mock.target,
}));
vi.mock("./active-release-grab-execution.js", async (original) => ({
  ...(await original<typeof import("./active-release-grab-execution.js")>()),
  createActiveReleaseGrabExecution: () => mock.grab,
}));
vi.mock("./private-command-observation.js", () => ({
  createPrivateCommandObservation: () => mock.observe,
}));
vi.mock("./private-command-reconciliation.js", async (original) => ({
  ...(await original<typeof import("./private-command-reconciliation.js")>()),
  createPrivateCommandReconciliation: () => mock.reconcile,
}));
const source = "arr-11111111-1111-4111-8111-111111111111",
  target = { kind: "film", movieId: 42, tmdbId: 12345 } as const,
  proof = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
const binding = {
  actor: "owner",
  source,
  operation: "targeted-search",
  revision: "a".repeat(64),
  activationId: proof,
  writeEpoch: proof,
};
const page = (records: unknown[]) => ({
  page: 1,
  pageSize: 25,
  totalRecords: records.length,
  records,
});
function fixture() {
  vi.resetAllMocks();
  mock.binding.mockReturnValue(binding);
  mock.stamp.mockReturnValue("stamp");
  const pin = vi.fn(() => ({
    baseUrl: "https://source.invalid/",
    address: "192.168.244.1",
    keySha256: "a".repeat(64),
  }));
  const readBinding = vi.fn(async () => binding);
  const journal = vi.fn(async () => ({ state: "not-visible" }));
  const service = createProductionNativeCommandService({
    store: {
      readProductionNativeCommandBinding: readBinding,
      runProductionNativeCommandLedger: journal,
    },
    approval: { find: pin },
    openEnvelope: vi.fn(),
    fingerprints: {},
  } as unknown as Parameters<typeof createProductionNativeCommandService>[0]);
  const authority = {} as Parameters<typeof service>[0]["authority"],
    signal = AbortSignal.timeout(10000),
    stillAuthorized = vi.fn(async () => true);
  const cap = { actor: "owner", authority, signal, stillAuthorized };
  const plans = createTargetedSearchPlans();
  mock.inspect.mockImplementation(
    async (_actor, q: PrivateWantedInput, permission) => {
      const at = new Date(),
        movie = {
          id: 42,
          tmdbId: 12345,
          title: "Fictional",
          monitored: true,
          hasFile: false,
          isAvailable: true,
          qualityProfileId: 9,
        },
        queue = page([]);
      const wanted = projectPrivateWanted("Radarr", q, page([movie]), at);
      const output = attachPrivateWantedSelection(
        attachPrivateWantedTriage(
          wanted,
          queue,
          projectPrivateQueue("Radarr", 1, queue, at),
        ),
        q.selection!,
      );
      if (output.state !== "observed") throw Error("fixture");
      const plan = plans(
        {
          actor: "owner",
          scope: permission.selectionScope,
          source,
          revision: binding.revision,
          writeEpoch: binding.writeEpoch,
        },
        output,
        wantedQueueCoverage(output, queue),
        ["none-observed"],
        q.targetedSearch!,
        ["none"],
      );
      return { ...output, targetedSearchPlan: plan };
    },
  );
  return { service, cap, pin, readBinding, journal };
}
test("native targeted preview and confirmed execution use one grant identity, reject changed pins and malformed input", async () => {
  const f = fixture(),
    args = { source, target, page: 1 };
  expect(
    await f.service(
      { ...f.cap, actor: "foreign" },
      "targeted-search",
      "review",
      args,
    ),
  ).toBeNull();
  expect(await f.service(f.cap, "release-grab", "review", args)).toBeNull();
  mock.binding.mockReturnValueOnce(null);
  expect(await f.service(f.cap, "targeted-search", "review", args)).toBeNull();
  f.cap.stillAuthorized.mockResolvedValueOnce(false);
  expect(await f.service(f.cap, "targeted-search", "review", args)).toBeNull();
  f.readBinding.mockResolvedValueOnce({ ...binding, revision: "b".repeat(64) });
  expect(await f.service(f.cap, "targeted-search", "review", args)).toBeNull();
  expect(
    await f.service(f.cap, "targeted-search", "execute", {
      ...args,
      preparationRef: proof,
      confirmedByUser: false,
    }),
  ).toBeNull();
  expect(mock.target).not.toHaveBeenCalled();
  const review = await f.service(f.cap, "targeted-search", "review", args);
  expect(review).toMatchObject({
    state: "observed",
    targetedSearchPlan: { state: "prepared" },
  });
  const ref = (review as { targetedSearchPlan: { preparationRef: string } })
    .targetedSearchPlan.preparationRef;
  expect(
    await f.service(f.cap, "targeted-search", "review", {
      ...args,
      preparationRef: ref,
    }),
  ).toMatchObject({ targetedSearchPlan: { state: "confirmed-preview" } });
  mock.target.mockResolvedValueOnce({ state: "not-submitted" });
  expect(
    await f.service(f.cap, "targeted-search", "execute", {
      ...args,
      preparationRef: ref,
      confirmedByUser: true,
    }),
  ).toEqual({ state: "not-submitted" });
  expect(mock.target).toHaveBeenCalledWith(
    "owner",
    "production-native-command:stamp",
    expect.anything(),
    "mcp",
    expect.objectContaining({ productionCommandAuthority: f.cap.authority }),
  );
  mock.target.mockResolvedValueOnce({ state: "needs-reconciliation" });
  expect(
    await f.service(f.cap, "targeted-search", "execute", {
      ...args,
      preparationRef: ref,
      confirmedByUser: true,
    }),
  ).toEqual({ state: "needs-reconciliation", operationId: ref });
  expect(
    await f.service(f.cap, "targeted-search", "receipt", {
      source,
      operationId: ref,
    }),
  ).toBeNull();
  expect(
    await f.service(f.cap, "targeted-search", "receipt", {
      source: "foreign",
      operationId: ref,
    }),
  ).toBeNull();
});
test("strict command target comparison preserves film and episode bounds", () => {
  const episode = {
    kind: "episode",
    episodeId: 14,
    seriesId: 12,
    seasonNumber: 0,
    episodeNumber: 3,
  };
  expect(
    matchesProductionCommandTarget(
      { tmdbId: target.tmdbId, kind: "film", movieId: target.movieId },
      target,
    ),
  ).toBe(true);
  expect(
    matchesProductionCommandTarget({ ...target, movieId: 43 }, target),
  ).toBe(false);
  expect(
    matchesProductionCommandTarget({ ...target, tmdbId: 12346 }, target),
  ).toBe(false);
  expect(matchesProductionCommandTarget(episode, target)).toBe(false);
  expect(
    matchesProductionCommandTarget({ ...episode, episodeNumber: 0 }, episode),
  ).toBe(false);
  expect(
    matchesProductionCommandTarget(episode, { ...episode, surplus: true }),
  ).toBe(false);
  expect(matchesProductionCommandTarget(undefined, episode)).toBe(false);
});
test("an accepted Sonarr receipt keeps exact identity despite schema key order", async () => {
  const f = fixture();
  const target = {
    kind: "episode",
    episodeId: 13,
    seriesId: 12,
    seasonNumber: 1,
    episodeNumber: 2,
  } as const;
  const at = "2027-01-02T00:00:00.000Z";
  // The persisted journal uses seriesId before episodeId, unlike the request.
  const receipt = {
    operationId: proof,
    sourceId: source,
    operation: "targeted-search",
    channel: "mcp",
    target: {
      kind: "episode",
      seriesId: 12,
      episodeId: 13,
      seasonNumber: 1,
      episodeNumber: 2,
    },
    state: "accepted",
    reason: "adapter-accepted",
    createdAt: at,
    updatedAt: at,
    dispatchAdmittedAt: at,
    nativeCommandId: 14,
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
  const args = {
    source,
    target,
    page: 1,
    preparationRef: proof,
    confirmedByUser: true,
  };
  const result = (value: unknown) => ({
    state: "journal-result",
    result: { state: "recorded", receipt: value },
  });
  mock.target.mockResolvedValueOnce(result(receipt));
  expect(await f.service(f.cap, "targeted-search", "execute", args)).toEqual({
    state: "recorded",
    receipt,
  });
  for (const bad of [
    { ...receipt, channel: "web" },
    ...["seriesId", "episodeId", "seasonNumber", "episodeNumber"].map(
      (key) => ({ ...receipt, target: { ...receipt.target, [key]: 99 } }),
    ),
  ]) {
    mock.target.mockResolvedValueOnce(result(bad));
    expect(await f.service(f.cap, "targeted-search", "execute", args)).toEqual({
      state: "needs-reconciliation",
      operationId: proof,
    });
  }
});
test("release review cannot execute without grant-bound selection and complete review", async () => {
  const f = fixture(),
    args = {
      source,
      target,
      sessionId: proof,
      preparationRef: proof,
      confirmedByUser: true,
    };
  mock.binding.mockReturnValue({ ...binding, operation: "release-grab" });
  expect(await f.service(f.cap, "release-grab", "execute", args)).toBeNull();
  expect(mock.stage).not.toHaveBeenCalled();
  expect(mock.grab).not.toHaveBeenCalled();
  expect(
    await f.service(f.cap, "release-grab", "review", {
      source,
      target,
      sessionId: proof,
      confirmPreparationRef: proof,
    }),
  ).toBeNull();
  mock.releases.mockResolvedValue({ status: "unavailable" });
  expect(
    await f.service(f.cap, "release-grab", "review", { source, target }),
  ).toEqual({ status: "unavailable" });
  expect(
    await f.service(f.cap, "release-grab", "review", {
      source,
      target,
      prepareRank: 1,
    }),
  ).toBeNull();
});

test("exact release selection is independently revalidated, blocked by unknown duplicates and executed only after clear duplicate evidence", async () => {
  const { createPrivateReleasePages, projectPrivateReleaseObservation } =
    await import("./private-arr-release-search.js");
  const f = fixture(),
    pages = createPrivateReleasePages();
  const live = { ...binding, operation: "release-grab" };
  mock.binding.mockReturnValue(live);
  f.readBinding.mockResolvedValue(live);
  const native = {
    approved: true,
    rejected: false,
    temporarilyRejected: false,
    downloadAllowed: true,
    mappedMovieId: 42,
    tmdbId: 12345,
    title: "Fictional 1080p",
    quality: { quality: { id: 5, name: "HDTV", resolution: 1080 } },
    size: 1024,
    protocol: "torrent",
    age: 2,
    customFormatScore: 4,
    customFormats: [],
    indexer: "Fixture",
    indexerId: 21,
    guid: "private-fictional-reference",
    rejections: [],
  };
  const observation = projectPrivateReleaseObservation(target, [native])!;
  let complete = false;
  mock.releases.mockImplementation(async (actor, q, permission) => {
    const scope = permission.selectionScope,
      revision = live.revision;
    if (!q.sessionId)
      return pages.save(q, actor, scope, revision, target, observation);
    if (q.prepareRank) {
      const selected = pages.readPreparation(q, actor, scope, revision);
      if (selected?.status !== "ready") return { status: "unavailable" };
      return pages.completePreparation(
        q,
        actor,
        scope,
        revision,
        selected.candidate,
        observation,
      );
    }
    const selected = pages.readConfirmation(q, actor, scope, revision);
    if (!selected) return { status: "unavailable" };
    selected.prepared.running = true;
    const at = new Date().toISOString();
    const seen = {
      state: "observed" as const,
      observedAt: at,
      examined: 0,
      totalRecords: 0,
      more: false,
      matches: [],
    };
    const result = pages.completeConfirmation(
      q,
      actor,
      scope,
      revision,
      selected.prepared,
      {
        scope: "first-queue-and-history-pages",
        nativeFilter: "movie",
        queue: complete ? seen : { state: "unavailable" },
        history: complete ? seen : { state: "unavailable" },
        result: "not-proven",
      },
    );
    selected.prepared.running = false;
    return result;
  });
  const first = (await f.service(f.cap, "release-grab", "review", {
    source,
    target,
  })) as { sessionId: string };
  expect(first.sessionId).toBeTruthy();
  let prepare = (await f.service(f.cap, "release-grab", "review", {
    source,
    target,
    sessionId: first.sessionId,
    prepareRank: 1,
  })) as { preparation: { preparationRef: string } };
  let args = {
    source,
    target,
    sessionId: first.sessionId,
    preparationRef: prepare.preparation.preparationRef,
    confirmedByUser: true,
  };
  expect(await f.service(f.cap, "release-grab", "execute", args)).toBeNull();
  expect(
    await f.service(f.cap, "release-grab", "review", {
      source,
      target,
      sessionId: first.sessionId,
      confirmPreparationRef: args.preparationRef,
    }),
  ).toMatchObject({ confirmation: { status: "selection-recorded" } });
  expect(await f.service(f.cap, "release-grab", "execute", args)).toBeNull();
  expect(mock.stage).not.toHaveBeenCalled();
  complete = true;
  prepare = (await f.service(f.cap, "release-grab", "review", {
    source,
    target,
    sessionId: first.sessionId,
    prepareRank: 1,
  })) as typeof prepare;
  args = { ...args, preparationRef: prepare.preparation.preparationRef };
  await f.service(f.cap, "release-grab", "review", {
    source,
    target,
    sessionId: first.sessionId,
    confirmPreparationRef: args.preparationRef,
  });
  mock.stage.mockImplementation(
    async (_actor, _query, _permission, guard, execute) => {
      expect(await guard.authorize("wrong")).toBe(false);
      expect(await guard.authorize(live.revision)).toBe(true);
      expect(
        await execute({ sourceId: "foreign" }, () => true, live.revision),
      ).toEqual({ state: "not-submitted" });
      return {
        state: "staged",
        operationId: proof,
        outcome: await execute({ sourceId: source }, () => true, live.revision),
      };
    },
  );
  mock.grab.mockResolvedValue({ state: "not-submitted" });
  expect(await f.service(f.cap, "release-grab", "execute", args)).toMatchObject(
    { state: "staged", acknowledgment: "not-submitted", operationId: proof },
  );
  expect(mock.grab).toHaveBeenLastCalledWith(
    expect.objectContaining({
      actor: "owner",
      channel: "mcp",
      productionAuthority: f.cap.authority,
      revision: live.revision,
    }),
    { sourceId: source },
    expect.any(Function),
  );
  expect(mock.grab.mock.lastCall?.[0]).not.toHaveProperty("sessionDigest");
  mock.stamp.mockReturnValue("another-grant");
  expect(await f.service(f.cap, "release-grab", "execute", args)).toBeNull();
});
