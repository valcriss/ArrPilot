import { createSecretKey } from "node:crypto";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { expect, test, vi } from "vitest";
import { createWebAuthCookies } from "./web-auth-cookies.js";
import { createLocalWebLoginRoutes } from "./local-web-login-routes.js";

const origin = "https://arrpilot.example.com";
const secretKey = createSecretKey(Buffer.alloc(32, 7));
const trustedEdge = {
  origin,
  proxyAddresses: ["127.0.0.1"],
  cookieBindingKey: secretKey,
};
const challenge = "wc1_" + "A".repeat(43);
const token = "ws1_" + "A".repeat(43);

test("trusted Web transport refuses demonstration capabilities and requires durable signed logout", () => {
  const base = {
    port: 8080,
    trustedEdge,
    login: {
      beginBrowser: async () => null,
      completeBrowser: async () => null,
      cancelBrowser: async () => {},
    },
    resolveSession: async () => null,
  };
  expect(() => createLocalWebLoginRoutes(base)).toThrow(
    "Unqualified Web capability",
  );
  expect(() =>
    createLocalWebLoginRoutes({
      ...base,
      revokeSession: async () => true,
      readSeries: () => ({ series: [] }),
    }),
  ).toThrow("Unqualified Web capability");
  expect(() =>
    createLocalWebLoginRoutes({
      ...base,
      revokeSession: async () => true,
      fixtureDraftMembers: [],
    }),
  ).toThrow("Unqualified Web capability");
});

test("trusted edge gates every Web request except exact local health probes and uses bound cookies and logout", async () => {
  let routes: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer((req, res) => void routes(req, res)).listen(
    0,
    "127.0.0.1",
  );
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing test listener");
    const port = address.port;
    let active = true;
    const begin = vi.fn(async () => ({
      token: challenge,
      remainingSeconds: 90,
    }));
    const complete = vi.fn(async () => ({ token }));
    const revoke = vi.fn(async () => {
      active = false;
      return true;
    });
    const activeConnections = vi.fn(async () => ({
      state: "listed" as const,
      items: [],
      truncated: false,
    }));
    const createBound = vi.fn(async () => ({
      id: "arr-11111111-1111-4111-8111-111111111111",
      kind: "radarr" as const,
      name: "Fixture",
      state: "draft" as const,
      hasApiKey: false,
    }));
    routes = createLocalWebLoginRoutes({
      port,
      trustedEdge,
      login: {
        beginBrowser: begin,
        completeBrowser: complete,
        cancelBrowser: async () => {},
      },
      resolveSession: async (supplied) =>
        active && supplied === token ? { userId: "owner" } : null,
      revokeSession: revoke,
      privateReadiness: async () => true,
      privateSourceSetup: true,
      activeConnections,
      drafts: {
        list: async () => ({ items: [], truncated: false }),
        create: async () => null,
        createBound,
      },
    });
    function send(
      path: string,
      {
        edge = true,
        method = "GET",
        body,
        headers,
      }: {
        edge?: boolean;
        method?: string;
        body?: unknown;
        headers?: Record<string, string>;
      } = {},
    ) {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const peer = edge
        ? {
            Host: "arrpilot.example.com",
            "X-Forwarded-Proto": "https",
            "X-Forwarded-For": "203.0.113.12",
          }
        : { Host: "127.0.0.1:" + port };
      return new Promise<{ status: number; body: string; cookies: string[] }>(
        (resolve, reject) => {
          const req = request(
            {
              host: "127.0.0.1",
              port,
              path,
              method,
              headers: {
                ...peer,
                ...(payload === undefined
                  ? {}
                  : {
                      "Content-Type": "application/json",
                      "Content-Length": Buffer.byteLength(payload).toString(),
                      Origin: origin,
                      "Sec-Fetch-Site": "same-origin",
                    }),
                ...headers,
              },
            },
            (res) => {
              const parts: Buffer[] = [];
              res.on("data", (part) => parts.push(part));
              res.on("end", () =>
                resolve({
                  status: res.statusCode!,
                  body: Buffer.concat(parts).toString(),
                  cookies: res.headers["set-cookie"] ?? [],
                }),
              );
            },
          );
          req.on("error", reject);
          req.end(payload);
        },
      );
    }
    expect((await send("/login", { edge: false })).status).toBe(403);
    expect((await send("/health/live", { edge: false })).status).toBe(200);
    expect((await send("/health/ready", { edge: false })).status).toBe(200);
    expect((await send("/health/live?x=1", { edge: false })).status).toBe(403);
    const login = await send("/login");
    expect(login.status).toBe(200);
    expect(login.body).toContain("Connexion sécurisée");
    expect(login.body).not.toContain("données fictives");
    const credentials = {
      email: "fixture@example.test",
      password: "A fixture passphrase",
    };
    const path = "/api/v1/demo/login/";
    expect(
      (
        await send(path + "password", {
          method: "POST",
          body: credentials,
          headers: { Origin: "https://other.invalid" },
        })
      ).status,
    ).toBe(403);
    expect(begin).not.toHaveBeenCalled();
    const first = await send(path + "password", {
      method: "POST",
      body: credentials,
    });
    expect(first.status).toBe(204);
    expect(first.cookies[0]).toContain("__Host-arrpilot-challenge=");
    expect(first.cookies[0]).toContain("Secure");
    expect(begin).toHaveBeenCalledWith({
      peerIp: "203.0.113.12",
      ...credentials,
    });
    const cookie = first.cookies[0]!.split(";")[0]!;
    const confirmed = await send(path + "totp", {
      method: "POST",
      body: { code: "123456" },
      headers: { Cookie: cookie },
    });
    expect(confirmed.status).toBe(204);
    const signed = confirmed.cookies.find((value) =>
      value.startsWith("__Host-arrpilot-session="),
    )!;
    expect(signed).toContain("Secure");
    expect(signed).toContain("HttpOnly");
    const auth = signed.split(";")[0]!;
    expect(
      (await send("/api/v1/demo/session", { headers: { Cookie: auth } }))
        .status,
    ).toBe(204);
    expect(
      (
        await send("/api/v1/demo/session", {
          edge: false,
          headers: { Cookie: auth },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await send("/api/v1/local/calendar-feed/" + "A".repeat(43) + ".ics", {
          headers: { Cookie: auth },
        })
      ).status,
    ).toBe(404);
    const listed = await send("/api/v1/demo/instance-drafts", {
      headers: { Cookie: auth },
    });
    expect(listed.status).toBe(200);
    const csrf = JSON.parse(listed.body).csrf as string;
    const action = "/api/v1/local/active-arr-connections";
    expect(
      (
        await send(action, {
          method: "POST",
          body: { action: "list" },
          headers: { Cookie: auth },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await send(action, {
          method: "POST",
          body: { action: "calendar-subscriptions-list" },
          headers: { Cookie: auth, "X-ArrPilot-Csrf": csrf },
        })
      ).status,
    ).toBe(404);
    expect(activeConnections).not.toHaveBeenCalled();
    expect(
      (
        await send(action, {
          method: "POST",
          body: { action: "list" },
          headers: { Cookie: auth, "X-ArrPilot-Csrf": csrf },
        })
      ).status,
    ).toBe(200);
    expect(activeConnections).toHaveBeenCalledOnce();
    const created = await send("/api/v1/demo/instance-drafts", {
      method: "POST",
      body: { kind: "radarr", name: "Fixture" },
      headers: { Cookie: auth, "X-ArrPilot-Csrf": csrf },
    });
    expect(created.status).toBe(201);
    expect(createBound).toHaveBeenCalledWith(
      "owner",
      { kind: "radarr", name: "Fixture" },
      expect.any(Uint8Array),
    );
    const logout = await send("/api/v1/session/logout", {
      method: "POST",
      body: {},
      headers: { Cookie: auth },
    });
    expect(logout.status).toBe(204);
    expect(logout.cookies.every((value) => value.includes("Max-Age=0"))).toBe(
      true,
    );
    expect(revoke).toHaveBeenCalledExactlyOnceWith(token, "owner");
    expect(
      (await send("/api/v1/demo/session", { headers: { Cookie: auth } }))
        .status,
    ).toBe(401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("production session activity is separately admitted and the cookie uses only persisted lifetime", async () => {
  let routes: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer((req, res) => void routes(req, res)).listen(
    0,
    "127.0.0.1",
  );
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw Error("fixture");
    const port = address.port;
    const touch = vi.fn(async () => true),
      lifetime = vi.fn<() => Promise<number | null>>(async () => 2591999);
    const begin = vi.fn(async () => ({
      token: challenge,
      remainingSeconds: 90,
    }));
    let active = true;
    routes = createLocalWebLoginRoutes({
      port,
      trustedEdge,
      login: {
        beginBrowser: begin,
        completeBrowser: async () => ({ token }),
        completeRecoveryBrowser: async () => ({ token }),
        cancelBrowser: async () => {},
      },
      resolveSession: async (supplied) =>
        active && supplied === token ? { userId: "owner" } : null,
      isSessionIssued: () => true,
      revokeSession: async () => true,
      readSessionCookieLifetime: lifetime,
      touchLocalWebSession: touch,
    });
    function send(
      path: string,
      body?: unknown,
      cookie?: string,
      requestOrigin = origin,
    ) {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      return new Promise<{ status: number; cookies: string[] }>(
        (resolve, reject) => {
          const req = request(
            {
              host: "127.0.0.1",
              port,
              path,
              method: payload === undefined ? "GET" : "POST",
              headers: {
                Host: "arrpilot.example.com",
                "X-Forwarded-Proto": "https",
                "X-Forwarded-For": "203.0.113.12",
                ...(payload !== undefined
                  ? {
                      "Content-Type": "application/json",
                      "Content-Length": Buffer.byteLength(payload),
                      Origin: requestOrigin,
                      "Sec-Fetch-Site": "same-origin",
                    }
                  : {}),
                ...(cookie ? { Cookie: cookie } : {}),
              },
            },
            (res) => {
              res.resume();
              res.on("end", () =>
                resolve({
                  status: res.statusCode!,
                  cookies: res.headers["set-cookie"] ?? [],
                }),
              );
            },
          );
          req.on("error", reject);
          req.end(payload);
        },
      );
    }
    const p = await send("/api/v1/demo/login/password", {
      email: "fixture@example.invalid",
      password: "A fictitious passphrase",
      prolonged: true,
    });
    expect(p.status).toBe(204);
    expect(begin).toHaveBeenCalledWith({
      peerIp: "203.0.113.12",
      email: "fixture@example.invalid",
      password: "A fictitious passphrase",
      prolonged: true,
    });
    const boundChallenge = p.cookies[0]!.split(";")[0]!;
    const completed = await send(
      "/api/v1/demo/login/totp",
      { code: "123456" },
      boundChallenge,
    );
    expect(completed.status).toBe(204);
    expect(completed.cookies.some((c) => c.includes("Max-Age=2591999"))).toBe(
      true,
    );
    const auth = completed.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))!
      .split(";")[0]!;
    const activity = "/api/v1/private/web-session/activity";
    expect((await send(activity, {}, undefined)).status).toBe(401);
    expect(
      (await send(activity, {}, auth, "https://wrong.invalid")).status,
    ).toBe(403);
    expect((await send(activity, undefined, auth)).status).toBe(403);
    expect((await send(activity, { unexpected: true }, auth)).status).toBe(400);
    expect(touch).not.toHaveBeenCalled();
    expect((await send(activity, {}, auth)).status).toBe(204);
    expect(touch).toHaveBeenCalledOnce();
    touch.mockResolvedValueOnce(false);
    expect((await send(activity, {}, auth)).status).toBe(401);
    active = false;
    expect((await send(activity, {}, auth)).status).toBe(401);
    lifetime.mockResolvedValueOnce(null);
    expect(
      (
        await send(
          "/api/v1/demo/login/totp",
          { code: "123456" },
          boundChallenge,
        )
      ).status,
    ).toBe(503);
    lifetime.mockResolvedValueOnce(2592001);
    expect(
      (
        await send(
          "/api/v1/demo/login/totp",
          { code: "123456" },
          boundChallenge,
        )
      ).status,
    ).toBe(503);
    expect(touch).toHaveBeenCalledTimes(2);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("owner password change uses only admitted identity and expires both cookies after commit", async () => {
  let routes: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer((req, res) => void routes(req, res)).listen(
    0,
    "127.0.0.1",
  );
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw Error("fixture");
    const port = address.port;
    let active = true;
    const change = vi.fn(async () => {
      active = false;
      return true;
    });
    routes = createLocalWebLoginRoutes({
      port,
      trustedEdge,
      login: {
        beginBrowser: async () => null,
        completeBrowser: async () => null,
        cancelBrowser: async () => {},
      },
      resolveSession: async (supplied) =>
        active && supplied === token ? { userId: "owner" } : null,
      isSessionIssued: () => true,
      revokeSession: async () => true,
      changeOwnWebPassword: change,
    });
    const cookie = createWebAuthCookies("production", secretKey)
      .set("session", token, 900)
      .split(";")[0]!;
    const path = "/api/v1/private/account/password";
    const body = {
      current: "A fictitious current password",
      next: "A fictitious new password",
      repeat: "A fictitious new password",
      code: "123456",
    };
    function send(payload?: unknown, c?: string, requestOrigin = origin) {
      const encoded =
        payload === undefined ? undefined : JSON.stringify(payload);
      return new Promise<{ status: number; cookies: string[] }>(
        (resolve, reject) => {
          const req = request(
            {
              host: "127.0.0.1",
              port,
              path,
              method: encoded === undefined ? "GET" : "POST",
              headers: {
                Host: "arrpilot.example.com",
                "X-Forwarded-Proto": "https",
                "X-Forwarded-For": "203.0.113.12",
                ...(encoded === undefined
                  ? {}
                  : {
                      "Content-Type": "application/json",
                      "Content-Length": Buffer.byteLength(encoded),
                      Origin: requestOrigin,
                      "Sec-Fetch-Site": "same-origin",
                    }),
                ...(c ? { Cookie: c } : {}),
              },
            },
            (res) => {
              res.resume();
              res.on("end", () =>
                resolve({
                  status: res.statusCode!,
                  cookies: res.headers["set-cookie"] ?? [],
                }),
              );
            },
          );
          req.on("error", reject);
          req.end(encoded);
        },
      );
    }
    expect((await send(undefined, cookie)).status).toBe(403);
    expect((await send(body, undefined)).status).toBe(401);
    expect((await send(body, cookie, "https://wrong.invalid")).status).toBe(
      403,
    );
    expect((await send({ ...body, actor: "another" }, cookie)).status).toBe(
      400,
    );
    expect(change).not.toHaveBeenCalled();
    change.mockResolvedValueOnce(false);
    expect((await send(body, cookie)).status).toBe(401);
    expect(change).toHaveBeenLastCalledWith(
      "203.0.113.12",
      "owner",
      expect.any(Uint8Array),
      body.current,
      body.next,
      body.repeat,
      body.code,
      expect.any(AbortSignal),
    );
    const result = await send(body, cookie);
    expect(result.status).toBe(204);
    expect(result.cookies).toHaveLength(2);
    expect(result.cookies.every((c) => c.includes("Max-Age=0"))).toBe(true);
    expect((await send(body, cookie)).status).toBe(401);
    expect(change).toHaveBeenCalledTimes(2);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
