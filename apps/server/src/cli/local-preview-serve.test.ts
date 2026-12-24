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
