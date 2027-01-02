import { createSecretKey } from "node:crypto";
import { expect, test, vi } from "vitest";
import { assembleProductionOAuthRuntime } from "./assemble-production-oauth-runtime.js";
const mock = vi.hoisted(() => ({
  transport: vi.fn(),
  browser: vi.fn(),
  material: vi.fn(),
  config: vi.fn(),
  providerCallback: vi.fn(),
  providerFind: vi.fn(),
  interaction: vi.fn(),
  tokenReader: vi.fn(),
  page: vi.fn(),
  librarySearch: vi.fn(),
  libraryOverview: vi.fn(),
  mediaVersions: vi.fn(),
  recentlyAdded: vi.fn(),
  preferenceLists: vi.fn(),
  preferenceWatch: vi.fn(),
  preferenceTaste: vi.fn(),
  preferenceRead: vi.fn(),
  preferenceWriteService: vi.fn(),
  goalWriteService: vi.fn(),
  goalReads: vi.fn(),
  upgradeDraftService: vi.fn(),
  groupedCalendar: vi.fn(),
  watchCalendar: vi.fn(),
  personalCalendar: vi.fn(),
  endpoint: vi.fn(),
  bridge: vi.fn(),
  bindingStore: vi.fn(),
  readJson: vi.fn(),
  movieAddition: vi.fn(),
  seriesAddition: vi.fn(),
  nativeAdditionStamp: vi.fn(),
  nativeCommandStamp: vi.fn(),
  nativeCommandService: vi.fn(),
  nativeMonitoringStamp: vi.fn(),
  nativePolicyStamp: vi.fn(),
  seriesPolicy: vi.fn(),
  seasonPolicy: vi.fn(),
  movieMonitoringBatch: vi.fn(),
  episodeMonitoringBatch: vi.fn(),
  movieAdditionBatch: vi.fn(),
  seriesAdditionBatch: vi.fn(),
}));
vi.mock("../http/web-auth-origin.js", () => ({
  createTrustedProxyTransportPolicy: () => mock.transport,
}));
vi.mock("../http/web-browser-admission.js", () => ({
  createWebBrowserAdmission: mock.browser,
}));
vi.mock("../infrastructure/production-oauth-material.js", () => ({
  createProductionOAuthMaterial: mock.material,
}));
vi.mock("./production-oauth-provider.js", () => ({
  createProductionOAuthProviderConfig: mock.config,
}));
vi.mock("oidc-provider", () => ({
  Provider: class {
    callback = () => mock.providerCallback;
    AccessToken = { find: mock.providerFind };
  },
}));
vi.mock("../http/production-oauth-interaction.js", () => ({
  createProductionOAuthInteraction: mock.interaction,
}));
vi.mock("./local-private-oauth-provider.js", () => ({
  localPrivateInteractionPath: "/private-interaction/",
  localPrivateAuthorizationPath: "/auth",
}));
vi.mock("./production-oauth-token-reader.js", () => ({
  createProductionOAuthTokenReader: mock.tokenReader,
}));
vi.mock("./local-mcp-private-arr.js", () => ({
  createLocalMcpApprovedCataloguePage: mock.page,
  createLocalMcpLibrarySearch: mock.librarySearch,
  createLocalMcpLibraryOverview: mock.libraryOverview,
  createLocalMcpMediaVersions: mock.mediaVersions,
  createLocalMcpRecentlyAdded: mock.recentlyAdded,
  createLocalMcpLibraryLists: mock.preferenceLists,
  createLocalMcpLibraryWatch: mock.preferenceWatch,
  createLocalMcpLibraryTaste: mock.preferenceTaste,
  createLocalMcpPersonalPreferenceReader: mock.preferenceRead,
  createLocalMcpGroupedCalendar: mock.groupedCalendar,
  createLocalMcpWatchCalendar: mock.watchCalendar,
  createLocalMcpPersonalCalendar: mock.personalCalendar,
}));
vi.mock("./private-personal-media-preference.js", async (original) => ({
  ...(await original<
    typeof import("./private-personal-media-preference.js")
  >()),
  createPrivatePersonalMediaPreference: mock.preferenceWriteService,
}));
vi.mock("./private-library-quality-goals.js", async (original) => {
  const source =
    await original<typeof import("./private-library-quality-goals.js")>();
  return {
    ...source,
    createPrivateLibraryQualityGoals: (
      options: Parameters<typeof source.createPrivateLibraryQualityGoals>[0],
    ) =>
      options.productionSingleFilmGoals
        ? mock.goalWriteService(options)
        : source.createPrivateLibraryQualityGoals(options),
  };
});
vi.mock("./production-quality-goal-read.js", () => ({
  createProductionQualityGoalReads: mock.goalReads,
}));
vi.mock("./production-quality-upgrade-draft.js", async (original) => ({
  ...(await original<typeof import("./production-quality-upgrade-draft.js")>()),
  createProductionQualityUpgradeDraftReview: mock.upgradeDraftService,
}));
vi.mock("../http/local-mcp-private-catalogue-endpoint.js", () => ({
  createLocalMcpPrivateCatalogueEndpoint: mock.endpoint,
}));
vi.mock("../http/local-mcp-resource-bridge.js", () => ({
  serveLocalMcpResource: mock.bridge,
}));
vi.mock("./active-arr-connection.js", () => ({
  activeArrBindingStore: mock.bindingStore,
}));
vi.mock("../http/local-bootstrap-json.js", () => ({
  readBoundedLocalJson: mock.readJson,
}));
vi.mock("./active-movie-addition-execution.js", async (original) => ({
  ...(await original<typeof import("./active-movie-addition-execution.js")>()),
  createActiveMovieAdditionExecution: mock.movieAddition,
}));
vi.mock("./active-series-addition-execution.js", async (original) => ({
  ...(await original<typeof import("./active-series-addition-execution.js")>()),
  createActiveSeriesAdditionExecution: mock.seriesAddition,
}));
vi.mock("./production-native-command-service.js", () => ({
  createProductionNativeCommandService: mock.nativeCommandService,
}));
vi.mock("./active-series-monitoring-policy-execution.js", async (original) => ({
  ...(await original<
    typeof import("./active-series-monitoring-policy-execution.js")
  >()),
  createActiveSeriesMonitoringPolicyExecution: mock.seriesPolicy,
}));
vi.mock("./active-season-monitoring-policy-execution.js", async (original) => ({
  ...(await original<
    typeof import("./active-season-monitoring-policy-execution.js")
  >()),
  createActiveSeasonMonitoringPolicyExecution: mock.seasonPolicy,
}));
vi.mock("./active-movie-monitoring-batch.js", async (original) => ({
  ...(await original<typeof import("./active-movie-monitoring-batch.js")>()),
  createActiveMovieMonitoringBatch: mock.movieMonitoringBatch,
}));
vi.mock("./active-episode-monitoring-batch.js", async (original) => ({
  ...(await original<typeof import("./active-episode-monitoring-batch.js")>()),
  createActiveEpisodeMonitoringBatch: mock.episodeMonitoringBatch,
}));
vi.mock("./active-movie-addition-batch.js", async (original) => ({
  ...(await original<typeof import("./active-movie-addition-batch.js")>()),
  createActiveMovieAdditionBatch: mock.movieAdditionBatch,
}));
vi.mock("./active-series-addition-batch.js", async (original) => ({
  ...(await original<typeof import("./active-series-addition-batch.js")>()),
  createActiveSeriesAdditionBatch: mock.seriesAdditionBatch,
}));
vi.mock("@arrpilot/database", async (original) => ({
  ...(await original<typeof import("@arrpilot/database")>()),
  productionNativeAdditionStamp: mock.nativeAdditionStamp,
  productionNativeMonitoringStamp: mock.nativeMonitoringStamp,
  productionNativePolicyStamp: mock.nativePolicyStamp,
  productionNativeCommandStamp: mock.nativeCommandStamp,
}));
const origin = "https://arrpilot.example.com",
  token = "ws1_" + Buffer.alloc(32, 9).toString("base64url");
async function exerciseProductionOAuth(
  enablePreferenceWrite: boolean,
  enableAdditionWrite = false,
  enableCommands = false,
  enableGroups = false,
  enablePolicy = false,
  enableGlobal = false,
  enableStatistics = false,
  enableGoals = false,
  enableUpgradeDraft = false,
) {
  vi.clearAllMocks();
  const key = createSecretKey(Buffer.alloc(32, 8));
  const state = { close: vi.fn() },
    consent = {
      list: vi.fn(async () => ({ items: [], truncated: false })),
      readGlobalSystemHealth: vi.fn(),
      readProductionMcpStatistics: vi.fn(),
      read: vi.fn(),
      close: vi.fn(),
      revokeReference: vi.fn(async () => true),
      preferenceWriteAuthority: vi.fn(),
      preferenceWriteAllowed: vi.fn(async () => true),
      qualityGoalWriteAuthority: vi.fn(),
      qualityUpgradeDraftAuthority: vi.fn(),
      qualityGoalConsentRevision: vi.fn(),
      qualityUpgradeDraftConsentRevision: vi.fn(),
      nativeAdditionAuthority: vi.fn(),
      nativeMonitoringAuthority: vi.fn(),
      monitoringConsentRevision: vi.fn(),
      additionConsentRevision: vi.fn(),
      nativeCommandAuthority: vi.fn(),
      commandConsentRevision: vi.fn(),
      nativePolicyAuthority: vi.fn(),
      policyConsentRevision: vi.fn(),
    },
    material = { close: vi.fn(), renewSameKeys: vi.fn(async () => {}) },
    interaction = { handle: vi.fn(async () => {}), close: vi.fn() },
    endpoint = { close: vi.fn() },
    readToken = vi.fn();
  const lease = {
    recordProductionMcpToolObservation: vi.fn(async () => true),
    openDurableOAuthProviderState: vi.fn(async () => state),
    openProductionOAuthReadGrants: vi.fn(async () => consent),
    listActiveArrSources: vi.fn(),
    readActiveArrBinding: vi.fn(),
    readWebBusinessRoleProof: vi.fn(),
    loadLibraryQualityGoal: vi.fn(),
  };
  const session = vi.fn(async () => ({ userId: "owner" }));
  const browser = {
    origin,
    admitsRequest: vi.fn(() => true),
    mutationClient: vi.fn(() => "203.0.113.1"),
    cookies: { read: vi.fn(() => token) },
  };
  mock.transport.mockReturnValue(true);
  mock.browser.mockReturnValue(browser);
  mock.material.mockResolvedValue(material);
  mock.config.mockReturnValue({
    configuration: {},
    resource: new URL(origin + "/mcp"),
    callbackFor: vi.fn(),
    admitsClient: vi.fn(),
    reserveRegistrationAttempt: vi.fn(() => true),
  });
  mock.interaction.mockReturnValue(interaction);
  mock.tokenReader.mockReturnValue(readToken);
  const readers = Object.assign(vi.fn(), {
    readEpisodes: vi.fn(),
    readMixedCatalogue: vi.fn(),
    readRadarrCollections: vi.fn(),
    readCommandJournal: vi.fn(),
    readSchedulerInventory: vi.fn(),
    readCommandStatus: vi.fn(),
    readDownloadDiagnostics: vi.fn(),
    readMediaEvidence: vi.fn(),
    readQualityProfiles: vi.fn(),
    readWanted: vi.fn(),
    readReleases: vi.fn(),
    readRadarrLookup: vi.fn(),
    readSonarrLookup: vi.fn(),
    readRadarrMoviePreparation: vi.fn(),
    readSonarrSeriesPreparation: vi.fn(),
    readWorkCatalogue: vi.fn(),
    readSeasonCalendar: vi.fn(),
    readSonarrCalendar: vi.fn(),
    readMixedAgenda: vi.fn(),
    readMonitoringSummary: vi.fn(),
    readQueue: vi.fn(),
    readHistory: vi.fn(),
    readHealthHistory: vi.fn(),
    readSourceDiagnostics: vi.fn(),
    readSourceDiagnosticsGroup: vi.fn(),
    readDiagnosticReport: vi.fn(),
    readSourceIncidents: vi.fn(),
    readDownloadObservations: vi.fn(),
    readLibraryGrowth: vi.fn(),
  });
  mock.page.mockReturnValue(readers);
  mock.librarySearch.mockReturnValue(vi.fn());
  mock.libraryOverview.mockReturnValue(vi.fn());
  mock.mediaVersions.mockReturnValue(vi.fn());
  mock.recentlyAdded.mockReturnValue(vi.fn());
  const personalRead = vi.fn(async () => ({ visible: true }));
  mock.preferenceLists.mockReturnValue({
    read: personalRead,
    presence: personalRead,
    save: vi.fn(),
  });
  mock.preferenceWatch.mockReturnValue({
    read: personalRead,
    series: personalRead,
    save: vi.fn(),
  });
  mock.preferenceTaste.mockReturnValue({
    read: personalRead,
    candidates: personalRead,
    save: vi.fn(),
  });
  mock.preferenceRead.mockReturnValue(personalRead);
  const groupedRead = vi.fn(async () => ({ visible: true }));
  const watchRead = vi.fn(async () => ({ visible: true }));
  const personalCalendarRead = vi.fn(async () => ({ visible: true }));
  mock.groupedCalendar.mockReturnValue(groupedRead);
  mock.watchCalendar.mockReturnValue(watchRead);
  mock.personalCalendar.mockReturnValue(personalCalendarRead);

  mock.endpoint.mockReturnValue(endpoint);
  const pin = vi.fn();
  pin.mockReturnValue(null);
  const write = vi.fn(async () => ({ state: "saved" }));
  mock.preferenceWriteService.mockReturnValue({
    writeProductionOAuth: write,
  });
  const fakeGoalId = "550e8400-e29b-41d4-a716-446655440002";
  const goalService = {
    create: vi.fn(async () => ({
      state: "created",
      goalId: fakeGoalId,
      version: 1,
    })),
    refresh: vi.fn(async () => null),
    manage: vi.fn(async () => ({
      state: "updated",
      id: fakeGoalId,
      version: 2,
    })),
  };
  const qualityRead = {
    previewGroup: vi.fn(async () => null),
    list: vi.fn(),
    read: vi.fn(),
    schedule: vi.fn(async () => null),
    noticePreference: vi.fn(async () => null),
    notices: vi.fn(async () => null),
    notificationOverview: vi.fn(async () => null),
  };
  mock.goalReads.mockReturnValue(qualityRead);
  const upgradeService = {
    prepare: vi.fn(async () => ({ state: "preview" })),
    save: vi.fn(async () => ({ state: "saved" })),
    list: vi.fn(async () => ({ state: "listed" })),
    read: vi.fn(async () => ({ state: "draft" })),
    close: vi.fn(),
  };
  mock.goalWriteService.mockReturnValue(goalService);
  mock.upgradeDraftService.mockReturnValue(upgradeService);
  const execution = {
    prepare: vi.fn(async () => ({ state: "not-submitted" })),
    execute: vi.fn<(...args: unknown[]) => Promise<{ state: string }>>(
      async () => ({
        state: "not-submitted",
      }),
    ),
    readReceipt: vi.fn(async () => ({ state: "not-submitted" })),
    reconcileReceipt: vi.fn(async () => ({ state: "not-submitted" })),
  };
  const seriesExecution = {
    prepare: vi.fn(async () => ({ state: "not-submitted" })),
    execute: vi.fn<(...args: unknown[]) => Promise<{ state: string }>>(
      async () => ({
        state: "not-submitted",
      }),
    ),
    readReceipt: vi.fn(async () => ({ state: "not-submitted" })),
    reconcileReceipt: vi.fn(async () => ({ state: "not-submitted" })),
  };
  mock.movieAddition.mockReturnValue(execution);
  mock.seriesAddition.mockReturnValue(seriesExecution);
  mock.nativeAdditionStamp.mockImplementation((a) => a?.stamp ?? null);
  const commandRun = vi.fn<(...args: unknown[]) => Promise<{ state: string }>>(
    async () => ({
      state: "not-submitted",
    }),
  );
  mock.nativeCommandService.mockReturnValue(commandRun);
  mock.nativeCommandStamp.mockImplementation((a) => a?.stamp ?? null);
  const makePolicyExecution = () => ({
    inspect: vi.fn(async () => ({ state: "not-submitted" })),
    prepare: vi.fn(async () => ({ state: "not-submitted" })),
    execute: vi.fn<(...args: unknown[]) => Promise<{ state: string }>>(
      async () => ({ state: "not-submitted" }),
    ),
    readReceipt: vi.fn(async () => ({ state: "not-submitted" })),
    reconcileReceipt: vi.fn(async () => ({ state: "not-submitted" })),
    prepareUndo: vi.fn(async () => ({ state: "not-submitted" })),
    executeUndo: vi.fn(async () => ({ state: "not-submitted" })),
  });
  const seriesPolicy = makePolicyExecution(),
    seasonPolicy = makePolicyExecution();
  mock.seriesPolicy.mockReturnValue(seriesPolicy);
  mock.seasonPolicy.mockReturnValue(seasonPolicy);
  mock.nativePolicyStamp.mockImplementation((a) => a?.stamp ?? null);

  const child = {
    batchRef: "aaaaaaaa-bbbb-4ccc-8ddd-000000000001",
    planDigest: "a".repeat(64),
    childId: "aaaaaaaa-bbbb-4ccc-8ddd-000000000002",
  };
  const groupSource = "arr-11111111-1111-4111-8111-111111111111";
  type GroupCap = {
    actor: string;
    scope: string;
    channel: string;
    productionAuthority: unknown;
    permission: { stillSignedIn: () => Promise<boolean> };
  };
  type GroupAccess = (
    source: string,
    work: (cap: GroupCap) => Promise<unknown>,
    groupChild: typeof child,
  ) => Promise<unknown>;
  const observed = vi.fn(async (cap: GroupCap) => ({
    actor: cap.actor,
    scope: cap.scope,
    channel: cap.channel,
    authorized: await cap.permission.stillSignedIn(),
  }));
  const childCall = async (
    _principal: unknown,
    _input: unknown,
    access: GroupAccess,
  ) => access(groupSource, observed, child);
  const batch = {
    prepare: vi.fn(childCall),
    execute: vi.fn(childCall),
    readReceipts: vi.fn(childCall),
    cancel: vi.fn(() => ({
      state: "batch-cancelled",
      batchRef: child.batchRef,
    })),
  };
  for (const constructor of [
    mock.movieMonitoringBatch,
    mock.episodeMonitoringBatch,
    mock.movieAdditionBatch,
    mock.seriesAdditionBatch,
  ])
    constructor.mockReturnValue(batch);
  mock.nativeMonitoringStamp.mockImplementation((a) => a?.stamp ?? null);
  const projectGlobalSystemHealth = vi.fn((raw: unknown) => ({
    projected: raw,
  }));
  const options = {
    ...(enableGlobal ? { projectGlobalSystemHealth } : {}),
    enableTargetedSearchWrite: enableCommands,
    enableReleaseGrabWrite: enableCommands,
    enablePreferenceWrite,
    enableGoalWrite: enableGoals,
    enableUpgradeDraft,
    enableAdditionWrite,
    enableMonitoringWrite: enableGroups,
    enableMonitoringBulk: enableGroups,
    enableAdditionBulk: enableGroups,
    enablePolicyWrite: enablePolicy,
    admission: {
      origin,
      proxyAddresses: ["127.0.0.1"],
      ...(enableStatistics ? { mcpStatisticsKey: () => key } : {}),
      browserCookieKey: () => key,
      oauthReadConsentKey: () => key,
      consentCsrfKey: () => key,
      oauthProviderKeys: () => ({ indexKey: key, encryptionKey: key }),
    },
    lease,
    approval: { find: pin },
    vault: { open: vi.fn() },
    resolveSession: session,
  } as unknown as Parameters<typeof assembleProductionOAuthRuntime>[0];
  const runtime = await assembleProductionOAuthRuntime(options);
  try {
    expect(mock.endpoint.mock.lastCall?.[0]).toMatchObject({
      readEpisodes: expect.any(Function),
      readMixedCatalogue: expect.any(Function),
      readWorkCatalogue: expect.any(Function),
      productionScopeGating: true,
      readCalendarPage: expect.any(Function),
      readSeasonCalendar: expect.any(Function),
      readSonarrCalendar: expect.any(Function),
      readMixedAgenda: expect.any(Function),
      readQueue: expect.any(Function),
      readHistory: expect.any(Function),
      readHealthHistory: expect.any(Function),
      readSourceDiagnostics: expect.any(Function),
      readSourceDiagnosticsGroup: expect.any(Function),
      readDiagnosticReport: expect.any(Function),
      readSourceIncidents: expect.any(Function),
      readDownloadObservations: expect.any(Function),
      readLibraryGrowth: expect.any(Function),
      libraryOverview: expect.any(Function),
      listInstances: expect.any(Function),
      librarySearch: expect.any(Function),
      mediaVersions: expect.any(Function),
      recentlyAdded: expect.any(Function),
    });
    expect(mock.endpoint.mock.lastCall?.[0]).not.toHaveProperty(
      "executeTargetedSearch",
    );
    const surface = mock.endpoint.mock.lastCall?.[0];
    for (const name of ["libraryLists", "libraryWatch", "libraryTaste"]) {
      expect(surface[name].read).toBeTypeOf("function");
      expect(surface[name]).not.toHaveProperty("save");
    }
    if (enablePreferenceWrite)
      expect(surface.writePersonalPreference).toBeTypeOf("function");
    else expect(surface).not.toHaveProperty("writePersonalPreference");
    const actor = {
      token: "fixture-token",
      clientId: "fixture-client",
      resource: new URL(origin + "/mcp"),
      scopes: ["library:read"],
      extra: { accountId: "owner", consentId: "grant" },
    };
    if (enableGoals || enableUpgradeDraft) {
      const source = "arr-11111111-1111-4111-8111-111111111111",
        foreign = "arr-22222222-2222-4222-8222-222222222222";
      const goalAuth = {
        ...actor,
        expiresAt: Math.floor(Date.now() / 1000) + 60,
        scopes: [
          "library:read",
          "preferences:read",
          "quality:read",
          "quality:goals:write",
        ],
      };
      const ruleAuth = {
        ...goalAuth,
        scopes: [
          "library:read",
          "quality:read",
          "supervision:read",
          "quality:rules:write",
        ],
      };
      const grant = {
        id: "grant",
        accountId: "owner",
        clientId: actor.clientId,
        scope: "library:read",
        sources: [source],
        additionalScopes: goalAuth.scopes.slice(1),
        expiresAtMs: Date.now() + 60_000,
      };
      const target = { kind: "film", movieId: 42, tmdbId: 12345 };
      const draft = {
        criterion: "declared-file",
        dueOn: null,
        targets: [{ source, target }],
        confirmedByUser: true,
      };
      const permit = new AbortController().signal;
      const guard = vi.fn();
      const httpsPin = {
        baseUrl: "https://fixture.invalid/",
        keySha256: "a".repeat(64),
        address: "192.168.10.2",
      };
      if (enableGoals) {
        expect(surface.productionGoalWrites.create).toBeTypeOf("function");
        pin.mockReturnValue(httpsPin);
        readToken.mockResolvedValue(goalAuth);
        consent.read.mockResolvedValue(grant);
        consent.qualityGoalWriteAuthority.mockReturnValue(guard);
        for (const denied of [
          { ...goalAuth, scopes: ruleAuth.scopes },
          { ...goalAuth, extra: { ...goalAuth.extra, customRole: {} } },
          { ...goalAuth, scopes: [...goalAuth.scopes, "preferences:write"] },
        ])
          expect(
            await surface.productionGoalWrites.create(denied, draft, permit),
          ).toBeNull();
        expect(
          await surface.productionGoalWrites.create(
            goalAuth,
            { ...draft, confirmedByUser: false },
            permit,
          ),
        ).toBeNull();
        expect(
          await surface.productionGoalWrites.create(
            goalAuth,
            { ...draft, targets: [{ source: foreign, target }] },
            permit,
          ),
        ).toBeNull();
        readToken.mockResolvedValue({ ...goalAuth, clientId: "foreign" });
        expect(
          await surface.productionGoalWrites.create(goalAuth, draft, permit),
        ).toBeNull();
        readToken.mockResolvedValue(goalAuth);
        pin.mockReturnValue({
          ...httpsPin,
          baseUrl: "http://fixture.invalid/",
          allowPlainHttp: true,
        });
        expect(
          await surface.productionGoalWrites.create(goalAuth, draft, permit),
        ).toBeNull();
        pin.mockReturnValue(httpsPin);
        consent.qualityGoalWriteAuthority.mockReturnValue(null);
        expect(
          await surface.productionGoalWrites.create(goalAuth, draft, permit),
        ).toBeNull();
        consent.qualityGoalWriteAuthority.mockReturnValue(guard);
        expect(
          await surface.productionGoalWrites.create(goalAuth, draft, permit),
        ).toMatchObject({ state: "created", goalId: fakeGoalId });
        expect(goalService.create).toHaveBeenCalledTimes(1);
        expect(
          await surface.productionGoalWrites.manage(
            goalAuth,
            {
              sources: [source],
              goalId: fakeGoalId,
              action: "pause",
              expectedVersion: 1,
              confirmedByUser: true,
            },
            permit,
          ),
        ).toMatchObject({ state: "updated", version: 2 });
        expect(
          await surface.productionGoalWrites.refresh(
            goalAuth,
            {
              sources: [source, foreign],
              goalId: fakeGoalId,
              expectedVersion: 1,
              confirmedByUser: true,
            },
            permit,
          ),
        ).toBeNull();
        const view = {
          id: fakeGoalId,
          status: "active",
          canEdit: false,
          version: 1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          criterion: "declared-file",
          dueOn: null,
          targets: [{ source, target }],
          progress: null,
          recommendation: "evaluate",
          basis: "exact-selected-targets-native-declarations",
          diskEvidence: "not-checked",
          actionability: "not-established",
        };
        qualityRead.read.mockResolvedValue({ state: "visible", goal: view });
        qualityRead.list.mockResolvedValue({
          state: "listed",
          page: 1,
          total: 1,
          canEdit: false,
          goals: [view],
        });
        lease.loadLibraryQualityGoal.mockResolvedValue({
          state: "loaded",
          definition: { id: fakeGoalId, version: 1, canEdit: true },
        });
        expect(
          await surface.libraryQualityGoalReads.read(
            goalAuth,
            { sources: [source], goalId: fakeGoalId },
            permit,
          ),
        ).toMatchObject({ goal: { canEdit: true } });
        expect(
          await surface.libraryQualityGoalReads.list(
            goalAuth,
            { sources: [source], page: 1 },
            permit,
          ),
        ).toMatchObject({ canEdit: true, goals: [{ canEdit: true }] });
        lease.loadLibraryQualityGoal.mockResolvedValue({
          state: "not-visible",
        });
        expect(
          await surface.libraryQualityGoalReads.read(
            goalAuth,
            { sources: [source], goalId: fakeGoalId },
            permit,
          ),
        ).toMatchObject({ goal: { canEdit: false } });
        lease.loadLibraryQualityGoal.mockResolvedValue({
          state: "loaded",
          definition: { id: fakeGoalId, version: 2, canEdit: true },
        });
        expect(
          await surface.libraryQualityGoalReads.read(
            goalAuth,
            { sources: [source], goalId: fakeGoalId },
            permit,
          ),
        ).toMatchObject({ goal: { canEdit: false } });
        goalService.create.mockImplementationOnce(async () => {
          readToken.mockResolvedValue(null);
          return { state: "created", goalId: fakeGoalId, version: 1 };
        });
        expect(
          await surface.productionGoalWrites.create(goalAuth, draft, permit),
        ).toBeNull();
        readToken.mockResolvedValue(goalAuth);
      }
      if (enableUpgradeDraft) {
        const rule = surface.productionUpgradeDrafts;
        expect(rule.prepare).toBeTypeOf("function");
        const query = {
          source,
          target,
          priority: 50,
          intervalDays: 1,
          cooldownDays: 1,
        };
        pin.mockReturnValue(httpsPin);
        readToken.mockResolvedValue(ruleAuth);
        consent.read.mockResolvedValue({
          ...grant,
          additionalScopes: ruleAuth.scopes.slice(1),
        });
        consent.qualityUpgradeDraftAuthority.mockReturnValue(guard);
        for (const denied of [
          { ...ruleAuth, scopes: goalAuth.scopes },
          { ...ruleAuth, extra: { ...ruleAuth.extra, customRole: {} } },
          { ...ruleAuth, scopes: [...ruleAuth.scopes, "downloads:write"] },
        ])
          expect(await rule.prepare(denied, query, permit)).toBeNull();
        expect(
          await rule.prepare(ruleAuth, { ...query, source: foreign }, permit),
        ).toBeNull();
        expect(
          await rule.prepare(ruleAuth, { ...query, intervalDays: 0 }, permit),
        ).toBeNull();
        readToken.mockResolvedValue({
          ...ruleAuth,
          expiresAt: ruleAuth.expiresAt + 1,
        });
        expect(await rule.prepare(ruleAuth, query, permit)).toBeNull();
        readToken.mockResolvedValue(ruleAuth);
        pin.mockReturnValue({
          ...httpsPin,
          baseUrl: "http://fixture.invalid/",
        });
        expect(await rule.prepare(ruleAuth, query, permit)).toBeNull();
        pin.mockReturnValue(httpsPin);
        consent.qualityUpgradeDraftAuthority.mockReturnValue(null);
        expect(await rule.prepare(ruleAuth, query, permit)).toBeNull();
        consent.qualityUpgradeDraftAuthority.mockReturnValue(guard);
        expect(await rule.prepare(ruleAuth, query, permit)).toEqual({
          state: "preview",
        });
        expect(upgradeService.prepare).toHaveBeenCalledTimes(1);
        expect(
          await rule.save(
            ruleAuth,
            {
              source,
              proof: fakeGoalId,
              planDigest: "a".repeat(64),
              confirmedByUser: true,
            },
            permit,
          ),
        ).toEqual({ state: "saved" });
        expect(await rule.list(ruleAuth, { source }, permit)).toEqual({
          state: "listed",
        });
        expect(
          await rule.read(ruleAuth, { source, ruleId: fakeGoalId }, permit),
        ).toEqual({ state: "draft" });
        upgradeService.prepare.mockImplementationOnce(async () => {
          readToken.mockResolvedValue(null);
          return { state: "preview" };
        });
        expect(await rule.prepare(ruleAuth, query, permit)).toBeNull();
        readToken.mockResolvedValue(ruleAuth);
      }
      pin.mockReturnValue(null);
      consent.read.mockReset();
      readToken.mockReset();
    } else {
      expect(surface).not.toHaveProperty("productionGoalWrites");
      expect(surface).not.toHaveProperty("productionUpgradeDrafts");
    }
    if (enableStatistics) {
      expect(lease.openProductionOAuthReadGrants).toHaveBeenCalledWith(
        expect.objectContaining({ enableMcpStatistics: true }),
      );
      const read = surface.readMcpStatistics,
        stats = {
          ...actor,
          clientId: "arrpilot-manual-12345678",
          expiresAt: Math.floor(Date.now() / 1000) + 60,
          scopes: [
            "library:read",
            "supervision:read",
            "supervision:statistics",
          ],
        };
      const permit = AbortSignal.timeout(10000),
        query = { days: 1 };
      const counts = {
        calls: 1,
        errors: 0,
        latencyTotalMs: 4,
        latencyMinMs: 4,
        latencyMaxMs: 4,
        latencyMeanMs: 4,
      };
      const raw = {
        basis: "executed-tool-callbacks-only",
        fromMs: Math.floor(1800000000000 / 86400000) * 86400000,
        toMs: 1800000000000,
        days: 1,
        summary: counts,
        tools: [{ key: "list_instances", ...counts }],
        actors: [{ key: "actor-" + "a".repeat(64), ...counts }],
        clients: [{ key: "client-" + "b".repeat(64), ...counts }],
        truncated: { tools: false, actors: false, clients: false },
      };
      const old = { ...stats, scopes: ["library:read", "supervision:read"] },
        global = {
          ...stats,
          scopes: ["library:read", "supervision:read", "supervision:global"],
        };
      readToken.mockResolvedValue(stats);
      consent.readProductionMcpStatistics.mockResolvedValue(raw);
      expect(await read(old, query, permit)).toBeNull();
      expect(await read(global, query, permit)).toBeNull();
      expect(await read(stats, { days: 2 }, permit)).toBeNull();
      expect(consent.readProductionMcpStatistics).not.toHaveBeenCalled();
      expect(await read(stats, query, permit)).toEqual(raw);
      expect(consent.readProductionMcpStatistics).toHaveBeenCalledWith(
        stats.clientId,
        "grant",
        "owner",
        stats.scopes.join(" "),
        stats.expiresAt,
        permit,
        1,
      );
      const pseudonyms =
        surface.productionStatisticsRecording.projectIdentity(stats);
      expect(pseudonyms.actor).toMatch(/^actor-[a-f0-9]{64}$/);
      expect(pseudonyms.client).toMatch(/^client-[a-f0-9]{64}$/);
      await surface.productionStatisticsRecording.record({
        tool: "list_instances",
        ...pseudonyms,
        outcome: "success",
        latencyMs: 4,
      });
      expect(lease.recordProductionMcpToolObservation).toHaveBeenCalledWith(
        expect.objectContaining(pseudonyms),
      );
      for (const changed of [
        old,
        global,
        { ...stats, clientId: "other" },
        { ...stats, expiresAt: stats.expiresAt - 1 },
        { ...stats, extra: { accountId: "other", consentId: "grant" } },
        { ...stats, extra: { accountId: "owner", consentId: "other" } },
        { ...stats, resource: new URL("https://other.example.com/mcp") },
        { ...stats, extra: { ...stats.extra, customRole: {} } },
        null,
      ]) {
        readToken.mockResolvedValueOnce(changed);
        expect(await read(stats, query, permit)).toBeNull();
      }
      readToken.mockResolvedValueOnce(stats).mockResolvedValueOnce(null);
      expect(await read(stats, query, permit)).toBeNull();
      readToken.mockResolvedValue(stats);
      consent.readProductionMcpStatistics.mockResolvedValueOnce({
        ...raw,
        actors: [{ key: "raw-owner", ...counts }],
      });
      expect(await read(stats, query, permit)).toBeNull();
      consent.readProductionMcpStatistics.mockResolvedValueOnce({
        ...raw,
        clients: [{ key: "raw-client", ...counts }],
      });
      expect(await read(stats, query, permit)).toBeNull();
      consent.readProductionMcpStatistics.mockResolvedValueOnce(null);
      expect(await read(stats, query, permit)).toBeNull();
      const aborted = new AbortController();
      aborted.abort();
      expect(await read(stats, query, aborted.signal)).toBeNull();
      return;
    }
    expect(surface).not.toHaveProperty("readMcpStatistics");
    expect(surface).not.toHaveProperty("productionStatisticsRecording");
    if (enableGlobal) {
      expect(lease.openProductionOAuthReadGrants).toHaveBeenCalledWith(
        expect.objectContaining({ enableGlobalSupervision: true }),
      );
      const read = surface.readSystemHealth;
      const global = {
        ...actor,
        expiresAt: Math.floor(Date.now() / 1000) + 60,
        scopes: ["library:read", "supervision:read", "supervision:global"],
      };
      const permit = AbortSignal.timeout(10000);
      const old = { ...global, scopes: ["library:read", "supervision:read"] };
      const raw = { database: "fixture" };
      consent.readGlobalSystemHealth.mockResolvedValue(raw);
      readToken.mockResolvedValue(global);
      expect(await read(old, permit)).toBeNull();
      expect(
        await read(
          { ...global, scopes: [...global.scopes, "calendar:read"] },
          permit,
        ),
      ).toBeNull();
      expect(consent.readGlobalSystemHealth).not.toHaveBeenCalled();
      expect(await read(global, permit)).toEqual({ projected: raw });
      expect(consent.readGlobalSystemHealth).toHaveBeenCalledWith(
        global.clientId,
        "grant",
        "owner",
        global.scopes.join(" "),
        global.expiresAt,
        permit,
      );
      expect(projectGlobalSystemHealth).toHaveBeenCalledTimes(1);
      for (const changed of [
        old,
        { ...global, clientId: "foreign" },
        { ...global, extra: { accountId: "owner", consentId: "other" } },
        { ...global, extra: { accountId: "other", consentId: "grant" } },
        { ...global, resource: new URL("https://other.example.com/mcp") },
        { ...global, expiresAt: global.expiresAt - 1 },
        { ...global, extra: { ...global.extra, customRole: {} } },
        null,
      ]) {
        readToken.mockResolvedValueOnce(changed);
        expect(await read(global, permit)).toBeNull();
      }
      readToken.mockResolvedValueOnce(global).mockResolvedValueOnce(null);
      expect(await read(global, permit)).toBeNull();
      readToken.mockResolvedValue(global);
      consent.readGlobalSystemHealth.mockResolvedValueOnce(null);
      expect(await read(global, permit)).toBeNull();
      const aborted = new AbortController();
      aborted.abort();
      expect(await read(global, aborted.signal)).toBeNull();
      expect(projectGlobalSystemHealth).toHaveBeenCalledTimes(1);
      return;
    }
    expect(surface).not.toHaveProperty("readSystemHealth");
    if (enableGroups) {
      const group = surface.productionNativeGroup;
      expect(group).toMatchObject({
        monitoring: true,
        addition: true,
        run: expect.any(Function),
      });
      const permit = AbortSignal.timeout(10000),
        aborted = new AbortController();
      aborted.abort();
      const approval = {
        baseUrl: "https://fixture.invalid/",
        keySha256: "a".repeat(64),
        address: "192.168.10.2",
      };
      const movieSelection = {
        profileId: 2,
        folderId: 3,
        tagIds: [],
        minimumAvailability: "released",
        mode: "unmonitored",
      };
      const seriesSelection = {
        profileId: 2,
        folderId: 3,
        tagIds: [],
        seriesType: "standard",
        seasonFolder: true,
        mode: "unmonitored",
        seasonSelection: { kind: "none" },
        includeSpecials: false,
        futureSeasons: false,
      };
      const plans = [
        [
          "movie-monitoring",
          ["library:read", "monitoring:write", "monitoring:bulk"],
          {
            items: [1, 2].map((n) => ({
              source: groupSource,
              tmdbId: n,
              nativeMovieId: n,
              monitored: true,
            })),
          },
        ],
        [
          "episode-monitoring",
          ["library:read", "monitoring:write", "monitoring:bulk"],
          {
            items: [1, 2].map((n) => ({
              source: groupSource,
              tvdbId: n,
              seriesId: n,
              operation: "add-only",
              includeSpecials: false,
              positions: [{ seasonNumber: 1, episodeNumber: 1 }],
            })),
          },
        ],
        [
          "movie-addition",
          ["library:read", "media:search", "media:add", "media:bulk"],
          {
            items: [1, 2].map((n) => ({
              source: groupSource,
              tmdbId: n,
              selection: movieSelection,
            })),
          },
        ],
        [
          "series-addition",
          ["library:read", "media:search", "series:add", "series:bulk"],
          {
            items: [1, 2].map((n) => ({
              source: groupSource,
              tvdbId: n,
              selection: seriesSelection,
            })),
          },
        ],
      ] as const;
      const full = (scopes: readonly string[]) => ({
        ...actor,
        scopes: [...scopes],
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      });
      const grantFor = (auth: ReturnType<typeof full>) => ({
        accountId: "owner",
        id: "grant",
        clientId: actor.clientId,
        sources: [groupSource],
        scope: "library:read",
        additionalScopes: auth.scopes.slice(1),
      });
      const authority = { stamp: "exact-group" };
      consent.nativeAdditionAuthority.mockResolvedValue(authority);
      consent.nativeMonitoringAuthority.mockResolvedValue(authority);
      pin.mockReturnValue(approval);
      let priorScope: string | undefined;
      for (const [operation, scopes, plan] of plans) {
        const auth = full(scopes);
        readToken.mockResolvedValue(auth);
        consent.read.mockResolvedValue(grantFor(auth));
        const result = await group.run(
          auth,
          operation,
          "prepare",
          plan,
          permit,
        );
        expect(result).toMatchObject({
          actor: "owner",
          channel: "mcp",
          authorized: true,
        });
        expect(result.scope).toMatch(/^[a-f0-9]{64}$/u);
        expect(result.scope).not.toEqual(priorScope);
        priorScope = result.scope;
        expect(
          await group.run(
            auth,
            operation,
            "execute",
            { batchRef: child.batchRef, planDigest: child.planDigest },
            permit,
          ),
        ).toBeNull();
        expect(
          await group.run(
            auth,
            operation,
            "execute",
            {
              batchRef: child.batchRef,
              planDigest: child.planDigest,
              confirmedByUser: true,
            },
            permit,
          ),
        ).toEqual(result);
        expect(
          await group.run(
            auth,
            operation,
            "receipt",
            { batchRef: child.batchRef, plan },
            permit,
          ),
        ).toEqual(result);
        expect(
          await group.run(
            auth,
            operation,
            "cancel",
            { batchRef: child.batchRef, planDigest: child.planDigest },
            permit,
          ),
        ).toMatchObject({ state: "batch-cancelled" });
        expect(
          await group.run(auth, operation, "prepare", plan, aborted.signal),
        ).toBeNull();
        expect(
          await group.run(
            { ...auth, extra: { ...auth.extra, customRole: {} } },
            operation,
            "prepare",
            plan,
            permit,
          ),
        ).toBeNull();
        expect(
          await group.run(
            { ...auth, scopes: scopes.slice(0, -1) },
            operation,
            "prepare",
            plan,
            permit,
          ),
        ).toBeNull();
        readToken.mockResolvedValue({ ...auth, clientId: "wrong" });
        expect(
          await group.run(auth, operation, "prepare", plan, permit),
        ).toBeNull();
        readToken.mockResolvedValue(auth);
        consent.read.mockResolvedValue({
          ...grantFor(auth),
          additionalScopes: scopes.slice(1, -1),
        });
        expect(
          await group.run(auth, operation, "prepare", plan, permit),
        ).toBeNull();
        consent.read.mockResolvedValue(grantFor(auth));
        pin.mockReturnValue({ ...approval, allowPlainHttp: true });
        expect(
          await group.run(auth, operation, "prepare", plan, permit),
        ).toBeNull();
        pin.mockReturnValue(approval);
        const sourceAuthority = operation.endsWith("monitoring")
          ? consent.nativeMonitoringAuthority
          : consent.nativeAdditionAuthority;
        sourceAuthority.mockResolvedValueOnce(null);
        expect(
          await group.run(auth, operation, "prepare", plan, permit),
        ).toBeNull();
        sourceAuthority
          .mockResolvedValueOnce(authority)
          .mockResolvedValueOnce({ stamp: "different" });
        // An authorization change during the child causes the final result to be withheld.
        const changed = await group.run(
          auth,
          operation,
          "prepare",
          plan,
          permit,
        );
        expect(changed === null || changed.authorized === false).toBe(true);
        sourceAuthority.mockResolvedValue(authority);
      }
      expect(consent.nativeMonitoringAuthority).toHaveBeenCalledWith(
        actor.clientId,
        "grant",
        "owner",
        groupSource,
        "movie-monitoring",
        expect.any(Number),
        permit,
        child,
      );
      expect(consent.nativeAdditionAuthority).toHaveBeenCalledWith(
        actor.clientId,
        "grant",
        "owner",
        groupSource,
        "series-addition",
        expect.any(Number),
        permit,
        child,
      );
      return;
    }
    const expanded = {
      ...actor,
      scopes: [
        "library:read",
        "calendar:read",
        "statistics:read",
        "downloads:read",
        "history:read",
      ],
    };
    const signal = AbortSignal.timeout(1000);
    readToken.mockResolvedValue(actor);
    for (const query of [
      { includeStatistics: true },
      { includeFileCounts: true },
      { includeReleaseDates: true },
      { includeReleaseCoverage: true },
      { releaseWindow: {} },
    ]) {
      expect(await surface.readPage(actor, query, signal)).toBeNull();
    }
    expect(await surface.readCalendarPage(actor, {}, signal)).toBeNull();
    expect(await surface.readQueue(actor, {}, signal)).toBeNull();
    expect(await surface.readHistory(actor, {}, signal)).toBeNull();
    const calendarOnly = {
      ...actor,
      scopes: ["library:read", "calendar:read"],
    };
    const preferenceOnly = {
      ...actor,
      scopes: ["library:read", "preferences:read"],
    };
    const calendarAndPreference = {
      ...actor,
      scopes: ["library:read", "calendar:read", "preferences:read"],
    };
    const supervisionOnly = {
      ...actor,
      scopes: ["library:read", "supervision:read"],
    };
    const supervisionAndPreference = {
      ...actor,
      scopes: ["library:read", "supervision:read", "preferences:read"],
    };
    const summaryQuery = {
      source: "arr-11111111-1111-4111-8111-111111111111",
      kind: "radarr",
    };
    expect(await surface.readGroupedCalendar(actor, {}, signal)).toBeNull();
    expect(
      await surface.readGroupedCalendar(calendarOnly, {}, signal),
    ).toBeNull();
    expect(await surface.readEpisodes(calendarOnly, {}, signal)).toBeNull();
    readToken.mockResolvedValue(calendarOnly);
    expect(await surface.readGroupedCalendar(calendarOnly, {}, signal)).toEqual(
      { visible: true },
    );
    expect(groupedRead).toHaveBeenLastCalledWith(
      expect.objectContaining({ scopes: ["library:read"] }),
      {},
      signal,
    );
    for (const [name, reader] of [
      ["readWatchCalendar", watchRead],
      ["readPersonalCalendar", personalCalendarRead],
    ] as const) {
      expect(await surface[name](calendarOnly, {}, signal)).toBeNull();
      readToken.mockResolvedValue(preferenceOnly);
      expect(await surface[name](preferenceOnly, {}, signal)).toBeNull();
      expect(await surface[name](calendarAndPreference, {}, signal)).toBeNull();
      readToken.mockResolvedValue(calendarAndPreference);
      expect(await surface[name](calendarAndPreference, {}, signal)).toEqual({
        visible: true,
      });
      expect(reader).toHaveBeenLastCalledWith(
        expect.objectContaining({
          scopes: ["library:read", "preferences:read"],
        }),
        {},
        signal,
      );
    }
    readToken.mockResolvedValue(preferenceOnly);
    expect(
      await surface.readMonitoringSummary(preferenceOnly, summaryQuery, signal),
    ).toBeNull();
    readToken.mockResolvedValue(supervisionOnly);
    readers.readMonitoringSummary.mockResolvedValue({ visible: true });
    expect(
      await surface.readMonitoringSummary(
        supervisionOnly,
        summaryQuery,
        signal,
      ),
    ).toEqual({ visible: true });
    expect(readers.readMonitoringSummary).toHaveBeenLastCalledWith(
      expect.objectContaining({ scopes: ["library:read"] }),
      expect.objectContaining({ recommendations: false }),
      signal,
    );
    expect(
      await surface.readMonitoringSummary(
        supervisionOnly,
        { ...summaryQuery, recommendations: true },
        signal,
      ),
    ).toBeNull();
    readToken.mockResolvedValue(supervisionAndPreference);
    expect(
      await surface.readMonitoringSummary(
        supervisionAndPreference,
        { ...summaryQuery, recommendations: true },
        signal,
      ),
    ).toEqual({ visible: true });
    expect(readers.readMonitoringSummary).toHaveBeenLastCalledWith(
      expect.objectContaining({
        scopes: ["library:read", "preferences:read"],
      }),
      expect.objectContaining({ recommendations: true }),
      signal,
    );
    // Revalidation must not retain a combined grant if the operation-specific scope disappeared.
    const calendarOAuth = mock.watchCalendar.mock.lastCall?.[1];
    readToken.mockResolvedValue(preferenceOnly);
    expect(
      await calendarOAuth.revalidate({
        ...calendarAndPreference,
        scopes: ["library:read", "preferences:read"],
      }),
    ).toBeNull();
    readToken.mockResolvedValue(actor);

    for (const name of [
      "readHealthHistory",
      "readSourceDiagnostics",
      "readSourceDiagnosticsGroup",
      "readDiagnosticReport",
      "readSourceIncidents",
      "readDownloadObservations",
      "readLibraryGrowth",
    ])
      expect(await surface[name](actor, {}, signal)).toBeNull();
    expect(readers).not.toHaveBeenCalled();
    const downloads = {
      ...actor,
      scopes: ["library:read", "downloads:read"],
    };
    const downloadsHistory = {
      ...actor,
      scopes: ["library:read", "downloads:read", "history:read"],
    };
    const command = {
      ...actor,
      scopes: [
        "library:read",
        "supervision:read",
        "downloads:read",
        "history:read",
      ],
    };
    readToken.mockResolvedValue(downloads);
    expect(
      await surface.readDownloadDiagnostics(downloads, {}, signal),
    ).toBeNull();
    expect(await surface.readMediaEvidence(downloads, {}, signal)).toBeNull();
    readToken.mockResolvedValue(downloadsHistory);
    expect(
      await surface.readCommandStatus(downloadsHistory, {}, signal),
    ).toBeNull();
    expect(readers.readCommandStatus).not.toHaveBeenCalled();
    for (const name of [
      "readDownloadDiagnostics",
      "readMediaEvidence",
    ] as const) {
      readers[name].mockResolvedValue({ visible: true });
      expect(await surface[name](downloadsHistory, {}, signal)).toEqual({
        visible: true,
      });
      expect(readers[name]).toHaveBeenLastCalledWith(
        expect.objectContaining({ scopes: ["library:read"] }),
        {},
        signal,
      );
    }
    expect(await surface.readCommandStatus(command, {}, signal)).toBeNull();
    readToken.mockResolvedValue(command);
    readers.readCommandStatus.mockResolvedValue({ visible: true });
    expect(await surface.readCommandStatus(command, {}, signal)).toEqual({
      visible: true,
    });
    expect(surface).not.toHaveProperty("reconcileCommandReceipt");
    readToken.mockResolvedValue(actor);
    const qSource = "arr-11111111-1111-4111-8111-111111111111";
    const quality = { ...actor, scopes: ["library:read", "quality:read"] };
    const both = {
      ...actor,
      scopes: ["library:read", "quality:read", "downloads:read"],
    };
    expect(
      await surface.readQualityProfiles(actor, { source: qSource }, signal),
    ).toBeNull();
    expect(
      await surface.readWanted(
        actor,
        { source: qSource, mode: "missing" },
        signal,
      ),
    ).toBeNull();
    readToken.mockResolvedValue(quality);
    readers.readWanted.mockResolvedValue({ visible: true });
    readers.readQualityProfiles.mockResolvedValue({ visible: true });
    expect(
      await surface.readQualityProfiles(quality, { source: qSource }, signal),
    ).toEqual({ visible: true });
    expect(
      await surface.readWanted(
        quality,
        { source: qSource, mode: "missing" },
        signal,
      ),
    ).toEqual({ visible: true });
    expect(
      await surface.readWanted(
        quality,
        { source: qSource, mode: "missing", triage: true },
        signal,
      ),
    ).toBeNull();
    readToken.mockResolvedValue(both);
    expect(
      await surface.readWanted(
        both,
        { source: qSource, mode: "missing", triage: true },
        signal,
      ),
    ).toEqual({ visible: true });
    const beforeWanted = readers.readWanted.mock.calls.length;
    expect(
      await surface.readWanted(
        both,
        {
          source: qSource,
          mode: "missing",
          triage: true,
          selection: [{ kind: "film", movieId: 42, tmdbId: 12345 }],
          targetedSearch: { stage: "prepare" },
        },
        signal,
      ),
    ).toBeNull();
    expect(readers.readWanted.mock.calls.length).toBe(beforeWanted);
    readToken.mockResolvedValue(actor);
    const supervision = {
      ...actor,
      scopes: ["library:read", "supervision:read", "diagnostics:read"],
    };
    const supervisionTools = [
      "readCommandJournal",
      "readSchedulerInventory",
    ] as const;
    for (const name of supervisionTools) {
      expect(await surface[name](actor, {}, signal)).toBeNull();
      expect(await surface[name](supervision, {}, signal)).toBeNull();
      expect(readers[name]).not.toHaveBeenCalled();
    }
    readToken.mockResolvedValue(supervision);
    for (const name of supervisionTools) {
      readers[name].mockResolvedValue({ visible: true });
      expect(await surface[name](supervision, {}, signal)).toEqual({
        visible: true,
      });
      expect(readers[name]).toHaveBeenLastCalledWith(
        expect.objectContaining({ scopes: ["library:read"] }),
        {},
        signal,
      );
    }
    readToken.mockResolvedValue(actor);
    const media = {
      ...actor,
      scopes: ["library:read", "media:search", "preferences:read"],
    };
    for (const name of [
      "readRadarrLookup",
      "readSonarrLookup",
      "readRadarrMoviePreparation",
      "readSonarrSeriesPreparation",
    ]) {
      expect(await surface[name](actor, {}, signal)).toBeNull();
      expect(await surface[name](media, {}, signal)).toBeNull();
      expect(readers[name as keyof typeof readers]).not.toHaveBeenCalled();
    }
    readToken.mockResolvedValue(media);
    readers.readRadarrLookup.mockResolvedValue({ observed: true });
    readers.readSonarrLookup.mockResolvedValue({ observed: true });
    for (const name of ["readRadarrLookup", "readSonarrLookup"] as const) {
      expect(await surface[name](media, {}, signal)).toEqual({
        observed: true,
      });
      expect(readers[name]).toHaveBeenLastCalledWith(
        expect.objectContaining({ scopes: ["library:read", "media:search"] }),
        {},
        signal,
      );
    }
    const releaseActor = {
      ...actor,
      scopes: ["library:read", "releases:search"],
    };
    const releaseQuery = {
      source: qSource,
      target: { kind: "film", movieId: 42, tmdbId: 12345 },
    };
    const releaseSession = "10000000-0000-4000-8000-000000000001";
    expect(await surface.readReleases(actor, releaseQuery, signal)).toBeNull();
    expect(await surface.readReleases(media, releaseQuery, signal)).toBeNull();
    expect(
      await surface.readReleases(releaseActor, releaseQuery, signal),
    ).toBeNull();
    expect(readers.readReleases).not.toHaveBeenCalled();
    readToken.mockResolvedValue(releaseActor);
    readers.readReleases.mockResolvedValue({ status: "busy" });
    expect(
      await surface.readReleases(releaseActor, releaseQuery, signal),
    ).toEqual({ status: "busy" });
    expect(readers.readReleases).toHaveBeenLastCalledWith(
      expect.objectContaining({ scopes: ["library:read"] }),
      { ...releaseQuery, page: 1, pageSize: 10, filter: "compatible" },
      signal,
    );
    const releaseCalls = readers.readReleases.mock.calls.length;
    for (const action of [
      { prepareRank: 1 },
      { confirmPreparationRef: releaseSession },
      { compareRanks: [1, 1] },
    ])
      expect(
        await surface.readReleases(
          releaseActor,
          { ...releaseQuery, sessionId: releaseSession, ...action },
          signal,
        ),
      ).toBeNull();
    expect(readers.readReleases.mock.calls.length).toBe(releaseCalls);
    readers.readReleases.mockResolvedValue({
      status: "observed",
      preparation: { status: "revalidated" },
    });
    expect(
      await surface.readReleases(releaseActor, releaseQuery, signal),
    ).toBeNull();
    readers.readReleases.mockResolvedValue({ status: "busy" });
    expect(
      await surface.readReleases(
        releaseActor,
        { ...releaseQuery, sessionId: releaseSession, compareRanks: [1, 2] },
        signal,
      ),
    ).toEqual({ status: "busy" });
    expect(surface).not.toHaveProperty("executeReleaseGrab");
    readToken.mockResolvedValue(actor);
    expect(surface).not.toHaveProperty("executeMovieAddition");
    expect(surface).not.toHaveProperty("executeSeriesAddition");
    readToken.mockResolvedValue(actor);
    const personal = {
      ...actor,
      scopes: ["library:read", "preferences:read"],
    };
    expect(await surface.libraryLists.read(actor, {}, signal)).toBeNull();
    expect(await surface.libraryLists.read(personal, {}, signal)).toBeNull();
    expect(personalRead).not.toHaveBeenCalled();
    readToken.mockResolvedValue(personal);
    expect(await surface.libraryLists.read(personal, {}, signal)).toEqual({
      visible: true,
    });
    expect(personalRead).toHaveBeenLastCalledWith(
      expect.objectContaining({
        scopes: ["library:read", "preferences:read"],
      }),
      {},
      signal,
    );
    expect(mock.preferenceLists.mock.lastCall).toHaveLength(2);
    expect(mock.preferenceWatch.mock.lastCall).toHaveLength(2);
    expect(mock.preferenceTaste.mock.lastCall).toHaveLength(2);

    readToken.mockResolvedValue(expanded);
    readers.mockResolvedValue({ observed: true });
    expect(
      await surface.readPage(
        expanded,
        { includeStatistics: true, includeReleaseDates: true },
        signal,
      ),
    ).toEqual({ observed: true });
    expect(readers).toHaveBeenLastCalledWith(
      expect.objectContaining({ scopes: ["library:read"] }),
      expect.anything(),
      signal,
    );
    const historical = { ...actor, scopes: ["library:read", "history:read"] };
    expect(
      await surface.readHistory(
        historical,
        { relatedTo: { queueId: 1 } },
        signal,
      ),
    ).toBeNull();
    readToken.mockResolvedValue(actor);
    expect(await surface.readCalendarPage(expanded, {}, signal)).toBeNull();
    expect(readers).toHaveBeenCalledTimes(1);
    function send(
      url: string,
      method = "GET",
      headers: Record<string, string> = {},
      rawHeaders: string[] = [],
    ) {
      const req = { url, method, headers, rawHeaders },
        res = {
          destroyed: false,
          headersSent: false,
          writeHead: vi.fn().mockReturnThis(),
          end: vi.fn(),
          setHeader: vi.fn(),
        };
      return runtime
        .handleRequest(req as never, res as never)
        .then((handled) => ({ handled, res }));
    }
    expect((await send("/other")).handled).toBe(false);
    mock.transport.mockReturnValueOnce(false);
    expect((await send("/mcp")).res.writeHead).toHaveBeenCalledWith(
      403,
      expect.any(Object),
    );
    expect((await send("/mcp")).handled).toBe(true);
    expect(mock.bridge).toHaveBeenCalledOnce();
    expect(
      (await send("/auth?x=1", "GET", {}, ["Origin", "https://other.invalid"]))
        .res.writeHead,
    ).toHaveBeenCalledWith(403, expect.any(Object));
    expect((await send("/token", "GET")).res.writeHead).toHaveBeenCalledWith(
      405,
      expect.any(Object),
    );
    expect(
      (
        await send("/token", "POST", {
          "content-type": "application/json",
          "content-length": "10",
        })
      ).res.writeHead,
    ).toHaveBeenCalledWith(400, expect.any(Object));
    expect(
      (
        await send("/token", "POST", {
          "content-type": "application/x-www-form-urlencoded",
          "content-length": "10",
        })
      ).handled,
    ).toBe(true);
    expect(mock.providerCallback).toHaveBeenCalledOnce();
    expect(
      (await send("/private-interaction/fixture", "DELETE")).res.writeHead,
    ).toHaveBeenCalledWith(405, expect.any(Object));
    await send("/private-interaction/fixture");
    expect(interaction.handle).toHaveBeenCalledOnce();
    const list = await send("/api/v1/session/oauth-grants");
    expect(list.res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
    const csrf = JSON.parse(list.res.end.mock.calls[0]![0]).csrf;
    mock.readJson.mockResolvedValueOnce({
      kind: "ok",
      value: { csrf: "a".repeat(64), id: "b".repeat(64) },
    });
    expect(
      (await send("/api/v1/session/oauth-grants/revoke", "POST")).res.writeHead,
    ).toHaveBeenCalledWith(403, expect.any(Object));
    mock.readJson.mockResolvedValueOnce({
      kind: "ok",
      value: { csrf, id: "b".repeat(64) },
    });
    expect(
      (await send("/api/v1/session/oauth-grants/revoke", "POST")).res.writeHead,
    ).toHaveBeenCalledWith(204, expect.any(Object));
    expect(consent.revokeReference).toHaveBeenCalledOnce();
    if (enablePreferenceWrite) {
      const source = "arr-11111111-1111-4111-8111-111111111111";
      const target = { kind: "film", movieId: 8, tmdbId: 401 };
      const input = {
        source,
        target,
        expectedVersion: 0,
        preference: {
          priority: "high",
          exclusion: "ignored",
          untilMs: null,
          reason: null,
        },
        confirmedByUser: true,
      };
      const full = {
        ...actor,
        expiresAt: Math.floor(Date.now() / 1000) + 60,
        scopes: ["library:read", "preferences:read", "preferences:write"],
      };
      const grant = {
        id: "grant",
        clientId: actor.clientId,
        accountId: "owner",
        sources: [source],
        additionalScopes: ["preferences:read", "preferences:write"],
        scope: "library:read",
        expiresAtMs: Date.now() + 60000,
      };
      pin.mockImplementation((id) =>
        id === source
          ? {
              baseUrl: "https://fixture.invalid/",
              keySha256: "a".repeat(64),
              address: "192.168.10.2",
            }
          : null,
      );
      readToken.mockResolvedValue(full);
      consent.read.mockResolvedValue(grant);
      const guard = vi.fn(() => true);
      consent.preferenceWriteAuthority.mockReturnValue(guard);
      const permit = AbortSignal.timeout(10000);
      for (const [auth, value] of [
        [actor, input],
        [full, { ...input, confirmedByUser: false }],
        [
          full,
          { ...input, source: "arr-22222222-2222-4222-8222-222222222222" },
        ],
        [{ ...full, extra: { ...full.extra, customRole: {} } }, input],
      ])
        expect(
          await surface.writePersonalPreference(auth, value, permit),
        ).toBeNull();
      readToken.mockResolvedValue({
        ...full,
        extra: { ...full.extra, accountId: "other" },
      });
      expect(
        await surface.writePersonalPreference(full, input, permit),
      ).toBeNull();
      readToken.mockResolvedValue(full);
      consent.read.mockResolvedValueOnce({ ...grant, sources: [] });
      expect(
        await surface.writePersonalPreference(full, input, permit),
      ).toBeNull();
      expect(write).not.toHaveBeenCalled();
      expect(
        await surface.writePersonalPreference(full, input, permit),
      ).toEqual({ state: "saved" });
      expect(write).toHaveBeenLastCalledWith(
        "owner",
        expect.objectContaining({ source, target, expectedVersion: 0 }),
        expect.objectContaining({
          stillSignedIn: expect.any(Function),
          signal: permit,
        }),
        guard,
      );
      expect(consent.preferenceWriteAuthority).toHaveBeenLastCalledWith(
        full.clientId,
        "grant",
        "owner",
        source,
        full.expiresAt,
        permit,
      );
      pin.mockReturnValue({
        baseUrl: "http://fixture.invalid/",
        allowPlainHttp: true,
        keySha256: "a".repeat(64),
        address: "192.168.10.2",
      });
      expect(
        await surface.writePersonalPreference(full, input, permit),
      ).toBeNull();
      expect(write).toHaveBeenCalledTimes(1);
    }
    if (enableAdditionWrite) {
      const source = "arr-11111111-1111-4111-8111-111111111111",
        foreign = "arr-22222222-2222-4222-8222-222222222222",
        proof = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
      const full = {
        ...actor,
        expiresAt: Math.floor(Date.now() / 1000) + 60,
        scopes: ["library:read", "media:search", "media:add"],
      };
      const seriesAuth = {
        ...full,
        scopes: ["library:read", "media:search", "series:add"],
      };
      const grant = {
        id: "grant",
        clientId: actor.clientId,
        accountId: "owner",
        sources: [source],
        additionalScopes: ["media:search", "media:add"],
        scope: "library:read",
        expiresAtMs: Date.now() + 60000,
      };
      const seriesGrant = {
        ...grant,
        sources: [foreign],
        additionalScopes: ["media:search", "series:add"],
      };
      const approval = {
        baseUrl: "https://fixture.invalid/",
        keySha256: "a".repeat(64),
        address: "192.168.10.2",
      };
      const input = { source, proof, confirmedByUser: true },
        receipt = { source, operationId: proof };
      const permit = AbortSignal.timeout(10000),
        aborted = new AbortController();
      aborted.abort();
      const run = surface.productionNativeAddition;
      expect(run).toBeTypeOf("function");
      expect(mock.movieAddition).toHaveBeenCalledOnce();
      expect(mock.seriesAddition).toHaveBeenCalledOnce();
      expect(surface).not.toHaveProperty("executeMovieAddition");
      expect(surface).not.toHaveProperty("executeSeriesAddition");
      const listSources = mock.interaction.mock.lastCall?.[0].readSources;
      lease.readWebBusinessRoleProof.mockResolvedValue({
        kind: "builtin",
        roleKey: "observer",
      });
      expect(
        await listSources("owner", new Uint8Array(32), full.scopes),
      ).toBeNull();
      lease.readWebBusinessRoleProof.mockResolvedValue({
        kind: "builtin",
        roleKey: "administrator",
      });
      lease.listActiveArrSources.mockResolvedValue([
        { id: source, name: "Movie", kind: "radarr" },
        { id: foreign, name: "Series", kind: "sonarr" },
      ]);
      lease.readActiveArrBinding.mockResolvedValue({
        revision: "a".repeat(64),
      });
      pin.mockImplementation(() => approval);
      consent.additionConsentRevision.mockResolvedValue("b".repeat(64));
      expect(
        await listSources("owner", new Uint8Array(32), full.scopes),
      ).toEqual([
        {
          id: source,
          name: "Movie",
          revision: "a".repeat(64),
          additionRevision: "b".repeat(64),
        },
      ]);
      expect(
        await listSources("owner", new Uint8Array(32), seriesAuth.scopes),
      ).toEqual([
        {
          id: foreign,
          name: "Series",
          revision: "a".repeat(64),
          additionRevision: "b".repeat(64),
        },
      ]);
      consent.additionConsentRevision.mockResolvedValueOnce(null);
      expect(
        await listSources("owner", new Uint8Array(32), full.scopes),
      ).toEqual([]);
      pin.mockReturnValue({ ...approval, allowPlainHttp: true });
      expect(
        await listSources("owner", new Uint8Array(32), full.scopes),
      ).toEqual([]);
      pin.mockImplementation((id) =>
        id === source || id === foreign ? approval : null,
      );
      readToken.mockResolvedValue(full);
      consent.read.mockResolvedValue(grant);
      const authority = { stamp: "exact-grant" };
      consent.nativeAdditionAuthority.mockResolvedValue(authority);
      for (const [auth, value, sig] of [
        [actor, input, permit],
        [full, { ...input, confirmedByUser: false }, permit],
        [full, input, aborted.signal],
        [{ ...full, extra: { ...full.extra, customRole: {} } }, input, permit],
        [seriesAuth, input, permit],
      ]) {
        expect(
          await run(auth, "movie-addition", "execute", value, sig),
        ).toBeNull();
      }
      pin.mockReturnValue(null);
      expect(
        await run(full, "movie-addition", "execute", input, permit),
      ).toBeNull();
      pin.mockReturnValue({ ...approval, baseUrl: "http://fixture.invalid/" });
      expect(
        await run(full, "movie-addition", "execute", input, permit),
      ).toBeNull();
      pin.mockReturnValue({ ...approval, allowPlainHttp: true });
      expect(
        await run(full, "movie-addition", "execute", input, permit),
      ).toBeNull();
      pin.mockReturnValue(approval);
      for (const mismatch of [
        null,
        { ...full, token: "other" },
        { ...full, clientId: "other" },
        { ...full, resource: new URL("https://other.invalid/mcp") },
        { ...full, expiresAt: full.expiresAt + 1 },
        { ...full, extra: { ...full.extra, accountId: "other" } },
        { ...full, extra: { ...full.extra, consentId: "other" } },
        { ...full, scopes: ["library:read", "media:search"] },
        { ...full, scopes: [...full.scopes, "preferences:read"] },
        { ...full, extra: { ...full.extra, customRole: {} } },
      ]) {
        readToken.mockResolvedValueOnce(mismatch);
        expect(
          await run(full, "movie-addition", "execute", input, permit),
        ).toBeNull();
      }
      for (const invalid of [
        { ...grant, sources: [] },
        { ...grant, accountId: "other" },
        { ...grant, additionalScopes: ["media:search", "series:add"] },
        { ...grant, customRole: {} },
      ]) {
        consent.read.mockResolvedValueOnce(invalid);
        expect(
          await run(full, "movie-addition", "execute", input, permit),
        ).toBeNull();
      }
      consent.nativeAdditionAuthority.mockResolvedValueOnce(null);
      expect(
        await run(full, "movie-addition", "execute", input, permit),
      ).toBeNull();
      expect(execution.execute).not.toHaveBeenCalled();
      expect(
        await run(full, "movie-addition", "execute", input, permit),
      ).toEqual({ state: "not-submitted" });
      expect(execution.execute).toHaveBeenLastCalledWith(
        expect.objectContaining({
          actor: "owner",
          channel: "mcp",
          productionAuthority: authority,
          permission: expect.objectContaining({
            signal: permit,
            stillSignedIn: expect.any(Function),
          }),
        }),
        { source, proof },
      );
      expect(execution.execute.mock.lastCall?.[0]).not.toHaveProperty(
        "sessionDigest",
      );
      expect(
        await run(full, "movie-addition", "receipt", receipt, permit),
      ).toEqual({ state: "not-submitted" });
      expect(
        await run(full, "movie-addition", "reconcile", receipt, permit),
      ).toEqual({ state: "not-submitted" });
      expect(
        await run(
          full,
          "movie-addition",
          "prepare",
          {
            source,
            tmdbId: 12,
            selection: {
              profileId: 1,
              folderId: 2,
              tagIds: [],
              minimumAvailability: "released",
              mode: "unmonitored",
            },
          },
          permit,
        ),
      ).toEqual({ state: "not-submitted" });
      // Rotation/revocation after a command's result must not expose stale authority.
      readToken
        .mockResolvedValueOnce(full)
        .mockResolvedValueOnce(full)
        .mockResolvedValueOnce(null);
      expect(
        await run(full, "movie-addition", "receipt", receipt, permit),
      ).toBeNull();
      consent.nativeAdditionAuthority
        .mockResolvedValueOnce(authority)
        .mockResolvedValueOnce({ stamp: "changed-grant" });
      expect(
        await run(full, "movie-addition", "receipt", receipt, permit),
      ).toBeNull();
      readToken.mockResolvedValue(seriesAuth);
      consent.read.mockResolvedValue(seriesGrant);
      expect(
        await run(
          seriesAuth,
          "series-addition",
          "execute",
          { source: foreign, proof, confirmedByUser: true },
          permit,
        ),
      ).toEqual({ state: "not-submitted" });
      expect(seriesExecution.execute).toHaveBeenCalledWith(
        expect.objectContaining({
          productionAuthority: authority,
          channel: "mcp",
        }),
        { source: foreign, proof },
      );
      expect(execution.execute).toHaveBeenCalledTimes(1);
    } else {
      expect(surface).not.toHaveProperty("productionNativeAddition");
    }
    if (enableCommands) {
      const source = "arr-11111111-1111-4111-8111-111111111111",
        foreign = "arr-22222222-2222-4222-8222-222222222222",
        proof = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
      const full = {
        ...actor,
        expiresAt: Math.floor(Date.now() / 1000) + 60,
        scopes: [
          "library:read",
          "quality:read",
          "downloads:read",
          "releases:search",
          "preferences:read",
          "downloads:write",
        ],
      };
      const release = {
        ...full,
        scopes: ["library:read", "releases:search", "release:grab"],
      };
      const all = [...full.scopes, "release:grab"];
      const listSources = mock.interaction.mock.lastCall?.[0].readSources;
      lease.readWebBusinessRoleProof.mockResolvedValue({
        kind: "builtin",
        roleKey: "observer",
      });
      expect(await listSources("owner", new Uint8Array(32), all)).toBeNull();
      lease.readWebBusinessRoleProof.mockResolvedValue({
        kind: "builtin",
        roleKey: "administrator",
      });
      lease.listActiveArrSources.mockResolvedValue([
        { id: source, name: "Movie", kind: "radarr" },
      ]);
      lease.readActiveArrBinding.mockResolvedValue({
        revision: "a".repeat(64),
      });
      pin.mockReturnValue({
        baseUrl: "https://fixture.invalid/",
        keySha256: "a".repeat(64),
        address: "192.168.10.2",
      });
      consent.commandConsentRevision.mockImplementation(
        async (_a, _source, op) =>
          op === "targeted-search" ? "b".repeat(64) : "c".repeat(64),
      );
      expect(await listSources("owner", new Uint8Array(32), all)).toEqual([
        {
          id: source,
          name: "Movie",
          revision: "a".repeat(64),
          commandRevisions: {
            "targeted-search": "b".repeat(64),
            "release-grab": "c".repeat(64),
          },
        },
      ]);
      consent.commandConsentRevision.mockResolvedValueOnce(null);
      expect(await listSources("owner", new Uint8Array(32), all)).toEqual([]);
      const grant = {
        id: "grant",
        accountId: "owner",
        clientId: actor.clientId,
        sources: [source],
        additionalScopes: full.scopes.slice(1),
      };
      const base = {
        source,
        target: { kind: "film", movieId: 42, tmdbId: 12345 },
        preparationRef: proof,
        page: 1,
        confirmedByUser: true,
      };
      const run = surface.productionNativeCommands.run;
      expect(surface.productionNativeCommands).toMatchObject({
        targeted: true,
        releaseGrab: true,
      });
      const permit = AbortSignal.timeout(10000),
        authority = { stamp: "exact" };
      readToken.mockResolvedValue(full);
      consent.read.mockResolvedValue(grant);
      consent.nativeCommandAuthority.mockResolvedValue(authority);
      for (const [a, op, input] of [
        [actor, "targeted-search", base],
        [release, "targeted-search", base],
        [full, "release-grab", base],
        [full, "targeted-search", { ...base, confirmedByUser: false }],
        [full, "targeted-search", { ...base, source: foreign }],
      ] as const)
        expect(await run(a, op, "execute", input, permit)).toBeNull();
      expect(commandRun).not.toHaveBeenCalled();
      expect(
        await run(full, "targeted-search", "execute", base, permit),
      ).toEqual({ state: "not-submitted" });
      expect(commandRun).toHaveBeenLastCalledWith(
        expect.objectContaining({ actor: "owner", authority, signal: permit }),
        "targeted-search",
        "execute",
        base,
      );
      expect(commandRun.mock.lastCall?.[0]).not.toHaveProperty("sessionDigest");
      readToken.mockResolvedValueOnce({
        ...full,
        scopes: [...full.scopes, "history:read"],
      });
      expect(
        await run(
          full,
          "targeted-search",
          "receipt",
          { source, operationId: proof },
          permit,
        ),
      ).toBeNull();
      consent.nativeCommandAuthority
        .mockResolvedValueOnce(authority)
        .mockResolvedValueOnce({ stamp: "changed" });
      expect(
        await run(
          full,
          "targeted-search",
          "receipt",
          { source, operationId: proof },
          permit,
        ),
      ).toBeNull();
      readToken.mockResolvedValue(release);
      consent.read.mockResolvedValue({
        ...grant,
        additionalScopes: ["releases:search", "release:grab"],
      });
      expect(
        await run(
          release,
          "release-grab",
          "receipt",
          { source, operationId: proof },
          permit,
        ),
      ).toEqual({ state: "not-submitted" });
    } else expect(surface).not.toHaveProperty("productionNativeCommands");
    if (enablePolicy) {
      const source = "arr-11111111-1111-4111-8111-111111111111",
        foreign = "arr-22222222-2222-4222-8222-222222222222",
        proof = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
      const full = {
          ...actor,
          expiresAt: Math.floor(Date.now() / 1000) + 60,
          scopes: ["library:read", "series:policy", "season:policy"],
        },
        seriesOnly = { ...full, scopes: ["library:read", "series:policy"] };
      const permit = AbortSignal.timeout(10000),
        authority = { stamp: "policy-exact" };
      const listSources = mock.interaction.mock.lastCall?.[0].readSources;
      lease.readWebBusinessRoleProof.mockResolvedValue({
        kind: "builtin",
        roleKey: "observer",
      });
      expect(
        await listSources("owner", new Uint8Array(32), full.scopes),
      ).toBeNull();
      lease.readWebBusinessRoleProof.mockResolvedValue({
        kind: "builtin",
        roleKey: "administrator",
      });
      lease.listActiveArrSources.mockResolvedValue([
        { id: source, name: "Series", kind: "sonarr" },
      ]);
      lease.readActiveArrBinding.mockResolvedValue({
        revision: "a".repeat(64),
      });
      pin.mockReturnValue({
        baseUrl: "https://fixture.invalid/",
        keySha256: "a".repeat(64),
        address: "192.168.10.2",
      });
      consent.policyConsentRevision.mockImplementation(
        async (_a, _source, op) =>
          op === "series-policy" ? "b".repeat(64) : "c".repeat(64),
      );
      expect(
        await listSources("owner", new Uint8Array(32), full.scopes),
      ).toEqual([
        {
          id: source,
          name: "Series",
          revision: "a".repeat(64),
          policyRevisions: {
            "series-policy": "b".repeat(64),
            "season-policy": "c".repeat(64),
          },
        },
      ]);
      consent.policyConsentRevision.mockResolvedValueOnce(null);
      expect(
        await listSources("owner", new Uint8Array(32), full.scopes),
      ).toEqual([]);
      const grant = {
        id: "grant",
        accountId: "owner",
        clientId: actor.clientId,
        sources: [source],
        additionalScopes: full.scopes.slice(1),
      };
      const run = surface.productionNativePolicy,
        input = { source, proof, confirmedByUser: true };
      readToken.mockResolvedValue(full);
      consent.read.mockResolvedValue(grant);
      consent.nativePolicyAuthority.mockResolvedValue(authority);
      for (const [a, op, q] of [
        [actor, "series-policy", input],
        [seriesOnly, "season-policy", input],
        [full, "series-policy", { ...input, confirmedByUser: false }],
        [full, "series-policy", { ...input, source: foreign }],
        [
          { ...full, extra: { ...full.extra, customRole: {} } },
          "series-policy",
          input,
        ],
      ] as const)
        expect(await run(a, op, "execute", q, permit)).toBeNull();
      expect(seriesPolicy.execute).not.toHaveBeenCalled();
      expect(seasonPolicy.execute).not.toHaveBeenCalled();
      expect(
        await run(full, "series-policy", "execute", input, permit),
      ).toEqual({ state: "not-submitted" });
      expect(seriesPolicy.execute).toHaveBeenLastCalledWith(
        expect.objectContaining({
          actor: "owner",
          channel: "mcp",
          productionAuthority: authority,
          permission: expect.objectContaining({ signal: permit }),
        }),
        { source, proof },
      );
      expect(seriesPolicy.execute.mock.lastCall?.[0]).not.toHaveProperty(
        "sessionDigest",
      );
      expect(
        await run(full, "season-policy", "execute", input, permit),
      ).toEqual({ state: "not-submitted" });
      expect(seasonPolicy.execute).toHaveBeenCalledOnce();
      readToken.mockResolvedValueOnce({
        ...full,
        scopes: [...full.scopes, "monitoring:write"],
      });
      expect(
        await run(
          full,
          "series-policy",
          "receipt",
          { source, operationId: proof },
          permit,
        ),
      ).toBeNull();
      consent.nativePolicyAuthority
        .mockResolvedValueOnce(authority)
        .mockResolvedValueOnce({ stamp: "changed" });
      expect(
        await run(
          full,
          "series-policy",
          "receipt",
          { source, operationId: proof },
          permit,
        ),
      ).toBeNull();
    } else expect(surface).not.toHaveProperty("productionNativePolicy");
    runtime.close();
    expect((await send("/mcp")).res.writeHead).toHaveBeenCalledWith(
      503,
      expect.any(Object),
    );
    expect(endpoint.close).toHaveBeenCalledOnce();
    expect(interaction.close).toHaveBeenCalledOnce();
    expect(consent.close).toHaveBeenCalledOnce();
    expect(material.close).toHaveBeenCalledOnce();
  } finally {
    runtime.close();
  }
}

test.each([false, true])(
  "explicit production OAuth resource gates exact paths, browser grant management and shutdown (preference write %s)",
  (enabled) => exerciseProductionOAuth(enabled),
);

test("native addition gate preserves exact approved scopes, source, grant, token and post-result revalidation", () =>
  exerciseProductionOAuth(false, true));

test("native command gates preserve independent scopes, pinned source, original token and consent", () =>
  exerciseProductionOAuth(false, false, true));

test("production native groups revalidate exact OAuth family, token, grant, source and per-child authority", () =>
  exerciseProductionOAuth(false, true, false, true));

test("production series and season policy scopes retain independent live source, token and receipt authority", () =>
  exerciseProductionOAuth(false, false, false, false, true));

test("global installation supervision is separately admitted with exact fresh token and grant revalidation", () =>
  exerciseProductionOAuth(false, false, false, false, false, true));

test("production MCP statistics revalidates exact administrative token and rejects raw identities", () =>
  exerciseProductionOAuth(false, false, false, false, false, false, true));

test("local goal and upgrade draft writes have exclusive exact live token and authority gates", () =>
  exerciseProductionOAuth(
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    true,
  ));
