import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { get as httpGet } from "node:http";
import { once } from "node:events";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createWebSessionToken } from "@arrpilot/security";
import { beforeEach, expect, test, vi } from "vitest";
import { createWebLoginChallengeToken } from "../application/web-login-challenge-token.js";
import { runLocalPreviewServe } from "./local-preview-serve.js";

const service = vi.hoisted(() => ({
  acquire: vi.fn(),
  key: vi.fn(),
  bundle: vi.fn(),
  login: vi.fn(),
  resolve: vi.fn(),
  release: vi.fn(),
  retention: vi.fn(),
  accountSecurity: vi.fn(),
  accountDirectory: vi.fn(),
  close: vi.fn(),
  begin: vi.fn(),
  cancel: vi.fn(),
  complete: vi.fn(),
}));
vi.mock("@arrpilot/database", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@arrpilot/database")>()),
  acquireStartupDatabase: service.acquire,
}));
vi.mock("../infrastructure/external-encryption-key.js", () => ({
  loadExternalSecretEnvelope: service.key,
}));
vi.mock("../infrastructure/local-web-preview-bundle.js", () => ({
  loadLocalWebPreviewBundle: service.bundle,
}));
vi.mock("../application/private-web-login.js", () => ({
  createPrivateWebLogin: service.login,
}));
vi.mock("../application/resolve-web-session.js", () => ({
  resolveWebSession: service.resolve,
}));

beforeEach(() => {
  vi.resetAllMocks();
  service.bundle.mockResolvedValue({
    html: '<div id="root" data-packaged-preview></div>',
    assets: new Map(),
  });
  service.key.mockResolvedValue({ open: vi.fn() });
  service.acquire.mockResolvedValue({
    status: "verified",
    release: service.release,
    maintainNotificationRetention: service.retention.mockResolvedValue(0),
    readAccountSecurityNotifications: service.accountSecurity.mockResolvedValue(
      { count: 0, truncated: false, items: [] },
    ),
    readLocalAccountDirectory: service.accountDirectory.mockResolvedValue(null),
    readWebSession: vi.fn(),
  });
  service.login.mockReturnValue({
    beginBrowser: service.begin,
    cancelBrowser: service.cancel,
    completeBrowser: service.complete,
    close: service.close,
  });
  service.resolve.mockResolvedValue({ userId: "fixture-account" });
});

function capture() {
  let announce: (line: string) => void = () => undefined;
  const started = new Promise<string>((resolve) => {
    announce = resolve;
  });
  const stdout = vi.fn((line: string) => announce(line.trim()));
  const stderr = vi.fn();
  return { stdout, stderr, started };
}

test("accepts only sessions issued by its own authenticated preview and releases SQLite", async () => {
  service.begin.mockResolvedValue({
    token: createWebLoginChallengeToken(),
    remainingSeconds: 30,
  });
  const old = createWebSessionToken();
  const fresh = createWebSessionToken();
  service.complete.mockResolvedValue({ token: fresh.token });
  const control = new AbortController();
  const io = capture();
  const task = runLocalPreviewServe("/tmp/fixture.db", {}, io, control.signal);
  try {
    const origin = await Promise.race([
      io.started,
      task.then(() => {
        throw new Error("Expected fixture listener");
      }),
    ]);
    const draw = (path: string, cookie?: string, body?: object) =>
      fetch(origin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined
            ? {}
            : { Origin: origin, "Content-Type": "application/json" }),
        },
        body: body === undefined ? null : JSON.stringify(body),
        redirect: "manual",
        signal: AbortSignal.timeout(4000),
      });
    const denied = await draw("/", "arrpilot-dev-session=" + old.token);
    expect(denied.status).toBe(303);
    await denied.body?.cancel();
    expect(service.resolve).not.toHaveBeenCalled();
    const challenge = await draw("/api/v1/demo/login/password", undefined, {
      email: "fixture@example.invalid",
      password: "A fictitious passphrase",
    });
    const challengeCookie = challenge.headers
      .getSetCookie()
      .at(0)
      ?.split(";")[0];
    const promoted = await draw("/api/v1/demo/login/totp", challengeCookie, {
      code: "123456",
    });
    expect(promoted.status).toBe(204);
    const cookie = promoted.headers
      .getSetCookie()
      .find((part) => part.startsWith("arrpilot-dev-session="))
      ?.split(";")[0];
    const page = await draw("/", cookie);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("data-packaged-preview");
    expect(service.resolve).toHaveBeenCalledWith(
      fresh.token,
      expect.any(Function),
    );
    const securityPath = "/api/v1/private/account-security";
    const deniedHistory = await draw(
      securityPath,
      "arrpilot-dev-session=" + old.token,
    );
    expect(deniedHistory.status).toBe(401);
    await deniedHistory.body?.cancel();
    expect(service.accountSecurity).not.toHaveBeenCalled();
    const authorized = await draw(securityPath, cookie);
    expect(authorized.status).toBe(200);
    expect(await authorized.json()).toEqual({
      count: 0,
      truncated: false,
      items: [],
    });
    expect(service.accountSecurity).toHaveBeenCalledWith(
      "fixture-account",
      expect.any(Uint8Array),
    );
    service.accountSecurity.mockResolvedValueOnce({
      count: 0,
      truncated: false,
      items: [],
      privateIdentity: "must not escape",
    });
    const malformed = await draw(securityPath, cookie);
    expect(malformed.status).toBe(503);
    expect(await malformed.text()).not.toContain("must not escape");
    const directoryPath = "/api/v1/admin/accounts?page=1";
    expect(
      (await draw(directoryPath, "arrpilot-dev-session=" + old.token)).status,
    ).toBe(401);
    expect(service.accountDirectory).not.toHaveBeenCalled();
    expect((await draw(directoryPath, cookie)).status).toBe(403);
    service.accountDirectory.mockResolvedValueOnce({
      page: 1,
      total: 1,
      items: [
        {
          email: "admin@fixture.invalid",
          role: "administrator",
          builtinRole: true,
          active: true,
          mfa: "confirmed",
          self: true,
        },
      ],
    });
    const accountList = await draw(directoryPath, cookie);
    expect(accountList.status).toBe(200);
    expect(await accountList.json()).toEqual({
      page: 1,
      total: 1,
      items: [
        {
          email: "admin@fixture.invalid",
          role: "administrator",
          builtinRole: true,
          active: true,
          mfa: "confirmed",
          self: true,
        },
      ],
    });
    expect(service.accountDirectory).toHaveBeenCalledWith(
      "fixture-account",
      expect.any(Uint8Array),
      1,
    );
    service.accountDirectory.mockResolvedValueOnce({
      page: 1,
      total: 1,
      items: [
        {
          email: "admin@fixture.invalid",
          role: "administrator",
          builtinRole: true,
          active: true,
          mfa: "confirmed",
          self: true,
          hash: "must not escape",
        },
      ],
    });
    const malformedDirectory = await draw(directoryPath, cookie);
    expect(malformedDirectory.status).toBe(503);
    expect(await malformedDirectory.text()).not.toContain("must not escape");
    expect((await draw("/api/v1/admin/accounts?page=0", cookie)).status).toBe(
      400,
    );
  } finally {
    control.abort();
    expect(await task).toBe(0);
    old.digest.fill(0);
    fresh.digest.fill(0);
  }
  expect(service.close).toHaveBeenCalledOnce();
  expect(service.release).toHaveBeenCalledOnce();
  expect(service.retention).toHaveBeenCalledOnce();
  expect(io.stderr).not.toHaveBeenCalled();
});

test("fixed service loopback port keeps login and health admission and shuts down without losing the lease", async () => {
  const reserve = createServer();
  const reserved = once(reserve, "listening");
  reserve.listen(0, "127.0.0.1");
  await reserved;
  const address = reserve.address();
  if (!address || typeof address === "string")
    throw new Error("Missing fixture address");
  const port = address.port;
  const closed = once(reserve, "close");
  reserve.close();
  await closed;

  const control = new AbortController();
  const io = capture();
  const task = runLocalPreviewServe(
    "/tmp/fixture.db",
    {},
    io,
    control.signal,
    "source-setup",
    undefined,
    undefined,
    port,
  );
  try {
    const origin = await Promise.race([
      io.started,
      task.then(() => {
        throw new Error("Expected fixed fixture listener");
      }),
    ]);
    expect(origin).toBe(`http://127.0.0.1:${port}`);
    const health = await fetch(origin + "/health/live");
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: "ok" });
    const forged = await new Promise<number | undefined>((resolve, reject) => {
      const request = httpGet(
        origin + "/health/live",
        {
          headers: { Host: "private-fixture.invalid" },
        },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      );
      request.once("error", reject);
      request.setTimeout(4000, () =>
        request.destroy(new Error("Fixture timeout")),
      );
    });
    expect(forged).toBe(403);
    const login = await fetch(origin + "/", { redirect: "manual" });
    expect(login.status).toBe(303);
    await login.body?.cancel();
    const unauthenticated = await fetch(
      origin + "/api/v1/demo/instance-drafts",
    );
    expect(unauthenticated.status).toBe(401);
    await unauthenticated.body?.cancel();
    expect(service.resolve).not.toHaveBeenCalled();
  } finally {
    control.abort();
    expect(await task).toBe(0);
  }
  expect(service.release).toHaveBeenCalledOnce();
  expect(service.close).toHaveBeenCalledOnce();
  await expect(fetch(`http://127.0.0.1:${port}/health/live`)).rejects.toThrow();
});

test("occupied or invalid fixed Web service ports fail closed without taking over another listener", async () => {
  const existing = createServer();
  const started = once(existing, "listening");
  existing.listen(0, "127.0.0.1");
  await started;
  const address = existing.address();
  if (!address || typeof address === "string")
    throw new Error("Missing fixture address");
  try {
    const io = capture();
    expect(
      await runLocalPreviewServe(
        "/tmp/fixture.db",
        {},
        io,
        undefined,
        "source-setup",
        undefined,
        undefined,
        address.port,
      ),
    ).toBe(1);
    expect(existing.listening).toBe(true);
    expect(io.stdout).not.toHaveBeenCalled();
    expect(service.release).toHaveBeenCalledOnce();
    expect(service.close).toHaveBeenCalledOnce();
    service.acquire.mockClear();
    for (const [mode, port] of [
      ["preview", address.port],
      ["source-setup", 0],
      ["source-setup", 1023],
      ["source-setup", 65536],
    ] as const) {
      expect(
        await runLocalPreviewServe(
          "/tmp/fixture.db",
          {},
          io,
          undefined,
          mode,
          undefined,
          undefined,
          port,
        ),
      ).toBe(2);
    }
    expect(service.acquire).not.toHaveBeenCalled();
    expect(io.stderr.mock.calls.flat().join(" ")).not.toContain("EADDRINUSE");
  } finally {
    const closed = once(existing, "close");
    existing.close();
    await closed;
  }
});

test("does not start for a missing asset, busy installation or abandoned trigger", async () => {
  const absent = capture();
  service.bundle.mockRejectedValueOnce(new Error("/do-not-show-the-path"));
  expect(await runLocalPreviewServe("/tmp/fixture.db", {}, absent)).toBe(1);
  expect(absent.stdout).not.toHaveBeenCalled();
  expect(absent.stderr.mock.calls.flat().join("")).not.toContain(
    "/do-not-show-the-path",
  );
  expect(service.acquire).not.toHaveBeenCalled();

  const busy = capture();
  service.acquire.mockResolvedValueOnce({ status: "blocked" });
  expect(await runLocalPreviewServe("/tmp/fixture.db", {}, busy)).toBe(1);
  expect(busy.stdout).not.toHaveBeenCalled();
  expect(service.login).not.toHaveBeenCalled();

  const stopped = capture();
  expect(
    await runLocalPreviewServe(
      "/tmp/fixture.db",
      {},
      stopped,
      AbortSignal.abort(),
    ),
  ).toBe(0);
  expect(stopped.stdout).not.toHaveBeenCalled();
});

test("a failed terminal write closes the listener and releases the lease", async () => {
  const io = {
    stdout: () => {
      throw new Error("fixture terminal failure");
    },
    stderr: vi.fn(),
  };
  expect(await runLocalPreviewServe("/tmp/fixture.db", {}, io)).toBe(1);
  expect(service.release).toHaveBeenCalledOnce();
  expect(service.close).toHaveBeenCalledOnce();
  expect(io.stderr.mock.calls.flat().join("")).not.toContain(
    "fixture terminal failure",
  );
});

test("calendar collection flag cannot activate a source without the private active mode and pinned approval", async () => {
  const io = capture();
  expect(
    await runLocalPreviewServe(
      "/tmp/fixture.db",
      { ARRPILOT_CALENDAR_MONITOR: "1" },
      io,
    ),
  ).toBe(2);
  expect(io.stderr).toHaveBeenCalledWith(
    expect.stringContaining("Calendar monitoring requires"),
  );
  expect(service.acquire).not.toHaveBeenCalled();
});

test("incoming webhook opt-in is rejected without pinned active sources and independent polling", async () => {
  const output = capture();
  expect(
    await runLocalPreviewServe(
      "/tmp/fixture.db",
      { ARRPILOT_ARR_WEBHOOKS: "1" },
      output,
    ),
  ).toBe(2);
  expect(output.stderr).toHaveBeenCalledWith(
    expect.stringContaining("independent health polling"),
  );
  expect(service.acquire).not.toHaveBeenCalled();
});

test("trusted grab qualification cannot start a listener without explicitly active pinned local sources", async () => {
  const io = capture();
  for (const [mode, env] of [
    ["preview", {}],
    ["source-setup", {}],
    ["source-setup", { ARRPILOT_ACTIVE_LOCAL_SOURCES: "1" }],
  ] as const) {
    expect(
      await runLocalPreviewServe(
        "/tmp/fixture.db",
        env,
        io,
        undefined,
        mode,
        undefined,
        { available: () => true },
      ),
    ).toBe(2);
  }
  expect(io.stderr).toHaveBeenLastCalledWith(
    expect.stringContaining(
      "Release grab qualification requires active pinned local sources",
    ),
  );
  expect(io.stdout).not.toHaveBeenCalled();
  expect(service.acquire).not.toHaveBeenCalled();
});

test("opt-in local source listener admits vendor Test only with the current source activation, no session or external read", async () => {
  const folder = await mkdtemp(
    join(tmpdir(), "arrpilot-private-webhook-test-"),
  );
  const file = join(folder, "pins.json"),
    sourceId = "arr-11111111-2222-4333-8444-555555555555",
    activationId = "11111111-2222-4333-8444-555555555555",
    secret = "ab".repeat(32);
  const read = vi.fn(async () => ({
    sourceId,
    activationId,
    actorId: "fixture-admin",
    kind: "radarr",
    version: "7.0.3.10918",
  }));
  service.acquire.mockResolvedValue({
    status: "verified",
    release: service.release,
    readWebSession: vi.fn(),
    readHealthCollectorBinding: read,
    listHealthCollectorSources: vi.fn(async () => []),
  });
  await writeFile(
    file,
    JSON.stringify({
      version: 1,
      sources: [
        {
          draftId: sourceId,
          baseUrl: "https://fixture.invalid/",
          address: "192.168.10.2",
          keySha256: "cd".repeat(32),
          webhook: {
            activationId,
            secretSha256: createHash("sha256").update(secret).digest("hex"),
          },
        },
      ],
    }),
    { mode: 0o600 },
  );
  const control = new AbortController(),
    io = capture();
  const task = runLocalPreviewServe(
    "/tmp/fixture.db",
    {
      ARRPILOT_ACTIVE_LOCAL_SOURCES: "1",
      ARRPILOT_HEALTH_MONITOR: "1",
      ARRPILOT_ARR_WEBHOOKS: "1",
      ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: file,
    },
    io,
    control.signal,
    "source-setup",
  );
  try {
    const origin = await Promise.race([
      io.started,
      task.then(() => {
        throw Error("listener did not start");
      }),
    ]);
    const send = (token: string) =>
      fetch(origin + "/arrpilot/webhook/arr/" + sourceId, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-ArrPilot-Webhook-Secret": token,
        },
        body: JSON.stringify({ eventType: "Test", movie: { id: 1 } }),
      });
    expect((await send(secret)).status).toBe(204);
    expect((await send("00".repeat(32))).status).toBe(401);
    read.mockResolvedValue({
      ...(await read()),
      activationId: "22222222-2222-4222-8222-222222222222",
    });
    expect((await send(secret)).status).toBe(401);
    expect(service.resolve).not.toHaveBeenCalled();
    expect(io.stdout.mock.calls.flat().join("")).not.toContain(secret);
  } finally {
    control.abort();
    await task;
    await rm(folder, { recursive: true, force: true });
  }
  expect(service.release).toHaveBeenCalledOnce();
});

test("download monitor rejects opt-in without active pinned local sources, independently of webhook flag", async () => {
  const output = capture();
  expect(
    await runLocalPreviewServe(
      "/tmp/fixture.db",
      { ARRPILOT_DOWNLOAD_MONITOR: "1" },
      output,
    ),
  ).toBe(2);
  expect(output.stderr).toHaveBeenCalledWith(
    expect.stringContaining(
      "Download monitoring requires active pinned local sources",
    ),
  );
  expect(service.acquire).not.toHaveBeenCalled();
});

test("invalid configurable stagnation threshold is rejected before opening lease", async () => {
  const output = capture();
  expect(
    await runLocalPreviewServe(
      "/tmp/fixture.db",
      {
        ARRPILOT_DOWNLOAD_MONITOR: "1",
        ARRPILOT_DOWNLOAD_STAGNATION_MINUTES: "0",
      },
      output,
    ),
  ).toBe(2);
  expect(output.stderr).toHaveBeenCalledWith(
    expect.stringContaining("1–1440 minutes"),
  );
  expect(service.acquire).not.toHaveBeenCalled();
});

test("daily library growth opt-in requires active pinned local sources before opening lease", async () => {
  const output = capture();
  expect(
    await runLocalPreviewServe(
      "/tmp/fixture.db",
      { ARRPILOT_LIBRARY_GROWTH: "1" },
      output,
    ),
  ).toBe(2);
  expect(output.stderr).toHaveBeenCalledWith(
    expect.stringContaining(
      "Library growth recording requires active pinned local sources",
    ),
  );
  expect(service.acquire).not.toHaveBeenCalled();
});

test("periodic personal goals require explicit active pinned sources before opening lease", async () => {
  const output = capture();
  expect(
    await runLocalPreviewServe(
      "/tmp/fixture.db",
      { ARRPILOT_QUALITY_GOAL_SCHEDULER: "1" },
      output,
    ),
  ).toBe(2);
  expect(output.stderr).toHaveBeenCalledWith(
    expect.stringContaining(
      "Personal quality goal evaluation requires explicitly active pinned local sources",
    ),
  );
  expect(service.acquire).not.toHaveBeenCalled();
});
