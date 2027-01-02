import { createSecretKey } from "node:crypto";
import { beforeEach, expect, test, vi } from "vitest";
import type { createLocalWebLoginRoutes } from "../http/local-web-login-routes.js";
import { assembleProductionWebRuntime } from "./assemble-production-web-runtime.js";

const mock = vi.hoisted(() => ({
  acquire: vi.fn(),
  rp: vi.fn(),
  preflight: vi.fn(),
  page: vi.fn(),
  login: vi.fn(),
  resolve: vi.fn(),
  routes: vi.fn(),
  approval: vi.fn(),
  active: vi.fn(),
}));
vi.mock("@arrpilot/database", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@arrpilot/database")>()),
  acquireStartupDatabase: mock.acquire,
  createPasskeyRelyingParty: mock.rp,
}));
vi.mock("../infrastructure/private-arr-approval-file.js", () => ({
  readPrivateArrApprovalFile: mock.approval,
}));
vi.mock("./active-arr-connection.js", () => ({
  createActiveArrConnections: mock.active,
}));
vi.mock("../cli/production-installation-preflight.js", () => ({
  admitProductionInstallation: mock.preflight,
}));
vi.mock("../infrastructure/local-web-preview-bundle.js", () => ({
  loadLocalWebPreviewBundle: mock.page,
}));
vi.mock("./private-web-login.js", () => ({
  createPrivateWebLogin: mock.login,
}));
vi.mock("./resolve-web-session.js", () => ({
  resolveWebSession: mock.resolve,
}));
vi.mock("../http/local-web-login-routes.js", () => ({
  createLocalWebLoginRoutes: mock.routes,
}));

const origin = "https://arrpilot.example.com";
const env = {
  ARRPILOT_RUNTIME_MODE: "production",
  ARRPILOT_PUBLIC_URL: origin,
  ARRPILOT_BIND_IP: "127.0.0.1",
  ARRPILOT_PORT: "8080",
  ARRPILOT_TRUST_PROXY: "127.0.0.1",
};
const ready = {
  database: "verified",
  administrator: "configured",
  secondFactor: "confirmed",
};
const token = "ws1_" + Buffer.alloc(32, 9).toString("base64url");
const key = createSecretKey(Buffer.alloc(32, 11));
const vault = { open: vi.fn(), seal: vi.fn() };
const lease = {
  status: "verified",
  settings: { locale: "fr", timeZone: "Europe/Paris" },
  validateLiveBackup: vi.fn(),
  runLiveDailyBackup: vi.fn(),
  recordBackupNotifications: vi.fn(),
  release: vi.fn(async () => {}),
  readInstallationAdmission: vi.fn(async () => ready),
  readLocalReadiness: vi.fn(async () => true),
  readLocalMetricsAggregate: vi.fn(),
  readLocalSystemHealth: vi.fn(),
  readWebSession: vi.fn(),
  readWebBusinessRoleProof: vi.fn(),
  readAccountSecurityNotifications: vi.fn(),
  readLocalAccountDirectory: vi.fn(),
  readLocalWebSessions: vi.fn(),
  listOwnWebPasskeys: vi.fn(),
  prepareOwnWebPasskeyEnrollment: vi.fn(),
  revokeOwnWebPasskey: vi.fn(),
  touchLocalWebSession: vi.fn(),
  revokeLocalWebSessions: vi.fn(),
  createWebInvitationRedemption: vi.fn(),
  redeemWebPasswordReset: vi.fn(),
  revokeOwnWebSession: vi.fn(async () => true),
  listArrDrafts: vi.fn(),
  listActiveArrSources: vi.fn(),
  createAuthenticatedArrDraft: vi.fn(),
};
const login = {
  beginBrowser: vi.fn(),
  cancelBrowser: vi.fn(),
  completeBrowser: vi.fn(),
  beginPasskeyBrowser: vi.fn(),
  completePasskeyBrowser: vi.fn(),
  close: vi.fn(async () => {}),
};
beforeEach(() => {
  vi.resetAllMocks();
  mock.acquire.mockResolvedValue(lease);
  lease.readWebBusinessRoleProof.mockResolvedValue({
    kind: "builtin",
    roleKey: "administrator",
  });
  mock.rp.mockResolvedValue({ origin, rpID: "arrpilot.example.com" });
  mock.preflight.mockResolvedValue({
    origin,
    databaseFile: "/fixture/database",
    createVault: () => vault,
    browserCookieKey: () => key,
  });
  mock.page.mockResolvedValue({
    html: "<body data-packaged-preview>",
    assets: new Map(),
  });
  mock.login.mockReturnValue(login);
  mock.routes.mockReturnValue(vi.fn());
  mock.resolve.mockResolvedValue({ userId: "admin" });
  lease.readInstallationAdmission.mockResolvedValue(ready);
  lease.readLocalReadiness.mockResolvedValue(true);
  lease.revokeOwnWebSession.mockResolvedValue(true);
});
test("declaration, admission, verified lease and readiness are strict independent gates", async () => {
  const abort = new AbortController();
  abort.abort();
  await expect(assembleProductionWebRuntime(env, abort.signal)).rejects.toThrow(
    "declaration blocked",
  );
  await expect(
    assembleProductionWebRuntime({ ...env, ARRPILOT_RUNTIME_MODE: "other" }),
  ).rejects.toThrow("declaration blocked");
  mock.preflight
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ origin: "https://other.invalid" });
  await expect(assembleProductionWebRuntime(env)).rejects.toThrow(
    "installation admission blocked",
  );
  await expect(assembleProductionWebRuntime(env)).rejects.toThrow(
    "installation admission blocked",
  );
  mock.acquire.mockResolvedValueOnce({ status: "blocked" });
  await expect(assembleProductionWebRuntime(env)).rejects.toThrow(
    "database unavailable",
  );
  for (const flags of [
    { ...ready, database: "blocked" },
    { ...ready, administrator: "missing" },
    { ...ready, secondFactor: "pending" },
  ]) {
    lease.readInstallationAdmission.mockResolvedValueOnce(flags);
    await expect(assembleProductionWebRuntime(env)).rejects.toThrow(
      "administrator and MFA",
    );
  }
  lease.readLocalReadiness.mockResolvedValueOnce(false);
  await expect(assembleProductionWebRuntime(env)).rejects.toThrow(
    "administrator and MFA",
  );
  mock.page.mockResolvedValueOnce({ html: "<body>" });
  await expect(assembleProductionWebRuntime(env)).rejects.toThrow(
    "bundle admission blocked",
  );
  expect(lease.release).toHaveBeenCalledTimes(5);
  expect(mock.routes).not.toHaveBeenCalled();
});
test("qualified assembly uses current session authorization, redacted draft projection and drained shutdown", async () => {
  const abort = new AbortController();
  const result = await assembleProductionWebRuntime(env, abort.signal);
  const options = mock.routes.mock.calls[0]![0] as Parameters<
    typeof createLocalWebLoginRoutes
  >[0];
  expect(result.releaseReady).toBe(false);
  expect(await options.privateReadiness!()).toBe(false);
  expect(options.page?.html).toContain("data-private-account-security");
  expect(options.page?.html).toContain("data-private-account-directory");
  expect(options.isSessionIssued!(token)).toBe(false);
  expect(await options.resolveSession(token)).toEqual({ userId: "admin" });
  expect(options.isSessionIssued!(token)).toBe(true);
  expect(options.isSessionIssued!("invalid")).toBe(false);
  mock.resolve.mockResolvedValueOnce(null);
  expect(await options.resolveSession(token)).toBeNull();
  expect(options.isSessionIssued!(token)).toBe(false);
  login.completeBrowser
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ token: "invalid" })
    .mockResolvedValueOnce({ token });
  expect(
    await options.login.completeBrowser("peer", "challenge", "123456"),
  ).toBeNull();
  expect(
    await options.login.completeBrowser("peer", "challenge", "123456"),
  ).toBeNull();
  expect(
    await options.login.completeBrowser("peer", "challenge", "123456"),
  ).toEqual({ token });
  const input = {
    peerIp: "203.0.113.1",
    email: "fixture@example.invalid",
    password: "fixture",
  };
  login.beginBrowser.mockResolvedValueOnce({ token: "wc1_fixture" });
  expect(await options.login.beginBrowser(input)).toEqual({
    token: "wc1_fixture",
  });
  await options.login.cancelBrowser("challenge");
  expect(login.cancelBrowser).toHaveBeenCalledWith("challenge");
  lease.readLocalReadiness.mockResolvedValueOnce(false);
  expect(await options.login.beginBrowser(input)).toBeNull();
  lease.listArrDrafts.mockResolvedValueOnce(null).mockResolvedValueOnce({
    truncated: false,
    items: [
      {
        id: "arr-fixture",
        kind: "radarr",
        name: "Fixture",
        state: "draft",
        baseUrl: null,
        hasApiKey: false,
        secret: "must not return",
      },
    ],
  });
  expect(await options.drafts!.list("admin")).toBeNull();
  expect(await options.drafts!.list("admin")).toEqual({
    truncated: false,
    items: [
      {
        id: "arr-fixture",
        kind: "radarr",
        name: "Fixture",
        state: "draft",
        baseUrl: null,
        hasApiKey: false,
      },
    ],
  });
  const draft = { kind: "radarr" as const, name: "Fixture" };
  const digest = Buffer.alloc(32, 2);
  lease.createAuthenticatedArrDraft.mockResolvedValueOnce({
    id: "arr-fixture",
  });
  expect(await options.drafts!.createBound!("admin", draft, digest)).toEqual({
    id: "arr-fixture",
  });
  expect(lease.createAuthenticatedArrDraft).toHaveBeenCalledWith(
    "admin",
    draft,
    vault,
    digest,
  );
  expect(await options.drafts!.create("admin", draft)).toBeNull();
  expect(await options.revokeSession!("invalid", "admin")).toBe(false);
  lease.revokeOwnWebSession.mockResolvedValueOnce(false);
  expect(await options.revokeSession!(token, "admin")).toBe(false);
  expect(await options.revokeSession!(token, "admin")).toBe(true);
  expect(options.isSessionIssued!(token)).toBe(false);
  abort.abort();
  await result.close();
  await result.close();
  expect(login.close).toHaveBeenCalledOnce();
  expect(lease.release).toHaveBeenCalledOnce();
  expect(await options.resolveSession(token)).toBeNull();
});

test("bounded session memory never trusts an evicted token and checks administrator readiness on every operation", async () => {
  const runtime = await assembleProductionWebRuntime(env);
  try {
    const options = mock.routes.mock.calls[0]![0] as Parameters<
      typeof createLocalWebLoginRoutes
    >[0];
    const tokens = Array.from(
      { length: 65 },
      (_, i) => "ws1_" + Buffer.alloc(32, i + 1).toString("base64url"),
    );
    for (const token of tokens)
      expect(await options.resolveSession(token)).toEqual({ userId: "admin" });
    expect(options.isSessionIssued!(tokens[0]!)).toBe(false);
    expect(options.isSessionIssued!(tokens[64]!)).toBe(true);
    lease.readLocalReadiness.mockResolvedValueOnce(false);
    expect(await options.resolveSession(tokens[64]!)).toBeNull();
    lease.readLocalReadiness.mockResolvedValueOnce(false);
    expect(
      await options.login.completeBrowser("peer", "challenge", "123456"),
    ).toBeNull();
    lease.readLocalReadiness.mockResolvedValueOnce(false);
    expect(
      await options.drafts!.createBound!(
        "admin",
        { kind: "radarr", name: "Fixture" },
        Buffer.alloc(32, 2),
      ),
    ).toBeNull();
    lease.readAccountSecurityNotifications.mockResolvedValueOnce({
      count: 0,
      truncated: false,
      items: [],
    });
    expect(
      await options.readAccountSecurityNotifications!(
        "admin",
        Buffer.alloc(32, 3),
      ),
    ).toEqual({ count: 0, truncated: false, items: [] });
  } finally {
    await runtime.close();
  }
});

test("operator approval is separate and fail-closed; active source wrapper filters list and rejects all unpinned selectors", async () => {
  const sourceEnv = {
    ...env,
    ARRPILOT_DATA_PATH: "/app/data",
    ARRPILOT_BACKUP_PATH: "/app/backups",
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/private/approvals.json",
  };
  await expect(
    assembleProductionWebRuntime({
      ...sourceEnv,
      ARRPILOT_SOURCE_APPROVAL_FILE: "/app/data/approval.json",
    }),
  ).rejects.toThrow("separate from persisted data");
  mock.approval.mockRejectedValueOnce(new Error("unreadable"));
  await expect(assembleProductionWebRuntime(sourceEnv)).rejects.toThrow(
    "source approval blocked",
  );
  expect(mock.acquire).not.toHaveBeenCalled();
  const pinned = "arr-11111111-1111-4111-8111-111111111111",
    foreign = "arr-22222222-2222-4222-8222-222222222222";
  const pins = { find: (id: string) => (id === pinned ? { id } : null) };
  mock.approval.mockResolvedValue(pins);
  const action = vi.fn(async () => ({ state: "listed", items: [] }));
  mock.active.mockReturnValue(action);
  const runtime = await assembleProductionWebRuntime(sourceEnv);
  try {
    expect(mock.approval).toHaveBeenLastCalledWith(
      sourceEnv.ARRPILOT_SOURCE_APPROVAL_FILE,
      true,
      true,
    );
    expect(mock.active.mock.lastCall?.[0]).toMatchObject({
      productionPlainHttpRead: true,
    });
    const options = mock.routes.mock.calls[0]![0] as Parameters<
      typeof createLocalWebLoginRoutes
    >[0];
    const store = mock.active.mock.calls[0]![0].store;
    lease.listActiveArrSources
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce([{ id: pinned }, { id: foreign }]);
    expect(await store.listActiveArrSources("admin")).toBeNull();
    expect(await store.listActiveArrSources("admin")).toEqual([{ id: pinned }]);
    const permit = {
      signal: new AbortController().signal,
      stillSignedIn: async () => true,
      selectionScope: "scope",
    };
    expect(
      await options.activeConnections!(
        "admin",
        token,
        "scope",
        { action: "test", draftId: foreign },
        permit,
      ),
    ).toEqual({ state: "not-approved" });
    expect(
      await options.activeConnections!(
        "admin",
        token,
        "scope",
        {
          action: "library-overview",
          sources: [pinned, foreign],
          page: 1,
          filterKind: "all",
          duplicatesOnly: false,
        },
        permit,
      ),
    ).toEqual({ state: "not-approved" });
    expect(action).not.toHaveBeenCalled();
    expect(
      await options.activeConnections!(
        "admin",
        token,
        "scope",
        { action: "test", draftId: pinned },
        permit,
      ),
    ).toEqual({ state: "listed", items: [] });
    expect(action).toHaveBeenCalledOnce();
    lease.readWebBusinessRoleProof.mockResolvedValue({
      kind: "custom",
      roleKey: "custom:family",
      roleRevision: 1,
      assignmentRevision: 1,
      permissions: ["library:read"],
    });
    lease.listActiveArrSources.mockResolvedValue([]);
    expect(
      await options.activeConnections!(
        "family",
        token,
        "scope",
        { action: "test", draftId: pinned },
        permit,
      ),
    ).toEqual({ state: "denied" });
    expect(
      await options.activeConnections!(
        "family",
        token,
        "scope",
        { action: "read", draftId: pinned },
        permit,
      ),
    ).toEqual({ state: "denied" });
    expect(
      await options.activeConnections!(
        "family",
        token,
        "scope",
        { action: "list" },
        permit,
      ),
    ).toEqual({ state: "listed", items: [] });
    expect(action).toHaveBeenCalledTimes(2);
    expect((action.mock.lastCall as unknown[] | undefined)?.[4]).toMatchObject({
      customRead: {
        roleKey: "custom:family",
        roleRevision: 1,
        assignmentRevision: 1,
        permissions: ["library:read"],
      },
    });
  } finally {
    await runtime.close();
  }
});

test("session revocation drops only the targeted owner's admission hints", async () => {
  const runtime = await assembleProductionWebRuntime(env);
  try {
    const options = mock.routes.mock.calls[0]![0] as Parameters<
      typeof createLocalWebLoginRoutes
    >[0];
    const other = "ws1_" + Buffer.alloc(32, 10).toString("base64url");
    mock.resolve
      .mockResolvedValueOnce({ userId: "admin" })
      .mockResolvedValueOnce({ userId: "other" });
    expect(await options.resolveSession(token)).toEqual({ userId: "admin" });
    expect(await options.resolveSession(other)).toEqual({ userId: "other" });
    expect(options.isSessionIssued!(token)).toBe(true);
    expect(options.isSessionIssued!(other)).toBe(true);
    const digest = Buffer.alloc(32, 2);
    lease.readLocalWebSessions.mockResolvedValueOnce({
      page: 1,
      total: 1,
      items: [],
    });
    expect(await options.readLocalWebSessions!("admin", digest, 1)).toEqual({
      page: 1,
      total: 1,
      items: [],
    });
    expect(lease.readLocalWebSessions).toHaveBeenCalledWith("admin", digest, 1);
    lease.revokeLocalWebSessions.mockResolvedValueOnce({
      current: false,
      changed: 0,
    });
    expect(
      await options.revokeLocalWebSessions!("admin", digest, {
        id: "fixture-id",
      }),
    ).toEqual({ current: false, changed: 0 });
    expect(options.isSessionIssued!(token)).toBe(true);
    lease.revokeLocalWebSessions.mockResolvedValueOnce({
      current: true,
      changed: 1,
    });
    expect(
      await options.revokeLocalWebSessions!("admin", digest, { all: true }),
    ).toEqual({ current: true, changed: 1 });
    expect(options.isSessionIssued!(token)).toBe(false);
    expect(options.isSessionIssued!(other)).toBe(true);
  } finally {
    await runtime.close();
  }
});

test("production cookie lifetime comes only from the actual live persisted session", async () => {
  const runtime = await assembleProductionWebRuntime(env);
  const at = 1800000000000;
  const wall = vi.spyOn(Date, "now").mockReturnValue(at);
  try {
    const options = mock.routes.mock.calls[0]![0] as Parameters<
      typeof createLocalWebLoginRoutes
    >[0];
    const state = {
      accountActive: true,
      userId: "admin",
      createdAtMs: BigInt(at),
      lastActivityAtMs: BigInt(at),
      absoluteExpiresAtMs: BigInt(at + 30 * 86400000),
      revokedAtMs: null,
    };
    lease.readWebSession.mockResolvedValueOnce(state);
    expect(await options.readSessionCookieLifetime!(token)).toBe(30 * 86400);
    lease.readWebSession.mockResolvedValueOnce({
      ...state,
      absoluteExpiresAtMs: BigInt(at + 86400000 - 1),
    });
    expect(await options.readSessionCookieLifetime!(token)).toBe(86399);
    for (const invalid of [
      null,
      { ...state, accountActive: false },
      { ...state, absoluteExpiresAtMs: BigInt(at + 31 * 86400000) },
      { ...state, revokedAtMs: BigInt(at) },
    ]) {
      lease.readWebSession.mockResolvedValueOnce(invalid);
      expect(await options.readSessionCookieLifetime!(token)).toBeNull();
    }
    expect(await options.readSessionCookieLifetime!("invalid")).toBeNull();
    lease.readLocalReadiness.mockResolvedValueOnce(false);
    expect(await options.readSessionCookieLifetime!(token)).toBeNull();
    lease.touchLocalWebSession.mockResolvedValueOnce(true);
    expect(
      await options.touchLocalWebSession!("admin", Buffer.alloc(32, 2)),
    ).toBe(true);
  } finally {
    wall.mockRestore();
    await runtime.close();
  }
});

test("production passkey assembly binds configured RP and invalidates only the changed owner's cached session hints", async () => {
  const runtime = await assembleProductionWebRuntime(env);
  try {
    expect(mock.rp).toHaveBeenCalledExactlyOnceWith(origin);
    const options = mock.routes.mock.calls[0]![0] as Parameters<
      typeof createLocalWebLoginRoutes
    >[0];
    const other = "ws1_" + Buffer.alloc(32, 10).toString("base64url"),
      peer = "203.0.113.12",
      digest = Buffer.alloc(32, 2),
      signal = new AbortController().signal;
    expect(options.page?.html).toContain("data-private-web-passkeys");
    mock.resolve
      .mockResolvedValueOnce({ userId: "admin" })
      .mockResolvedValueOnce({ userId: "other" });
    expect(await options.resolveSession(token)).toEqual({ userId: "admin" });
    expect(await options.resolveSession(other)).toEqual({ userId: "other" });
    lease.listOwnWebPasskeys.mockResolvedValueOnce({ items: [] });
    expect(await options.passkeyManagement!.list("admin", digest)).toEqual({
      items: [],
    });
    expect(lease.listOwnWebPasskeys).toHaveBeenCalledWith("admin", digest);
    const regOptions = { challenge: "fixture" },
      ceremony = {
        options: regOptions,
        complete: vi.fn(async () => true),
        close: vi.fn(),
      };
    lease.prepareOwnWebPasskeyEnrollment.mockResolvedValueOnce(ceremony);
    const prepared = await options.passkeyManagement!.begin(
      peer,
      "admin",
      digest,
      "A fictitious current password",
      "123456",
      signal,
    );
    if (!prepared) throw Error("fixture prepared");
    expect(prepared.options).toEqual(regOptions);
    const registration = {
      id: "AA",
      rawId: "AA",
      type: "public-key" as const,
      response: { clientDataJSON: "AA", attestationObject: "AA" },
      clientExtensionResults: {},
    };
    expect(
      await options.passkeyManagement!.complete(
        peer,
        "admin",
        digest,
        prepared.token,
        registration,
        signal,
      ),
    ).toBe(true);
    expect(options.isSessionIssued!(token)).toBe(false);
    expect(options.isSessionIssued!(other)).toBe(true);
    mock.resolve.mockResolvedValueOnce({ userId: "admin" });
    expect(await options.resolveSession(token)).toEqual({ userId: "admin" });
    lease.revokeOwnWebPasskey
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const id = "a0000000-0000-4000-8000-000000000001";
    expect(
      await options.passkeyManagement!.revoke(
        peer,
        "admin",
        digest,
        id,
        "A fictitious current password",
        "123456",
        signal,
      ),
    ).toBe(false);
    expect(options.isSessionIssued!(token)).toBe(true);
    expect(
      await options.passkeyManagement!.revoke(
        peer,
        "admin",
        digest,
        id,
        "A fictitious current password",
        "123456",
        signal,
      ),
    ).toBe(true);
    expect(options.isSessionIssued!(token)).toBe(false);
    expect(options.isSessionIssued!(other)).toBe(true);
    login.beginPasskeyBrowser.mockResolvedValueOnce({ challenge: "fixture" });
    expect(await options.login.beginPasskeyBrowser!(peer, "challenge")).toEqual(
      { challenge: "fixture" },
    );
    expect(login.beginPasskeyBrowser).toHaveBeenCalledWith(peer, "challenge", {
      origin,
      rpID: "arrpilot.example.com",
    });
    lease.readLocalReadiness.mockResolvedValueOnce(false);
    expect(
      await options.login.beginPasskeyBrowser!(peer, "challenge"),
    ).toBeNull();
    const assertion = {
      id: "AA",
      rawId: "AA",
      type: "public-key" as const,
      response: {
        clientDataJSON: "AA",
        authenticatorData: "AA",
        signature: "AA",
      },
      clientExtensionResults: {},
    };
    login.completePasskeyBrowser
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ token });
    expect(
      await options.login.completePasskeyBrowser!(peer, "challenge", assertion),
    ).toBeNull();
    expect(
      await options.login.completePasskeyBrowser!(peer, "challenge", assertion),
    ).toEqual({ token });
    expect(options.isSessionIssued!(token)).toBe(true);
  } finally {
    await runtime.close();
  }
});

test("production metrics are wired only on retained operator admission, with no change to readiness", async () => {
  const authorize = vi.fn(() => true);
  const metricsEnv = {
    ...env,
    ARRPILOT_METRICS_ENABLED: "true",
    ARRPILOT_METRICS_TOKEN_FILE: "/run/arrpilot-metrics/token",
  };
  await expect(assembleProductionWebRuntime(metricsEnv)).rejects.toThrow(
    "installation admission blocked",
  );
  expect(mock.acquire).not.toHaveBeenCalled();
  const admitted = {
    origin,
    databaseFile: "/fixture/database",
    createVault: () => vault,
    browserCookieKey: () => key,
    metricsAuthorize: authorize,
  };
  mock.preflight.mockResolvedValue(admitted);
  await expect(assembleProductionWebRuntime(env)).rejects.toThrow(
    "installation admission blocked",
  );
  expect(mock.acquire).not.toHaveBeenCalled();
  const abort = new AbortController();
  const runtime = await assembleProductionWebRuntime(metricsEnv, abort.signal);
  try {
    const options = mock.routes.mock.calls[0]![0] as Parameters<
      typeof createLocalWebLoginRoutes
    >[0];
    const metrics = options.privateMetrics!;
    expect(metrics.authorize).toBe(authorize);
    expect(await options.privateReadiness!()).toBe(false);
    expect(runtime.releaseReady).toBe(false);
    const snapshot = {
      system: {
        observedAtMs: 1800000000000,
        database: {
          journalMode: "wal",
          allocatedBytes: 8192,
          reusableBytes: 4096,
          schemaMigrations: 10,
        },
        sources: {
          enabled: 1,
          drafts: 0,
          operational: 0,
          degraded: 0,
          unavailable: 0,
          maintenance: 0,
          unknown: 1,
        },
        scheduler: { enabledRules: 0, suspendedRules: 0, claimedRuns: 0 },
        activeAlerts: 0,
        unresolvedCommands: 0,
      },
      mcpCallbacksToday: 0,
      mcpErrorsToday: 0,
      mcpMeanLatencyMsToday: null,
    };
    let finish!: (value: typeof snapshot) => void;
    lease.readLocalMetricsAggregate.mockImplementationOnce(
      () => new Promise<typeof snapshot>((resolve) => (finish = resolve)),
    );
    const first = metrics.read();
    expect(await metrics.read()).toBeNull();
    expect(lease.readLocalMetricsAggregate).toHaveBeenCalledOnce();
    finish(snapshot);
    expect(await first).toContain('arrpilot_sources{state="unknown"} 1');
    expect(await options.privateReadiness!()).toBe(false);
    expect(mock.active).not.toHaveBeenCalled();

    // Failed local snapshots do not wedge the single admitted scrape slot.
    lease.readLocalMetricsAggregate.mockRejectedValueOnce(new Error("read"));
    await expect(metrics.read()).rejects.toThrow("read");
    lease.readLocalMetricsAggregate.mockResolvedValueOnce(snapshot);
    expect(await metrics.read()).toContain(
      "arrpilot_database_allocated_bytes 8192",
    );

    // An in-flight response is not emitted after shutdown starts.
    lease.readLocalMetricsAggregate.mockImplementationOnce(
      () => new Promise<typeof snapshot>((resolve) => (finish = resolve)),
    );
    const last = metrics.read();
    abort.abort();
    finish(snapshot);
    expect(await last).toBeNull();
    expect(await metrics.read()).toBeNull();
    expect(lease.readLocalMetricsAggregate).toHaveBeenCalledTimes(4);
  } finally {
    await runtime.close();
  }
});

test("administrator system health is independent of pinned sources and optional metrics", async () => {
  const runtime = await assembleProductionWebRuntime(env);
  try {
    const options = mock.routes.mock.calls[0]![0] as Parameters<
      typeof createLocalWebLoginRoutes
    >[0];
    expect(options.privateMetrics).toBeUndefined();
    expect(options.activeConnections).toBeUndefined();
    expect(options.page?.html).toContain("data-private-system-health");
    const read = options.privateSystemHealth!;
    const permit = {
      signal: new AbortController().signal,
      stillSignedIn: async () => (await options.resolveSession(token)) !== null,
    };
    lease.readLocalSystemHealth.mockResolvedValueOnce({
      observedAtMs: 1800000000000,
      database: {
        journalMode: "wal",
        allocatedBytes: 8192,
        reusableBytes: 4096,
        schemaMigrations: 10,
      },
      sources: {
        enabled: 0,
        drafts: 0,
        operational: 0,
        degraded: 0,
        unavailable: 0,
        maintenance: 0,
        unknown: 0,
      },
      scheduler: { enabledRules: 0, suspendedRules: 0, claimedRuns: 0 },
      activeAlerts: 0,
      unresolvedCommands: 0,
    });
    const report = await read("admin", token, permit);
    expect(report).toMatchObject({
      sources: { enabled: 0, unknown: 0 },
      runtime: {
        scheduler: null,
        collector: null,
        mcpAvailable: false,
        backupStatus: "unknown",
      },
    });
    expect(lease.readLocalSystemHealth).toHaveBeenCalledOnce();
    expect(mock.active).not.toHaveBeenCalled();
    expect(await options.privateReadiness!()).toBe(false);
    expect(await read("admin", "invalid", permit)).toBeNull();
    expect(
      await read("admin", token, {
        ...permit,
        stillSignedIn: async () => false,
      }),
    ).toBeNull();
    expect(lease.readLocalSystemHealth).toHaveBeenCalledOnce();
  } finally {
    await runtime.close();
  }
});

test("production daily backup validates durable storage before a single independent monitor and drains before lease release", async () => {
  const values = {
    ...env,
    ARRPILOT_DATA_PATH: "/app/data",
    ARRPILOT_BACKUP_PATH: "/app/backups",
    ARRPILOT_PRODUCTION_LIVE_BACKUP: "1",
    ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR: "/app/backups/daily",
    ARRPILOT_LIVE_BACKUP_JOURNAL_FILE: "/app/backups/journal/daily.sqlite",
    ARRPILOT_LIVE_BACKUP_SCRATCH_DIR: "/run/arrpilot-live-backup",
    ARRPILOT_LIVE_BACKUP_KEY_FILE: "/run/archive-key/key",
  };
  const admission = {
    origin,
    databaseFile: "/fixture/database",
    createVault: () => vault,
    browserCookieKey: () => key,
  };
  await expect(assembleProductionWebRuntime(values)).rejects.toThrow(
    "installation admission blocked",
  );
  expect(mock.acquire).not.toHaveBeenCalled();
  const liveBackup = {
    archives: values.ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR,
    journal: values.ARRPILOT_LIVE_BACKUP_JOURNAL_FILE,
    scratch: values.ARRPILOT_LIVE_BACKUP_SCRATCH_DIR,
    retention: { daily: 7, weekly: 4, monthly: 6 },
    loadArchiveKey: () => key,
  };
  mock.preflight.mockResolvedValue({ ...admission, liveBackup });
  await expect(assembleProductionWebRuntime(env)).rejects.toThrow(
    "installation admission blocked",
  );
  expect(mock.acquire).not.toHaveBeenCalled();
  const close = vi.fn(async () => {});
  const snapshot = vi.fn(() => ({
    installed: true,
    running: false,
    lastStartedAtMs: null,
    lastFinishedAtMs: null,
    lastDurationMs: null,
    lastOutcome: null,
    nextDueAtMs: null,
  }));
  let cycle: ((signal: AbortSignal) => Promise<unknown>) | undefined;
  const schedule = vi.fn(
    (callback: (signal: AbortSignal) => Promise<unknown>) => {
      cycle = callback;
      return { available: () => true, close, snapshot };
    },
  );
  const deps = { scheduleBackup: schedule };
  lease.validateLiveBackup.mockResolvedValueOnce(false);
  await expect(
    assembleProductionWebRuntime(values, undefined, deps),
  ).rejects.toThrow("Production live backup configuration blocked");
  expect(schedule).not.toHaveBeenCalled();
  expect(mock.routes).not.toHaveBeenCalled();
  expect(lease.release).toHaveBeenCalledOnce();
  lease.validateLiveBackup.mockResolvedValueOnce(true);
  const runtime = await assembleProductionWebRuntime(values, undefined, deps);
  try {
    expect(runtime.config.liveBackupEnabled).toBe(true);
    expect(runtime.releaseReady).toBe(false);
    expect(schedule).toHaveBeenCalledOnce();
    expect(schedule).toHaveBeenCalledWith(expect.any(Function), 60000);
    expect(lease.validateLiveBackup).toHaveBeenLastCalledWith({
      archives: liveBackup.archives,
      scratch: liveBackup.scratch,
      journal: liveBackup.journal,
      timeZone: "Europe/Paris",
      retention: liveBackup.retention,
    });
    expect(lease.runLiveDailyBackup).not.toHaveBeenCalled();
    const status = {
      enabled: true,
      state: "verified",
      archiveEvidence: "verified",
      lastSuccessAtMs: 1800000000000,
      lastAttemptAtMs: 1800000000000,
      attemptsToday: 1,
      overdue: false,
    };
    lease.runLiveDailyBackup.mockResolvedValueOnce(status);
    await cycle!(new AbortController().signal);
    expect(lease.runLiveDailyBackup).toHaveBeenCalledWith({
      ...liveBackup,
      timeZone: "Europe/Paris",
      loadVault: expect.any(Function),
      verifyExistingArchive: true,
    });
    expect(lease.recordBackupNotifications).toHaveBeenCalledWith(status);
    const options = mock.routes.mock.calls[0]![0] as Parameters<
      typeof createLocalWebLoginRoutes
    >[0];
    lease.readLocalSystemHealth.mockResolvedValueOnce({
      observedAtMs: 1800000000000,
      database: {
        journalMode: "wal",
        allocatedBytes: 8192,
        reusableBytes: 4096,
        schemaMigrations: 10,
      },
      sources: {
        enabled: 0,
        drafts: 0,
        operational: 0,
        degraded: 0,
        unavailable: 0,
        maintenance: 0,
        unknown: 0,
      },
      scheduler: { enabledRules: 0, suspendedRules: 0, claimedRuns: 0 },
      activeAlerts: 0,
      unresolvedCommands: 0,
    });
    const report = await options.privateSystemHealth!("admin", token, {
      signal: new AbortController().signal,
      stillSignedIn: async () => true,
    });
    expect(report?.runtime).toMatchObject({
      backupStatus: "verified",
      backup: status,
    });
    expect(mock.active).not.toHaveBeenCalled();
    expect(await options.privateReadiness!()).toBe(false);
    // Shutdown drains the actual monitor before releasing the SQLite lease.
    let finish!: () => void;
    close.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const stopping = runtime.close();
    await Promise.resolve();
    expect(close).toHaveBeenCalledOnce();
    expect(lease.release).toHaveBeenCalledTimes(1);
    finish();
    await stopping;
    expect(lease.release).toHaveBeenCalledTimes(2);
  } finally {
    await runtime.close();
  }
});

test("production scheduler is a separate lifecycle and admits only builtin admin and exact HTTPS source", async () => {
  const values = {
    ...env,
    ARRPILOT_DATA_PATH: "/app/data",
    ARRPILOT_BACKUP_PATH: "/app/backups",
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/private/approvals.json",
    ARRPILOT_PRODUCTION_TARGETED_SEARCH: "1",
  };
  const source = "arr-11111111-1111-4111-8111-111111111111",
    plain = "arr-22222222-2222-4222-8222-222222222222";
  mock.approval.mockResolvedValue({
    find: (id: string) =>
      id === source
        ? { baseUrl: "https://fixture.invalid/" }
        : id === plain
          ? { baseUrl: "http://fixture.invalid/", allowPlainHttp: true }
          : null,
    admit: vi.fn(),
  });
  const action = vi.fn(async () => ({
    state: "scheduled-rules",
    rules: [],
    available: true,
  }));
  mock.active.mockReturnValue(action);
  const close = vi.fn(async () => {});
  const schedule = vi.fn(() => ({
    available: () => true,
    close,
    snapshot: () => ({
      installed: true,
      running: false,
      lastStartedAtMs: null,
      lastFinishedAtMs: null,
      lastDurationMs: null,
      lastOutcome: null,
      nextDueAtMs: null,
    }),
  }));
  const disabled = await assembleProductionWebRuntime(values, undefined, {
    scheduleSearches: schedule,
  });
  expect(schedule).not.toHaveBeenCalled();
  await disabled.close();
  mock.routes.mockClear();
  const runtime = await assembleProductionWebRuntime(
    { ...values, ARRPILOT_PRODUCTION_SCHEDULER: "1" },
    undefined,
    { scheduleSearches: schedule },
  );
  try {
    expect(mock.acquire).toHaveBeenLastCalledWith(
      "/fixture/database",
      "production",
    );
    expect(schedule).toHaveBeenCalledWith(expect.any(Function), 60000);
    const options = mock.routes.mock.calls[0]![0] as Parameters<
      typeof createLocalWebLoginRoutes
    >[0];
    const permit = {
      signal: new AbortController().signal,
      stillSignedIn: async () => true,
      selectionScope: "scope",
    };
    expect(options.productionScheduler).toBe(true);
    expect(
      await options.activeConnections!(
        "admin",
        token,
        "scope",
        { action: "scheduled-rule-list", draftId: plain },
        permit,
      ),
    ).toEqual({ state: "denied" });
    expect(
      await options.activeConnections!(
        "admin",
        token,
        "scope",
        { action: "scheduled-rule-list", draftId: source },
        permit,
      ),
    ).toMatchObject({ state: "scheduled-rules" });
    const creation = BigInt(Date.now());
    const session = {
      userId: "admin",
      accountActive: true,
      createdAtMs: creation - 400000n,
      lastActivityAtMs: creation - 1000n,
      absoluteExpiresAtMs: creation + 600000n,
      revokedAtMs: null,
    };
    const prepare = {
      action: "scheduled-rule-prepare" as const,
      draftId: source,
      ruleId: "00000000-0000-4000-8000-000000000001",
    };
    lease.readWebSession.mockResolvedValue(session);
    expect(
      await options.activeConnections!(
        "admin",
        token,
        "scope",
        prepare,
        permit,
      ),
    ).toEqual({ state: "denied" });
    lease.readWebSession.mockImplementation(async (digest: Uint8Array) =>
      digest.some((byte) => byte !== 0)
        ? { ...session, createdAtMs: creation - 1000n }
        : null,
    );
    action.mockImplementationOnce(async (...args: unknown[]) => {
      await Promise.resolve();
      const p = args[4] as { stillSignedIn: () => Promise<boolean> };
      expect(await p.stillSignedIn()).toBe(true);
      return { state: "scheduled-rules", rules: [], available: true };
    });
    expect(
      await options.activeConnections!(
        "admin",
        token,
        "scope",
        prepare,
        permit,
      ),
    ).toMatchObject({ state: "scheduled-rules" });
    lease.readWebBusinessRoleProof.mockResolvedValue({
      kind: "builtin",
      roleKey: "observer",
    });
    expect(
      await options.activeConnections!(
        "admin",
        token,
        "scope",
        { action: "scheduled-rule-list", draftId: source },
        permit,
      ),
    ).toEqual({ state: "denied" });
    expect(action).toHaveBeenCalledTimes(2);
  } finally {
    await runtime.close();
  }
  expect(close).toHaveBeenCalledOnce();
  expect(close.mock.invocationCallOrder[0]).toBeLessThan(
    lease.release.mock.invocationCallOrder.at(-1)!,
  );
});

test("production quality goal scheduler is opt-in and consultative, with exact owner source", async () => {
  const values = {
    ...env,
    ARRPILOT_DATA_PATH: "/app/data",
    ARRPILOT_BACKUP_PATH: "/app/backups",
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/private/approvals.json",
  };
  const source = "arr-11111111-1111-4111-8111-111111111111",
    plain = "arr-22222222-2222-4222-8222-222222222222";
  mock.approval.mockResolvedValue({
    find: (id: string) =>
      id === source
        ? { baseUrl: "https://fixture.invalid/" }
        : id === plain
          ? { baseUrl: "http://fixture.invalid/", allowPlainHttp: true }
          : null,
    admit: vi.fn(),
  });
  const action = vi.fn(async () => ({
    state: "quality-goal",
    result: { state: "schedule" },
  }));
  mock.active.mockReturnValue(action);
  const close = vi.fn(async () => {});
  const schedule = vi.fn(() => ({
    available: () => true,
    close,
    snapshot: () => ({
      installed: true,
      running: false,
      lastStartedAtMs: null,
      lastFinishedAtMs: null,
      lastDurationMs: null,
      lastOutcome: null,
      nextDueAtMs: null,
    }),
  }));
  const disabled = await assembleProductionWebRuntime(values, undefined, {
    scheduleQualityGoals: schedule,
  });
  expect(schedule).not.toHaveBeenCalled();
  await disabled.close();
  mock.routes.mockClear();
  const runtime = await assembleProductionWebRuntime(
    { ...values, ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER: "1" },
    undefined,
    { scheduleQualityGoals: schedule },
  );
  try {
    expect(schedule).toHaveBeenCalledWith(expect.any(Function), 60000);
    const options = mock.routes.mock.calls[0]![0] as Parameters<
      typeof createLocalWebLoginRoutes
    >[0];
    const permit = {
      signal: new AbortController().signal,
      stillSignedIn: async () => true,
      selectionScope: "scope",
    };
    const query = {
      goalId: "00000000-0000-4000-8000-000000000001",
      sources: [source],
    };
    expect(options.productionQualityGoalScheduler).toBe(true);
    lease.readWebBusinessRoleProof.mockResolvedValue({
      kind: "builtin",
      roleKey: "user",
    });
    expect(
      await options.activeConnections!(
        "owner",
        token,
        "scope",
        { action: "quality-goal-schedule", query },
        permit,
      ),
    ).toMatchObject({ state: "quality-goal" });
    expect(
      await options.activeConnections!(
        "owner",
        token,
        "scope",
        {
          action: "quality-goal-schedule",
          query: { ...query, sources: [plain] },
        },
        permit,
      ),
    ).toEqual({ state: "denied" });
    lease.readWebBusinessRoleProof.mockResolvedValue({
      kind: "builtin",
      roleKey: "observer",
    });
    expect(
      await options.activeConnections!(
        "owner",
        token,
        "scope",
        { action: "quality-goal-schedule", query },
        permit,
      ),
    ).toEqual({ state: "denied" });
    expect(action).toHaveBeenCalledOnce();
  } finally {
    await runtime.close();
  }
  expect(close).toHaveBeenCalledOnce();
});

test("selected group scheduler admits group realm only with separate declaration", async () => {
  const values = {
    ...env,
    ARRPILOT_DATA_PATH: "/app/data",
    ARRPILOT_BACKUP_PATH: "/app/backups",
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/private/approvals.json",
    ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS: "1",
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER: "1",
    ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULER: "1",
  };
  const source = "arr-11111111-1111-4111-8111-111111111111";
  mock.approval.mockResolvedValue({
    find: (id: string) =>
      id === source ? { baseUrl: "https://fixture.invalid/" } : null,
    admit: vi.fn(),
  });
  const action = vi.fn(async (...args: unknown[]) => {
    void args;
    return { state: "quality-goal", result: { state: "schedule" } };
  });
  mock.active.mockReturnValue(action);
  const close = vi.fn(async () => {});
  const schedule = vi.fn(() => ({
    available: () => true,
    close,
    snapshot: () => ({
      installed: true,
      running: false,
      lastStartedAtMs: null,
      lastFinishedAtMs: null,
      lastDurationMs: null,
      lastOutcome: null,
      nextDueAtMs: null,
    }),
  }));
  const runtime = await assembleProductionWebRuntime(values, undefined, {
    scheduleQualityGoals: schedule,
  });
  try {
    expect(mock.acquire).toHaveBeenLastCalledWith(
      "/fixture/database",
      "production",
      true,
    );
    expect(schedule).toHaveBeenCalledWith(expect.any(Function), 60000);
    const options = mock.routes.mock.calls[0]![0] as Parameters<
      typeof createLocalWebLoginRoutes
    >[0];
    const permit = {
      signal: new AbortController().signal,
      stillSignedIn: async () => true,
      selectionScope: "scope",
    };
    const query = {
      goalId: "00000000-0000-4000-8000-000000000001",
      sources: [source],
    };
    lease.readWebBusinessRoleProof.mockResolvedValue({
      kind: "builtin",
      roleKey: "user",
    });
    expect(
      await options.activeConnections!(
        "owner",
        token,
        "scope",
        { action: "quality-goal-schedule", query },
        permit,
      ),
    ).toMatchObject({ state: "quality-goal" });
    expect(action.mock.calls[0]?.[4]).toMatchObject({
      productionGroupGoals: true,
    });
    lease.readWebBusinessRoleProof.mockResolvedValue({
      kind: "builtin",
      roleKey: "observer",
    });
    expect(
      await options.activeConnections!(
        "owner",
        token,
        "scope",
        { action: "quality-goal-schedule", query },
        permit,
      ),
    ).toEqual({ state: "denied" });
  } finally {
    await runtime.close();
  }
});

test("production named series preview grants exact HTTPS built-in role only", async () => {
  const source = "arr-11111111-1111-4111-8111-111111111111",
    plain = "arr-22222222-2222-4222-8222-222222222222";
  const values = {
    ...env,
    ARRPILOT_DATA_PATH: "/app/data",
    ARRPILOT_BACKUP_PATH: "/app/backups",
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/private/approvals.json",
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES: "1",
  };
  mock.approval.mockResolvedValue({
    find: (id: string) =>
      id === source
        ? { baseUrl: "https://fixture.invalid/" }
        : id === plain
          ? { baseUrl: "http://fixture.invalid/", allowPlainHttp: true }
          : null,
    admit: vi.fn(),
  });
  const action = vi.fn(async (...args: unknown[]) => {
    void args;
    return { state: "quality-goal", result: { state: "observed" } };
  });
  mock.active.mockReturnValue(action);
  const runtime = await assembleProductionWebRuntime(values);
  try {
    const options = mock.routes.mock.calls[0]![0] as Parameters<
      typeof createLocalWebLoginRoutes
    >[0];
    expect(options.productionQualityGoalSeries).toBe(true);
    const permit = {
      signal: new AbortController().signal,
      stillSignedIn: async () => true,
      selectionScope: "scope",
    };
    const input = {
      action: "quality-goal-preview-group" as const,
      query: {
        kind: "sonarr-series" as const,
        source,
        seriesId: 7,
        tvdbId: 42000,
      },
    };
    lease.readWebBusinessRoleProof.mockResolvedValue({
      kind: "builtin",
      roleKey: "user",
    });
    expect(
      await options.activeConnections!("owner", token, "scope", input, permit),
    ).toMatchObject({ state: "quality-goal" });
    expect(action.mock.calls[0]?.[4]).toMatchObject({
      productionSeriesGoals: true,
    });
    expect(action.mock.calls[0]?.[4]).not.toHaveProperty(
      "productionGroupGoals",
    );
    expect(
      await options.activeConnections!(
        "owner",
        token,
        "scope",
        { ...input, query: { ...input.query, source: plain } },
        permit,
      ),
    ).toEqual({ state: "denied" });
    lease.readWebBusinessRoleProof.mockResolvedValue({
      kind: "builtin",
      roleKey: "observer",
    });
    expect(
      await options.activeConnections!("owner", token, "scope", input, permit),
    ).toEqual({ state: "denied" });
    expect(action).toHaveBeenCalledOnce();
  } finally {
    await runtime.close();
  }
});

test("production named Radarr reference preview preserves built-in HTTPS isolation and independent flags", async () => {
  const source = "arr-11111111-1111-4111-8111-111111111111",
    plain = "arr-22222222-2222-4222-8222-222222222222";
  const values = {
    ...env,
    ARRPILOT_DATA_PATH: "/app/data",
    ARRPILOT_BACKUP_PATH: "/app/backups",
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/private/approvals.json",
    ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES: "1",
  };
  mock.approval.mockResolvedValue({
    find: (id: string) =>
      id === source
        ? { baseUrl: "https://fixture.invalid/" }
        : id === plain
          ? { baseUrl: "http://fixture.invalid/", allowPlainHttp: true }
          : null,
    admit: vi.fn(),
  });
  const action = vi.fn(async (...args: unknown[]) => {
    void args;
    return { state: "quality-goal", result: { state: "observed" } };
  });
  mock.active.mockReturnValue(action);
  const runtime = await assembleProductionWebRuntime(values);
  try {
    const options = mock.routes.mock.calls[0]![0] as Parameters<
      typeof createLocalWebLoginRoutes
    >[0];
    expect(options.productionQualityGoalFilmReferences).toBe(true);
    const permit = {
      signal: new AbortController().signal,
      stillSignedIn: async () => true,
      selectionScope: "scope",
    };
    const input = {
      action: "quality-goal-preview-group" as const,
      query: {
        kind: "radarr-collection" as const,
        source,
        collectionId: 3,
        tmdbId: 777,
      },
    };
    lease.readWebBusinessRoleProof.mockResolvedValue({
      kind: "builtin",
      roleKey: "user",
    });
    expect(
      await options.activeConnections!("owner", token, "scope", input, permit),
    ).toMatchObject({ state: "quality-goal" });
    expect(action.mock.calls[0]?.[4]).toMatchObject({
      productionNamedFilmGoals: true,
    });
    expect(action.mock.calls[0]?.[4]).not.toHaveProperty(
      "productionSeriesGoals",
    );
    expect(action.mock.calls[0]?.[4]).not.toHaveProperty(
      "productionGroupGoals",
    );
    expect(
      await options.activeConnections!(
        "owner",
        token,
        "scope",
        { ...input, query: { ...input.query, source: plain } },
        permit,
      ),
    ).toEqual({ state: "denied" });
    lease.readWebBusinessRoleProof.mockResolvedValue({
      kind: "builtin",
      roleKey: "observer",
    });
    expect(
      await options.activeConnections!("owner", token, "scope", input, permit),
    ).toEqual({ state: "denied" });
    expect(action).toHaveBeenCalledOnce();
  } finally {
    await runtime.close();
  }
});

test("aggregate scheduler uses distinct trusted realm and exact built-in HTTPS gate", async () => {
  const source = "arr-11111111-1111-4111-8111-111111111111",
    plain = "arr-22222222-2222-4222-8222-222222222222";
  const values = {
    ...env,
    ARRPILOT_DATA_PATH: "/app/data",
    ARRPILOT_BACKUP_PATH: "/app/backups",
    ARRPILOT_SOURCE_APPROVAL_FILE: "/run/private/approvals.json",
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES: "1",
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATES: "1",
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER: "1",
    ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER: "1",
    ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATE_SCHEDULER: "1",
  };
  mock.approval.mockResolvedValue({
    find: (id: string) =>
      id === source
        ? { baseUrl: "https://fixture.invalid/" }
        : id === plain
          ? { baseUrl: "http://fixture.invalid/", allowPlainHttp: true }
          : null,
    admit: vi.fn(),
  });
  const action = vi.fn(async (...args: unknown[]) => {
    void args;
    return { state: "quality-goal", result: { state: "schedule" } };
  });
  mock.active.mockReturnValue(action);
  const close = vi.fn(async () => {});
  const schedule = vi.fn(() => ({
    available: () => true,
    close,
    snapshot: () => ({
      installed: true,
      running: false,
      lastStartedAtMs: null,
      lastFinishedAtMs: null,
      lastDurationMs: null,
      lastOutcome: null,
      nextDueAtMs: null,
    }),
  }));
  const runtime = await assembleProductionWebRuntime(values, undefined, {
    scheduleQualityGoals: schedule,
  });
  try {
    expect(mock.acquire).toHaveBeenLastCalledWith(
      "/fixture/database",
      "production",
      false,
      { series: true, films: false, aggregates: true },
    );
    const options = mock.routes.mock.calls[0]![0] as Parameters<
      typeof createLocalWebLoginRoutes
    >[0];
    const permit = {
      signal: new AbortController().signal,
      stillSignedIn: async () => true,
      selectionScope: "scope",
    };
    const query = {
      goalId: "00000000-0000-4000-8000-000000000001",
      sources: [source],
    };
    lease.readWebBusinessRoleProof.mockResolvedValue({
      kind: "builtin",
      roleKey: "user",
    });
    expect(
      await options.activeConnections!(
        "owner",
        token,
        "scope",
        { action: "quality-goal-schedule", query },
        permit,
      ),
    ).toMatchObject({ state: "quality-goal" });
    expect(action.mock.calls[0]?.[4]).toMatchObject({
      productionSeriesAggregateGoals: true,
      productionSeriesAggregateGoalSchedules: true,
      productionNamedGoalSchedules: true,
    });
    expect(action.mock.calls[0]?.[4]).not.toHaveProperty(
      "productionGroupGoals",
    );
    expect(
      await options.activeConnections!(
        "owner",
        token,
        "scope",
        {
          action: "quality-goal-schedule",
          query: { ...query, sources: [plain] },
        },
        permit,
      ),
    ).toEqual({ state: "denied" });
    lease.readWebBusinessRoleProof.mockResolvedValue({
      kind: "builtin",
      roleKey: "observer",
    });
    expect(
      await options.activeConnections!(
        "owner",
        token,
        "scope",
        { action: "quality-goal-schedule", query },
        permit,
      ),
    ).toEqual({ state: "denied" });
    expect(action).toHaveBeenCalledOnce();
  } finally {
    await runtime.close();
  }
  expect(close).toHaveBeenCalledOnce();
});
