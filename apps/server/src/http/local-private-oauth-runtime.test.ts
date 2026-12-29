import { privateLibrarySearchInput } from "../application/private-library-search.js";
import {
  projectRecentlyAdded,
  privateRecentlyAddedInput,
} from "../application/private-library-recent.js";
import { projectPrivateLibraryStatistics } from "../application/private-library-statistics.js";
import { createHash, randomBytes } from "node:crypto";
import { get } from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { Provider, errors } from "oidc-provider";
import { expect, test, vi } from "vitest";
import { createLocalPrivateWebConsentRequests } from "../application/local-mcp-oauth-consent-requests.js";
import { createLocalMcpPrivateConsent } from "../application/local-mcp-private-consent.js";
import {
  startLocalPrivateOAuthRuntime,
  type LocalPrivateOAuthRuntimeOptions,
} from "./local-private-oauth-runtime.js";

function options() {
  return {
    createProvider: (authority, configuration) =>
      new Provider(authority, configuration),
    accountId: "owner",
    clientId: "private-local-test",
    redirectUri: "http://127.0.0.1:48900/return",
    sourceIds: ["arr-34bc3a32-b283-40a1-88c4-48b2811c9da1"],
    pending: createLocalPrivateWebConsentRequests({
      readScope: async () => new Set(),
    }),
    approvals: createLocalMcpPrivateConsent({ readBinding: async () => null }),
    isKnownAccount: async () => false,
    invalidResource: () => new errors.InvalidTarget("Unknown resource"),
    invalidToken: () =>
      new OAuthError(OAuthErrorCode.InvalidToken, "Invalid access token"),
    onPending: vi.fn(),
    readPage: vi.fn(async () => null),
  } satisfies LocalPrivateOAuthRuntimeOptions;
}

function read(issuer: string, path: string, headers?: IncomingHttpHeaders) {
  return new Promise<number | undefined>((resolve, reject) => {
    get(new URL(issuer), { path, headers }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on("error", reject);
  });
}

test("only the exact local OAuth routes are mounted, with no forwarded requests or unauthenticated catalogue reads", async () => {
  const config = options();
  const runtime = await startLocalPrivateOAuthRuntime(config);
  const { issuer, resource } = runtime;
  try {
    expect(new URL(issuer).hostname).toBe("127.0.0.1");
    expect(resource.origin).not.toBe(issuer);
    for (const [path, status] of [
      ["/jwks", 200],
      ["/.well-known/openid-configuration", 200],
      ["/.well-known/oauth-authorization-server", 200],
      ["/private-interaction/not-an-active-request", 403],
      ["/auth/not-an-active-request", 400],
      ["/reg", 404],
      ["/me", 404],
      ["/private-interaction/a?extra=1", 404],
      ["/%61uth?state=x", 404],
    ] as const) {
      expect(await read(issuer, path), path).toBe(status);
    }
    for (const headers of [
      { host: "localhost:" + new URL(issuer).port },
      { "x-forwarded-host": "localhost" },
      { forwarded: "host=localhost" },
      { "x-real-ip": "127.0.0.1" },
      { origin: "http://localhost:47777" },
    ])
      expect(await read(issuer, "/jwks", headers)).toBe(403);
    const discovery = await fetch(
      issuer + "/.well-known/oauth-authorization-server",
    );
    expect(await discovery.json()).toMatchObject({
      issuer,
      authorization_endpoint: issuer + "/auth",
      token_endpoint: issuer + "/token",
      code_challenge_methods_supported: ["S256"],
    });
    expect((await fetch(resource)).status).toBe(401);
    expect(
      (
        await fetch(resource, {
          method: "POST",
          headers: { authorization: "Bearer not-yet-authenticated" },
        })
      ).status,
    ).toBe(401);
    expect(await runtime.revalidate("not-yet-authenticated")).toBeNull();
    expect(config.readPage).not.toHaveBeenCalled();
    expect(config.onPending).not.toHaveBeenCalled();
  } finally {
    await Promise.all([runtime.close(), runtime.close()]);
  }
  expect(await runtime.revalidate("not-yet-authenticated")).toBeNull();
  await expect(read(issuer, "/jwks")).rejects.toThrow();
  await expect(fetch(resource)).rejects.toThrow();
});

test.each([
  "http://example.invalid:48522/return",
  "http://127.0.0.1:48522/auth/callback",
])(
  "invalid callback %s never leaves the provider or consent active",
  async (redirectUri) => {
    const config = options();
    const createProvider = vi.fn(config.createProvider);
    const close = vi.spyOn(config.approvals, "close");
    await expect(
      startLocalPrivateOAuthRuntime({
        ...config,
        createProvider,
        redirectUri,
      }),
    ).rejects.toThrow("Unable to start private local OAuth services");
    expect(createProvider).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  },
);

test("failed OAuth configuration closes the opt-in proxied resource", async () => {
  const config = options();
  const closeResource = vi.fn(async () => {});
  const closeApproval = vi.spyOn(config.approvals, "close");
  const createProvider = vi.fn(() => {
    throw new Error("Unusable provider");
  });
  const start = vi.fn(async () => ({ close: closeResource }));
  await expect(
    startLocalPrivateOAuthRuntime(
      { ...config, createProvider },
      { origin: "https://127.0.0.1:48901", start },
    ),
  ).rejects.toThrow("Unable to start private local OAuth services");
  expect(start).toHaveBeenCalledOnce();
  expect(createProvider).toHaveBeenCalledOnce();
  expect(closeResource).toHaveBeenCalledOnce();
  expect(closeApproval).toHaveBeenCalledOnce();
});

// Four independent real-OIDC scenarios use the same fixture setup and issue
// all four independently consented grants before checking their own features.
// Keep every assertion and the ordinary test timeout; avoid one growing
// cross-feature scenario spending its entire deadline on unrelated HTTP calls.
async function runSeparatePreferenceConsent(
  group:
    | "growth-taste-lists"
    | "quality-goals-watch"
    | "catalogue-history"
    | "targeted-preferences",
) {
  const base = options();
  const source = base.sourceIds[0]!;
  const pending = createLocalPrivateWebConsentRequests({
    readScope: async () => new Set([source]),
    enablePreferences: true,
    enablePreferenceWrite: true,
    enableTargetedSearch: true,
    readTargetedScope: async () => new Set([source]),
  });
  let writeEpoch = "a28aa3bb-85ac-4a2e-901e-aa1a7f6dbe80";
  const approvals = createLocalMcpPrivateConsent({
    readTargetedBinding: async (_a, id) =>
      id === source ? { id, revision: "verified", writeEpoch } : null,
    readBinding: async (_account, id) =>
      id === source ? { id, revision: "verified" } : null,
  });
  let handle: string | undefined;
  let signedIn = true;
  const target = { kind: "film" as const, movieId: 7, tmdbId: 82 };
  const preference = {
    version: 1,
    updatedAtMs: 1000,
    priority: "high" as const,
    exclusion: "ignored" as const,
    untilMs: null,
    reason: "Private synthetic reason",
    effectiveExclusion: "ignored" as const,
    expired: false,
  };
  let wrongTarget = false,
    canEdit = false;
  const readPersonalPreference = vi.fn(async () => ({
    state: "visible" as const,
    source,
    target: wrongTarget ? { ...target, movieId: 8 } : target,
    preference,
    effect: "personal-local-only" as const,
    canEdit,
  }));
  const writePersonalPreference = vi.fn(async () => ({
    state: "saved" as const,
    source,
    target,
    preference: { ...preference, version: 2 },
    effect: "personal-local-only" as const,
    canEdit: true,
  }));
  const sessionDigest = () => new Uint8Array(32).fill(8);
  const executeTargetedSearch = vi.fn(async () => ({
    state: "not-submitted" as const,
  }));
  const executeTargetedBatch = vi.fn(async () => ({
    state: "not-submitted" as const,
  }));
  const reconcileCommandReceipt = vi.fn(async () => ({
    state: "not-reconciled" as const,
    reason: "not-terminal" as const,
  }));
  const readLibraryGrowth = vi.fn(async () => ({
    source,
    scope: "current-activation-source-copies" as const,
    observedAtMs: Date.parse("2026-12-28T12:00:00Z"),
    months: 3 as const,
    fromDayMs: Date.parse("2026-09-28T00:00:00Z"),
    throughDayMs: Date.parse("2026-12-28T00:00:00Z"),
    expectedDays: 92,
    recordedDays: 0,
    missingDays: 92,
    page: 1,
    total: 0,
    nextPage: null,
    rows: [],
  }));
  const tastePreference = {
    likedGenres: ["drama" as const],
    excludedGenres: [],
    minimumRatingTenths: 70,
    endedSeriesOnly: true,
    version: 2,
    updatedAtMs: 1000,
  };
  const libraryTaste = {
    read: vi.fn(async (auth: { scopes: string[] }) => ({
      state: "visible" as const,
      source,
      preference: tastePreference,
      canEdit: auth.scopes.includes("preferences:write"),
      effect: "own-account-local-only" as const,
    })),
    save: vi.fn(async () => ({
      state: "saved" as const,
      source,
      preference: { ...tastePreference, version: 3 },
      canEdit: true,
      effect: "own-account-local-only" as const,
    })),
    candidates: vi.fn(async () => ({
      source,
      kind: "radarr" as const,
      scope: "observed-source-copies-only" as const,
      observedAt: "2026-12-28T12:00:00.000Z",
      preferenceVersion: 2,
      fileState: "reported" as const,
      page: 1,
      total: 0,
      nextPage: null,
      coverage: {
        observed: 0,
        excludedFileState: 0,
        excludedGenre: 0,
        unknownGenre: 0,
        belowRating: 0,
        unknownRating: 0,
        notEnded: 0,
        unknownSeriesStatus: 0,
      },
      rows: [],
    })),
  };
  const libraryLists = {
    presence: vi.fn(async () => ({
      source,
      listId: "11111111-1111-4111-8111-111111111111",
      page: 1,
      version: 1,
      observedAt: "2026-12-28T12:00:00.000Z",
      kind: "radarr" as const,
      basis: "single-approved-source-catalogue-not-file-proof" as const,
      rows: [],
    })),
    read: vi.fn(async (auth: { scopes: string[] }) => ({
      state: "listed" as const,
      page: 1,
      total: 0,
      nextPage: null,
      lists: [],
      canCreate: auth.scopes.includes("preferences:write"),
    })),
    save: vi.fn(async () => ({
      state: "saved" as const,
      list: {
        id: "11111111-1111-4111-8111-111111111111",
        name: "Watch later",
        kind: "watch-later" as const,
        version: 1,
        createdAtMs: 1000,
        updatedAtMs: 1000,
        owned: true,
        canEdit: true,
        itemCount: 0,
        shared: false,
      },
    })),
  };
  const qualityGoalId = "22222222-2222-4222-8222-222222222222";
  const qualityGoal = {
    id: qualityGoalId,
    status: "active" as const,
    canEdit: true,
    version: 1,
    createdAt: "2026-12-28T10:00:00Z",
    updatedAt: "2026-12-28T10:00:00Z",
    criterion: "configured-quality-cutoff" as const,
    dueOn: null,
    targets: [
      { source, target: { kind: "film" as const, movieId: 21, tmdbId: 401 } },
    ],
    progress: null,
    recommendation: "evaluate" as const,
    basis: "exact-selected-targets-native-declarations" as const,
    diskEvidence: "not-checked" as const,
    actionability: "not-established" as const,
  };
  const libraryQualityGoals = {
    notificationOverview: vi.fn(async () => {
      const now = Date.now();
      return {
        state: "overview" as const,
        observedAtMs: now,
        sourceDays: 7 as const,
        sources: [{ source, observedAtMs: now, unread: 0, more: false }],
        goals: { retentionDays: 366 as const, total: 0, unread: 0 },
        items: [],
        truncated: false,
      };
    }),

    previewGroup: vi.fn(async () => ({
      state: "observed" as const,
      reference: { kind: "radarr-instance" as const, source },
      targets: qualityGoal.targets,
      knownCount: 1,
    })),

    noticePreference: vi.fn(async () => ({
      state: "preference" as const,
      goalId: qualityGoalId,
      preference: { mode: "none" as const, version: 0 },
    })),
    setNoticePreference: vi.fn(async () => ({
      state: "preference" as const,
      goalId: qualityGoalId,
      preference: { mode: "internal" as const, version: 1 },
    })),
    notices: vi.fn(async () => ({
      state: "notices" as const,
      page: 1,
      total: 1,
      unread: 1,
      notices: [
        {
          id: "55555555-5555-4555-8555-555555555555",
          goalId: qualityGoalId,
          definitionVersion: 1,
          code: "goal-met" as const,
          observedAtMs: Date.now(),
          readAtMs: null,
        },
      ],
    })),
    markNotice: vi.fn(async () => ({
      state: "marked" as const,
      id: "55555555-5555-4555-8555-555555555555",
      readAtMs: Date.now(),
    })),
    schedule: vi.fn(async () => ({
      state: "schedule" as const,
      goalId: qualityGoalId,
      runnerAvailable: true,
      schedule: null,
    })),
    configureSchedule: vi.fn(async () => ({
      state: "configured" as const,
      goalId: qualityGoalId,
      runnerAvailable: true,
      schedule: {
        version: 1,
        definitionVersion: 1,
        intervalDays: 1 as const,
        status: "enabled" as const,
        reason: "configured" as const,
        nextDueAtMs: Date.now() + 86400000,
      },
    })),
    list: vi.fn(async () => ({
      state: "listed" as const,
      page: 1,
      total: 1,
      canEdit: true,
      goals: [qualityGoal],
    })),
    read: vi.fn(async () => ({ state: "visible" as const, goal: qualityGoal })),
    create: vi.fn(async () => ({
      state: "created" as const,
      goalId: qualityGoalId,
      version: 1 as const,
    })),
    refresh: vi.fn(async () => ({
      state: "visible" as const,
      goal: {
        ...qualityGoal,
        progress: {
          evaluatedAt: "2026-12-28T10:01:00Z",
          total: 1,
          met: 0,
          notMet: 1,
          unknown: 0,
          profileChanged: 0,
        },
      },
    })),
    manage: vi.fn(async () => ({
      state: "updated" as const,
      id: qualityGoalId,
      version: 2,
    })),
  };
  const watchTarget = {
    kind: "episode" as const,
    canonicalId: 42,
    seasonNumber: 1,
    episodeNumber: 1,
  };
  const libraryWatch = {
    read: vi.fn(async (auth: { scopes: string[] }) => ({
      state: "visible" as const,
      entry: {
        target: watchTarget,
        status: "unknown" as const,
        version: 0,
        updatedAtMs: null,
      },
      canEdit: auth.scopes.includes("preferences:write"),
    })),
    save: vi.fn(async () => ({
      state: "saved" as const,
      entry: {
        target: watchTarget,
        status: "watched" as const,
        version: 1,
        updatedAtMs: 1000,
      },
      canEdit: true,
    })),
    series: vi.fn(async (_auth: unknown, input: unknown) => ({
      source,
      canonicalId: 42,
      includeSpecials: false,
      page: 1,
      ...((
        input as {
          episodeFilter?: {
            seasonNumber?: number;
            episodeNumber?: number;
            fileState?: "reported" | "none" | "unknown";
          };
        }
      ).episodeFilter
        ? {
            episodeFilter: (
              input as {
                episodeFilter?: {
                  seasonNumber?: number;
                  episodeNumber?: number;
                  fileState?: "reported" | "none" | "unknown";
                };
              }
            ).episodeFilter,
            fileCoverage: { reported: 0, none: 0, unknown: 0 },
          }
        : {}),
      observedAt: "2026-12-28T12:00:00.000Z",
      basis:
        "observed-source-episode-catalogue-independent-declarations" as const,
      total: 0,
      nextPage: null,
      coverage: {
        unknown: 0,
        toWatch: 0,
        inProgress: 0,
        watched: 0,
        abandoned: 0,
        rewatch: 0,
        explicit: 0,
      },
      seriesStatus: "unknown" as const,
      next: null,
      rows: [],
    })),
  };
  const libraryOverview = vi.fn(async (_auth: unknown, input: unknown) => {
    const q = input as {
      sources: string[];
      page: number;
      filterKind: "all" | "film" | "series";
      duplicatesOnly: boolean;
    };
    const observedAt = "2026-12-28T12:00:00.000Z";
    return {
      basis:
        "selected-source-catalogues-known-external-identities-only" as const,
      observedAt,
      sources: [
        {
          source,
          kind: "radarr" as const,
          state: "observed" as const,
          observedAt,
          copies: 0,
          unknownIdentityCopies: 0,
          statistics: projectPrivateLibraryStatistics(
            "radarr",
            source,
            [],
            observedAt,
          ),
        },
      ],
      partial: false,
      observedSources: 1,
      observedCopies: 0,
      knownIdentityCopies: 0,
      unknownIdentityCopies: 0,
      knownDistinctWorks: 0,
      multiSourceDuplicateWorks: 0,
      multiSourceDuplicateCopies: 0,
      physicalStorageTotal: null,
      page: q.page,
      filterKind: q.filterKind,
      duplicatesOnly: q.duplicatesOnly,
      total: 0,
      nextPage: null,
      rows: [],
    };
  });
  const mediaVersions = vi.fn(async (_auth: unknown, input: unknown) => {
    const q = input as {
      sources: string[];
      kind: "film" | "series";
      canonicalId: number;
      page: number;
    };
    const observedAt = "2026-12-28T12:00:00.000Z";
    return {
      basis: "exact-external-identity-observed-source-copies" as const,
      kind: q.kind,
      canonicalId: q.canonicalId,
      observedAt,
      sources: [
        {
          source,
          kind: "radarr" as const,
          state: "observed" as const,
          observedAt,
          observedCopies: 0,
          unknownIdentityCopies: 0,
          matchingCopies: 0,
        },
      ],
      partial: false,
      page: q.page,
      total: 0,
      nextPage: null,
      physicalFileEvidence: "not-checked" as const,
      physicalStorageTotal: null,
      rows: [],
    };
  });
  const recentlyAdded = vi.fn(async (_auth: unknown, input: unknown) =>
    projectRecentlyAdded(
      privateRecentlyAddedInput.parse(input),
      "radarr",
      [
        {
          id: 42,
          title: "Native registered",
          nativeAddedAt: "2026-12-27T12:00:00.000Z",
        },
        { id: 43, title: "Missing date" },
      ],
      new Date("2026-12-28T12:00:00.000Z"),
    ),
  );
  const readHistory = vi.fn(async (_auth: unknown, input: unknown) => {
    const q = input as {
      source: string;
      page: number;
      filters: { event: "import-recorded" | "folder-import-recorded" };
    };
    return {
      state: "observed" as const,
      kind: "radarr" as const,
      page: q.page,
      totalRecords: 0,
      nextPage: null,
      beyondPageLimit: false,
      observedAt: "2026-12-28T12:00:00.000Z",
      fileEvidence: "not-checked" as const,
      receiptCorrelation: "not-established" as const,
      rows: [],
      appliedFilters: q.filters,
    };
  });
  const librarySearch = vi.fn(async (_auth: unknown, input: unknown) => {
    const q = privateLibrarySearchInput.parse(input);
    return {
      basis: "fresh-authorized-source-copy-search" as const,
      observedAt: "2026-12-28T15:00:00.000Z",
      sources: [
        {
          source,
          state: "observed" as const,
          kind: "film" as const,
          observedAt: "2026-12-28T15:00:00.000Z",
          scanned: 0,
          matched: 0,
          excluded: 0,
          unknownFilter: 0,
          otherKind: 0,
        },
      ],
      partial: false,
      kind: q.kind,
      filters: q.filters,
      sort: q.sort,
      sortDirection: q.sortDirection,
      pageSize: q.pageSize,
      offset: 0,
      total: 0,
      nextCursor: null,
      continuationUnavailable: false,
      responseLimited: false,
      physicalFileEvidence: "not-checked" as const,
      rows: [],
    };
  });
  const runtime = await startLocalPrivateOAuthRuntime({
    librarySearch,
    recentlyAdded,
    readHistory,
    libraryTaste,
    libraryLists,
    libraryWatch,
    libraryQualityGoals,
    mediaVersions,
    libraryOverview,
    readLibraryGrowth,
    executeTargetedSearch,
    executeTargetedBatch,
    reconcileCommandReceipt,
    ...base,
    pending,
    approvals,
    isKnownAccount: async (id) => id === base.accountId,
    readPersonalPreference,
    writePersonalPreference,
    onPending(value, response) {
      handle = value;
      response.writeHead(200).end("consent");
    },
  });
  async function tokenFor(
    preferencesRead: boolean,
    preferencesWrite = false,
    targetedSearch = false,
  ) {
    const verifier = randomBytes(32).toString("base64url");
    const state = randomBytes(16).toString("base64url");
    const jar = new Map<string, string>();
    let next = new URL("/auth", runtime.issuer);
    const scope = targetedSearch
      ? "downloads:write library:read preferences:read releases:search"
      : preferencesWrite
        ? "library:read preferences:read preferences:write"
        : preferencesRead
          ? "library:read preferences:read"
          : "library:read";
    next.search = new URLSearchParams({
      response_type: "code",
      client_id: base.clientId,
      redirect_uri: base.redirectUri,
      scope,
      resource: runtime.resource.href,
      state,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    }).toString();
    let approved = false;
    for (let hop = 0; hop < 8; hop++) {
      const response = await fetch(next, {
        redirect: "manual",
        headers: {
          Cookie: [...jar].map(([key, value]) => key + "=" + value).join("; "),
        },
      });
      for (const cookie of response.headers.getSetCookie()) {
        const match = /^([^=]+)=([^;]*)/u.exec(cookie);
        if (match?.[2]) jar.set(match[1]!, match[2]);
        else if (match) jar.delete(match[1]!);
      }
      if (response.status === 200) {
        expect(approved).toBe(false);
        expect(handle).toBeDefined();
        expect(await pending.preview(base.accountId, handle!)).toMatchObject({
          scope,
          sources: [source],
        });
        const decision = { kind: "approve" as const, sources: [source] };
        if (preferencesRead)
          expect(
            await pending.decideBound(
              base.accountId,
              handle!,
              decision,
              async () => true,
              async () => signedIn,
            ),
          ).toBe(false);
        if (preferencesWrite || targetedSearch)
          expect(
            await pending.decideBound(
              base.accountId,
              handle!,
              { ...decision, preferencesRead: true },
              async () => true,
              async () => signedIn,
              sessionDigest,
            ),
          ).toBe(false);
        expect(
          await pending.decideBound(
            base.accountId,
            handle!,
            {
              ...decision,
              ...(preferencesRead ? { preferencesRead: true as const } : {}),
              ...(preferencesWrite ? { preferencesWrite: true as const } : {}),
              ...(targetedSearch ? { targetedSearch: true as const } : {}),
            },
            async () => true,
            async () => signedIn,
            sessionDigest,
          ),
        ).toBe(true);
        approved = true;
        await response.body?.cancel();
        continue;
      }
      expect([302, 303]).toContain(response.status);
      next = new URL(response.headers.get("location")!, runtime.issuer);
      await response.body?.cancel();
      if (next.origin !== runtime.issuer) {
        expect(approved).toBe(true);
        expect(next.searchParams.get("state")).toBe(state);
        const code = next.searchParams.get("code");
        expect(code).toBeTruthy();
        const response = await fetch(new URL("/token", runtime.issuer), {
          method: "POST",
          redirect: "error",
          body: new URLSearchParams({
            grant_type: "authorization_code",
            client_id: base.clientId,
            redirect_uri: base.redirectUri,
            code: code!,
            code_verifier: verifier,
            resource: runtime.resource.href,
          }),
        });
        expect(response.status).toBe(200);
        const payload = (await response.json()) as { access_token: string };
        return payload.access_token;
      }
    }
    throw new Error("Missing callback");
  }
  try {
    const basic = await tokenFor(false),
      extended = await tokenFor(true),
      writer = await tokenFor(true, true),
      targeted = await tokenFor(true, false, true);
    expect(await runtime.revalidate(basic)).toMatchObject({
      scopes: ["library:read"],
    });
    expect(await runtime.revalidate(extended)).toMatchObject({
      scopes: ["library:read", "preferences:read"],
    });
    expect(await runtime.revalidate(targeted)).toMatchObject({
      scopes: [
        "downloads:write",
        "library:read",
        "preferences:read",
        "releases:search",
      ],
    });
    const writerAuth = await runtime.revalidate(writer);
    expect(writerAuth).toMatchObject({
      scopes: ["library:read", "preferences:read", "preferences:write"],
    });
    const writeGuard = approvals.writeAuthorization(
      writerAuth!,
      source,
      new AbortController().signal,
    )!;
    expect(writeGuard(base.accountId, source, "verified")).toEqual(
      sessionDigest(),
    );
    const call = async (
      token: string,
      method = "tools/list",
      params?: unknown,
    ) => {
      const response = await fetch(runtime.resource, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      expect(response.status).toBe(200);
      const raw = await response.text();
      return raw;
    };
    if (group === "growth-taste-lists") {
      expect(await call(basic)).toContain("get_library_growth");
      expect(
        await call(basic, "tools/call", {
          name: "get_library_growth",
          arguments: { source, months: 3, page: 1 },
        }),
      ).toContain('"missingDays":92');
      expect(readLibraryGrowth).toHaveBeenCalledOnce();
      expect(await call(basic)).not.toContain("get_media_preferences");
      expect(await call(basic)).not.toContain("get_recommendation_candidates");
      expect(await call(extended)).toContain("get_media_preferences");
      expect(await call(extended)).toContain("get_recommendation_candidates");
      expect(await call(extended)).not.toContain("update_media_preferences");
      expect(await call(writer)).toContain("update_media_preferences");
      expect(
        await call(extended, "tools/call", {
          name: "get_media_preferences",
          arguments: { source },
        }),
      ).toContain('"canEdit":false');
      expect(
        await call(extended, "tools/call", {
          name: "get_recommendation_candidates",
          arguments: { source },
        }),
      ).toContain('"preferenceVersion":2');
      const tasteChange = {
        source,
        expectedVersion: 2,
        preference: {
          likedGenres: ["drama"],
          excludedGenres: [],
          minimumRatingTenths: 70,
          endedSeriesOnly: true,
        },
        confirmedByUser: true,
      };
      expect(
        await call(writer, "tools/call", {
          name: "update_media_preferences",
          arguments: tasteChange,
        }),
      ).toContain('"version":3');
      expect(libraryTaste.save).toHaveBeenCalledOnce();
      expect(await call(basic)).not.toContain("read_personal_lists");
      expect(await call(extended)).toContain("read_personal_lists");
      expect(await call(extended)).not.toContain("update_personal_list");
      expect(await call(writer)).toContain("update_personal_list");
      expect(
        await call(extended, "tools/call", {
          name: "read_personal_lists",
          arguments: { source, operation: { action: "list", page: 1 } },
        }),
      ).toContain('"canCreate":false');
      expect(
        await call(writer, "tools/call", {
          name: "update_personal_list",
          arguments: {
            source,
            confirmedByUser: true,
            operation: {
              action: "create",
              name: "Watch later",
              kind: "watch-later",
            },
          },
        }),
      ).toContain('"version":1');
      expect(libraryLists.save).toHaveBeenCalledOnce();
      expect(await call(basic)).not.toContain("check_personal_list_presence");
      expect(
        await call(extended, "tools/call", {
          name: "check_personal_list_presence",
          arguments: {
            source,
            listId: "11111111-1111-4111-8111-111111111111",
            page: 1,
          },
        }),
      ).toContain('"basis":"single-approved-source-catalogue-not-file-proof"');
      expect(libraryLists.presence).toHaveBeenCalledOnce();
    }
    if (group === "quality-goals-watch") {
      expect(await call(basic)).not.toContain("get_quality_goals");
      expect(await call(extended)).toContain("get_quality_goals");
      expect(await call(basic)).not.toContain("preview_quality_goal_group");
      expect(await call(extended)).toContain("preview_quality_goal_group");
      expect(
        await call(extended, "tools/call", {
          name: "preview_quality_goal_group",
          arguments: { kind: "radarr-instance", source },
        }),
      ).toContain('"knownCount":1');
      expect(libraryQualityGoals.previewGroup).toHaveBeenCalledOnce();

      expect(await call(extended)).not.toContain("create_quality_goal");
      expect(await call(extended)).not.toContain("evaluate_quality_goal");
      expect(await call(writer)).toContain("create_quality_goal");
      const goalQuery = { goalId: qualityGoalId, sources: [source] };
      expect(await call(basic)).not.toContain("get_notification_overview");
      expect(await call(extended)).toContain("get_notification_overview");
      expect(
        await call(extended, "tools/call", {
          name: "get_notification_overview",
          arguments: { sources: [source], days: 7 },
        }),
      ).toContain('"retentionDays":366');
      expect(libraryQualityGoals.notificationOverview).toHaveBeenCalledOnce();
      expect(
        await call(extended, "tools/call", {
          name: "get_notification_overview",
          arguments: { sources: [source], days: 30 },
        }),
      ).not.toContain('"retentionDays":366');
      expect(await call(basic)).not.toContain("get_quality_goal_notifications");
      expect(await call(extended)).toContain("get_quality_goal_notifications");
      expect(await call(extended)).not.toContain(
        "set_quality_goal_notification_preference",
      );
      expect(await call(writer)).toContain(
        "set_quality_goal_notification_preference",
      );
      expect(
        await call(extended, "tools/call", {
          name: "get_quality_goal_notifications",
          arguments: { sources: [source], page: 1, unreadOnly: false },
        }),
      ).toContain('"goal-met"');
      expect(
        await call(writer, "tools/call", {
          name: "set_quality_goal_notification_preference",
          arguments: {
            ...goalQuery,
            expectedVersion: 0,
            mode: "internal",
            confirmedByUser: true,
          },
        }),
      ).toContain('"mode":"internal"');
      expect(libraryQualityGoals.setNoticePreference).toHaveBeenCalledOnce();
      expect(await call(basic)).not.toContain("get_quality_goal_schedule");
      expect(await call(extended)).toContain("get_quality_goal_schedule");
      expect(await call(extended)).not.toContain(
        "configure_quality_goal_schedule",
      );
      expect(await call(writer)).toContain("configure_quality_goal_schedule");
      expect(
        await call(extended, "tools/call", {
          name: "get_quality_goal_schedule",
          arguments: goalQuery,
        }),
      ).toContain('"schedule":null');
      expect(
        await call(writer, "tools/call", {
          name: "configure_quality_goal_schedule",
          arguments: {
            ...goalQuery,
            expectedDefinitionVersion: 1,
            expectedScheduleVersion: 0,
            mode: "daily",
            confirmedByUser: true,
          },
        }),
      ).toContain('"status":"enabled"');
      expect(libraryQualityGoals.configureSchedule).toHaveBeenCalledOnce();

      expect(
        await call(extended, "tools/call", {
          name: "get_quality_goal",
          arguments: goalQuery,
        }),
      ).toContain('"canEdit":false');
      expect(
        await call(extended, "tools/call", {
          name: "get_quality_goals",
          arguments: { sources: [source], page: 1 },
        }),
      ).toContain('"canEdit":false');
      expect(
        await call(writer, "tools/call", {
          name: "create_quality_goal",
          arguments: {
            criterion: "configured-quality-cutoff",
            dueOn: null,
            targets: qualityGoal.targets,
            confirmedByUser: true,
          },
        }),
      ).toContain('"state":"created"');
      expect(libraryQualityGoals.create).toHaveBeenCalledOnce();
      expect(
        await call(writer, "tools/call", {
          name: "evaluate_quality_goal",
          arguments: {
            ...goalQuery,
            expectedVersion: 1,
            confirmedByUser: true,
          },
        }),
      ).toContain('"notMet":1');
      expect(
        await call(writer, "tools/call", {
          name: "manage_quality_goal",
          arguments: {
            ...goalQuery,
            expectedVersion: 1,
            action: "pause",
            confirmedByUser: true,
          },
        }),
      ).toContain('"version":2');
      // Foreign or mismatched response is refused even when the adapter returns a well-formed goal.
      expect(
        await call(extended, "tools/call", {
          name: "get_quality_goal",
          arguments: {
            ...goalQuery,
            goalId: "33333333-3333-4333-8333-333333333333",
          },
        }),
      ).toContain('"isError":true');
      expect(await call(basic)).not.toContain("get_watch_status");
      expect(await call(extended)).toContain("get_watch_status");
      expect(await call(extended)).toContain("get_watch_progress");
      expect(await call(extended)).toContain("get_next_unwatched_episode");
      expect(await call(extended)).not.toContain("set_watch_status");
      expect(await call(writer)).toContain("set_watch_status");
      expect(
        await call(extended, "tools/call", {
          name: "get_watch_status",
          arguments: { source, target: watchTarget },
        }),
      ).toContain('"canEdit":false');
      expect(
        await call(writer, "tools/call", {
          name: "set_watch_status",
          arguments: {
            source,
            target: watchTarget,
            status: "watched",
            confirmedByUser: true,
            expectedVersion: 0,
          },
        }),
      ).toContain('"version":1');
      expect(libraryWatch.save).toHaveBeenCalledOnce();
      expect(
        await call(extended, "tools/call", {
          name: "get_next_unwatched_episode",
          arguments: { source, canonicalId: 42 },
        }),
      ).toContain(
        '"basis":"observed-source-episode-catalogue-independent-declarations"',
      );
      expect(libraryWatch.series).toHaveBeenCalledOnce();
      expect(
        await call(extended, "tools/call", {
          name: "get_watch_progress",
          arguments: {
            source,
            canonicalId: 42,
            episodeFilter: {
              seasonNumber: 1,
              episodeNumber: 2,
              fileState: "unknown",
            },
          },
        }),
      ).toContain(
        '"episodeFilter":{"seasonNumber":1,"episodeNumber":2,"fileState":"unknown"}',
      );
      expect(libraryWatch.series).toHaveBeenCalledTimes(2);
    }
    if (group === "catalogue-history") {
      expect(await call(basic)).toContain("get_library_summary");
      expect(
        await call(basic, "tools/call", {
          name: "get_library_summary",
          arguments: { sources: [source] },
        }),
      ).toContain('"duplicatesOnly":false');
      expect(
        await call(basic, "tools/call", {
          name: "get_library_duplicates",
          arguments: { sources: [source] },
        }),
      ).toContain('"duplicatesOnly":true');
      expect(libraryOverview).toHaveBeenCalledTimes(2);
      expect(await call(basic)).toContain("get_media_versions");
      expect(await call(basic)).toContain("get_library_statistics");
      expect(await call(basic)).toContain("get_library_storage");
      expect(
        await call(basic, "tools/call", {
          name: "get_media_versions",
          arguments: { sources: [source], kind: "film", canonicalId: 42 },
        }),
      ).toContain('"canonicalId":42');
      expect(mediaVersions).toHaveBeenCalledOnce();
      expect(
        await call(basic, "tools/call", {
          name: "get_library_statistics",
          arguments: { sources: [source] },
        }),
      ).toContain('"view":"statistics"');
      const storage = await call(basic, "tools/call", {
        name: "get_library_storage",
        arguments: { sources: [source] },
      });
      expect(storage).toContain('"view":"storage"');
      expect(storage).toContain('"physicalStorageTotal":null');
      expect(storage).not.toContain('"rows"');
      expect(libraryOverview).toHaveBeenCalledTimes(4);

      for (const name of [
        "search_library",
        "list_library_movies",
        "list_library_series",
        "export_library",
      ])
        expect(await call(basic)).toContain(name);
      expect(
        await call(basic, "tools/call", {
          name: "search_library",
          arguments: {
            sources: [source],
            filters: {
              genres: ["drama"],
              yearFrom: 2026,
              minRuntimeMinutes: 45,
            },
          },
        }),
      ).toContain('"minRuntimeMinutes":45');
      expect(
        await call(basic, "tools/call", {
          name: "list_library_movies",
          arguments: { sources: [source] },
        }),
      ).toContain('"kind":"film"');
      expect(
        await call(basic, "tools/call", {
          name: "list_library_series",
          arguments: { sources: [source] },
        }),
      ).toContain('"kind":"series"');
      expect(
        await call(basic, "tools/call", {
          name: "export_library",
          arguments: { sources: [source], pageSize: 100 },
        }),
      ).toContain('"pageSize":100');
      expect(librarySearch).toHaveBeenCalledTimes(4);
      expect(await call(basic)).toContain("get_recently_added");
      expect(await call(basic)).toContain("get_recently_imported");
      expect(
        await call(basic, "tools/call", {
          name: "get_recently_added",
          arguments: { source },
        }),
      ).toContain('"unknownDates":1');
      expect(recentlyAdded).toHaveBeenCalledOnce();
      expect(
        await call(basic, "tools/call", {
          name: "get_recently_imported",
          arguments: { source, event: "folder-import-recorded" },
        }),
      ).toContain('"event":"folder-import-recorded"');
      expect(readHistory).toHaveBeenCalledOnce();
      expect(
        await call(basic, "tools/call", {
          name: "get_recently_imported",
          arguments: { source, event: "grab-recorded" },
        }),
      ).not.toContain('"fileEvidence":"not-checked"');
      expect(readHistory).toHaveBeenCalledOnce();
    }
    if (group === "targeted-preferences") {
      expect(await call(basic)).not.toContain(
        "read_local_arr_personal_preference",
      );
      expect(await call(extended)).toContain(
        "read_local_arr_personal_preference",
      );
      const args = {
        name: "read_local_arr_personal_preference",
        arguments: { source, target },
      };
      expect(await call(basic, "tools/call", args)).not.toContain(
        preference.reason,
      );
      expect(readPersonalPreference).not.toHaveBeenCalled();
      expect(await call(extended, "tools/call", args)).toContain(
        preference.reason,
      );
      expect(readPersonalPreference).toHaveBeenCalledOnce();
      wrongTarget = true;
      expect(await call(extended, "tools/call", args)).not.toContain(
        preference.reason,
      );
      wrongTarget = false;
      canEdit = true;
      expect(await call(extended, "tools/call", args)).not.toContain(
        preference.reason,
      );
      const writeTool = "write_local_arr_personal_preference";
      expect(await call(basic)).not.toContain(writeTool);
      expect(await call(extended)).not.toContain(writeTool);
      expect(await call(writer)).toContain(writeTool);
      const change = {
        name: writeTool,
        arguments: {
          source,
          target,
          expectedVersion: 1,
          preference: {
            priority: preference.priority,
            exclusion: preference.exclusion,
            untilMs: preference.untilMs,
            reason: preference.reason,
          },
        },
      };
      expect(await call(extended, "tools/call", change)).not.toContain(
        preference.reason,
      );
      expect(writePersonalPreference).not.toHaveBeenCalled();
      expect(await call(writer, "tools/call", change)).toContain(
        preference.reason,
      );
      expect(writePersonalPreference).toHaveBeenCalledOnce();
      const executeTool = "execute_local_arr_targeted_search";
      for (const token of [basic, extended, writer])
        expect(await call(token)).not.toContain(executeTool);
      expect(await call(targeted)).toContain(executeTool);
      const executeArgs = {
        name: executeTool,
        arguments: {
          confirmedByUser: true,
          query: {
            source,
            mode: "missing",
            monitored: true,
            page: 1,
            triage: true,
            selection: [target],
            targetedSearch: {
              stage: "confirm",
              preparationRef: "11111111-1111-4111-8111-111111111111",
            },
          },
        },
      };
      await call(extended, "tools/call", executeArgs);
      expect(executeTargetedSearch).not.toHaveBeenCalled();
      await call(targeted, "tools/call", {
        ...executeArgs,
        arguments: { ...executeArgs.arguments, confirmedByUser: false },
      });
      expect(executeTargetedSearch).not.toHaveBeenCalled();
      expect(await call(targeted, "tools/call", executeArgs)).toContain(
        "not-submitted",
      );
      expect(executeTargetedSearch).toHaveBeenCalledOnce();
      const batchTool = "execute_local_arr_targeted_search_batch";
      for (const token of [basic, extended, writer])
        expect(await call(token)).not.toContain(batchTool);
      expect(await call(targeted)).toContain(batchTool);
      const batchArgs = {
        name: batchTool,
        arguments: {
          confirmedByUser: true,
          query: {
            ...executeArgs.arguments.query,
            selection: [target, { ...target, movieId: 8, tmdbId: 83 }],
          },
        },
      };
      await call(extended, "tools/call", batchArgs);
      await call(targeted, "tools/call", {
        ...batchArgs,
        arguments: { ...batchArgs.arguments, confirmedByUser: false },
      });
      expect(executeTargetedBatch).not.toHaveBeenCalled();
      expect(await call(targeted, "tools/call", batchArgs)).toContain(
        "not-submitted",
      );
      expect(executeTargetedBatch).toHaveBeenCalledOnce();
      const reconcileTool = "reconcile_local_arr_targeted_search";
      for (const token of [basic, extended, writer])
        expect(await call(token)).not.toContain(reconcileTool);
      expect(await call(targeted)).toContain(reconcileTool);
      const reconcileArgs = {
        name: reconcileTool,
        arguments: {
          confirmedByUser: true,
          query: {
            source,
            operationId: "11111111-1111-4111-8111-111111111111",
          },
        },
      };
      await call(extended, "tools/call", reconcileArgs);
      await call(targeted, "tools/call", {
        ...reconcileArgs,
        arguments: { ...reconcileArgs.arguments, confirmedByUser: false },
      });
      expect(reconcileCommandReceipt).not.toHaveBeenCalled();
      expect(await call(targeted, "tools/call", reconcileArgs)).toContain(
        "not-terminal",
      );
      expect(reconcileCommandReceipt).toHaveBeenCalledOnce();
      writeEpoch = "b28aa3bb-85ac-4a2e-901e-aa1a7f6dbe80";
      expect(await runtime.revalidate(targeted)).toBeNull();
      writeEpoch = "a28aa3bb-85ac-4a2e-901e-aa1a7f6dbe80";
      expect(await runtime.revalidate(targeted)).toBeNull();
    }

    signedIn = false;
    expect(await runtime.revalidate(writer)).toBeNull();
    expect(await runtime.revalidate(basic)).toBeNull();
    expect(await runtime.revalidate(extended)).toBeNull();
  } finally {
    await runtime.close();
  }
}

test.each([
  "growth-taste-lists",
  "quality-goals-watch",
  "catalogue-history",
  "targeted-preferences",
] as const)(
  "real local OIDC authorizes separate preference consent and never widens the old grant: %s",
  runSeparatePreferenceConsent,
);

test.each([
  "inspectMovieMonitoring",
  "prepareMovieMonitoring",
  "executeMovieMonitoring",
  "readMovieMonitoringReceipt",
  "reconcileMovieMonitoringReceipt",
] as const)(
  "partial movie monitoring capability %s fails before issuer startup",
  async (key) => {
    const config = options();
    const createProvider = vi.fn(config.createProvider);
    try {
      await expect(
        startLocalPrivateOAuthRuntime({
          ...config,
          createProvider,
          [key]: vi.fn(async () => null),
        }),
      ).rejects.toThrow(
        "Movie monitoring requires a complete independent capability",
      );
      expect(createProvider).not.toHaveBeenCalled();
    } finally {
      config.approvals.close();
    }
  },
);

test("complete movie monitoring is not exposed on the proxied read-only resource", async () => {
  const config = options();
  const createProvider = vi.fn(config.createProvider);
  const start = vi.fn(async () => ({ close: async () => {} }));
  const callback = vi.fn(async () => null);
  try {
    await expect(
      startLocalPrivateOAuthRuntime(
        {
          ...config,
          createProvider,
          inspectMovieMonitoring: callback,
          prepareMovieMonitoring: callback,
          executeMovieMonitoring: callback,
          readMovieMonitoringReceipt: callback,
          reconcileMovieMonitoringReceipt: callback,
        },
        { origin: "https://127.0.0.1:48901", start },
      ),
    ).rejects.toThrow("scope is local only");
    expect(start).not.toHaveBeenCalled();
    expect(createProvider).not.toHaveBeenCalled();
    expect(callback).not.toHaveBeenCalled();
  } finally {
    config.approvals.close();
  }
});

test("history and undo cannot be mounted without the complete exact movie scope and both callbacks", async () => {
  for (const configPart of [
    { readMovieMonitoringHistory: vi.fn(async () => null) },
    { prepareMovieMonitoringUndo: vi.fn(async () => null) },
    {
      readMovieMonitoringHistory: vi.fn(async () => null),
      prepareMovieMonitoringUndo: vi.fn(async () => null),
    },
  ]) {
    const config = options(),
      createProvider = vi.fn(config.createProvider);
    try {
      await expect(
        startLocalPrivateOAuthRuntime({
          ...config,
          ...configPart,
          createProvider,
        }),
      ).rejects.toThrow(
        "Movie history and undo require the complete independent monitoring capability",
      );
      expect(createProvider).not.toHaveBeenCalled();
    } finally {
      config.approvals.close();
    }
  }
});

test("movie monitoring group capabilities are all required and cannot be mounted on a proxy", async () => {
  for (const key of [
    "prepareMovieMonitoringBatch",
    "executeMovieMonitoringBatch",
    "readMovieMonitoringBatchReceipts",
    "cancelMovieMonitoringBatch",
  ] as const) {
    const config = options(),
      createProvider = vi.fn(config.createProvider);
    try {
      await expect(
        startLocalPrivateOAuthRuntime({
          ...config,
          createProvider,
          [key]: vi.fn(async () => null),
        }),
      ).rejects.toThrow(
        "Movie monitoring batch requires complete standalone monitoring capability",
      );
      expect(createProvider).not.toHaveBeenCalled();
    } finally {
      config.approvals.close();
    }
  }
  const config = options(),
    createProvider = vi.fn(config.createProvider),
    callback = vi.fn(async () => null);
  const start = vi.fn(async () => ({ close: async () => {} }));
  try {
    await expect(
      startLocalPrivateOAuthRuntime(
        {
          ...config,
          createProvider,
          prepareMovieMonitoringBatch: callback,
          executeMovieMonitoringBatch: callback,
          readMovieMonitoringBatchReceipts: callback,
          cancelMovieMonitoringBatch: callback,
        },
        { origin: "https://127.0.0.1:48901", start },
      ),
    ).rejects.toThrow("scope is local only");
    expect(start).not.toHaveBeenCalled();
  } finally {
    config.approvals.close();
  }
});

test("episode monitoring group capabilities are all required and cannot be mounted on a proxy", async () => {
  for (const key of [
    "prepareEpisodeMonitoringBatch",
    "executeEpisodeMonitoringBatch",
    "readEpisodeMonitoringBatchReceipts",
    "cancelEpisodeMonitoringBatch",
  ] as const) {
    const config = options(),
      createProvider = vi.fn(config.createProvider);
    try {
      await expect(
        startLocalPrivateOAuthRuntime({
          ...config,
          createProvider,
          [key]: vi.fn(async () => null),
        }),
      ).rejects.toThrow(
        "Episode monitoring batch requires complete standalone monitoring capability",
      );
      expect(createProvider).not.toHaveBeenCalled();
    } finally {
      config.approvals.close();
    }
  }
  const config = options(),
    createProvider = vi.fn(config.createProvider),
    callback = vi.fn(async () => null);
  const start = vi.fn(async () => ({ close: async () => {} }));
  try {
    await expect(
      startLocalPrivateOAuthRuntime(
        {
          ...config,
          createProvider,
          prepareEpisodeMonitoringBatch: callback,
          executeEpisodeMonitoringBatch: callback,
          readEpisodeMonitoringBatchReceipts: callback,
          cancelEpisodeMonitoringBatch: callback,
        },
        { origin: "https://127.0.0.1:48901", start },
      ),
    ).rejects.toThrow("scope is local only");
    expect(start).not.toHaveBeenCalled();
  } finally {
    config.approvals.close();
  }
});

test("episode mode requires complete standalone episode capability and remains local only", async () => {
  for (const key of [
    "prepareEpisodeMode",
    "executeEpisodeMode",
    "cancelEpisodeMode",
  ] as const) {
    const config = options(),
      createProvider = vi.fn(config.createProvider);
    try {
      await expect(
        startLocalPrivateOAuthRuntime({
          ...config,
          createProvider,
          [key]: vi.fn(async () => null),
        }),
      ).rejects.toThrow(
        "Episode mode requires complete standalone episode monitoring capability",
      );
      expect(createProvider).not.toHaveBeenCalled();
    } finally {
      config.approvals.close();
    }
  }
  const config = options(),
    createProvider = vi.fn(config.createProvider),
    callback = vi.fn(async () => null),
    start = vi.fn(async () => ({ close: async () => {} }));
  try {
    await expect(
      startLocalPrivateOAuthRuntime(
        {
          ...config,
          createProvider,
          prepareEpisodeMode: callback,
          executeEpisodeMode: callback,
          cancelEpisodeMode: callback,
        },
        { origin: "https://127.0.0.1:48901", start },
      ),
    ).rejects.toThrow("scope is local only");
    expect(start).not.toHaveBeenCalled();
  } finally {
    config.approvals.close();
  }
});

test("series policy capability must be complete and cannot be mounted on a proxy", async () => {
  const keys = [
    "inspectSeriesMonitoringPolicy",
    "prepareSeriesMonitoringPolicy",
    "executeSeriesMonitoringPolicy",
    "readSeriesMonitoringPolicyReceipt",
    "reconcileSeriesMonitoringPolicyReceipt",
    "readSeriesMonitoringPolicyHistory",
    "prepareSeriesMonitoringPolicyUndo",
    "executeSeriesMonitoringPolicyUndo",
  ] as const;
  for (const key of keys) {
    const config = options(),
      createProvider = vi.fn(config.createProvider);
    try {
      await expect(
        startLocalPrivateOAuthRuntime({
          ...config,
          createProvider,
          [key]: vi.fn(async () => null),
        }),
      ).rejects.toThrow(
        "Series policy requires a complete independent capability",
      );
      expect(createProvider).not.toHaveBeenCalled();
    } finally {
      config.approvals.close();
    }
  }
  const config = options(),
    createProvider = vi.fn(config.createProvider),
    start = vi.fn(async () => ({ close: async () => {} }));
  try {
    await expect(
      startLocalPrivateOAuthRuntime(
        {
          ...config,
          createProvider,
          ...Object.fromEntries(keys.map((k) => [k, vi.fn(async () => null)])),
        },
        { origin: "https://127.0.0.1:48901", start },
      ),
    ).rejects.toThrow("scope is local only");
    expect(start).not.toHaveBeenCalled();
  } finally {
    config.approvals.close();
  }
});

test("season policy capability must be complete and cannot be mounted on a proxy", async () => {
  const keys = [
    "inspectSeasonMonitoringPolicy",
    "prepareSeasonMonitoringPolicy",
    "executeSeasonMonitoringPolicy",
    "readSeasonMonitoringPolicyReceipt",
    "reconcileSeasonMonitoringPolicyReceipt",
    "readSeasonMonitoringPolicyHistory",
    "prepareSeasonMonitoringPolicyUndo",
    "executeSeasonMonitoringPolicyUndo",
  ] as const;
  for (const key of keys) {
    const config = options(),
      createProvider = vi.fn(config.createProvider);
    try {
      await expect(
        startLocalPrivateOAuthRuntime({
          ...config,
          createProvider,
          [key]: vi.fn(async () => null),
        }),
      ).rejects.toThrow(
        "Season policy requires a complete independent capability",
      );
      expect(createProvider).not.toHaveBeenCalled();
    } finally {
      config.approvals.close();
    }
  }
  const config = options(),
    createProvider = vi.fn(config.createProvider),
    start = vi.fn(async () => ({ close: async () => {} }));
  try {
    await expect(
      startLocalPrivateOAuthRuntime(
        {
          ...config,
          createProvider,
          ...Object.fromEntries(keys.map((k) => [k, vi.fn(async () => null)])),
        },
        { origin: "https://127.0.0.1:48901", start },
      ),
    ).rejects.toThrow("scope is local only");
    expect(start).not.toHaveBeenCalled();
  } finally {
    config.approvals.close();
  }
});
