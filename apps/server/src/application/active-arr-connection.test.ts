import { seriesAdditionBatchChildId } from "./sonarr-series-addition-batch-contract.js";
import { createReleaseEvidenceFingerprints } from "./private-release-evidence-fingerprint.js";
import { movieAdditionBatchChildId } from "./radarr-movie-addition-batch-contract.js";
import {
  privatePersonalMediaPreferenceWebInput,
  privatePersonalMediaPreferenceOutput,
  matchesPrivatePersonalMediaPreference,
} from "./private-personal-media-preference.js";
import { expect, test, vi } from "vitest";
import { createWebSessionToken } from "@arrpilot/security";
import {
  activeArrInput,
  activeArrReviewInput,
  createActiveArrConnections,
} from "./active-arr-connection.js";
import { parsePrivateNotificationDelivery } from "../infrastructure/private-notification-delivery-file.js";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
const draftId = "arr-00000000-0000-0000-0000-000000000001";
const otherId = "arr-00000000-0000-0000-0000-000000000002";
const baseUrl = "https://arr.fixture.invalid/";
const address = "192.168.10.2";
const key = "fixture-not-real";
const approval = parsePrivateArrApproval({
  version: 1,
  sources: [{ draftId, baseUrl, address, keySha256: "ab".repeat(32) }],
});
type Options = Parameters<typeof createActiveArrConnections>[0];
type Channel = Awaited<ReturnType<NonNullable<Options["connect"]>>>;
function fixture(
  commandConnect?: Options["commandConnect"],
  movieConnect?: Options["movieConnect"],
  seriesConnect?: Options["seriesConnect"],
  monitorConnect?: Options["monitorConnect"],
  movieMonitorConnect?: Options["movieMonitorConnect"],
  releaseGrabFingerprints?: Options["releaseGrabFingerprints"],
  readWebhookSummary?: Options["readWebhookSummary"],
) {
  const store = {
    readLibraryDailyGrowth: vi.fn<Options["store"]["readLibraryDailyGrowth"]>(
      async () => null,
    ),

    readPrivateArrDraftBinding: vi.fn(async () => ({
      id: draftId,
      kind: "sonarr",
      baseUrl,
      revision: "a".repeat(64),
    })),
    readApprovedArrDraftKey: vi.fn(async () => Buffer.from(key)),
    runPersonalMediaPreference: vi.fn<
      Options["store"]["runPersonalMediaPreference"]
    >(async () => ({ state: "not-visible" })),
    readAdministratorInstallation: vi.fn<
      Options["store"]["readAdministratorInstallation"]
    >(async () => ({ state: "forbidden" })),
    readActiveArrBinding: vi.fn<Options["store"]["readActiveArrBinding"]>(
      async () => null,
    ),
    runArrCommandLedger: vi.fn<Options["store"]["runArrCommandLedger"]>(
      async () => ({ state: "listed", next: null, receipts: [] }),
    ),
    runArrEpisodeMonitoringLedger: vi.fn<
      Options["store"]["runArrEpisodeMonitoringLedger"]
    >(async () => ({ state: "denied" })),
    readActiveEpisodeMonitoringBinding: vi.fn<
      Options["store"]["readActiveEpisodeMonitoringBinding"]
    >(async () => null),
    readActiveEpisodeMonitoringKey: vi.fn<
      Options["store"]["readActiveEpisodeMonitoringKey"]
    >(async () => null),
    runArrMovieMonitoringLedger: vi.fn<
      Options["store"]["runArrMovieMonitoringLedger"]
    >(async () => ({ state: "denied" })),
    readActiveMovieMonitoringBinding: vi.fn<
      Options["store"]["readActiveMovieMonitoringBinding"]
    >(async () => null),
    readActiveMovieMonitoringKey: vi.fn<
      Options["store"]["readActiveMovieMonitoringKey"]
    >(async () => null),
    runArrSeriesAdditionLedger: vi.fn<
      Options["store"]["runArrSeriesAdditionLedger"]
    >(async () => ({ state: "denied" })),
    readActiveSeriesAdditionBinding: vi.fn<
      Options["store"]["readActiveSeriesAdditionBinding"]
    >(async () => null),
    readActiveSeriesAdditionKey: vi.fn<
      Options["store"]["readActiveSeriesAdditionKey"]
    >(async () => null),
    runArrMovieAdditionLedger: vi.fn<
      Options["store"]["runArrMovieAdditionLedger"]
    >(async () => ({ state: "denied" })),
    readActiveMovieAdditionBinding: vi.fn<
      Options["store"]["readActiveMovieAdditionBinding"]
    >(async () => null),
    readActiveMovieAdditionKey: vi.fn<
      Options["store"]["readActiveMovieAdditionKey"]
    >(async () => null),
    readTargetedSearchAccess: vi.fn<
      Options["store"]["readTargetedSearchAccess"]
    >(async () => null),
    changeTargetedSearchAccess: vi.fn<
      Options["store"]["changeTargetedSearchAccess"]
    >(async () => false),
    readActiveArrWriteBinding: vi.fn<
      Options["store"]["readActiveArrWriteBinding"]
    >(async () => null),
    readActiveArrWriteKey: vi.fn<Options["store"]["readActiveArrWriteKey"]>(
      async () => null,
    ),
    readActiveArrKey: vi.fn<Options["store"]["readActiveArrKey"]>(
      async () => null,
    ),
    activateArrConnection: vi.fn(async () => true),
    disableArrConnection: vi.fn(async () => true),
    listActiveArrSources: vi.fn<Options["store"]["listActiveArrSources"]>(
      async () => [],
    ),
  };
  let version = "4.0.20.3014",
    refsAvailable = true;
  let commandBody: unknown = null;
  const reviewBodies = new Map<string, unknown>();
  const onRead = { callback: () => undefined as void };
  const paths: string[] = [];
  const connect: Options["connect"] = vi.fn(async () => ({
    peer: () => ({
      address,
      port: 443,
      tls: {
        approved: true,
        authorized: true,
        identity: "arr.fixture.invalid",
        protocol: "TLSv1.3",
      },
    }),
    close: () => undefined,
    async exchange(request: Parameters<Channel["exchange"]>[0]) {
      expect(request.method).toBe("GET");
      paths.push(request.path);
      onRead.callback();
      const content = reviewBodies.has(request.path)
        ? reviewBodies.get(request.path)
        : request.path === "/api/v3/command/9"
          ? commandBody
          : request.path.endsWith("/status")
            ? { appName: "Sonarr", version }
            : request.path.endsWith("/qualityprofile")
              ? [{ id: 1, name: "HD" }]
              : [{ id: 1, path: "/fixture" }];
      return {
        status: refsAvailable ? 200 : 503,
        contentType: "application/json",
        body: Buffer.from(JSON.stringify(content)),
      };
    },
  }));
  const options = {
    approval,
    store: store as unknown as Options["store"],
    openEnvelope: () => null,
    connect,
    ...(commandConnect ? { commandConnect } : {}),
    ...(movieConnect ? { movieConnect } : {}),
    ...(seriesConnect ? { seriesConnect } : {}),
    ...(monitorConnect ? { monitorConnect } : {}),
    ...(movieMonitorConnect ? { movieMonitorConnect } : {}),
    ...(releaseGrabFingerprints ? { releaseGrabFingerprints } : {}),
    ...(readWebhookSummary ? { readWebhookSummary } : {}),
  };
  const activation = createActiveArrConnections(options),
    token = createWebSessionToken();
  const permission = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
  };
  const run = (input: unknown, scope = "browser-a", actor = "admin") =>
    activation(
      actor,
      token.token,
      scope,
      activeArrInput.parse(input),
      permission,
    );
  return {
    store,
    connect,
    paths,
    reviewBodies,
    onRead,
    setCommandBody: (body: unknown) => {
      commandBody = body;
    },
    run,
    activation,
    token,
    permission,
    changeVersion: () => {
      version = "4.0.21.123";
    },
    unavailable: () => {
      refsAvailable = false;
    },
  };
}
test("a one-use activation proof is scoped to the browser, source, actor and exact observed version", async () => {
  const f = fixture();
  expect(await f.run({ action: "list" })).toEqual({
    state: "listed",
    items: [],
    truncated: false,
  });
  f.store.listActiveArrSources.mockResolvedValueOnce(null);
  expect(await f.run({ action: "list" })).toEqual({ state: "unavailable" });
  expect(await f.run({ action: "test", draftId: otherId })).toEqual({
    state: "not-approved",
  });
  const tested = await f.run({ action: "test", draftId });
  if (tested.state !== "tested") throw Error("fixture test failed");
  const confirm = { action: "activate", draftId, proof: tested.proof };
  expect(f.connect).toHaveBeenCalledTimes(3);
  expect(await f.run(confirm, "browser-b")).toEqual({ state: "stale" });
  expect(await f.run(confirm, "browser-a", "other")).toEqual({
    state: "stale",
  });
  expect(f.connect).toHaveBeenCalledTimes(3);
  f.changeVersion();
  expect(await f.run(confirm)).toEqual({ state: "stale" });
  expect(f.store.activateArrConnection).not.toHaveBeenCalled();
  expect(await f.run(confirm)).toEqual({ state: "stale" });
  expect(f.connect).toHaveBeenCalledTimes(6);
  const fresh = await f.run({ action: "test", draftId });
  if (fresh.state !== "tested") throw Error("fixture test failed");
  expect(await f.run({ ...confirm, proof: fresh.proof })).toEqual({
    state: "activated",
    mode: "read-only",
  });
  expect(f.store.activateArrConnection).toHaveBeenCalledTimes(1);
  expect(await f.run({ ...confirm, proof: fresh.proof })).toEqual({
    state: "stale",
  });
  expect(await f.run({ action: "disable", draftId })).toEqual({
    state: "disabled",
  });
  expect(f.store.disableArrConnection).toHaveBeenCalledTimes(1);
  expect(await f.run({ action: "read", draftId })).toEqual({
    state: "draft-changed",
  });
  expect(f.store.readActiveArrBinding).toHaveBeenCalled();
});
test("invalid inputs, expiry and unavailable verification never activate or issue a proof", async () => {
  const f = fixture();
  expect(
    activeArrInput.safeParse({ action: "test", draftId, url: baseUrl }).success,
  ).toBe(false);
  expect(
    activeArrInput.safeParse({ action: "activate", draftId, proof: "forged" })
      .success,
  ).toBe(false);
  expect(
    await f.run({
      action: "activate",
      draftId,
      proof: "1111111111111." + "f".repeat(64),
    }),
  ).toEqual({ state: "stale" });
  expect(await f.run({ action: "test", draftId }, "")).toEqual({
    state: "denied",
  });
  expect(f.connect).not.toHaveBeenCalled();
  f.unavailable();
  expect(await f.run({ action: "test", draftId })).toEqual({
    state: "unavailable",
  });
  expect(f.store.activateArrConnection).not.toHaveBeenCalled();
});

test("active Web journal checks pinned binding and never contacts Arr", async () => {
  const f = fixture();
  const binding = {
    id: draftId,
    kind: "sonarr" as const,
    baseUrl,
    revision: "a".repeat(64),
  };
  expect(await f.run({ action: "journal", draftId })).toEqual({
    state: "denied",
  });
  expect(f.store.runArrCommandLedger).not.toHaveBeenCalled();
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  expect(await f.run({ action: "journal", draftId })).toEqual({
    state: "journal",
    receipts: [],
    next: null,
  });
  expect(f.store.runArrCommandLedger).toHaveBeenCalledExactlyOnceWith(
    "admin",
    "list",
    { sourceId: draftId },
  );
  f.store.readActiveArrBinding
    .mockResolvedValueOnce(binding)
    .mockResolvedValueOnce({ ...binding, revision: "b".repeat(64) });
  expect(await f.run({ action: "journal", draftId })).toEqual({
    state: "denied",
  });
  expect(f.connect).not.toHaveBeenCalled();
});

test("command observation reads only a bound owned receipt and never arbitrary native ids", async () => {
  const f = fixture(),
    at = new Date().toISOString();
  const operationId = "12345678-1234-4234-8234-123456789abc";
  const binding = {
    id: draftId,
    kind: "sonarr" as const,
    baseUrl,
    revision: "a".repeat(64),
  };
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  const item = {
    operationId,
    sourceId: draftId,
    sourceBinding: "current-activation" as const,
    operation: "targeted-search" as const,
    channel: "web" as const,
    target: {
      kind: "episode" as const,
      seriesId: 10,
      episodeId: 11,
      seasonNumber: 1,
      episodeNumber: 2,
    },
    state: "accepted" as const,
    reason: "adapter-accepted",
    createdAt: at,
    updatedAt: at,
    dispatchAdmittedAt: at,
    nativeCommandId: 9,
    transfer: "not-checked" as const,
    file: "not-checked" as const,
    events: [
      {
        sequence: 1,
        state: "reserved" as const,
        reason: "confirmed-intent",
        origin: "actor" as const,
        observedAt: at,
      },
    ],
  };
  const query = { action: "command-status", draftId, operationId };
  f.store.runArrCommandLedger.mockResolvedValue({
    state: "visible",
    receipt: { ...item, sourceBinding: "unknown" },
  });
  expect(await f.run(query)).toMatchObject({
    state: "unverified",
    reason: "source-binding-unknown",
  });
  expect(f.paths).toEqual([]);
  f.store.runArrCommandLedger.mockResolvedValue({
    state: "visible",
    receipt: item,
  });
  f.setCommandBody({
    id: 9,
    name: "EpisodeSearch",
    body: { episodeIds: [11] },
    queued: at,
    status: "completed",
    message: "private",
  });
  const status = await f.run(query);
  expect(status).toMatchObject({
    state: "observed",
    status: "completed",
    transfer: "not-checked",
    file: "not-checked",
  });
  expect(f.paths).toEqual(["/api/v3/command/9"]);
  expect(JSON.stringify(status)).not.toContain("private");
  f.store.runArrCommandLedger.mockResolvedValue({
    state: "visible",
    receipt: { ...item, sourceBinding: "changed" },
  });
  expect(await f.run(query)).toMatchObject({
    state: "unverified",
    reason: "source-binding-changed",
  });
  expect(f.paths).toHaveLength(1);
  expect(
    activeArrInput.safeParse({ ...query, nativeCommandId: 99 }).success,
  ).toBe(false);
});

test("active native reviews require explicit current binding, never draft fallback or crossed source", async () => {
  const f = fixture();
  const binding = {
    id: draftId,
    kind: "sonarr" as const,
    baseUrl,
    revision: "a".repeat(64),
  };
  const q = {
    action: "review",
    draftId,
    review: "wanted",
    query: { source: draftId, mode: "missing", page: 1, monitored: true },
  };
  const run = (input: unknown) =>
    f.activation(
      "admin",
      f.token.token,
      "browser",
      activeArrReviewInput.parse(input),
      f.permission,
    );
  expect(
    activeArrReviewInput.safeParse({
      ...q,
      query: { ...q.query, source: otherId },
    }).success,
  ).toBe(false);
  expect(
    activeArrReviewInput.safeParse({ ...q, review: "command" }).success,
  ).toBe(false);
  expect(activeArrInput.safeParse(q).success).toBe(false);
  expect(await run(q)).toMatchObject({ state: "denied" });
  expect(f.paths).toEqual([]);
  expect(f.store.readPrivateArrDraftBinding).not.toHaveBeenCalled();
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  const path =
    "/api/v3/wanted/missing?page=1&pageSize=25&monitored=true&includeSeries=true";
  f.reviewBodies.set(path, {
    page: 1,
    pageSize: 25,
    totalRecords: 0,
    records: [],
  });
  expect(await run(q)).toMatchObject({
    state: "review",
    result: { state: "observed", kind: "sonarr", totalRecords: 0, rows: [] },
  });
  expect(f.paths).toEqual(["/api/v3/system/status", path]);
  f.paths.length = 0;
  f.reviewBodies.set("/api/v3/qualityprofile", [
    {
      id: 1,
      name: "HD",
      cutoff: 5,
      upgradeAllowed: true,
      items: [
        { id: 0, quality: { id: 5, name: "HD" }, allowed: true, items: [] },
      ],
    },
  ]);
  expect(
    await run({
      action: "review",
      draftId,
      review: "quality",
      query: { source: draftId, profileId: 1 },
    }),
  ).toMatchObject({
    state: "review",
    result: {
      state: "observed",
      selected: { state: "observed", profile: { id: 1 } },
    },
  });
  expect(f.paths).toEqual(["/api/v3/system/status", "/api/v3/qualityprofile"]);
  f.paths.length = 0;
  f.onRead.callback = () => {
    if (f.paths.at(-1) === path)
      f.store.readActiveArrBinding.mockResolvedValue({
        ...binding,
        revision: "b".repeat(64),
      });
  };
  expect(await run(q)).not.toHaveProperty("result.rows");
  expect(f.store.readPrivateArrDraftBinding).not.toHaveBeenCalled();
  f.paths.length = 0;
  f.store.readActiveArrBinding.mockResolvedValue(null);
  expect(await run(q)).toMatchObject({ state: "denied" });
  expect(f.paths).toEqual([]);
});

test("active review validation covers each exact read-only route, rejects arbitrary paths and source substitution", () => {
  const target = {
    kind: "episode",
    seriesId: 8,
    episodeId: 91,
    seasonNumber: 1,
    episodeNumber: 1,
  };
  const examples = [
    ["quality", { source: draftId, target }],
    ["queue", { source: draftId, page: 1 }],
    ["history", { source: draftId, page: 1 }],
    [
      "media-evidence",
      {
        source: draftId,
        kind: "sonarr",
        nativeId: 8,
        queuePage: 1,
        historyPage: 1,
      },
    ],
    ["releases", { source: draftId, target }],
    ["radarr-page", { source: draftId, page: 1 }],
  ] as const;
  for (const [review, query] of examples) {
    expect(
      activeArrReviewInput.safeParse({
        action: "review",
        draftId,
        review,
        query,
      }).success,
      review,
    ).toBe(true);
    expect(
      activeArrReviewInput.safeParse({
        action: "review",
        draftId,
        review,
        query: { ...query, path: "/api/v3/command" },
      }).success,
      review,
    ).toBe(false);
    expect(
      activeArrReviewInput.safeParse({
        action: "review",
        draftId,
        review,
        query: { ...query, source: otherId },
      }).success,
      review,
    ).toBe(false);
  }
});

test("an active observer or deconfigured administrator cannot use interactive release review, even with a source read grant", async () => {
  const f = fixture();
  const binding = {
    id: draftId,
    kind: "sonarr" as const,
    baseUrl,
    revision: "a".repeat(64),
  };
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  const q = activeArrReviewInput.parse({
    action: "review",
    draftId,
    review: "releases",
    query: {
      source: draftId,
      target: {
        kind: "episode",
        seriesId: 8,
        episodeId: 91,
        seasonNumber: 1,
        episodeNumber: 1,
      },
    },
  });
  expect(
    await f.activation("observer", f.token.token, "browser", q, f.permission),
  ).toEqual({ state: "denied" });
  expect(f.paths).toEqual([]);
  expect(f.store.readActiveArrBinding).not.toHaveBeenCalled();
  f.store.readAdministratorInstallation.mockResolvedValue({
    state: "available",
    report: {
      database: "verified",
      administrator: "configured",
      secondFactor: "confirmed",
    },
  });
  f.reviewBodies.set("/api/v3/episode?seriesId=8", [
    { id: 91, seriesId: 8, seasonNumber: 1, episodeNumber: 1 },
  ]);
  f.reviewBodies.set("/api/v3/release?episodeId=91", []);
  const result = await f.activation(
    "admin",
    f.token.token,
    "browser",
    q,
    f.permission,
  );
  expect(result).toMatchObject({
    state: "review",
    result: { status: "empty" },
  });
  expect(f.paths).toEqual([
    "/api/v3/system/status",
    "/api/v3/episode?seriesId=8",
    "/api/v3/release?episodeId=91",
  ]);
  f.paths.length = 0;
  f.onRead.callback = () => {
    if (f.paths.at(-1)?.includes("/episode?"))
      f.store.readAdministratorInstallation.mockResolvedValue({
        state: "forbidden",
      });
  };
  expect(
    await f.activation("admin", f.token.token, "browser", q, f.permission),
  ).toEqual({ state: "denied" });
  expect(f.paths).not.toContain("/api/v3/release?episodeId=91");
});

test("personal preference Web flow resolves exact active media, writes only the signed-in actor's local intent and refuses changed bindings", async () => {
  const f = fixture(),
    binding = {
      id: draftId,
      kind: "sonarr" as const,
      baseUrl,
      revision: "a".repeat(64),
    };
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  const target = {
    kind: "episode" as const,
    seriesId: 8,
    seasonNumber: 1,
    episodeNumber: 1,
  };
  const exact = { ...target, episodeId: 91 };
  f.reviewBodies.set("/api/v3/episode?seriesId=8", [
    { id: 91, seriesId: 8, seasonNumber: 1, episodeNumber: 1 },
  ]);
  const defaultValue = {
    priority: "normal" as const,
    exclusion: "none" as const,
    untilMs: null,
    reason: null,
    version: 0,
    updatedAtMs: null,
    effectiveExclusion: "none" as const,
    expired: false,
  };
  f.store.runPersonalMediaPreference.mockResolvedValue({
    state: "visible",
    canEdit: true,
    preference: defaultValue,
  });
  const run = (input: unknown) =>
    f.activation(
      "admin",
      f.token.token,
      "browser",
      privatePersonalMediaPreferenceWebInput.parse(input),
      f.permission,
    );
  const read = { action: "preference-read", source: draftId, target };
  expect(await run(read)).toMatchObject({
    state: "visible",
    source: draftId,
    target: exact,
    canEdit: true,
    preference: defaultValue,
    effect: "personal-local-only",
  });
  expect(f.store.runPersonalMediaPreference).toHaveBeenLastCalledWith(
    "admin",
    "read",
    { source: draftId, revision: binding.revision, target: exact },
    undefined,
  );
  expect(f.paths).toEqual([
    "/api/v3/system/status",
    "/api/v3/episode?seriesId=8",
  ]);
  const fields = {
    priority: "high" as const,
    exclusion: "ignored" as const,
    untilMs: null,
    reason: "Personal test",
  };
  f.store.runPersonalMediaPreference.mockImplementationOnce(
    async (actor, action, q, digest) => {
      expect(actor).toBe("admin");
      expect(action).toBe("save");
      expect(q).toEqual({
        source: draftId,
        revision: binding.revision,
        target: exact,
        expectedVersion: 0,
        preference: fields,
      });
      expect(digest).toBeInstanceOf(Uint8Array);
      expect(digest?.some((x) => x !== 0)).toBe(true);
      return {
        state: "saved",
        canEdit: true,
        preference: {
          ...fields,
          version: 1,
          updatedAtMs: Date.now(),
          effectiveExclusion: "ignored",
          expired: false,
        },
      };
    },
  );
  const result = await run({
    action: "preference-save",
    source: draftId,
    target: exact,
    expectedVersion: 0,
    preference: fields,
  });
  expect(result).toMatchObject({
    state: "saved",
    preference: { version: 1, priority: "high", exclusion: "ignored" },
  });
  expect(
    f.store.runPersonalMediaPreference.mock.calls
      .at(-1)?.[3]
      ?.every((x) => x === 0),
  ).toBe(true);
  expect(
    f.paths.some((p) => p.includes("/release") || p.includes("/command")),
  ).toBe(false);
  const before = f.store.runPersonalMediaPreference.mock.calls.length;
  expect(await run({ ...read, target: { ...exact, episodeId: 92 } })).toEqual({
    state: "unavailable",
  });
  f.onRead.callback = () => {
    if (f.paths.at(-1)?.includes("/episode?"))
      f.store.readActiveArrBinding.mockResolvedValue({
        ...binding,
        revision: "b".repeat(64),
      });
  };
  expect(await run(read)).toEqual({ state: "unavailable" });
  expect(f.store.runPersonalMediaPreference.mock.calls).toHaveLength(before);
  expect(f.store.readPrivateArrDraftBinding).not.toHaveBeenCalled();
  expect(
    privatePersonalMediaPreferenceOutput.safeParse({
      ...result,
      source: otherId,
    }).success,
  ).toBe(true);
  if (privatePersonalMediaPreferenceOutput.safeParse(result).success) {
    expect(
      matchesPrivatePersonalMediaPreference(
        privatePersonalMediaPreferenceOutput.parse(result),
        { source: otherId, target: exact },
      ),
    ).toBe(false);
  }
  expect(
    privatePersonalMediaPreferenceWebInput.safeParse({
      action: "preference-save",
      source: draftId,
      target: exact,
      expectedVersion: 0,
      preference: { ...fields, exclusion: "deferred" },
    }).success,
  ).toBe(false);
});

test("active wanted page reads own preference summaries only for exact observed native identities", async () => {
  const f = fixture(),
    binding = {
      id: draftId,
      kind: "sonarr" as const,
      baseUrl,
      revision: "a".repeat(64),
    };
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  const path =
    "/api/v3/wanted/missing?page=1&pageSize=25&monitored=true&includeSeries=true";
  const ep = {
    id: 91,
    seriesId: 8,
    seasonNumber: 1,
    episodeNumber: 1,
    title: "Fixture episode",
    monitored: true,
    hasFile: false,
    series: { id: 8, title: "Fixture series", monitored: true },
  };
  f.reviewBodies.set(path, {
    page: 1,
    pageSize: 25,
    totalRecords: 1,
    records: [ep],
  });
  const target = {
    kind: "episode" as const,
    seriesId: 8,
    episodeId: 91,
    seasonNumber: 1,
    episodeNumber: 1,
  };
  f.store.runPersonalMediaPreference.mockResolvedValue({
    state: "page",
    entries: [
      {
        target,
        priority: "high",
        exclusion: "ignored",
        effectiveExclusion: "ignored",
        expired: false,
      },
    ],
  });
  const q = activeArrReviewInput.parse({
    action: "review",
    draftId,
    review: "wanted",
    query: { source: draftId, mode: "missing", page: 1, monitored: true },
  });
  const r = await f.activation(
    "member",
    f.token.token,
    "browser",
    q,
    f.permission,
  );
  expect(r).toMatchObject({
    state: "review",
    result: {
      state: "observed",
      totalRecords: 1,
      personalPreferences: {
        state: "observed",
        entries: [{ target, priority: "high", effectiveExclusion: "ignored" }],
      },
    },
  });
  expect(f.store.runPersonalMediaPreference).toHaveBeenLastCalledWith(
    "member",
    "page",
    { source: draftId, revision: binding.revision, targets: [target] },
  );
  expect(f.paths).toEqual(["/api/v3/system/status", path]);
  f.store.runPersonalMediaPreference.mockResolvedValue({
    state: "page",
    entries: [
      {
        target: { ...target, episodeId: 92 },
        priority: "high",
        exclusion: "ignored",
        effectiveExclusion: "ignored",
        expired: false,
      },
    ],
  });
  expect(
    await f.activation("member", f.token.token, "browser", q, f.permission),
  ).toMatchObject({
    result: {
      state: "observed",
      personalPreferences: { state: "unavailable" },
    },
  });
});

test("active Web targeted search plan checks own exclusions and revalidates the exact browser selection", async () => {
  const f = fixture(),
    target = {
      kind: "episode" as const,
      seriesId: 8,
      episodeId: 91,
      seasonNumber: 1,
      episodeNumber: 1,
    };
  const binding = {
    id: draftId,
    kind: "sonarr" as const,
    baseUrl,
    revision: "a".repeat(64),
  };
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  const wantedPath =
      "/api/v3/wanted/missing?page=1&pageSize=25&monitored=true&includeSeries=true",
    queuePath = "/api/v3/queue?page=1&pageSize=25";
  f.reviewBodies.set(wantedPath, {
    page: 1,
    pageSize: 25,
    totalRecords: 1,
    records: [
      {
        id: 91,
        title: "Episode",
        seriesId: 8,
        seasonNumber: 1,
        episodeNumber: 1,
        monitored: true,
        hasFile: false,
        airDateUtc: "2025-01-01T00:00:00Z",
        series: {
          id: 8,
          title: "Series",
          monitored: true,
          qualityProfileId: 7,
        },
      },
    ],
  });
  f.reviewBodies.set(queuePath, {
    page: 1,
    pageSize: 25,
    totalRecords: 0,
    records: [],
  });
  f.store.runArrCommandLedger.mockResolvedValue({
    state: "preflight",
    entries: [{ target, conflict: "none-observed" }],
  });
  let exclusion: "none" | "ignored" = "ignored";
  f.store.runPersonalMediaPreference.mockImplementation(async () => ({
    state: "page",
    entries: [
      {
        target,
        priority: "normal",
        exclusion,
        effectiveExclusion: exclusion,
        expired: false,
      },
    ],
  }));
  const q = {
    source: draftId,
    mode: "missing",
    page: 1,
    monitored: true,
    triage: true,
    selection: [target],
    targetedSearch: { stage: "prepare" },
  };
  const call = (query: unknown, scope = "browser-a") =>
    f.activation(
      "admin",
      f.token.token,
      scope,
      activeArrReviewInput.parse({
        action: "review",
        draftId,
        review: "wanted",
        query,
      }),
      f.permission,
    );
  const blocked = await call(q);
  expect(blocked).toMatchObject({
    state: "review",
    result: {
      targetedSearchPlan: {
        state: "blocked",
        personalExclusions: "owner-observed",
        items: [
          { personalExclusion: "ignored", reasons: ["personal-excluded"] },
        ],
      },
    },
  });
  exclusion = "none";
  const plan = await call(q);
  expect(plan).toMatchObject({
    state: "review",
    result: {
      targetedSearchPlan: {
        state: "prepared",
        personalExclusions: "owner-observed",
        items: [{ personalExclusion: "none", reasons: [] }],
      },
    },
  });
  if (
    plan.state !== "review" ||
    !("targetedSearchPlan" in plan.result) ||
    plan.result.targetedSearchPlan?.state !== "prepared"
  )
    throw Error("missing prepared plan");
  const confirm = {
    ...q,
    targetedSearch: {
      stage: "confirm",
      preparationRef: plan.result.targetedSearchPlan.preparationRef,
    },
  };
  expect(await call(confirm, "browser-b")).toMatchObject({
    state: "review",
    result: { targetedSearchPlan: { state: "expired" } },
  });
  expect(await call(confirm)).toMatchObject({
    state: "review",
    result: {
      targetedSearchPlan: {
        state: "confirmed-preview",
        execution: "not-authorized",
      },
    },
  });
  exclusion = "ignored";
  expect(await call(confirm)).toMatchObject({
    state: "review",
    result: { targetedSearchPlan: { state: "changed" } },
  });
  expect(
    f.paths.every((path) =>
      [wantedPath, queuePath, "/api/v3/system/status"].includes(path),
    ),
  ).toBe(true);
  expect(
    f.store.runArrCommandLedger.mock.calls.every(
      ([, action]) => action === "preflight",
    ),
  ).toBe(true);
});

test("targeted source approval uses separate exact one-use Web confirmation, no native contact", async () => {
  const f = fixture(),
    bind = {
      id: draftId,
      kind: "sonarr" as const,
      baseUrl,
      revision: "a".repeat(64),
    };
  const epoch = "fc6f36f8-955a-4abc-86d5-bececce8b3c2";
  let enabled = false;
  f.store.readActiveArrBinding.mockResolvedValue(bind);
  f.store.readTargetedSearchAccess.mockImplementation(async () => ({
    revision: bind.revision,
    writeEpoch: enabled ? epoch : null,
    enabled,
  }));
  f.store.changeTargetedSearchAccess.mockImplementation(async (_a, input) => {
    const x = input as { enable: boolean };
    enabled = x.enable;
    return true;
  });
  const p = await f.run({
    action: "targeted-access-prepare",
    draftId,
    enable: true,
  });
  if (p.state !== "targeted-access-preview") throw Error("prepare");
  const confirm = {
    action: "targeted-access-confirm",
    draftId,
    enable: true,
    proof: p.proof,
  };
  expect(await f.run(confirm, "wrong-browser")).toEqual({ state: "stale" });
  expect(f.store.changeTargetedSearchAccess).not.toHaveBeenCalled();
  expect(await f.run(confirm)).toEqual({
    state: "targeted-access-changed",
    enabled: true,
  });
  expect(f.store.changeTargetedSearchAccess).toHaveBeenCalledExactlyOnceWith(
    "admin",
    { id: draftId, revision: bind.revision, expectedEpoch: null, enable: true },
    expect.any(Uint8Array),
  );
  expect(await f.run(confirm)).toEqual({ state: "stale" });
  const revoke = await f.run({
    action: "targeted-access-prepare",
    draftId,
    enable: false,
  });
  if (revoke.state !== "targeted-access-preview") throw Error("revoke prepare");
  expect(
    await f.run({
      action: "targeted-access-confirm",
      draftId,
      enable: false,
      proof: revoke.proof,
    }),
  ).toEqual({ state: "targeted-access-changed", enabled: false });
  expect(f.store.changeTargetedSearchAccess).toHaveBeenLastCalledWith(
    "admin",
    {
      id: draftId,
      revision: bind.revision,
      expectedEpoch: epoch,
      enable: false,
    },
    expect.any(Uint8Array),
  );
  expect(f.paths).toHaveLength(0);
});

test("explicit launch uses only prior confirmed review from same write epoch, atomic journal, fresh final observation", async () => {
  const target = {
    kind: "episode" as const,
    seriesId: 8,
    episodeId: 91,
    seasonNumber: 1,
    episodeNumber: 1,
  };
  const commandDispatch = vi.fn(async () => ({
    status: 201,
    contentType: "application/json",
    body: Buffer.from(
      JSON.stringify({
        id: 71,
        name: "EpisodeSearch",
        body: { episodeIds: [91] },
        queued: new Date().toISOString(),
        status: "queued",
      }),
    ),
  }));
  const commandConnect = vi.fn(async () => ({
    peer: () => ({
      address,
      port: 443,
      tls: {
        authorized: true,
        identity: "arr.fixture.invalid",
        protocol: "TLSv1.3",
      },
    }),
    close: () => undefined,
    dispatch: commandDispatch,
  }));
  const f = fixture(commandConnect),
    binding = {
      id: draftId,
      kind: "sonarr" as const,
      baseUrl,
      revision: "a".repeat(64),
    },
    epoch = "fc6f36f8-955a-4abc-86d5-bececce8b3c2";
  let currentEpoch = epoch,
    enabled = true,
    claimed = false,
    reserved = false;
  const wantedPath =
      "/api/v3/wanted/missing?page=1&pageSize=25&monitored=true&includeSeries=true",
    queuePath = "/api/v3/queue?page=1&pageSize=25";
  f.reviewBodies.set(wantedPath, {
    page: 1,
    pageSize: 25,
    totalRecords: 1,
    records: [
      {
        id: 91,
        title: "Episode",
        seriesId: 8,
        seasonNumber: 1,
        episodeNumber: 1,
        monitored: true,
        hasFile: false,
        airDateUtc: "2025-01-01T00:00:00Z",
        series: {
          id: 8,
          title: "Series",
          monitored: true,
          qualityProfileId: 7,
        },
      },
    ],
  });
  f.reviewBodies.set(queuePath, {
    page: 1,
    pageSize: 25,
    totalRecords: 0,
    records: [],
  });
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  f.store.readTargetedSearchAccess.mockImplementation(async () => ({
    revision: binding.revision,
    writeEpoch: enabled ? currentEpoch : null,
    enabled,
  }));
  f.store.readActiveArrWriteBinding.mockImplementation(async () =>
    enabled ? { ...binding, writeEpoch: currentEpoch } : null,
  );
  f.store.readActiveArrWriteKey.mockImplementation(async () =>
    Buffer.from(key),
  );
  f.store.runPersonalMediaPreference.mockResolvedValue({
    state: "page",
    entries: [
      {
        target,
        priority: "normal",
        exclusion: "none",
        effectiveExclusion: "none",
        expired: false,
      },
    ],
  });
  let receipt: import("@arrpilot/database").CommandReceipt | undefined;
  f.store.runArrCommandLedger.mockImplementation(
    async (_actor, action, input) => {
      if (action === "preflight")
        return {
          state: "preflight",
          entries: [
            { target, conflict: reserved ? "own-unresolved" : "none-observed" },
          ],
        };
      if (action === "reserve") {
        reserved = true;
        const x = input as {
          operationId: string;
          sourceId: string;
          channel: "web";
          operation: "targeted-search";
        };
        const t = new Date().toISOString();
        receipt = {
          ...x,
          target,
          state: "reserved",
          reason: "confirmed-intent",
          createdAt: t,
          updatedAt: t,
          dispatchAdmittedAt: null,
          nativeCommandId: null,
          transfer: "not-checked",
          file: "not-checked",
          events: [],
        };
        return { state: "recorded", receipt };
      }
      if (action === "claim") {
        claimed = true;
        return {
          state: "claimed",
          claimId: "fixture-claim",
          receipt: { ...receipt!, state: "dispatching" },
        };
      }
      if (action === "admit-dispatch") return { state: "admitted" };
      if (action === "settle") {
        return {
          state: "recorded",
          receipt: { ...receipt!, state: "accepted", nativeCommandId: 71 },
        };
      }
      return { state: "unavailable" };
    },
  );
  const query = {
    source: draftId,
    mode: "missing",
    page: 1,
    monitored: true,
    triage: true,
    selection: [target],
    targetedSearch: { stage: "prepare" },
  };
  const call = (input: unknown, scope = "browser-a") =>
    f.activation(
      "admin",
      f.token.token,
      scope,
      activeArrInput.parse(input),
      f.permission,
    );
  const review = (query: unknown, scope = "browser-a") =>
    f.activation(
      "admin",
      f.token.token,
      scope,
      activeArrReviewInput.parse({
        action: "review",
        draftId,
        review: "wanted",
        query,
      }),
      f.permission,
    );
  async function prepare() {
    const prepared = await review(query);
    if (
      prepared.state !== "review" ||
      !("targetedSearchPlan" in prepared.result) ||
      prepared.result.targetedSearchPlan?.state !== "prepared"
    )
      throw Error("no plan");
    return {
      ...query,
      targetedSearch: {
        stage: "confirm",
        preparationRef: prepared.result.targetedSearchPlan.preparationRef,
      },
    };
  }
  const first = await prepare();
  expect(
    await call({ action: "targeted-search-execute", draftId, query: first }),
  ).toEqual({ state: "not-submitted" });
  expect(commandDispatch).not.toHaveBeenCalled();
  expect(await review(first)).toMatchObject({
    state: "review",
    result: { targetedSearchPlan: { state: "confirmed-preview" } },
  });
  currentEpoch = "56e9244e-b3db-43ab-9c2a-8108dff55f93";
  expect(
    await call({ action: "targeted-search-execute", draftId, query: first }),
  ).toEqual({ state: "not-submitted" });
  expect(commandDispatch).not.toHaveBeenCalled();
  const second = await prepare();
  expect(await review(second)).toMatchObject({
    state: "review",
    result: { targetedSearchPlan: { state: "confirmed-preview" } },
  });
  expect(
    await call(
      { action: "targeted-search-execute", draftId, query: second },
      "wrong-browser",
    ),
  ).toEqual({ state: "not-submitted" });
  expect(
    await call({ action: "targeted-search-execute", draftId, query: second }),
  ).toMatchObject({
    state: "journal-result",
    result: {
      state: "recorded",
      receipt: { state: "accepted", nativeCommandId: 71 },
    },
  });
  expect(reserved && claimed).toBe(true);
  expect(commandDispatch).toHaveBeenCalledTimes(1);
  expect(commandDispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      path: "/api/v3/command",
      command: { name: "EpisodeSearch", episodeIds: [91] },
    }),
    expect.any(AbortSignal),
  );
  expect(
    await call({ action: "targeted-search-execute", draftId, query: second }),
  ).toEqual({ state: "not-submitted" });
  enabled = false;
  expect(
    await call({ action: "targeted-search-execute", draftId, query: second }),
  ).toEqual({ state: "not-submitted" });
  expect(commandDispatch).toHaveBeenCalledTimes(1);
});

test("notification destination actions require exact current digest and a signed-in session and never expose the envelope", async () => {
  const f = fixture();
  const config = parsePrivateNotificationDelivery({
    version: 1,
    routes: [
      {
        id: "bbb00000-1000-4000-8000-000000000001",
        actorId: "fixture-actor",
        source: null,
        channel: "webhook",
        mode: "daily",
        timeZone: "Europe/Paris",
        hour: 9,
        host: "notify.fixture.invalid",
        address: "10.10.10.10",
        port: 443,
        path: "/fixture-path",
        credentialEnvelope: "fictional-envelope",
      },
    ],
  });
  const route = config.bindings()[0]!;
  const review = vi.fn<Options["store"]["reviewNotificationRoutes"]>(
    async (actor) =>
      actor === "admin"
        ? [
            {
              id: route.id,
              digest: route.digest,
              channel: route.channel,
              mode: route.mode,
              activationCurrent: true,
              approved: false,
            },
          ]
        : null,
  );
  const approve = vi.fn<Options["store"]["approveNotificationRoute"]>(
    async (actor) => actor === "admin",
  );
  const testDelivery = vi.fn<Options["store"]["requestNotificationRouteTest"]>(
    async (actor) =>
      actor === "admin"
        ? {
            id: "bbb00000-1000-4000-8000-000000000002",
            state: "pending",
            createdAtMs: 1,
            updatedAtMs: 1,
          }
        : null,
  );
  const disable = vi.fn<Options["store"]["disableNotificationRoute"]>(
    async (actor) => actor === "admin",
  );
  const run = createActiveArrConnections({
    approval,
    openEnvelope: () => null,
    connect: f.connect,
    store: {
      ...f.store,
      reviewNotificationRoutes: review,
      approveNotificationRoute: approve,
      requestNotificationRouteTest: testDelivery,
      disableNotificationRoute: disable,
    } as unknown as Options["store"],
    notificationDeliveryConfig: async () => config,
  });
  const call = (actor: string, input: unknown, permission = f.permission) =>
    run(
      actor,
      f.token.token,
      "browser-a",
      activeArrInput.parse(input),
      permission,
    );
  const list = await call("admin", { action: "notification-delivery-list" });
  expect(list).toMatchObject({
    state: "notification-delivery-list",
    routes: [
      {
        id: route.id,
        digest: route.digest,
        recipientActor: "fixture-actor",
        source: null,
        destination: "https://notify.fixture.invalid:443 (path hidden)",
      },
    ],
  });
  expect(JSON.stringify(list)).not.toContain("fictional-envelope");
  expect(JSON.stringify(list)).not.toContain("fixture-path");
  expect(
    await call("observer", { action: "notification-delivery-list" }),
  ).toEqual({ state: "denied" });
  expect(
    await call("admin", {
      action: "notification-delivery-approve",
      routeId: route.id,
      routeDigest: "a".repeat(64),
    }),
  ).toEqual({ state: "denied" });
  expect(approve).not.toHaveBeenCalled();
  expect(
    await call(
      "admin",
      {
        action: "notification-delivery-approve",
        routeId: route.id,
        routeDigest: route.digest,
      },
      { ...f.permission, stillSignedIn: async () => false },
    ),
  ).toEqual({ state: "denied" });
  expect(approve).not.toHaveBeenCalled();
  expect(
    await call("admin", {
      action: "notification-delivery-approve",
      routeId: route.id,
      routeDigest: route.digest,
    }),
  ).toEqual({ state: "notification-delivery-approved" });
  expect(approve).toHaveBeenCalledTimes(1);
  expect(
    await call("admin", {
      action: "notification-delivery-test",
      routeId: route.id,
      routeDigest: "a".repeat(64),
    }),
  ).toEqual({ state: "denied" });
  expect(testDelivery).not.toHaveBeenCalled();
  expect(
    await call("admin", {
      action: "notification-delivery-test",
      routeId: route.id,
      routeDigest: route.digest,
    }),
  ).toMatchObject({
    state: "notification-delivery-test-queued",
    receipt: { state: "pending" },
  });
  expect(testDelivery).toHaveBeenCalledTimes(1);

  expect(
    await call("admin", {
      action: "notification-delivery-disable",
      routeId: route.id,
    }),
  ).toEqual({ state: "notification-delivery-disabled" });
  expect(disable).toHaveBeenCalledTimes(1);
  expect(f.connect).not.toHaveBeenCalled();
});

test("explicit Radarr metadata lookup is active-admin only, pinned-version GET, and rechecks authorization", async () => {
  const f = fixture(),
    binding = {
      id: draftId,
      kind: "radarr" as const,
      baseUrl,
      revision: "a".repeat(64),
    };
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  const q = activeArrReviewInput.parse({
    action: "review",
    draftId,
    review: "radarr-lookup",
    query: { source: draftId, query: { mode: "tmdb", id: 420 } },
  });
  const run = () =>
    f.activation("admin", f.token.token, "browser", q, f.permission);
  expect(await run()).toEqual({ state: "denied" });
  expect(f.paths).toEqual([]);
  f.store.readAdministratorInstallation.mockResolvedValue({
    state: "available",
    report: {
      database: "verified",
      administrator: "configured",
      secondFactor: "confirmed",
    },
  });
  f.reviewBodies.set("/api/v3/system/status", {
    appName: "Radarr",
    version: "7.0.2.1",
  });
  expect(await run()).toEqual({
    state: "review",
    result: { state: "incompatible", source: draftId },
  });
  expect(f.paths).toEqual(["/api/v3/system/status"]);
  f.paths.length = 0;
  f.reviewBodies.set("/api/v3/system/status", {
    appName: "Radarr",
    version: "7.0.3.10918",
  });
  const path = "/api/v3/movie/lookup?term=tmdb%3A420";
  f.reviewBodies.set(path, [
    {
      tmdbId: 420,
      title: "Fixture movie",
      year: 2025,
      folder: "/private",
      remotePoster: "https://fixture.invalid/",
      id: 0,
    },
  ]);
  const result = await run();
  expect(result).toMatchObject({
    state: "review",
    result: {
      state: "observed",
      presence: "not-checked",
      candidates: [{ tmdbId: 420, registration: "not-checked" }],
    },
  });
  expect(JSON.stringify(result)).not.toContain("/private");
  expect(f.paths).toEqual(["/api/v3/system/status", path]);
  expect(f.store.readPrivateArrDraftBinding).not.toHaveBeenCalled();
  expect(f.store.readApprovedArrDraftKey).not.toHaveBeenCalled();
  f.paths.length = 0;
  f.onRead.callback = () => {
    if (f.paths.at(-1) === "/api/v3/system/status")
      f.store.readActiveArrBinding.mockResolvedValue(null);
  };
  expect(await run()).toEqual({ state: "denied" });
  expect(f.paths).toEqual(["/api/v3/system/status"]);
});

test("explicit Sonarr metadata lookup is active-admin only, pinned-version GET, and rechecks authorization", async () => {
  const f = fixture(),
    binding = {
      id: draftId,
      kind: "sonarr" as const,
      baseUrl,
      revision: "a".repeat(64),
    };
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  const q = activeArrReviewInput.parse({
    action: "review",
    draftId,
    review: "sonarr-lookup",
    query: { source: draftId, query: { mode: "tvdb", id: 420 } },
  });
  const run = () =>
    f.activation("admin", f.token.token, "browser", q, f.permission);
  expect(await run()).toEqual({ state: "denied" });
  expect(f.paths).toEqual([]);
  f.store.readAdministratorInstallation.mockResolvedValue({
    state: "available",
    report: {
      database: "verified",
      administrator: "configured",
      secondFactor: "confirmed",
    },
  });
  f.reviewBodies.set("/api/v3/system/status", {
    appName: "Sonarr",
    version: "4.0.19.1",
  });
  expect(await run()).toEqual({
    state: "review",
    result: { state: "incompatible", source: draftId },
  });
  expect(f.paths).toEqual(["/api/v3/system/status"]);
  f.paths.length = 0;
  f.reviewBodies.set("/api/v3/system/status", {
    appName: "Sonarr",
    version: "4.0.20.3014",
  });
  const path = "/api/v3/series/lookup?term=tvdb%3A420";
  f.reviewBodies.set(path, [
    {
      tvdbId: 420,
      title: "Fixture series",
      year: 2025,
      seasons: [{ seasonNumber: 0 }, { seasonNumber: 2 }, { seasonNumber: 1 }],
      seriesType: "anime",
      status: "continuing",
      folder: "/private",
      remotePoster: "https://fixture.invalid/",
      id: 0,
    },
  ]);
  const result = await run();
  expect(result).toMatchObject({
    state: "review",
    result: {
      state: "observed",
      presence: "not-checked",
      candidates: [
        {
          tvdbId: 420,
          registration: "not-checked",
          seriesType: "anime",
          seasons: [0, 1, 2],
          status: "continuing",
        },
      ],
    },
  });
  expect(JSON.stringify(result)).not.toContain("/private");
  expect(f.paths).toEqual(["/api/v3/system/status", path]);
  expect(f.store.readPrivateArrDraftBinding).not.toHaveBeenCalled();
  expect(f.store.readApprovedArrDraftKey).not.toHaveBeenCalled();
  f.paths.length = 0;
  f.onRead.callback = () => {
    if (f.paths.at(-1) === "/api/v3/system/status")
      f.store.readActiveArrBinding.mockResolvedValue(null);
  };
  expect(await run()).toEqual({ state: "denied" });
  expect(f.paths).toEqual(["/api/v3/system/status"]);
});

for (const kind of ["radarr", "sonarr"] as const)
  test(`${kind} metadata pages remain bound to the exact active revision, never call native again`, async () => {
    const f = fixture(),
      binding = { id: draftId, kind, baseUrl, revision: "a".repeat(64) };
    f.store.readActiveArrBinding.mockResolvedValue(binding);
    f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
    f.store.readAdministratorInstallation.mockResolvedValue({
      state: "available",
      report: {
        database: "verified",
        administrator: "configured",
        secondFactor: "confirmed",
      },
    });
    const movie = kind === "radarr",
      path = movie
        ? "/api/v3/movie/lookup?term=Fixture+2025"
        : "/api/v3/series/lookup?term=Fixture+2025";
    f.reviewBodies.set("/api/v3/system/status", {
      appName: movie ? "Radarr" : "Sonarr",
      version: movie ? "7.0.3.10918" : "4.0.20.3014",
    });
    f.reviewBodies.set(
      path,
      Array.from({ length: 35 }, (_, i) => ({
        [movie ? "tmdbId" : "tvdbId"]: 420 + i,
        title: `Fixture ${i + 1}`,
        year: 2025,
        id: 0,
      })),
    );
    const query = {
      source: draftId,
      query: { mode: "title", title: "Fixture", year: 2025 },
    };
    const run = (extra: Record<string, unknown> = {}) =>
      f.activation(
        "admin",
        f.token.token,
        "browser",
        activeArrReviewInput.parse({
          action: "review",
          draftId,
          review: movie ? "radarr-lookup" : "sonarr-lookup",
          query: { ...query, ...extra },
        }),
        f.permission,
      );
    const first = await run();
    expect(first).toMatchObject({
      state: "review",
      result: {
        state: "observed",
        pagination: { page: 1, pageSize: 10, total: 35, nextPage: 2 },
        candidates: Array.from({ length: 10 }, (_, i) =>
          expect.objectContaining({ [movie ? "tmdbId" : "tvdbId"]: 420 + i }),
        ),
      },
    });
    expect(f.paths).toEqual(["/api/v3/system/status", path]);
    if (
      first.state !== "review" ||
      !("pagination" in first.result) ||
      !first.result.pagination
    )
      throw Error("expected pagination");
    const sessionId = first.result.pagination.sessionId;
    f.paths.length = 0;
    expect(await run({ sessionId, page: 4, pageSize: 10 })).toMatchObject({
      state: "review",
      result: {
        state: "observed",
        pagination: { page: 4, total: 35, nextPage: null },
        candidates: Array.from({ length: 5 }, (_, i) =>
          expect.objectContaining({ [movie ? "tmdbId" : "tvdbId"]: 450 + i }),
        ),
      },
    });
    expect(f.paths).toEqual([]);
    const request = { sessionId, page: 4, pageSize: 10, verifyPresenceId: 450 };
    const exact = movie
      ? "/api/v3/movie?tmdbId=450"
      : "/api/v3/series?tvdbId=450";
    // Only the visible selected ID can be checked; no provider request or other native read.
    expect(await run({ ...request, verifyPresenceId: 420 })).toEqual({
      state: "denied",
    });
    expect(f.paths).toEqual([]);
    f.reviewBodies.set(exact, [
      {
        id: 9,
        [movie ? "tmdbId" : "tvdbId"]: 450,
        title: "Fixture present",
        year: 2025,
        monitored: true,
        qualityProfileId: 3,
        ...(movie
          ? {
              hasFile: true,
              movieFile: {
                quality: { quality: { name: "Bluray-1080p" } },
                path: "/secret",
              },
            }
          : {}),
      },
    ]);
    const checked = await run(request);
    expect(checked).toMatchObject({
      state: "review",
      result: {
        presence: "not-checked",
        presenceCheck: {
          state: "registered",
          candidateId: 450,
          nativeId: 9,
          profileId: 3,
          monitored: true,
          fileState: movie ? "reported" : "unknown",
          quality: movie ? "Bluray-1080p" : null,
        },
      },
    });
    expect(JSON.stringify(checked)).not.toContain("/secret");
    expect(f.paths).toEqual(["/api/v3/system/status", exact]);
    f.paths.length = 0;
    const again = await run({ sessionId, page: 4, pageSize: 10 });
    expect(again).not.toMatchObject({
      result: { presenceCheck: expect.anything() },
    });
    expect(f.paths).toEqual([]);
    f.reviewBodies.set(exact, []);
    expect(await run(request)).toMatchObject({
      state: "review",
      result: { presenceCheck: { state: "not-observed", candidateId: 450 } },
    });
    expect(f.paths).toEqual(["/api/v3/system/status", exact]);
    f.paths.length = 0;
    f.reviewBodies.set(exact, [
      { id: 9, [movie ? "tmdbId" : "tvdbId"]: 451, title: "Wrong" },
    ]);
    expect(await run(request)).toMatchObject({
      state: "review",
      result: { presenceCheck: { state: "unavailable", candidateId: 450 } },
    });
    expect(f.paths).toEqual(["/api/v3/system/status", exact]);
    f.paths.length = 0;
    f.reviewBodies.set(exact, [
      { id: 9, [movie ? "tmdbId" : "tvdbId"]: 450, title: "Fixture present" },
    ]);
    f.onRead.callback = () => {
      if (f.paths.at(-1) === exact)
        f.store.readActiveArrBinding.mockResolvedValue({
          ...binding,
          revision: "b".repeat(64),
        });
    };
    expect(await run(request)).toEqual({ state: "denied" });
    expect(f.paths).toEqual(["/api/v3/system/status", exact]);
    f.paths.length = 0;
    f.store.readActiveArrBinding.mockResolvedValue({
      ...binding,
      revision: "b".repeat(64),
    });
    expect(await run({ sessionId, page: 2, pageSize: 10 })).not.toMatchObject({
      state: "review",
      result: { state: "observed" },
    });
    expect(f.paths).toEqual([]);
  });

test("consultative Radarr addition reads exact duplicate first, resolves live settings, and stops on revocation", async () => {
  const f = fixture(),
    binding = {
      id: draftId,
      kind: "radarr" as const,
      baseUrl,
      revision: "a".repeat(64),
    };
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  const request = activeArrReviewInput.parse({
    action: "review",
    draftId,
    review: "radarr-prepare-addition",
    query: {
      source: draftId,
      tmdbId: 420,
      selection: {
        profileId: 2,
        folderId: 3,
        tagIds: [4],
        minimumAvailability: "announced",
        mode: "unmonitored",
      },
    },
  });
  const run = () =>
    f.activation("admin", f.token.token, "browser", request, f.permission);
  expect(await run()).toEqual({ state: "denied" });
  expect(f.paths).toEqual([]);
  f.store.readAdministratorInstallation.mockResolvedValue({
    state: "available",
    report: {
      database: "verified",
      administrator: "configured",
      secondFactor: "confirmed",
    },
  });
  const status = "/api/v3/system/status",
    registration = "/api/v3/movie?tmdbId=420",
    lookup = "/api/v3/movie/lookup?term=tmdb%3A420";
  f.reviewBodies.set(status, { appName: "Radarr", version: "7.0.3.10918" });
  f.reviewBodies.set(registration, [
    {
      id: 7,
      tmdbId: 420,
      title: "Existing",
      hasFile: true,
      monitored: false,
      qualityProfileId: 2,
      path: "/secret",
    },
  ]);
  expect(await run()).toMatchObject({
    state: "review",
    result: {
      state: "existing",
      movie: { nativeId: 7, tmdbId: 420, fileState: "reported" },
      authorization: "not-granted",
    },
  });
  expect(f.paths).toEqual([status, registration]);
  f.paths.length = 0;
  f.reviewBodies.set(registration, [{ id: 7, tmdbId: 421, title: "Wrong" }]);
  expect(await run()).toMatchObject({
    state: "review",
    result: { state: "unavailable" },
  });
  expect(f.paths).toEqual([status, registration]);
  f.paths.length = 0;
  f.reviewBodies.set(registration, []);
  f.reviewBodies.set(lookup, [
    { tmdbId: 420, id: 0, title: "Future", year: 2031 },
  ]);
  f.reviewBodies.set("/api/v3/qualityprofile", [{ id: 2, name: "HD" }]);
  f.reviewBodies.set("/api/v3/rootfolder", [
    { id: 3, path: "/private/movies" },
  ]);
  f.reviewBodies.set("/api/v3/tag", [{ id: 4, label: "family" }]);
  const r = await run();
  expect(r).toMatchObject({
    state: "review",
    result: {
      state: "prepared",
      authorization: "not-granted",
      registration: "not-observed",
      settings: {
        monitored: false,
        searchForMovie: false,
        folder: { id: 3, label: "movies" },
      },
    },
  });
  expect(JSON.stringify(r)).not.toContain("/private");
  expect(f.paths).toEqual([
    status,
    registration,
    lookup,
    "/api/v3/qualityprofile",
    "/api/v3/rootfolder",
    "/api/v3/tag",
  ]);
  f.paths.length = 0;
  f.onRead.callback = () => {
    if (f.paths.at(-1) === registration)
      f.store.readActiveArrBinding.mockResolvedValue(null);
  };
  expect(await run()).toEqual({ state: "denied" });
  expect(f.paths).toEqual([status, registration]);
});

test("Web movie addition uses independent explicit grant and exact one-use movie confirmation, then reads receipt", async () => {
  const movieId = 420,
    activationId = "11111111-2222-4333-8444-555555555555",
    epoch = "66666666-7777-4888-8999-aaaaaaaaaaaa",
    claimId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const dispatch = vi.fn<
    Awaited<ReturnType<NonNullable<Options["movieConnect"]>>>["dispatch"]
  >(async (input) => ({
    status: 201,
    contentType: "application/json",
    body: Buffer.from(JSON.stringify({ ...input.command, id: 81 })),
  }));
  const f = fixture(
    undefined,
    vi.fn(async () => ({
      peer: () => ({
        address,
        port: 443,
        tls: {
          authorized: true,
          identity: "arr.fixture.invalid",
          protocol: "TLSv1.3",
        },
      }),
      dispatch,
      close: () => undefined,
    })),
  );
  const binding = {
    id: draftId,
    kind: "radarr" as const,
    baseUrl,
    revision: "a".repeat(64),
    activationId,
    writeEpoch: epoch,
  };
  let granted = false,
    receipt: {
      operationId: string;
      source: string;
      tmdbId: number;
      state: "reserved" | "dispatching" | "accepted";
      reason: string;
      nativeMovieId: number | null;
      createdAtMs: number;
      updatedAtMs: number;
      searchRequested: boolean;
      download: "not-verified";
    } | null = null;
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveMovieAdditionBinding.mockImplementation(async () =>
    granted ? binding : null,
  );
  f.store.readActiveMovieAdditionKey.mockImplementation(async () =>
    granted ? Buffer.from(key) : null,
  );
  f.store.runArrMovieAdditionLedger.mockImplementation(
    async (actor, action, raw) => {
      if (actor !== "admin") return { state: "denied" };
      if (action === "access")
        return {
          state: "access",
          enabled: granted,
          activationId,
          revision: binding.revision,
          writeEpoch: granted ? epoch : null,
          writeHeld: false,
        };
      if (action === "grant") {
        granted = true;
        return { state: "granted", activationId, writeEpoch: epoch };
      }
      if (action === "revoke") {
        granted = false;
        return { state: "revoked" };
      }
      if (action === "reserve") {
        if (receipt) return { state: "replayed", receipt };
        const i = raw as {
          operationId: string;
          source: string;
          tmdbId: number;
        };
        receipt = {
          operationId: i.operationId,
          source: i.source,
          tmdbId: i.tmdbId,
          state: "reserved",
          reason: "confirmed",
          nativeMovieId: null,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
          searchRequested: false,
          download: "not-verified",
        };
        return { state: "reserved", receipt };
      }
      if (action === "claim" && receipt) {
        receipt = { ...receipt, state: "dispatching" };
        return { state: "claimed", claimId, receipt };
      }
      if (action === "admit") return { state: "admitted" };
      if (action === "settle" && receipt) {
        const r = raw as {
          outcome: { state: string; nativeMovieId: number | null };
        };
        if (r.outcome.state !== "accepted") return { state: "denied" };
        receipt = {
          ...receipt,
          state: "accepted",
          nativeMovieId: r.outcome.nativeMovieId,
        };
        return { state: "recorded", receipt };
      }
      if (action === "read" && receipt) return { state: "observed", receipt };
      return { state: "denied" };
    },
  );
  const query = {
    source: draftId,
    tmdbId: movieId,
    selection: {
      profileId: 2,
      folderId: 3,
      tagIds: [4],
      minimumAvailability: "announced",
      mode: "unmonitored",
    },
  };
  expect(
    await f.run({ action: "movie-addition-prepare", draftId, query }),
  ).toEqual({ state: "not-submitted" });
  expect(f.paths).toEqual([]);
  expect(
    await f.run({ action: "movie-addition-access-status", draftId }),
  ).toEqual({
    state: "movie-addition-access-status",
    enabled: false,
    writeHeld: false,
  });
  const g = await f.run({
    action: "movie-addition-access-prepare",
    draftId,
    enable: true,
  });
  if (g.state !== "movie-addition-access-preview") throw Error("grant preview");
  const grantInput = {
    action: "movie-addition-access-confirm",
    draftId,
    enable: true,
    proof: g.proof,
  };
  expect(await f.run(grantInput, "other-scope")).toEqual({ state: "stale" });
  expect(granted).toBe(false);
  expect(await f.run(grantInput)).toEqual({
    state: "movie-addition-access-changed",
    enabled: true,
  });
  expect(granted).toBe(true);
  expect(f.paths).toEqual([]);
  expect(dispatch).not.toHaveBeenCalled();
  f.reviewBodies.set("/api/v3/system/status", {
    appName: "Radarr",
    version: "7.0.3.10918",
  });
  f.reviewBodies.set("/api/v3/movie?tmdbId=420", []);
  f.reviewBodies.set("/api/v3/movie/lookup?term=tmdb%3A420", [
    { id: 0, tmdbId: 420, title: "Future film", year: 2031 },
  ]);
  f.reviewBodies.set("/api/v3/qualityprofile", [{ id: 2, name: "HD" }]);
  f.reviewBodies.set("/api/v3/rootfolder", [
    { id: 3, path: "/fixture/movies" },
  ]);
  f.reviewBodies.set("/api/v3/tag", [{ id: 4, label: "family" }]);
  const review = await f.run({
    action: "movie-addition-prepare",
    draftId,
    query,
  });
  if (review.state !== "movie-addition-review")
    throw Error(JSON.stringify(review));
  expect(review.authorization).toBe("confirmation-required");
  expect(JSON.stringify(review)).not.toContain("/fixture/movies");
  expect(f.paths).toHaveLength(6);
  expect(dispatch).not.toHaveBeenCalled();
  expect(
    f.store.runArrMovieAdditionLedger.mock.calls.filter(
      (x) => x[1] === "reserve",
    ),
  ).toHaveLength(0);
  const launch = {
    action: "movie-addition-confirm",
    draftId,
    query: { source: draftId, proof: review.proof },
  };
  expect(await f.run(launch, "other-scope")).toEqual({
    state: "not-submitted",
  });
  expect(dispatch).not.toHaveBeenCalled();
  expect(await f.run(launch)).toMatchObject({
    state: "journal-result",
    result: {
      receipt: {
        state: "accepted",
        nativeMovieId: 81,
        tmdbId: 420,
        searchRequested: false,
        download: "not-verified",
      },
    },
  });
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(f.paths).toHaveLength(18);
  expect(dispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      path: "/api/v3/movie",
      command: {
        tmdbId: 420,
        title: "Future film",
        qualityProfileId: 2,
        rootFolderPath: "/fixture/movies",
        monitored: false,
        minimumAvailability: "announced",
        tags: [4],
        addOptions: { searchForMovie: false },
      },
    }),
    expect.any(AbortSignal),
  );
  expect(await f.run(launch)).toEqual({ state: "not-submitted" });
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(
    await f.run({
      action: "movie-addition-receipt",
      draftId,
      query: { source: draftId, operationId: review.proof },
    }),
  ).toMatchObject({
    state: "movie-addition-receipt",
    receipt: { state: "accepted", nativeMovieId: 81 },
  });
  const readInput = {
    action: "movie-addition-receipt",
    draftId,
    query: { source: draftId, operationId: review.proof },
  };
  // A malformed journal result must not escape the strict Web projection.
  f.store.runArrMovieAdditionLedger.mockResolvedValueOnce({
    state: "observed",
    receipt: { ...receipt!, reason: "unexpected-private-value" },
  } as never);
  expect(await f.run(readInput)).toEqual({ state: "not-submitted" });
  expect(
    await f.run({
      action: "movie-addition-access-prepare",
      draftId,
      enable: true,
    }),
  ).toEqual({ state: "stale" });
  // Confirmed native registration prevents another review, never a second POST.
  f.reviewBodies.set("/api/v3/movie?tmdbId=420", [
    { id: 81, tmdbId: 420, title: "Future film", year: 2031, hasFile: false },
  ]);
  expect(
    await f.run({ action: "movie-addition-prepare", draftId, query }),
  ).toEqual({ state: "not-submitted" });
  f.reviewBodies.set("/api/v3/movie?tmdbId=420", []);
  const pending = await f.run({
    action: "movie-addition-prepare",
    draftId,
    query,
  });
  if (pending.state !== "movie-addition-review")
    throw Error("expected fresh review");
  const revoke = await f.run({
    action: "movie-addition-access-prepare",
    draftId,
    enable: false,
  });
  if (revoke.state !== "movie-addition-access-preview")
    throw Error("expected revoke review");
  expect(
    await f.run({
      action: "movie-addition-access-confirm",
      draftId,
      enable: false,
      proof: revoke.proof,
    }),
  ).toEqual({ state: "movie-addition-access-changed", enabled: false });
  expect(granted).toBe(false);
  const readCount = f.paths.length;
  expect(
    await f.run({
      action: "movie-addition-confirm",
      draftId,
      query: { source: draftId, proof: pending.proof },
    }),
  ).toEqual({ state: "not-submitted" });
  expect(await f.run(readInput)).toMatchObject({
    state: "movie-addition-receipt",
    receipt: { state: "accepted", nativeMovieId: 81 },
  });
  expect(f.paths).toHaveLength(readCount);
  expect(dispatch).toHaveBeenCalledTimes(1);
});

test("owner may reconcile an unknown movie receipt without an addition grant using only exact registration GETs", async () => {
  const f = fixture(),
    operationId = "11111111-2222-4333-8444-555555555555",
    activationId = "66666666-7777-4888-8999-aaaaaaaaaaaa",
    revision = "a".repeat(64),
    tmdbId = 420;
  let currentRevision = revision,
    unknown = true;
  const receipt = {
    operationId,
    source: draftId,
    tmdbId,
    state: "outcome-unknown" as const,
    reason: "transport-unknown",
    nativeMovieId: null,
    createdAtMs: Date.now() - 1000,
    updatedAtMs: Date.now(),
    searchRequested: false,
    download: "not-verified" as const,
  };
  f.store.readActiveArrBinding.mockImplementation(async () => ({
    id: draftId,
    kind: "radarr",
    baseUrl,
    revision: currentRevision,
  }));
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  f.store.runArrMovieAdditionLedger.mockImplementation(
    async (actor, action, raw) => {
      if (actor !== "admin") return { state: "denied" };
      if (action === "read") return { state: "observed", receipt };
      if (action === "reconcile-check" && unknown)
        return {
          state: "reconcile-ready",
          tmdbId,
          activationId,
          revision: currentRevision,
        };
      if (action === "reconcile" && unknown) {
        expect(raw).toMatchObject({
          source: draftId,
          operationId,
          tmdbId,
          nativeMovieId: 81,
          revision,
          observedAtMs: expect.any(Number),
        });
        unknown = false;
        return {
          state: "recorded",
          receipt: {
            ...receipt,
            state: "registration-observed",
            reason: "registration-observed",
            nativeMovieId: 81,
          },
        };
      }
      return { state: "denied" };
    },
  );
  const call = {
    action: "movie-addition-reconcile",
    draftId,
    query: { source: draftId, operationId },
  };
  f.reviewBodies.set("/api/v3/system/status", {
    appName: "Radarr",
    version: "7.0.3.10918",
  });
  f.reviewBodies.set("/api/v3/movie?tmdbId=420", []);
  expect(await f.run(call, "browser-a", "other")).toEqual({
    state: "not-submitted",
  });
  expect(f.paths).toEqual([]);
  expect(await f.run(call)).toEqual({ state: "not-submitted" });
  expect(f.paths).toEqual([
    "/api/v3/system/status",
    "/api/v3/movie?tmdbId=420",
  ]);
  const row = { id: 81, tmdbId, title: "Fixture", year: 2025, hasFile: false };
  f.reviewBodies.set("/api/v3/movie?tmdbId=420", [row, { ...row, id: 82 }]);
  expect(await f.run(call)).toEqual({ state: "not-submitted" });
  expect(unknown).toBe(true);
  f.reviewBodies.set("/api/v3/movie?tmdbId=420", [row]);
  f.onRead.callback = () => {
    if (f.paths.at(-1) === "/api/v3/movie?tmdbId=420")
      currentRevision = "b".repeat(64);
  };
  expect(await f.run(call)).toEqual({ state: "not-submitted" });
  expect(unknown).toBe(true);
  currentRevision = revision;
  f.onRead.callback = () => undefined;
  const result = await f.run(call);
  expect(result).toMatchObject({
    state: "movie-addition-receipt",
    receipt: {
      state: "registration-observed",
      nativeMovieId: 81,
      searchRequested: false,
      download: "not-verified",
    },
  });
  expect(unknown).toBe(false);
  const completed = f.paths.length;
  expect(await f.run(call)).toEqual({ state: "not-submitted" });
  expect(f.paths).toHaveLength(completed);
  expect(f.store.readActiveMovieAdditionBinding).not.toHaveBeenCalled();
  expect(f.store.readActiveMovieAdditionKey).not.toHaveBeenCalled();
  expect(
    f.store.runArrMovieAdditionLedger.mock.calls.filter(
      (x) => x[1] === "reconcile",
    ),
  ).toHaveLength(1);
});

test("Sonarr consultative series preparation checks exact local duplicate and resolves concrete season flags without writes", async () => {
  const f = fixture(),
    binding = {
      id: draftId,
      kind: "sonarr" as const,
      baseUrl,
      revision: "a".repeat(64),
    };
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  const query = { source: draftId, tvdbId: 420 };
  const run = (q: unknown) =>
    f.activation(
      "admin",
      f.token.token,
      "browser",
      activeArrReviewInput.parse({
        action: "review",
        draftId,
        review: "sonarr-prepare-addition",
        query: q,
      }),
      f.permission,
    );
  expect(await run(query)).toEqual({ state: "denied" });
  expect(f.paths).toEqual([]);
  f.store.readAdministratorInstallation.mockResolvedValue({
    state: "available",
    report: {
      database: "verified",
      administrator: "configured",
      secondFactor: "confirmed",
    },
  });
  const status = "/api/v3/system/status",
    registration = "/api/v3/series?tvdbId=420",
    lookup = "/api/v3/series/lookup?term=tvdb%3A420";
  f.reviewBodies.set(status, { appName: "Sonarr", version: "4.0.20.3014" });
  f.reviewBodies.set(registration, [
    {
      id: 31,
      tvdbId: 420,
      title: "Existing series",
      year: 2025,
      monitored: true,
      seasons: [{ seasonNumber: 1, monitored: true }],
    },
  ]);
  expect(await run(query)).toMatchObject({
    state: "review",
    result: {
      state: "existing",
      series: { nativeId: 31 },
      authorization: "not-granted",
    },
  });
  expect(f.paths).toEqual([status, registration]);
  f.paths.length = 0;
  f.reviewBodies.set(registration, []);
  f.reviewBodies.set(lookup, [
    {
      id: 0,
      tvdbId: 420,
      title: "Future series",
      year: 2025,
      seriesType: "anime",
      seasons: [
        { seasonNumber: 0 },
        { seasonNumber: 1 },
        { seasonNumber: 4 },
        { seasonNumber: 6 },
      ],
    },
  ]);
  f.reviewBodies.set("/api/v3/qualityprofile", [{ id: 2, name: "HD" }]);
  f.reviewBodies.set("/api/v3/rootfolder", [
    { id: 3, path: "/private/series" },
  ]);
  f.reviewBodies.set("/api/v3/tag", [{ id: 4, label: "family" }]);
  const selection = {
    profileId: 2,
    folderId: 3,
    tagIds: [4],
    seriesType: "anime",
    seasonFolder: true,
    mode: "monitor-only",
    seasonSelection: { kind: "last-n", count: 2 },
    includeSpecials: false,
    futureSeasons: false,
  };
  const result = await run({ ...query, selection });
  expect(result).toMatchObject({
    state: "review",
    result: {
      state: "prepared",
      authorization: "not-granted",
      settings: {
        plan: {
          selectedSeasons: [4, 6],
          monitorNewItems: "none",
          nativeMonitor: "skip",
          searchForMissingEpisodes: false,
        },
      },
    },
  });
  expect(JSON.stringify(result)).not.toContain("/private/series");
  expect(f.paths).toEqual([
    status,
    registration,
    lookup,
    "/api/v3/qualityprofile",
    "/api/v3/rootfolder",
    "/api/v3/tag",
  ]);
  f.paths.length = 0;
  f.onRead.callback = () => {
    if (f.paths.at(-1) === registration)
      f.store.readActiveArrBinding.mockResolvedValue(null);
  };
  expect(await run(query)).toEqual({ state: "denied" });
  expect(f.paths).toEqual([status, registration]);
  expect(f.store.readActiveMovieAdditionKey).not.toHaveBeenCalled();
});

test("Web series addition uses independent explicit grant and exact one-use series confirmation, then reads receipt", async () => {
  const seriesId = 420,
    activationId = "11111111-2222-4333-8444-555555555555",
    epoch = "66666666-7777-4888-8999-aaaaaaaaaaaa",
    claimId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const dispatch = vi.fn<
    Awaited<ReturnType<NonNullable<Options["seriesConnect"]>>>["dispatch"]
  >(async (input) => ({
    status: 201,
    contentType: "application/json",
    body: Buffer.from(JSON.stringify({ ...input.command, id: 81 })),
  }));
  const f = fixture(
    undefined,
    undefined,
    vi.fn(async () => ({
      peer: () => ({
        address,
        port: 443,
        tls: {
          authorized: true,
          identity: "arr.fixture.invalid",
          protocol: "TLSv1.3",
        },
      }),
      dispatch,
      close: () => undefined,
    })),
  );
  const binding = {
    id: draftId,
    kind: "sonarr" as const,
    baseUrl,
    revision: "a".repeat(64),
    activationId,
    writeEpoch: epoch,
  };
  let granted = false,
    receipt: {
      operationId: string;
      source: string;
      tvdbId: number;
      state: "reserved" | "dispatching" | "accepted";
      reason: string;
      nativeSeriesId: number | null;
      createdAtMs: number;
      updatedAtMs: number;
      monitoring: "series-reported-unmonitored" | "not-verified";
      episodes: "not-verified";
      searchRequested: false;
      download: "not-verified";
    } | null = null;
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveSeriesAdditionBinding.mockImplementation(async () =>
    granted ? binding : null,
  );
  f.store.readActiveSeriesAdditionKey.mockImplementation(async () =>
    granted ? Buffer.from(key) : null,
  );
  f.store.runArrSeriesAdditionLedger.mockImplementation(
    async (actor, action, raw) => {
      if (actor !== "admin") return { state: "denied" };
      if (action === "access")
        return {
          state: "access",
          enabled: granted,
          activationId,
          revision: binding.revision,
          writeEpoch: granted ? epoch : null,
          writeHeld: false,
        };
      if (action === "grant") {
        granted = true;
        return { state: "granted", activationId, writeEpoch: epoch };
      }
      if (action === "revoke") {
        granted = false;
        return { state: "revoked" };
      }
      if (action === "reserve") {
        if (receipt) return { state: "replayed", receipt };
        const i = raw as {
          operationId: string;
          source: string;
          tvdbId: number;
        };
        receipt = {
          operationId: i.operationId,
          source: i.source,
          tvdbId: i.tvdbId,
          state: "reserved",
          reason: "confirmed",
          nativeSeriesId: null,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
          monitoring: "not-verified",
          episodes: "not-verified",
          searchRequested: false,
          download: "not-verified",
        };
        return { state: "reserved", receipt };
      }
      if (action === "claim" && receipt) {
        receipt = { ...receipt, state: "dispatching" };
        return { state: "claimed", claimId, receipt };
      }
      if (action === "admit") return { state: "admitted" };
      if (action === "settle" && receipt) {
        const r = raw as {
          outcome: { state: string; nativeSeriesId: number | null };
        };
        if (r.outcome.state !== "accepted") return { state: "denied" };
        receipt = {
          ...receipt,
          state: "accepted",
          monitoring: "series-reported-unmonitored",
          nativeSeriesId: r.outcome.nativeSeriesId,
        };
        return { state: "recorded", receipt };
      }
      if (action === "read" && receipt) return { state: "observed", receipt };
      return { state: "denied" };
    },
  );
  const query = {
    source: draftId,
    tvdbId: seriesId,
    selection: {
      profileId: 2,
      folderId: 3,
      tagIds: [4],
      seriesType: "standard",
      seasonFolder: true,
      mode: "unmonitored",
      seasonSelection: { kind: "none" },
      includeSpecials: false,
      futureSeasons: false,
    },
  };
  expect(
    await f.run({ action: "series-addition-prepare", draftId, query }),
  ).toEqual({ state: "not-submitted" });
  expect(f.paths).toEqual([]);
  expect(
    await f.run({ action: "series-addition-access-status", draftId }),
  ).toEqual({
    state: "series-addition-access-status",
    enabled: false,
    writeHeld: false,
    nativeQualified: true,
  });
  const g = await f.run({
    action: "series-addition-access-prepare",
    draftId,
    enable: true,
  });
  if (g.state !== "series-addition-access-preview")
    throw Error("grant preview");
  const grantInput = {
    action: "series-addition-access-confirm",
    draftId,
    enable: true,
    proof: g.proof,
  };
  expect(await f.run(grantInput, "other-scope")).toEqual({ state: "stale" });
  expect(granted).toBe(false);
  expect(await f.run(grantInput)).toEqual({
    state: "series-addition-access-changed",
    enabled: true,
  });
  expect(granted).toBe(true);
  expect(f.paths).toEqual([]);
  expect(dispatch).not.toHaveBeenCalled();
  f.reviewBodies.set("/api/v3/system/status", {
    appName: "Sonarr",
    version: "4.0.20.3014",
  });
  f.reviewBodies.set("/api/v3/series?tvdbId=420", []);
  f.reviewBodies.set("/api/v3/series/lookup?term=tvdb%3A420", [
    {
      id: 0,
      tvdbId: 420,
      title: "Fixture series",
      year: 2031,
      seriesType: "standard",
      seasons: [{ seasonNumber: 0 }, { seasonNumber: 1 }],
    },
  ]);
  f.reviewBodies.set("/api/v3/qualityprofile", [{ id: 2, name: "HD" }]);
  f.reviewBodies.set("/api/v3/rootfolder", [
    { id: 3, path: "/fixture/seriess" },
  ]);
  f.reviewBodies.set("/api/v3/tag", [{ id: 4, label: "family" }]);
  const review = await f.run({
    action: "series-addition-prepare",
    draftId,
    query,
  });
  if (review.state !== "series-addition-review")
    throw Error(JSON.stringify(review));
  expect(review.authorization).toBe("confirmation-required");
  expect(JSON.stringify(review)).not.toContain("/fixture/seriess");
  expect(f.paths).toHaveLength(6);
  expect(dispatch).not.toHaveBeenCalled();
  expect(
    f.store.runArrSeriesAdditionLedger.mock.calls.filter(
      (x) => x[1] === "reserve",
    ),
  ).toHaveLength(0);
  const launch = {
    action: "series-addition-confirm",
    draftId,
    query: { source: draftId, proof: review.proof },
  };
  expect(await f.run(launch, "other-scope")).toEqual({
    state: "not-submitted",
  });
  expect(dispatch).not.toHaveBeenCalled();
  expect(await f.run(launch)).toMatchObject({
    state: "journal-result",
    result: {
      receipt: {
        state: "accepted",
        nativeSeriesId: 81,
        tvdbId: 420,
        searchRequested: false,
        download: "not-verified",
      },
    },
  });
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(f.paths).toHaveLength(18);
  expect(dispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      path: "/api/v3/series",
      command: {
        tvdbId: 420,
        title: "Fixture series",
        qualityProfileId: 2,
        rootFolderPath: "/fixture/seriess",
        monitored: false,
        seriesType: "standard",
        seasonFolder: true,
        monitorNewItems: "none",
        seasons: [
          { seasonNumber: 0, monitored: false },
          { seasonNumber: 1, monitored: false },
        ],
        tags: [4],
        addOptions: {
          monitor: "none",
          searchForMissingEpisodes: false,
          searchForCutoffUnmetEpisodes: false,
        },
      },
    }),
    expect.any(AbortSignal),
  );
  expect(await f.run(launch)).toEqual({ state: "not-submitted" });
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(
    await f.run({
      action: "series-addition-receipt",
      draftId,
      query: { source: draftId, operationId: review.proof },
    }),
  ).toMatchObject({
    state: "series-addition-receipt",
    receipt: { state: "accepted", nativeSeriesId: 81 },
  });
  const readInput = {
    action: "series-addition-receipt",
    draftId,
    query: { source: draftId, operationId: review.proof },
  };
  // A malformed journal result must not escape the strict Web projection.
  f.store.runArrSeriesAdditionLedger.mockResolvedValueOnce({
    state: "observed",
    receipt: { ...receipt!, reason: "unexpected-private-value" },
  } as never);
  expect(await f.run(readInput)).toEqual({ state: "not-submitted" });
  expect(
    await f.run({
      action: "series-addition-access-prepare",
      draftId,
      enable: true,
    }),
  ).toEqual({ state: "stale" });
  // Confirmed native registration prevents another review, never a second POST.
  f.reviewBodies.set("/api/v3/series?tvdbId=420", [
    {
      id: 81,
      tvdbId: 420,
      title: "Fixture series",
      year: 2031,
      hasFile: false,
    },
  ]);
  expect(
    await f.run({ action: "series-addition-prepare", draftId, query }),
  ).toEqual({ state: "not-submitted" });
  f.reviewBodies.set("/api/v3/series?tvdbId=420", []);
  const pending = await f.run({
    action: "series-addition-prepare",
    draftId,
    query,
  });
  if (pending.state !== "series-addition-review")
    throw Error("expected fresh review");
  const revoke = await f.run({
    action: "series-addition-access-prepare",
    draftId,
    enable: false,
  });
  if (revoke.state !== "series-addition-access-preview")
    throw Error("expected revoke review");
  expect(
    await f.run({
      action: "series-addition-access-confirm",
      draftId,
      enable: false,
      proof: revoke.proof,
    }),
  ).toEqual({ state: "series-addition-access-changed", enabled: false });
  expect(granted).toBe(false);
  const readCount = f.paths.length;
  expect(
    await f.run({
      action: "series-addition-confirm",
      draftId,
      query: { source: draftId, proof: pending.proof },
    }),
  ).toEqual({ state: "not-submitted" });
  expect(await f.run(readInput)).toMatchObject({
    state: "series-addition-receipt",
    receipt: { state: "accepted", nativeSeriesId: 81 },
  });
  expect(f.paths).toHaveLength(readCount);
  expect(dispatch).toHaveBeenCalledTimes(1);
});

test("episode monitoring Web routes require exact source, separate grant, one confirmation and observed receipt", async () => {
  const revision = "a".repeat(64),
    activationId = "11111111-2222-4333-8444-555555555555",
    writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa";
  let enabled = false,
    state =
      "reserved" as import("@arrpilot/database").EpisodeMonitoringReceipt["state"];
  let plan:
    | {
        intent: import("./sonarr-episode-monitoring-contract.js").EpisodeMonitoringIntent;
        changedIds: number[];
        expectedObservationDigest: string;
      }
    | undefined;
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
  ];
  const dispatch = vi.fn<
    Awaited<ReturnType<NonNullable<Options["monitorConnect"]>>>["dispatch"]
  >(async (q) => {
    expect(q.path).toBe("/api/v3/episode/monitor");
    expect(q.command).toEqual({
      episodeIds: [12],
      monitored: !episodes[0]!.monitored,
    });
    episodes[0]!.monitored = !episodes[0]!.monitored;
    return {
      status: 202,
      contentType: "application/json",
      body: Buffer.from(JSON.stringify(episodes)),
    };
  });
  const f = fixture(undefined, undefined, undefined, async () => ({
    peer: () => ({
      address,
      port: 443,
      tls: {
        authorized: true,
        identity: "arr.fixture.invalid",
        protocol: "TLSv1.3",
      },
    }),
    dispatch,
    close: () => {},
  }));
  f.store.readActiveArrBinding.mockResolvedValue({
    id: draftId,
    kind: "sonarr",
    baseUrl,
    revision,
  });
  f.store.readActiveEpisodeMonitoringBinding.mockImplementation(async () =>
    enabled
      ? {
          id: draftId,
          kind: "sonarr",
          baseUrl,
          revision,
          activationId,
          writeEpoch,
        }
      : null,
  );
  f.store.readActiveEpisodeMonitoringKey.mockImplementation(async () =>
    Buffer.from(key),
  );
  f.reviewBodies.set("/api/v3/series/81", {
    id: 81,
    tvdbId: 420,
    monitored: true,
    monitorNewItems: "none",
    qualityProfileId: 2,
    seriesType: "standard",
    seasonFolder: true,
    path: "/fixture/series",
    seasons: [{ seasonNumber: 1, monitored: false }],
    tags: [],
  });
  f.reviewBodies.set("/api/v3/episode?seriesId=81", episodes);
  const receipt =
    (): import("@arrpilot/database").EpisodeMonitoringReceipt => ({
      operationId: plan!.intent.operationId,
      source: draftId,
      seriesId: 81,
      tvdbId: 420,
      operation: plan!.intent.operation,
      targets: plan!.intent.targets,
      changedIds: plan!.changedIds,
      state,
      reason:
        state === "change-observed"
          ? "change-observed"
          : state === "reported"
            ? "native-reported"
            : "confirmed",
      createdAtMs: 1000,
      updatedAtMs: 1001,
      searchRequested: false,
      seriesActivationRequested: false,
    });
  f.store.runArrEpisodeMonitoringLedger.mockImplementation(
    async (_a, action, value) => {
      if (action === "mode-fence")
        return enabled
          ? { state: "mode-fence", digest: "e".repeat(64) }
          : { state: "denied" };
      if (action === "access")
        return {
          state: "access",
          enabled,
          writeHeld: false,
          activationId,
          revision,
          writeEpoch: enabled ? writeEpoch : null,
        };
      if (action === "grant") {
        enabled = true;
        return { state: "granted", activationId, writeEpoch };
      }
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
        state = "reported";
        return { state: "recorded", receipt: receipt() };
      }
      if (action === "reconcile") {
        state = "change-observed";
        return { state: "recorded", receipt: receipt() };
      }
      if (action === "read") return { state: "observed", receipt: receipt() };
      return { state: "denied" };
    },
  );
  const identity = { source: draftId, seriesId: 81, tvdbId: 420 },
    query = {
      ...identity,
      operation: "add-only",
      includeSpecials: false,
      positions: [{ seasonNumber: 1, episodeNumber: 1 }],
    };
  expect(
    activeArrInput.safeParse({
      action: "episode-monitoring-prepare",
      draftId: otherId,
      query,
    }).success,
  ).toBe(false);
  expect(
    activeArrInput.safeParse({
      action: "episode-monitoring-prepare",
      draftId,
      query: { ...query, positions: [{ seasonNumber: 0, episodeNumber: 1 }] },
    }).success,
  ).toBe(false);
  expect(
    activeArrInput.safeParse({
      action: "episode-monitoring-prepare",
      draftId,
      query: { ...query, episodeIds: [12] },
    }).success,
  ).toBe(false);
  expect(
    await f.run({
      action: "episode-monitoring-inspect",
      draftId,
      query: identity,
    }),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.run({ action: "episode-monitoring-access-status", draftId }),
  ).toMatchObject({
    state: "episode-monitoring-access-status",
    enabled: false,
  });
  const access = await f.run({
    action: "episode-monitoring-access-prepare",
    draftId,
    enable: true,
  });
  if (access.state !== "episode-monitoring-access-preview")
    throw Error("access review");
  expect(
    await f.run({
      action: "episode-monitoring-access-confirm",
      draftId,
      enable: true,
      proof: access.proof,
    }),
  ).toMatchObject({
    state: "episode-monitoring-access-changed",
    enabled: true,
  });
  expect(
    await f.run({
      action: "episode-monitoring-inspect",
      draftId,
      query: identity,
    }),
  ).toMatchObject({
    state: "episode-monitoring-inspection",
    episodes: [
      { seasonNumber: 1, episodeNumber: 1, monitored: false, hasFile: false },
    ],
  });
  const prepared = await f.run({
    action: "episode-monitoring-prepare",
    draftId,
    query,
  });
  if (prepared.state !== "episode-monitoring-review") throw Error("review");
  expect(prepared.episodes[0]).not.toHaveProperty("id");
  expect(dispatch).not.toHaveBeenCalled();
  expect(
    await f.run(
      {
        action: "episode-monitoring-confirm",
        draftId,
        query: { source: draftId, proof: prepared.proof },
      },
      "other-browser",
    ),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.run({
      action: "episode-monitoring-confirm",
      draftId,
      query: { source: draftId, proof: prepared.proof },
    }),
  ).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "change-observed" } },
  });
  expect(
    await f.run({
      action: "episode-monitoring-confirm",
      draftId,
      query: { source: draftId, proof: prepared.proof },
    }),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.run({
      action: "episode-monitoring-receipt",
      draftId,
      query: { source: draftId, operationId: prepared.proof },
    }),
  ).toMatchObject({
    state: "episode-monitoring-receipt",
    receipt: { state: "change-observed" },
  });
  expect(dispatch).toHaveBeenCalledOnce();
  const batchPlan = {
    items: [
      { ...query, operation: "remove-only" },
      { ...query, source: otherId, operation: "remove-only" },
    ],
  };
  const review = await f.run({
    action: "episode-monitoring-batch-prepare",
    query: batchPlan,
  });
  if (review.state !== "batch-review") throw Error("expected group review");
  expect(review.entries.map((e) => e.outcome)).toEqual(["ready", "refused"]);
  expect(
    await f.run({
      action: "episode-monitoring-batch-confirm",
      query: { batchRef: review.batchRef, planDigest: "0".repeat(64) },
    }),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.run({
      action: "episode-monitoring-batch-cancel",
      query: { batchRef: review.batchRef, planDigest: review.planDigest },
    }),
  ).toEqual({ state: "batch-cancelled", batchRef: review.batchRef });
  expect(
    await f.run({
      action: "episode-monitoring-batch-confirm",
      query: { batchRef: review.batchRef, planDigest: review.planDigest },
    }),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.run({
      action: "episode-monitoring-batch-receipts",
      query: { batchRef: review.batchRef, plan: batchPlan },
    }),
  ).toMatchObject({
    state: "batch-receipts",
    entries: [{ state: "not-visible" }, { state: "not-visible" }],
  });
  expect(dispatch).toHaveBeenCalledOnce();
  const modeQuery = {
    ...identity,
    strategy: "replacement",
    includeSpecials: false,
    mode: { kind: "none" },
  };
  expect(
    activeArrInput.safeParse({
      action: "episode-mode-prepare",
      draftId: otherId,
      query: modeQuery,
    }).success,
  ).toBe(false);
  const modeReview = await f.run({
    action: "episode-mode-prepare",
    draftId,
    query: modeQuery,
  });
  if (modeReview.state !== "episode-mode-review") throw Error("mode review");
  expect(modeReview).toMatchObject({
    summary: { removals: 1, additions: 0 },
    steps: [{ operation: "remove-only", count: 1 }],
  });
  expect(dispatch).toHaveBeenCalledOnce();
  const modeConfirm = {
    source: draftId,
    reviewId: modeReview.reviewId,
    planDigest: modeReview.planDigest,
    confirmedByUser: true,
  };
  expect(
    activeArrInput.safeParse({
      action: "episode-mode-confirm",
      draftId,
      query: { ...modeConfirm, confirmedByUser: false },
    }).success,
  ).toBe(false);
  expect(
    await f.run(
      { action: "episode-mode-confirm", draftId, query: modeConfirm },
      "other-browser",
    ),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.run({
      action: "episode-mode-confirm",
      draftId,
      query: modeConfirm,
    }),
  ).toMatchObject({
    state: "mode-execution",
    finalObservation: "matched",
    steps: [
      {
        operationId: modeReview.steps[0]!.operationId,
        outcome: "change-observed",
      },
    ],
  });
  expect(
    await f.run({
      action: "episode-mode-confirm",
      draftId,
      query: modeConfirm,
    }),
  ).toEqual({ state: "not-submitted" });
  expect(dispatch).toHaveBeenCalledTimes(2);
  expect(episodes[0]!.monitored).toBe(false);
});

test("movie monitoring Web routes require exact source, separate grant, one confirmation and observed receipt", async () => {
  const revision = "a".repeat(64),
    activationId = "11111111-2222-4333-8444-555555555555",
    writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa";
  let enabled = false,
    state =
      "reserved" as import("@arrpilot/database").MovieMonitoringReceipt["state"];
  let plan:
    | {
        intent: import("./radarr-movie-monitoring-contract.js").MovieMonitoringIntent;
        beforeMonitored: boolean;
        expectedObservationDigest: string;
      }
    | undefined;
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
    tags: [],
    hasFile: false,
  };
  const dispatch = vi.fn<
    Awaited<ReturnType<NonNullable<Options["movieMonitorConnect"]>>>["dispatch"]
  >(async (q) => {
    expect(q.path).toBe("/api/v3/movie/editor");
    expect(q.command).toEqual({
      movieIds: [81],
      monitored: !movie.monitored,
      moveFiles: false,
    });
    movie.monitored = !movie.monitored;
    return {
      status: 200,
      contentType: "application/json",
      body: Buffer.from(JSON.stringify([movie])),
    };
  });
  const f = fixture(undefined, undefined, undefined, undefined, async () => ({
    peer: () => ({
      address,
      port: 443,
      tls: {
        authorized: true,
        identity: "arr.fixture.invalid",
        protocol: "TLSv1.3",
      },
    }),
    dispatch,
    close: () => {},
  }));
  f.store.readActiveArrBinding.mockResolvedValue({
    id: draftId,
    kind: "radarr",
    baseUrl,
    revision,
  });
  f.store.readActiveMovieMonitoringBinding.mockImplementation(async () =>
    enabled
      ? {
          id: draftId,
          kind: "radarr",
          baseUrl,
          revision,
          activationId,
          writeEpoch,
        }
      : null,
  );
  f.store.readActiveMovieMonitoringKey.mockImplementation(async () =>
    Buffer.from(key),
  );
  f.reviewBodies.set("/api/v3/system/status", {
    appName: "Radarr",
    version: "7.0.3.10918",
  });
  f.reviewBodies.set("/api/v3/movie?tmdbId=420", [movie]);
  const receipt = (): import("@arrpilot/database").MovieMonitoringReceipt => ({
    operationId: plan!.intent.operationId,
    source: draftId,
    nativeMovieId: 81,
    tmdbId: 420,
    channel: "web",
    beforeMonitored: plan!.beforeMonitored,
    monitored: plan!.intent.monitored,
    state,
    reason:
      state === "change-observed"
        ? "change-observed"
        : state === "reported"
          ? "native-reported"
          : "confirmed",
    createdAtMs: 1000,
    updatedAtMs: 1001,
    searchRequested: false,
    download: "not-verified",
  });
  f.store.runArrMovieMonitoringLedger.mockImplementation(
    async (actor, action, value) => {
      if (action === "access")
        return {
          state: "access",
          enabled,
          writeHeld: false,
          activationId,
          revision,
          writeEpoch: enabled ? writeEpoch : null,
        };
      if (action === "grant") {
        enabled = true;
        return { state: "granted", activationId, writeEpoch };
      }
      if (action === "history")
        return {
          state: "history",
          source: draftId,
          entries: plan
            ? [
                {
                  actor: String(actor),
                  receipt: receipt(),
                  undoOf: null,
                  events: [
                    { observedAtMs: 1001, state, reason: "change-observed" },
                  ],
                },
              ]
            : [],
          next: null,
        };
      if (
        action === "undo-check" &&
        plan &&
        state === "change-observed" &&
        (value as { operationId: string }).operationId ===
          plan.intent.operationId
      )
        return {
          state: "undo-ready",
          receipt: receipt(),
          expectedObservationDigest: plan.expectedObservationDigest,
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
        state = "reported";
        return { state: "recorded", receipt: receipt() };
      }
      if (action === "reconcile") {
        state = "change-observed";
        return { state: "recorded", receipt: receipt() };
      }
      if (action === "read") return { state: "observed", receipt: receipt() };
      return { state: "denied" };
    },
  );
  const identity = { source: draftId, nativeMovieId: 81, tmdbId: 420 },
    query = { ...identity, monitored: true };
  expect(
    activeArrInput.safeParse({
      action: "movie-monitoring-prepare",
      draftId: otherId,
      query,
    }).success,
  ).toBe(false);
  expect(
    activeArrInput.safeParse({
      action: "movie-monitoring-prepare",
      draftId,
      query: { ...query, nativeMovieId: 0 },
    }).success,
  ).toBe(false);
  expect(
    activeArrInput.safeParse({
      action: "movie-monitoring-prepare",
      draftId,
      query: { ...query, qualityProfileId: 2 },
    }).success,
  ).toBe(false);
  expect(
    await f.run({
      action: "movie-monitoring-inspect",
      draftId,
      query: identity,
    }),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.run({ action: "movie-monitoring-access-status", draftId }),
  ).toMatchObject({
    state: "movie-monitoring-access-status",
    enabled: false,
  });
  const access = await f.run({
    action: "movie-monitoring-access-prepare",
    draftId,
    enable: true,
  });
  if (access.state !== "movie-monitoring-access-preview")
    throw Error("access review");
  expect(
    await f.run({
      action: "movie-monitoring-access-confirm",
      draftId,
      enable: true,
      proof: access.proof,
    }),
  ).toMatchObject({
    state: "movie-monitoring-access-changed",
    enabled: true,
  });
  expect(
    await f.run({
      action: "movie-monitoring-inspect",
      draftId,
      query: identity,
    }),
  ).toMatchObject({
    state: "movie-monitoring-inspection",
    monitored: false,
    effectiveMonitored: false,
    hasFile: false,
  });
  const prepared = await f.run({
    action: "movie-monitoring-prepare",
    draftId,
    query,
  });
  if (prepared.state !== "movie-monitoring-review") throw Error("review");
  expect(prepared).toMatchObject({
    nativeMovieId: 81,
    tmdbId: 420,
    before: false,
    after: true,
  });
  expect(JSON.stringify(prepared)).not.toContain("/fixture/movie");
  expect(dispatch).not.toHaveBeenCalled();
  expect(
    await f.run(
      {
        action: "movie-monitoring-confirm",
        draftId,
        query: { source: draftId, proof: prepared.proof },
      },
      "other-browser",
    ),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.run({
      action: "movie-monitoring-confirm",
      draftId,
      query: { source: draftId, proof: prepared.proof },
    }),
  ).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "change-observed" } },
  });
  expect(
    await f.run({
      action: "movie-monitoring-confirm",
      draftId,
      query: { source: draftId, proof: prepared.proof },
    }),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.run({
      action: "movie-monitoring-receipt",
      draftId,
      query: { source: draftId, operationId: prepared.proof },
    }),
  ).toMatchObject({
    state: "movie-monitoring-receipt",
    receipt: { state: "change-observed" },
  });
  expect(dispatch).toHaveBeenCalledOnce();
  expect(
    await f.run({
      action: "movie-monitoring-history",
      draftId,
      query: { source: draftId, limit: 10, before: null },
    }),
  ).toMatchObject({
    state: "movie-monitoring-history",
    entries: [{ actor: "admin", receipt: { operationId: prepared.proof } }],
  });
  const undo = await f.run({
    action: "movie-monitoring-undo-prepare",
    draftId,
    query: { source: draftId, operationId: prepared.proof },
  });
  if (undo.state !== "movie-monitoring-undo-review") throw Error("undo review");
  expect(undo).toMatchObject({
    undoOf: prepared.proof,
    before: true,
    after: false,
    downloadCancellation: false,
  });
  expect(dispatch).toHaveBeenCalledOnce();
  expect(
    await f.run({
      action: "movie-monitoring-confirm",
      draftId,
      query: { source: draftId, proof: undo.proof },
    }),
  ).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "change-observed", monitored: false } },
  });
  expect(dispatch).toHaveBeenCalledTimes(2);
  const batchPlan = {
    items: [
      query,
      { source: otherId, nativeMovieId: 81, tmdbId: 420, monitored: true },
    ],
  };
  const b = await f.run({
    action: "movie-monitoring-batch-prepare",
    query: batchPlan,
  });
  if (b.state !== "batch-review") throw Error("group review");
  expect(b.entries.map((e) => e.outcome)).toEqual(["ready", "refused"]);
  expect(dispatch).toHaveBeenCalledTimes(2);
  expect(
    await f.run({
      action: "movie-monitoring-batch-confirm",
      query: { batchRef: b.batchRef, planDigest: "0".repeat(64) },
    }),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.run({
      action: "movie-monitoring-batch-cancel",
      query: { batchRef: b.batchRef, planDigest: b.planDigest },
    }),
  ).toEqual({ state: "batch-cancelled", batchRef: b.batchRef });
  expect(
    await f.run({
      action: "movie-monitoring-batch-confirm",
      query: { batchRef: b.batchRef, planDigest: b.planDigest },
    }),
  ).toEqual({ state: "not-submitted" });
  const recovered = await f.run({
    action: "movie-monitoring-batch-receipts",
    query: { batchRef: b.batchRef, plan: batchPlan },
  });
  expect(recovered).toMatchObject({
    state: "batch-receipts",
    entries: [{ state: "not-visible" }, { state: "not-visible" }],
  });
  expect(dispatch).toHaveBeenCalledTimes(2);
});

test("active known Radarr collection review keeps the source and TMDB identity exact without metadata or writes", async () => {
  const f = fixture();
  f.store.readActiveArrBinding.mockResolvedValue({
    id: draftId,
    kind: "radarr",
    baseUrl,
    revision: "a".repeat(64),
  });
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  f.reviewBodies.set("/api/v3/system/status", {
    appName: "Radarr",
    version: "7.0.3.10918",
  });
  const path = "/api/v3/collection?tmdbId=777";
  f.reviewBodies.set(path, [
    {
      id: 8,
      tmdbId: 777,
      title: "Fictional collection",
      monitored: false,
      searchOnAdd: false,
      rootFolderPath: "/private",
      movies: [
        {
          tmdbId: 401,
          title: "Existing",
          status: "released",
          isExisting: true,
          isExcluded: false,
        },
        {
          tmdbId: 402,
          title: "Future",
          status: "announced",
          isExisting: false,
          isExcluded: false,
        },
      ],
    },
  ]);
  const q = activeArrReviewInput.parse({
    action: "review",
    draftId,
    review: "radarr-collections",
    query: { source: draftId, selection: { mode: "tmdb", id: 777 } },
  });
  const run = () =>
    f.activation("admin", f.token.token, "browser", q, f.permission);
  const result = await run();
  expect(result).toMatchObject({
    state: "review",
    result: {
      state: "detail",
      source: draftId,
      collection: {
        tmdbId: 777,
        registeredCount: 1,
        notRegisteredCount: 1,
        members: [
          {
            tmdbId: 401,
            registration: "reported-registered",
            file: "not-checked",
          },
          {
            tmdbId: 402,
            releaseState: "announced",
            registration: "reported-not-registered",
            file: "not-checked",
          },
        ],
      },
    },
  });
  expect(JSON.stringify(result)).not.toContain("/private");
  expect(f.paths).toEqual(["/api/v3/system/status", path]);
  expect(f.store.readPrivateArrDraftBinding).not.toHaveBeenCalled();
  expect(f.store.readApprovedArrDraftKey).not.toHaveBeenCalled();
  f.paths.length = 0;
  f.onRead.callback = () => {
    if (f.paths.at(-1) === "/api/v3/system/status")
      f.store.readActiveArrBinding.mockResolvedValue(null);
  };
  expect(await run()).toEqual({ state: "denied" });
  expect(f.paths).toEqual(["/api/v3/system/status"]);
});

test("active Web batch review is source-bound and its deterministic child proof cannot confirm a singleton", async () => {
  const f = fixture();
  const binding = {
    id: draftId,
    kind: "radarr" as const,
    baseUrl,
    revision: "a".repeat(64),
    activationId: "11111111-2222-4333-8444-555555555555",
    writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  };
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveMovieAdditionBinding.mockResolvedValue(binding);
  f.store.readActiveMovieAdditionKey.mockImplementation(async () =>
    Buffer.from(key),
  );
  f.reviewBodies.set("/api/v3/system/status", {
    appName: "Radarr",
    version: "7.0.3.10918",
  });
  f.reviewBodies.set("/api/v3/movie?tmdbId=420", []);
  f.reviewBodies.set("/api/v3/movie?tmdbId=401", [
    {
      id: 21,
      tmdbId: 401,
      title: "Existing",
      year: 2025,
      monitored: false,
      hasFile: false,
    },
  ]);
  f.reviewBodies.set("/api/v3/movie/lookup?term=tmdb%3A420", [
    { id: 0, tmdbId: 420, title: "Future film", year: 2031 },
  ]);
  f.reviewBodies.set("/api/v3/qualityprofile", [{ id: 2, name: "HD" }]);
  f.reviewBodies.set("/api/v3/rootfolder", [
    { id: 3, path: "/fixture/movies" },
  ]);
  f.reviewBodies.set("/api/v3/tag", [{ id: 4, label: "family" }]);
  const selection = {
    profileId: 2,
    folderId: 3,
    tagIds: [4],
    minimumAvailability: "announced",
    mode: "unmonitored",
  } as const;
  const plan = {
    items: [
      { source: draftId, tmdbId: 401, selection },
      { source: draftId, tmdbId: 420, selection },
    ],
  };
  const r = await f.run({
    action: "movie-addition-batch-prepare",
    query: plan,
  });
  if (r.state !== "batch-review") throw Error(JSON.stringify(r));
  expect(r.entries.map((e) => e.outcome)).toEqual([
    "already-registered",
    "ready",
  ]);
  const child = movieAdditionBatchChildId(r.batchRef, plan, 1);
  expect(child).toBeTruthy();
  expect(
    await f.run({
      action: "movie-addition-confirm",
      draftId,
      query: { source: draftId, proof: child },
    }),
  ).toEqual({ state: "not-submitted" });
  expect(f.store.runArrMovieAdditionLedger).not.toHaveBeenCalled();
  const confirmation = { batchRef: r.batchRef, planDigest: r.planDigest };
  expect(
    await f.run(
      { action: "movie-addition-batch-confirm", query: confirmation },
      "wrong-scope",
    ),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.run({ action: "movie-addition-batch-cancel", query: confirmation }),
  ).toEqual({ state: "batch-cancelled", batchRef: r.batchRef });
  expect(
    await f.run({
      action: "movie-addition-batch-confirm",
      query: confirmation,
    }),
  ).toEqual({ state: "not-submitted" });
  expect(f.store.runArrMovieAdditionLedger).not.toHaveBeenCalled();
});

test("active Web series batch review is source-bound and its deterministic child proof cannot confirm a singleton", async () => {
  const f = fixture();
  const binding = {
    id: draftId,
    kind: "sonarr" as const,
    baseUrl,
    revision: "a".repeat(64),
    activationId: "11111111-2222-4333-8444-555555555555",
    writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  };
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  f.store.readActiveSeriesAdditionBinding.mockResolvedValue(binding);
  f.store.readActiveSeriesAdditionKey.mockImplementation(async () =>
    Buffer.from(key),
  );
  f.reviewBodies.set("/api/v3/system/status", {
    appName: "Sonarr",
    version: "4.0.20.3014",
  });
  f.reviewBodies.set("/api/v3/series?tvdbId=420", []);
  f.reviewBodies.set("/api/v3/series?tvdbId=401", [
    {
      id: 21,
      tvdbId: 401,
      title: "Existing",
      year: 2025,
      monitored: false,
      hasFile: false,
    },
  ]);
  f.reviewBodies.set("/api/v3/series/lookup?term=tvdb%3A420", [
    {
      id: 0,
      tvdbId: 420,
      title: "Future series",
      year: 2031,
      seriesType: "standard",
      seasons: [{ seasonNumber: 0 }, { seasonNumber: 1 }],
    },
  ]);
  f.reviewBodies.set("/api/v3/qualityprofile", [{ id: 2, name: "HD" }]);
  f.reviewBodies.set("/api/v3/rootfolder", [
    { id: 3, path: "/fixture/series" },
  ]);
  f.reviewBodies.set("/api/v3/tag", [{ id: 4, label: "family" }]);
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
  } as const;
  const plan = {
    items: [
      { source: draftId, tvdbId: 401, selection },
      { source: draftId, tvdbId: 420, selection },
    ],
  };
  const r = await f.run({
    action: "series-addition-batch-prepare",
    query: plan,
  });
  if (r.state !== "batch-review") throw Error(JSON.stringify(r));
  expect(r.entries.map((e) => e.outcome)).toEqual([
    "already-registered",
    "ready",
  ]);
  const child = seriesAdditionBatchChildId(r.batchRef, plan, 1);
  expect(child).toBeTruthy();
  expect(
    await f.run({
      action: "series-addition-confirm",
      draftId,
      query: { source: draftId, proof: child },
    }),
  ).toEqual({ state: "not-submitted" });
  expect(f.store.runArrSeriesAdditionLedger).not.toHaveBeenCalled();
  const confirmation = { batchRef: r.batchRef, planDigest: r.planDigest };
  expect(
    await f.run(
      { action: "series-addition-batch-confirm", query: confirmation },
      "wrong-scope",
    ),
  ).toEqual({ state: "not-submitted" });
  expect(
    await f.run({
      action: "series-addition-batch-cancel",
      query: confirmation,
    }),
  ).toEqual({ state: "batch-cancelled", batchRef: r.batchRef });
  expect(
    await f.run({
      action: "series-addition-batch-confirm",
      query: confirmation,
    }),
  ).toEqual({ state: "not-submitted" });
  expect(f.store.runArrSeriesAdditionLedger).not.toHaveBeenCalled();
});

test("release grab Web handler remains disabled by default; explicit fixture opt-in only uses source-grant review and denies an unprepared execution", async () => {
  const f = fixture();
  const status = { action: "release-grab-access-status", draftId } as const;
  const query = {
    source: draftId,
    target: {
      kind: "episode" as const,
      seriesId: 8,
      seasonNumber: 1,
      episodeNumber: 1,
    },
    sessionId: "11111111-2222-4333-8444-555555555555",
    preparationRef: "22222222-3333-4444-8555-666666666666",
    confirmed: true as const,
  };
  expect(await f.run(status)).toEqual({ state: "denied" });
  expect(
    await f.run({ action: "release-grab-execute", draftId, query }),
  ).toEqual({ state: "not-qualified" });
  expect(
    activeArrInput.safeParse({
      action: "release-grab-execute",
      draftId: otherId,
      query,
    }).success,
  ).toBe(false);
  expect(
    activeArrInput.safeParse({
      action: "release-grab-execute",
      draftId,
      query: { ...query, guid: "private" },
    }).success,
  ).toBe(false);
  expect(f.paths).toHaveLength(0);
  const binding = {
    id: draftId,
    kind: "sonarr" as const,
    baseUrl,
    revision: "a".repeat(64),
  };
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  let enabled = false,
    qualified = true;
  const store = {
    ...f.store,
    readReleaseGrabAccess: vi.fn(async () => ({
      id: draftId,
      revision: binding.revision,
      activationId: "33333333-4444-4555-8666-777777777777",
      writeEpoch: enabled ? "44444444-5555-4666-8777-888888888888" : null,
      enabled,
      writeHeld: false,
    })),
    changeReleaseGrabAccess: vi.fn(async (_actor: string, value: unknown) => {
      enabled = (value as { enable: boolean }).enable;
      return true;
    }),
    readActiveReleaseGrabKey: vi.fn(async () => Buffer.from(key)),
  };
  const handler = createActiveArrConnections({
    approval,
    store: store as unknown as Options["store"],
    openEnvelope: () => null,
    connect: f.connect,
    releaseGrabQualified: () => qualified,
  });
  const call = (input: unknown) =>
    handler(
      "admin",
      f.token.token,
      "browser-a",
      activeArrInput.parse(input),
      f.permission,
    );
  expect(await call(status)).toMatchObject({
    state: "release-grab-access-status",
    enabled: false,
    qualified: true,
  });
  const review = await call({
    action: "release-grab-access-prepare",
    draftId,
    enable: true,
  });
  if (review.state !== "release-grab-access-preview")
    throw Error("approval preview");
  expect(
    await call({
      action: "release-grab-access-confirm",
      draftId,
      enable: true,
      proof: review.proof,
    }),
  ).toEqual({ state: "release-grab-access-changed", enabled: true });
  expect(
    await call({ action: "release-grab-execute", draftId, query }),
  ).toEqual({ state: "not-qualified" });
  expect(store.runArrCommandLedger).not.toHaveBeenCalled();
  expect(store.readActiveReleaseGrabKey).not.toHaveBeenCalled();
  expect(f.paths).toHaveLength(0);
  qualified = false;
  const revoke = await call({
    action: "release-grab-access-prepare",
    draftId,
    enable: false,
  });
  if (revoke.state !== "release-grab-access-preview")
    throw Error("revoke preview");
  expect(
    await call({
      action: "release-grab-access-confirm",
      draftId,
      enable: false,
      proof: revoke.proof,
    }),
  ).toEqual({ state: "release-grab-access-changed", enabled: false });
});

test("release receipt observes only its exact target history under current read binding, never settles or retries a grab", async () => {
  const f = fixture(),
    at = new Date().toISOString(),
    operationId = "12345678-1234-4234-8234-123456789abc";
  f.store.readActiveArrBinding.mockResolvedValue({
    id: draftId,
    kind: "sonarr",
    baseUrl,
    revision: "a".repeat(64),
  });
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  const item = {
    operationId,
    sourceId: draftId,
    sourceBinding: "current-activation" as const,
    operation: "release-grab" as const,
    channel: "web" as const,
    target: {
      kind: "episode" as const,
      seriesId: 10,
      episodeId: 11,
      seasonNumber: 1,
      episodeNumber: 2,
    },
    state: "outcome-unknown" as const,
    reason: "ambiguous-response" as const,
    createdAt: at,
    updatedAt: at,
    dispatchAdmittedAt: at,
    nativeCommandId: null,
    transfer: "not-checked" as const,
    file: "not-checked" as const,
    events: [
      {
        sequence: 1,
        state: "reserved" as const,
        reason: "confirmed-intent" as const,
        origin: "actor" as const,
        observedAt: at,
      },
    ],
  };
  const query = { action: "command-status", draftId, operationId };
  f.store.runArrCommandLedger.mockResolvedValue({
    state: "visible",
    receipt: { ...item, sourceBinding: "changed" },
  });
  expect(await f.run(query)).toMatchObject({
    state: "unverified",
    reason: "source-binding-changed",
  });
  expect(f.paths).toEqual([]);
  f.store.runArrCommandLedger.mockResolvedValue({
    state: "visible",
    receipt: { ...item, dispatchAdmittedAt: null },
  });
  expect(await f.run(query)).toMatchObject({
    state: "unverified",
    reason: "not-admitted-grab",
  });
  expect(f.paths).toEqual([]);
  f.store.runArrCommandLedger.mockResolvedValue({
    state: "visible",
    receipt: item,
  });
  const targetPath = "/api/v3/episode?seriesId=10",
    historyPath =
      "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeSeries=true&includeEpisode=true&seriesIds=10&episodeId=11";
  f.reviewBodies.set(targetPath, [
    { id: 11, seriesId: 10, seasonNumber: 1, episodeNumber: 2 },
    { id: 12, seriesId: 10, seasonNumber: 1, episodeNumber: 3 },
  ]);
  const hist = (episodeId: number) => ({
    page: 1,
    pageSize: 25,
    totalRecords: 1,
    records: [
      {
        id: 1,
        seriesId: 10,
        episodeId,
        eventType: "grabbed",
        date: at,
        data: { Guid: "private-native-token" },
      },
    ],
  });
  f.reviewBodies.set(historyPath, hist(12));
  expect(await f.run(query)).toMatchObject({
    state: "unverified",
    reason: "native-history-unverified",
  });
  expect(f.paths).toEqual([targetPath, historyPath, targetPath]);
  f.paths.length = 0;
  f.reviewBodies.set(historyPath, hist(11));
  expect(await f.run(query)).toMatchObject({
    state: "release-history-context",
    receiptState: "outcome-unknown",
    receiptCorrelation: "not-established",
    history: { grabRecordedInWindow: 1 },
    transfer: "not-checked",
    file: "not-checked",
  });
  expect(f.paths).toEqual([targetPath, historyPath, targetPath]);
  expect(
    f.store.runArrCommandLedger.mock.calls.every((call) => call[1] === "read"),
  ).toBe(true);
  // Losing the receipt or the exact target after history must fail closed.
  f.paths.length = 0;
  f.onRead.callback = () => {
    if (f.paths.at(-1) === historyPath)
      f.store.runArrCommandLedger.mockResolvedValue({ state: "not-visible" });
  };
  expect(await f.run(query)).toEqual({ state: "denied" });
  expect(f.paths).toEqual([targetPath, historyPath]);
});

test("release journal follows one reverified native transfer and independent target file, without writes or raw ID disclosure", async () => {
  const fingerprints = createReleaseEvidenceFingerprints(Buffer.alloc(32, 9));
  const f = fixture(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    fingerprints,
  );
  const at = new Date().toISOString(),
    operationId = "12345678-1234-4234-8234-123456789abc",
    activationId = "23456789-1234-4234-8234-123456789abc";
  f.store.readActiveArrBinding.mockResolvedValue({
    id: draftId,
    kind: "sonarr",
    baseUrl,
    revision: "a".repeat(64),
  });
  f.store.readActiveArrKey.mockImplementation(async () => Buffer.from(key));
  const target = {
    kind: "episode" as const,
    seriesId: 10,
    episodeId: 11,
    seasonNumber: 1,
    episodeNumber: 2,
  };
  const item = {
    operationId,
    sourceId: draftId,
    sourceBinding: "current-activation" as const,
    operation: "release-grab" as const,
    channel: "web" as const,
    target,
    state: "accepted" as const,
    reason: "adapter-accepted" as const,
    createdAt: at,
    updatedAt: at,
    dispatchAdmittedAt: at,
    nativeCommandId: null,
    transfer: "not-checked" as const,
    file: "not-checked" as const,
    events: [
      {
        sequence: 1,
        state: "reserved" as const,
        reason: "confirmed-intent" as const,
        origin: "actor" as const,
        observedAt: at,
      },
    ],
  };
  const material = {
      protocol: "usenet" as const,
      guid: "fixture-guid",
      indexer: "Fixture",
    },
    fingerprint = fingerprints.fingerprint(
      { actor: "admin", source: draftId, activationId, operationId, target },
      material,
    )!;
  f.store.runArrCommandLedger.mockImplementation(async (_actor, action) =>
    action === "read-release-evidence"
      ? {
          state: "release-evidence",
          activationId,
          fingerprint: {
            version: 1,
            generation: fingerprint.generation,
            scope: fingerprint.scope,
            reference: fingerprint.reference!,
          },
        }
      : { state: "visible", receipt: item },
  );
  const targetPath = "/api/v3/episode?seriesId=10",
    historyPath =
      "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeSeries=true&includeEpisode=true&seriesIds=10&episodeId=11",
    queuePath = "/api/v3/queue?page=1&pageSize=25&seriesIds=10",
    downloadId = "PRIVATE-TRANSFER-1",
    relatedPath = historyPath + "&downloadId=" + downloadId;
  const row = {
      id: 1,
      seriesId: 10,
      episodeId: 11,
      eventType: "grabbed",
      date: at,
      downloadId,
      data: { Protocol: "1", Guid: material.guid, Indexer: material.indexer },
    },
    page = (records: unknown[]) => ({
      page: 1,
      pageSize: 25,
      totalRecords: records.length,
      records,
    });
  f.reviewBodies.set(targetPath, [
    {
      id: 11,
      seriesId: 10,
      seasonNumber: 1,
      episodeNumber: 2,
      hasFile: true,
      episodeFileId: 123,
    },
  ]);
  f.reviewBodies.set("/api/v3/episodefile/123", {
    id: 123,
    seriesId: 10,
    seasonNumber: 1,
    size: 100,
    path: "/private/native/path",
  });
  f.reviewBodies.set(historyPath, page([row]));
  f.reviewBodies.set(
    relatedPath,
    page([row, { ...row, id: 2, eventType: "downloadFolderImported" }]),
  );
  f.reviewBodies.set(
    queuePath,
    page([
      {
        id: 3,
        seriesId: 10,
        episodeId: 11,
        downloadId,
        status: "downloading",
        size: 100,
        sizeleft: 30,
      },
    ]),
  );
  const query = { action: "command-status", draftId, operationId };
  const result = await f.run(query);
  expect(result).toMatchObject({
    state: "release-history-context",
    receiptCorrelation: "not-established",
    transfer: "not-checked",
    file: "not-checked",
    lifecycle: {
      state: "observed",
      basis: "reported-transfer-and-target-not-receipt",
      queue: { state: "observed", reportedState: "downloading", progress: 70 },
      history: { state: "observed", grabs: 1, imports: 1 },
      targetFile: "native-record-verified",
      diskFileVerified: false,
    },
  });
  expect(JSON.stringify(result)).not.toContain(downloadId);
  expect(JSON.stringify(result)).not.toContain(material.guid);
  expect(JSON.stringify(result)).not.toContain("/private/native/path");
  expect(JSON.stringify(result)).not.toContain(fingerprint.reference);
  expect(f.paths).toContain(relatedPath);
  expect(
    f.store.runArrCommandLedger.mock.calls.every((c) =>
      ["read", "read-release-evidence"].includes(c[1]),
    ),
  ).toBe(true);
  f.paths.length = 0;
  f.reviewBodies.set(
    relatedPath,
    page([{ ...row, data: { ...row.data, Guid: "wrong" } }]),
  );
  expect(await f.run(query)).toMatchObject({
    state: "release-history-context",
    lifecycle: { state: "unverified" },
  });
  expect(f.paths).not.toContain("/api/v3/episodefile/123");
  f.paths.length = 0;
  f.reviewBodies.set(historyPath, page([row, { ...row, id: 7 }]));
  expect(await f.run(query)).toMatchObject({
    state: "release-history-context",
    lifecycle: { state: "unverified" },
  });
  expect(f.paths).not.toContain(queuePath);
  f.paths.length = 0;
  f.reviewBodies.set(historyPath, page([{ ...row, downloadId: undefined }]));
  expect(await f.run(query)).toMatchObject({
    state: "release-history-context",
    releaseEvidence: { referenceMatches: 1 },
    lifecycle: { state: "unverified" },
  });
  expect(f.paths).not.toContain(queuePath);
  f.paths.length = 0;
  f.reviewBodies.set(historyPath, page([row]));
  f.onRead.callback = () => {
    if (f.paths.at(-1) === queuePath)
      f.store.runArrCommandLedger.mockResolvedValue({ state: "not-visible" });
  };
  expect(await f.run(query)).toEqual({ state: "denied" });
  expect(f.paths).not.toContain(relatedPath);
});

test("only currently visible active source gets a read-only webhook summary", async () => {
  const summary = vi.fn<NonNullable<Options["readWebhookSummary"]>>(
    async () => ({ state: "waiting" }),
  );
  const f = fixture(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    summary,
  );
  f.store.listActiveArrSources.mockResolvedValue([
    {
      id: draftId,
      kind: "sonarr",
      name: "Fixture",
      version: "4.0.20.3014",
      state: "active-read-only",
    },
  ]);
  expect(await f.run({ action: "list" })).toMatchObject({
    state: "listed",
    items: [{ id: draftId, webhook: { state: "waiting" } }],
  });
  expect(summary).toHaveBeenCalledWith("admin", draftId);
  expect(summary).not.toHaveBeenCalledWith("admin", otherId);
  summary.mockResolvedValue(null);
  expect(await f.run({ action: "list" })).toMatchObject({
    state: "listed",
    items: [{ id: draftId }],
  });
  expect(JSON.stringify(await f.run({ action: "list" }))).not.toContain(
    "webhook",
  );
});

test("active library growth is read only, requires matching source and period, and rejects lost session", async () => {
  const f = fixture(),
    through = Date.parse("2026-12-28T00:00:00Z");
  const value = {
    source: draftId,
    scope: "current-activation-source-copies" as const,
    observedAtMs: through + 1000,
    months: 1 as const,
    fromDayMs: Date.parse("2026-11-28T00:00:00Z"),
    throughDayMs: through,
    expectedDays: 31,
    recordedDays: 0,
    missingDays: 31,
    page: 1,
    total: 0,
    nextPage: null,
    rows: [],
  };
  f.store.readLibraryDailyGrowth.mockResolvedValue(value);
  expect(
    await f.run({ action: "library-growth", draftId, months: 1, page: 1 }),
  ).toEqual({ state: "library-growth", result: value });
  expect(f.store.readLibraryDailyGrowth).toHaveBeenLastCalledWith(
    "admin",
    draftId,
    1,
    1,
  );
  expect(
    await f.run({ action: "library-growth", draftId, months: 3, page: 1 }),
  ).toEqual({ state: "denied" });
  f.store.readLibraryDailyGrowth.mockResolvedValue(null);
  expect(
    await f.run({ action: "library-growth", draftId, months: 1, page: 1 }),
  ).toEqual({ state: "denied" });
  expect(f.paths).toEqual([]);
});

test("production retained observation rejects a changed active binding without contacting Arr", async () => {
  const f = fixture();
  const binding = {
    id: draftId,
    kind: "sonarr" as const,
    baseUrl,
    revision: "a".repeat(64),
  };
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  const at = Date.now();
  const report = {
    source: draftId,
    days: 1 as const,
    observedAtMs: at,
    fromMs: at - 86400000,
    total: 0,
    truncated: false,
    incidents: [],
    groups: [],
    basis: "retained-alert-episodes-current-activation" as const,
  };
  const readSourceIncidents = vi.fn<Options["store"]["readSourceIncidents"]>(
    async () => report,
  );
  const service = createActiveArrConnections({
    approval,
    store: { ...f.store, readSourceIncidents } as unknown as Options["store"],
    openEnvelope: () => null,
    connect: f.connect,
    productionStoredObservationProof: true,
  });
  const input = activeArrInput.parse({
    action: "source-incidents",
    draftId,
    days: 1,
  });
  expect(
    await service("admin", f.token.token, "test", input, f.permission),
  ).toMatchObject({ state: "source-incidents", result: report });
  readSourceIncidents.mockImplementation(async () => {
    f.store.readActiveArrBinding.mockResolvedValue({
      ...binding,
      revision: "b".repeat(64),
    });
    return report;
  });
  expect(
    await service("admin", f.token.token, "test", input, f.permission),
  ).toEqual({ state: "denied" });
  expect(f.paths).toEqual([]);
  expect(f.connect).not.toHaveBeenCalled();
  expect(f.store.readActiveArrKey).not.toHaveBeenCalled();
});
