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

test("passkey Web routes require an admitted owner, strict proof and committed result", async () => {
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
    const passkeyToken = "pk1_" + "A".repeat(43),
      id = "a0000000-0000-4000-8000-000000000001";
    const options = {
      challenge: "AA",
      rp: { name: "ArrPilot", id: "arrpilot.example.com" },
      user: { id: "AA", name: "owner@fixture.invalid", displayName: "Fixture" },
      pubKeyCredParams: [{ type: "public-key" as const, alg: -7 }],
    };
    const requestOptions = {
      challenge: "AA",
      rpId: "arrpilot.example.com",
      allowCredentials: [{ type: "public-key" as const, id: "AA" }],
      userVerification: "required" as const,
    };
    const registration = {
      id: "AA",
      rawId: "AA",
      type: "public-key",
      response: { clientDataJSON: "AA", attestationObject: "AA" },
      clientExtensionResults: {},
    };
    const assertion = {
      id: "AA",
      rawId: "AA",
      type: "public-key",
      response: {
        clientDataJSON: "AA",
        authenticatorData: "AA",
        signature: "AA",
        userHandle: null,
      },
      clientExtensionResults: {},
    };
    let active = true,
      issued = true,
      remaining: number | null = 86400;
    const list = vi.fn(async (): Promise<unknown> => ({ items: [] }));
    const begin = vi.fn(
      async (): Promise<{ token: string; options: typeof options } | null> => ({
        token: passkeyToken,
        options,
      }),
    );
    const cancel = vi.fn();
    const complete = vi.fn(async () => true);
    const revoke = vi.fn(async () => true);
    const beginLogin = vi.fn(
      async (): Promise<typeof requestOptions | null> => requestOptions,
    );
    const completeLogin = vi.fn(
      async (): Promise<{ token: string } | null> => ({ token }),
    );
    routes = createLocalWebLoginRoutes({
      port,
      trustedEdge,
      login: {
        beginBrowser: async () => null,
        completeBrowser: async () => null,
        cancelBrowser: async () => {},
        completeRecoveryBrowser: async () => null,
        beginPasskeyBrowser: beginLogin,
        completePasskeyBrowser: completeLogin,
      },
      resolveSession: async (supplied) =>
        active && supplied === token ? { userId: "owner" } : null,
      isSessionIssued: () => issued,
      revokeSession: async () => true,
      readSessionCookieLifetime: async () => remaining,
      passkeyManagement: { list, begin, cancel, complete, revoke },
    });
    const cookies = createWebAuthCookies("production", secretKey);
    const ownerCookie = cookies.set("session", token, 900).split(";")[0]!;
    const challengeCookie = cookies
      .set("challenge", challenge, 90)
      .split(";")[0]!;
    const endpoint = "/api/v1/private/account/passkeys",
      loginEndpoint = "/api/v1/demo/login/passkey";
    const proof = { password: "A fictitious current password", code: "123456" };
    function send(
      path: string,
      body?: unknown,
      c?: string,
      requestOrigin = origin,
    ) {
      const encoded = body === undefined ? undefined : JSON.stringify(body);
      return new Promise<{ status: number; cookies: string[]; body: string }>(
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
              let body = "";
              res.setEncoding("utf8");
              res.on("data", (chunk) => (body += chunk));
              res.on("end", () =>
                resolve({
                  status: res.statusCode!,
                  cookies: res.headers["set-cookie"] ?? [],
                  body,
                }),
              );
            },
          );
          req.on("error", reject);
          req.end(encoded);
        },
      );
    }
    expect((await send(endpoint, undefined)).status).toBe(401);
    expect((await send(endpoint, {}, ownerCookie)).status).toBe(404);
    issued = false;
    expect((await send(endpoint, undefined, ownerCookie)).status).toBe(401);
    issued = true;
    active = false;
    expect((await send(endpoint, undefined, ownerCookie)).status).toBe(401);
    active = true;
    expect((await send(endpoint, undefined, ownerCookie)).status).toBe(200);
    list.mockResolvedValueOnce({
      items: [{ id, credentialId: "not-exposed" }],
    });
    expect((await send(endpoint, undefined, ownerCookie)).status).toBe(503);
    list.mockImplementationOnce(async () => {
      active = false;
      return { items: [] };
    });
    expect((await send(endpoint, undefined, ownerCookie)).status).toBe(401);
    active = true;
    expect(
      (await send(endpoint + "/begin", undefined, ownerCookie)).status,
    ).toBe(403);
    expect(
      (
        await send(
          endpoint + "/begin",
          proof,
          ownerCookie,
          "https://wrong.invalid",
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await send(
          endpoint + "/begin",
          { ...proof, actor: "another" },
          ownerCookie,
        )
      ).status,
    ).toBe(400);
    expect(begin).not.toHaveBeenCalled();
    begin.mockResolvedValueOnce(null);
    expect((await send(endpoint + "/begin", proof, ownerCookie)).status).toBe(
      401,
    );
    const prepared = await send(endpoint + "/begin", proof, ownerCookie);
    expect(prepared.status).toBe(200);
    expect(JSON.parse(prepared.body)).toEqual({ token: passkeyToken, options });
    expect(begin).toHaveBeenLastCalledWith(
      "203.0.113.12",
      "owner",
      expect.any(Uint8Array),
      proof.password,
      proof.code,
      expect.any(AbortSignal),
    );
    expect(
      (await send(endpoint + "/cancel", { token: "bad" }, ownerCookie)).status,
    ).toBe(400);
    expect(
      (await send(endpoint + "/cancel", { token: passkeyToken }, ownerCookie))
        .status,
    ).toBe(204);
    expect(cancel).toHaveBeenCalledExactlyOnceWith(
      "owner",
      expect.any(Uint8Array),
      passkeyToken,
    );
    expect(
      (
        await send(
          endpoint + "/complete",
          {
            token: passkeyToken,
            response: { ...registration, actor: "other" },
          },
          ownerCookie,
        )
      ).status,
    ).toBe(400);
    complete.mockResolvedValueOnce(false);
    expect(
      (
        await send(
          endpoint + "/complete",
          { token: passkeyToken, response: registration },
          ownerCookie,
        )
      ).status,
    ).toBe(401);
    const done = await send(
      endpoint + "/complete",
      { token: passkeyToken, response: registration },
      ownerCookie,
    );
    expect(done.status).toBe(204);
    expect(done.cookies.every((c) => c.includes("Max-Age=0"))).toBe(true);
    expect(
      (await send(endpoint + "/revoke", { ...proof, id: "bad" }, ownerCookie))
        .status,
    ).toBe(400);
    revoke.mockResolvedValueOnce(false);
    expect(
      (await send(endpoint + "/revoke", { ...proof, id }, ownerCookie)).status,
    ).toBe(401);
    const removed = await send(
      endpoint + "/revoke",
      { ...proof, id },
      ownerCookie,
    );
    expect(removed.status).toBe(204);
    expect(removed.cookies.every((c) => c.includes("Max-Age=0"))).toBe(true);
    expect(revoke).toHaveBeenLastCalledWith(
      "203.0.113.12",
      "owner",
      expect.any(Uint8Array),
      id,
      proof.password,
      proof.code,
      expect.any(AbortSignal),
    );
    expect((await send(loginEndpoint + "/options", {})).status).toBe(401);
    expect(
      (
        await send(
          loginEndpoint + "/options",
          { actor: "owner" },
          challengeCookie,
        )
      ).status,
    ).toBe(400);
    beginLogin.mockResolvedValueOnce(null);
    expect(
      (await send(loginEndpoint + "/options", {}, challengeCookie)).status,
    ).toBe(401);
    expect(
      (await send(loginEndpoint + "/options", {}, challengeCookie)).status,
    ).toBe(200);
    expect(beginLogin).toHaveBeenLastCalledWith("203.0.113.12", challenge);
    expect(
      (
        await send(
          loginEndpoint,
          { ...assertion, actor: "owner" },
          challengeCookie,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await send(
          loginEndpoint,
          assertion,
          challengeCookie,
          "https://wrong.invalid",
        )
      ).status,
    ).toBe(403);
    completeLogin.mockResolvedValueOnce(null);
    expect((await send(loginEndpoint, assertion, challengeCookie)).status).toBe(
      401,
    );
    remaining = null;
    expect((await send(loginEndpoint, assertion, challengeCookie)).status).toBe(
      503,
    );
    remaining = 86400;
    const logged = await send(loginEndpoint, assertion, challengeCookie);
    expect(logged.status).toBe(204);
    expect(logged.cookies.some((c) => c.includes("Max-Age=86400"))).toBe(true);
    expect(completeLogin).toHaveBeenLastCalledWith("203.0.113.12", challenge, {
      ...assertion,
      response: {
        clientDataJSON: "AA",
        authenticatorData: "AA",
        signature: "AA",
      },
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Web recovery code endpoint exposes counts only and requires explicit fresh-proof regeneration", async () => {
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
    let active = true,
      issued = true;
    const generated = Array.from(
      { length: 10 },
      (_, i) => "arc1_" + Buffer.alloc(16, i + 1).toString("base64url"),
    );
    const count = vi.fn(async (): Promise<unknown> => ({ remaining: 9 }));
    const generate = vi.fn(
      async (): Promise<readonly string[] | null> => generated,
    );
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
      isSessionIssued: () => issued,
      revokeSession: async () => true,
      webRecoveryCodeManagement: { count, generate },
    });
    const ownerCookie = createWebAuthCookies("production", secretKey)
      .set("session", token, 900)
      .split(";")[0]!;
    const endpoint = "/api/v1/private/account/recovery-codes",
      proof = {
        password: "A fictitious current password",
        code: "123456",
        confirmed: true,
      };
    function send(
      path: string,
      body?: unknown,
      c?: string,
      requestOrigin = origin,
    ) {
      const encoded = body === undefined ? undefined : JSON.stringify(body);
      return new Promise<{
        status: number;
        body: string;
        cache: string | undefined;
      }>((resolve, reject) => {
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
            let body = "";
            res.setEncoding("utf8");
            res.on("data", (chunk) => (body += chunk));
            res.on("end", () =>
              resolve({
                status: res.statusCode!,
                body,
                cache: res.headers["cache-control"],
              }),
            );
          },
        );
        req.on("error", reject);
        req.end(encoded);
      });
    }
    expect((await send(endpoint)).status).toBe(401);
    expect((await send(endpoint, undefined, ownerCookie)).body).toBe(
      '{"remaining":9}',
    );
    count.mockResolvedValueOnce({ remaining: 9, codes: generated });
    expect((await send(endpoint, undefined, ownerCookie)).status).toBe(503);
    count.mockResolvedValueOnce({ remaining: 11 });
    expect((await send(endpoint, undefined, ownerCookie)).status).toBe(503);
    count.mockImplementationOnce(async () => {
      issued = false;
      return { remaining: 9 };
    });
    expect((await send(endpoint, undefined, ownerCookie)).status).toBe(401);
    issued = true;
    const mutation = endpoint + "/generate";
    expect((await send(mutation, proof)).status).toBe(401);
    expect((await send(mutation, undefined, ownerCookie)).status).toBe(403);
    expect(
      (await send(mutation, proof, ownerCookie, "https://wrong.invalid"))
        .status,
    ).toBe(403);
    expect(
      (await send(mutation, { ...proof, actor: "another" }, ownerCookie))
        .status,
    ).toBe(400);
    expect(
      (await send(mutation, { ...proof, confirmed: false }, ownerCookie))
        .status,
    ).toBe(400);
    expect(generate).not.toHaveBeenCalled();
    generate.mockResolvedValueOnce(null);
    expect((await send(mutation, proof, ownerCookie)).status).toBe(401);
    generate.mockResolvedValueOnce([generated[0]!]);
    expect((await send(mutation, proof, ownerCookie)).status).toBe(503);
    generate.mockImplementationOnce(async () => {
      active = false;
      return generated;
    });
    expect((await send(mutation, proof, ownerCookie)).status).toBe(401);
    active = true;
    const final = await send(mutation, proof, ownerCookie);
    expect(final.status).toBe(200);
    expect(final.cache).toBe("no-store");
    expect(JSON.parse(final.body)).toEqual({ codes: generated });
    expect(generate).toHaveBeenLastCalledWith(
      "203.0.113.12",
      "owner",
      expect.any(Uint8Array),
      proof.password,
      proof.code,
      true,
      expect.any(AbortSignal),
    );
    expect((await send(endpoint, undefined, ownerCookie)).body).toBe(
      '{"remaining":9}',
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
test("trusted edge gates owner MFA lifecycle and admin policy, exposes only bounded view and one-time setup URI", async () => {
  let routes: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer((req, res) => void routes(req, res)).listen(
    0,
    "127.0.0.1",
  );
  try {
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("fixture");
    const port = addr.port;
    let active = true,
      issued = true;
    const view = {
      factor: "missing",
      assurance: "password-only",
      policy: "administrator",
      canEnroll: true,
      canRemove: false,
    };
    const setup = {
      token: "tf1_" + "A".repeat(43),
      setupUri:
        "otpauth://totp/Fixture?secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    };
    const read = vi.fn(async (): Promise<unknown> => view),
      begin = vi.fn(async (): Promise<unknown> => setup),
      confirm = vi.fn(async () => true),
      cancel = vi.fn(),
      remove = vi.fn(async () => true),
      changePassword = vi.fn(async () => true);
    const policy = { mode: "administrator", revision: 1, updatedAtMs: null };
    const readPolicy = vi.fn(async (): Promise<unknown> => policy),
      changePolicy = vi.fn(async (): Promise<unknown> => ({
        ...policy,
        mode: "all",
        revision: 2,
        revokedSessions: 1,
        revokedGrants: 1,
      }));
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
      isSessionIssued: () => issued,
      revokeSession: async () => true,
      ownMfaLifecycle: { read, begin, confirm, cancel, remove, changePassword },
      mfaPolicyManagement: { read: readPolicy, change: changePolicy },
    });
    const ownerCookie = createWebAuthCookies("production", secretKey)
      .set("session", token, 900)
      .split(";")[0]!;
    function send(
      path: string,
      body?: unknown,
      c?: string,
      requestOrigin = origin,
    ) {
      const encoded = body === undefined ? undefined : JSON.stringify(body);
      return new Promise<{
        status: number;
        body: string;
        cookies: string[];
        cache: string | undefined;
      }>((resolve, reject) => {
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
            let body = "";
            res.setEncoding("utf8");
            res.on("data", (x) => (body += x));
            res.on("end", () =>
              resolve({
                status: res.statusCode!,
                body,
                cookies: res.headers["set-cookie"] ?? [],
                cache: res.headers["cache-control"],
              }),
            );
          },
        );
        req.on("error", reject);
        req.end(encoded);
      });
    }
    const endpoint = "/api/v1/private/account/mfa",
      admin = "/api/v1/private/admin/mfa-policy",
      proof = { password: "A fictitious current password" },
      code = "123456";
    expect((await send(endpoint)).status).toBe(401);
    expect((await send(endpoint, undefined, ownerCookie)).status).toBe(200);
    read.mockResolvedValueOnce({ ...view, secret: "never" });
    expect((await send(endpoint, undefined, ownerCookie)).status).toBe(403);
    read.mockImplementationOnce(async () => {
      issued = false;
      return view;
    });
    expect((await send(endpoint, undefined, ownerCookie)).status).toBe(401);
    issued = true;
    expect(
      (await send(endpoint + "/begin", undefined, ownerCookie)).status,
    ).toBe(403);
    expect(
      (
        await send(
          endpoint + "/begin",
          proof,
          ownerCookie,
          "https://wrong.invalid",
        )
      ).status,
    ).toBe(403);
    expect((await send(endpoint + "/begin", proof)).status).toBe(401);
    expect(
      (
        await send(
          endpoint + "/begin",
          { ...proof, actor: "other" },
          ownerCookie,
        )
      ).status,
    ).toBe(400);
    begin.mockResolvedValueOnce(null);
    expect((await send(endpoint + "/begin", proof, ownerCookie)).status).toBe(
      401,
    );
    begin.mockImplementationOnce(async () => {
      active = false;
      return setup;
    });
    expect((await send(endpoint + "/begin", proof, ownerCookie)).status).toBe(
      401,
    );
    expect(cancel).toHaveBeenCalledOnce();
    active = true;
    const started = await send(endpoint + "/begin", proof, ownerCookie);
    expect(started.status).toBe(200);
    expect(started.cache).toBe("no-store");
    expect(JSON.parse(started.body)).toEqual(setup);
    expect(
      (await send(endpoint + "/cancel", { token: "bad" }, ownerCookie)).status,
    ).toBe(400);
    expect(
      (await send(endpoint + "/cancel", { token: setup.token }, ownerCookie))
        .status,
    ).toBe(204);
    expect(
      (
        await send(
          endpoint + "/confirm",
          { token: setup.token, code: "bad" },
          ownerCookie,
        )
      ).status,
    ).toBe(400);
    confirm.mockResolvedValueOnce(false);
    expect(
      (
        await send(
          endpoint + "/confirm",
          { token: setup.token, code },
          ownerCookie,
        )
      ).status,
    ).toBe(401);
    const completed = await send(
      endpoint + "/confirm",
      { token: setup.token, code },
      ownerCookie,
    );
    expect(completed.status).toBe(204);
    expect(completed.cookies.every((x) => x.includes("Max-Age=0"))).toBe(true);
    expect(
      (
        await send(
          endpoint + "/remove",
          { ...proof, code, confirmed: false },
          ownerCookie,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await send(
          endpoint + "/remove",
          { ...proof, code, confirmed: true },
          ownerCookie,
        )
      ).status,
    ).toBe(204);
    expect(
      (
        await send(
          endpoint + "/password",
          {
            current: proof.password,
            next: "another passphrase",
            repeat: "another passphrase",
          },
          ownerCookie,
        )
      ).status,
    ).toBe(204);
    expect((await send(admin)).status).toBe(401);
    expect((await send(admin, undefined, ownerCookie)).status).toBe(200);
    readPolicy.mockResolvedValueOnce(null);
    expect((await send(admin, undefined, ownerCookie)).status).toBe(403);
    const changeProof = {
      next: "all",
      revision: 1,
      password: proof.password,
      code,
      confirmed: true,
    };
    expect(
      (
        await send(
          admin + "/change",
          changeProof,
          ownerCookie,
          "https://wrong.invalid",
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await send(
          admin + "/change",
          { ...changeProof, confirmed: false },
          ownerCookie,
        )
      ).status,
    ).toBe(400);
    changePolicy.mockResolvedValueOnce(null);
    expect(
      (await send(admin + "/change", changeProof, ownerCookie)).status,
    ).toBe(401);
    changePolicy.mockResolvedValueOnce({ mode: "all", revision: 2 });
    expect(
      (await send(admin + "/change", changeProof, ownerCookie)).status,
    ).toBe(503);
    expect(
      (await send(admin + "/change", changeProof, ownerCookie)).status,
    ).toBe(200);
  } finally {
    server.closeAllConnections();
    server.close();
    await once(server, "close");
  }
});
test("enrollment-only challenge has no session promotion, rejects cross-origin and malformed body, and consumes exact challenge", async () => {
  let routes: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer((req, res) => void routes(req, res)).listen(
    0,
    "127.0.0.1",
  );
  try {
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("fixture");
    const port = addr.port;
    const setup = {
      setupUri:
        "otpauth://totp/Fixture?secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    };
    const begin = vi.fn(
        async (): Promise<{ setupUri: string } | null> => setup,
      ),
      confirm = vi.fn(async () => true),
      cancel = vi.fn(async () => {});
    const passwordBegin = vi.fn(async () => ({
      token: challenge,
      remainingSeconds: 90,
      enrollmentDisposition: "enrollment-required" as const,
    }));
    const passkeyManagement = {
      list: async () => ({ items: [] }),
      begin: async () => null,
      cancel: async () => {},
      complete: async () => false,
      revoke: async () => false,
    };
    routes = createLocalWebLoginRoutes({
      port,
      trustedEdge,
      login: {
        beginBrowser: passwordBegin,
        completeBrowser: async () => null,
        cancelBrowser: cancel,
        completeRecoveryBrowser: async () => null,
        beginPasskeyBrowser: async () => null,
        completePasskeyBrowser: async () => null,
        completePasswordOnlyBrowser: async () => null,
        beginFirstFactorBrowser: begin,
        confirmFirstFactorBrowser: confirm,
      },
      resolveSession: async () => null,
      isSessionIssued: () => false,
      revokeSession: async () => true,
      readSessionCookieLifetime: async () => 60,
      passkeyManagement,
    });
    const cookies = createWebAuthCookies("production", secretKey),
      challengeCookie = cookies.set("challenge", challenge, 90).split(";")[0]!,
      sessionCookie = cookies.set("session", token, 900).split(";")[0]!;
    function send(
      path: string,
      body?: unknown,
      c?: string,
      requestOrigin = origin,
    ) {
      const encoded = body === undefined ? undefined : JSON.stringify(body);
      return new Promise<{
        status: number;
        body: string;
        cookies: string[];
        enrollment: unknown;
        cache: unknown;
      }>((resolve, reject) => {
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
            let body = "";
            res.setEncoding("utf8");
            res.on("data", (x) => (body += x));
            res.on("end", () =>
              resolve({
                status: res.statusCode!,
                body,
                cookies: res.headers["set-cookie"] ?? [],
                enrollment: res.headers["x-arrpilot-enrollment"],
                cache: res.headers["cache-control"],
              }),
            );
          },
        );
        req.on("error", reject);
        req.end(encoded);
      });
    }
    const endpoint = "/api/v1/demo/login/enroll";
    const start = await send("/api/v1/demo/login/password", {
      email: "admin@example.invalid",
      password: "An explicitly fictitious passphrase",
      prolonged: false,
    });
    expect(start.status).toBe(204);
    expect(start.enrollment).toBe("enrollment-required");
    expect((await send(endpoint + "/begin", {})).status).toBe(401);
    expect((await send(endpoint + "/begin", {}, sessionCookie)).status).toBe(
      401,
    );
    expect(
      (
        await send(
          endpoint + "/begin",
          {},
          challengeCookie,
          "https://wrong.invalid",
        )
      ).status,
    ).toBe(403);
    expect(
      (await send(endpoint + "/begin", { actor: "other" }, challengeCookie))
        .status,
    ).toBe(400);
    begin.mockResolvedValueOnce(null);
    expect((await send(endpoint + "/begin", {}, challengeCookie)).status).toBe(
      401,
    );
    expect(cancel).toHaveBeenCalled();
    const begun = await send(endpoint + "/begin", {}, challengeCookie);
    expect(begun.status).toBe(200);
    expect(begun.cache).toBe("no-store");
    expect(JSON.parse(begun.body)).toEqual(setup);
    expect(begun.cookies).toEqual([]);
    expect(
      (await send(endpoint + "/confirm", { code: "bad" }, challengeCookie))
        .status,
    ).toBe(400);
    confirm.mockResolvedValueOnce(false);
    expect(
      (await send(endpoint + "/confirm", { code: "123456" }, challengeCookie))
        .status,
    ).toBe(401);
    const done = await send(
      endpoint + "/confirm",
      { code: "123456" },
      challengeCookie,
    );
    expect(done.status).toBe(204);
    expect(done.cookies.every((c) => c.includes("Max-Age=0"))).toBe(true);
    expect(
      done.cookies.some((c) => c.startsWith("__Host-arrpilot-session=")),
    ).toBe(false);
    expect(confirm).toHaveBeenLastCalledWith(
      "203.0.113.12",
      challenge,
      "123456",
    );
  } finally {
    server.closeAllConnections();
    server.close();
    await once(server, "close");
  }
});

test("administrator account actions require trusted edge, current session, strict proof and no-store results", async () => {
  let routes: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer((req, res) => void routes(req, res)).listen(
    0,
    "127.0.0.1",
  );
  try {
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("fixture");
    const port = addr.port;
    let active = true,
      issued = true;
    const invitation = {
        invitationId: "a0000000-0000-4000-8000-000000000001",
        email: "user@fixture.invalid",
        role: "observer",
        expiresAtMs: 1800000000000,
      },
      result = {
        kind: "issued",
        token: "ari1_" + "A".repeat(43),
        expiresAtMs: invitation.expiresAtMs,
      };
    const read = vi.fn(async (): Promise<unknown> => [invitation]),
      mutate = vi.fn(async (): Promise<unknown> => result);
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
      isSessionIssued: () => issued,
      revokeSession: async () => true,
      webAccountAdministration: { read, mutate },
    });
    const ownerCookie = createWebAuthCookies("production", secretKey)
      .set("session", token, 900)
      .split(";")[0]!;
    function send(
      path: string,
      body?: unknown,
      cookie?: string,
      requestOrigin = origin,
    ) {
      const encoded = body === undefined ? undefined : JSON.stringify(body);
      return new Promise<{
        status: number;
        body: string;
        cache: string | undefined;
      }>((resolve, reject) => {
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
              ...(cookie ? { Cookie: cookie } : {}),
            },
          },
          (res) => {
            let body = "";
            res.setEncoding("utf8");
            res.on("data", (x) => (body += x));
            res.on("end", () =>
              resolve({
                status: res.statusCode!,
                body,
                cache: res.headers["cache-control"],
              }),
            );
          },
        );
        req.on("error", reject);
        req.end(encoded);
      });
    }
    const root = "/api/v1/private/admin/accounts",
      list = root + "/invitations",
      mutation = root + "/command";
    const proof = {
      command: { action: "invite", email: invitation.email, role: "observer" },
      password: "An explicitly fictitious password",
      code: "123456",
      confirmed: true,
    };
    expect((await send(list)).status).toBe(401);
    expect((await send(list, {}, ownerCookie)).status).toBe(404);
    expect((await send(mutation, undefined, ownerCookie)).status).toBe(403);
    expect((await send(mutation, proof)).status).toBe(401);
    expect(
      (await send(mutation, proof, ownerCookie, "https://wrong.invalid"))
        .status,
    ).toBe(403);
    expect(
      (await send(mutation, { ...proof, actor: "foreign" }, ownerCookie))
        .status,
    ).toBe(400);
    expect(
      (
        await send(
          mutation,
          { ...proof, command: { ...proof.command, role: "custom" } },
          ownerCookie,
        )
      ).status,
    ).toBe(400);
    expect(mutate).not.toHaveBeenCalled();
    const listed = await send(list, undefined, ownerCookie);
    expect(listed.status).toBe(200);
    expect(listed.cache).toBe("no-store");
    expect(JSON.parse(listed.body)).toEqual({ items: [invitation] });
    read.mockResolvedValueOnce([{ ...invitation, token: "never" }]);
    expect((await send(list, undefined, ownerCookie)).status).toBe(403);
    read.mockImplementationOnce(async () => {
      issued = false;
      return [invitation];
    });
    expect((await send(list, undefined, ownerCookie)).status).toBe(401);
    issued = true;
    mutate.mockResolvedValueOnce(null);
    expect((await send(mutation, proof, ownerCookie)).status).toBe(401);
    mutate.mockResolvedValueOnce({ ...result, secret: "never" });
    expect((await send(mutation, proof, ownerCookie)).status).toBe(503);
    mutate.mockResolvedValueOnce({ kind: "disabled" });
    expect((await send(mutation, proof, ownerCookie)).status).toBe(503);
    mutate.mockImplementationOnce(async () => {
      active = false;
      return result;
    });
    const denied = await send(mutation, proof, ownerCookie);
    expect(denied.status).toBe(401);
    expect(denied.body).not.toContain(result.token);
    active = true;
    const approved = await send(mutation, proof, ownerCookie);
    expect(approved.status).toBe(200);
    expect(approved.cache).toBe("no-store");
    expect(JSON.parse(approved.body)).toEqual(result);
    expect(mutate).toHaveBeenLastCalledWith(
      "203.0.113.12",
      "owner",
      expect.any(Uint8Array),
      proof.command,
      proof.password,
      proof.code,
      true,
      expect.any(AbortSignal),
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("custom role administration is edge-only, strict, and rechecks the administrator session before returning", async () => {
  let routes: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer((req, res) => void routes(req, res)).listen(
    0,
    "127.0.0.1",
  );
  try {
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("fixture");
    let active = true;
    const snapshot = {
      items: [
        {
          roleKey: "custom:family",
          revision: 1,
          permissions: ["library:read"],
          inUse: 0,
        },
      ],
      targets: [],
      sources: [],
      page: 1,
      total: 0,
    };
    const read = vi.fn(async (): Promise<unknown> => snapshot),
      mutate = vi.fn(async (): Promise<unknown> => ({ kind: "created" }));
    routes = createLocalWebLoginRoutes({
      port: addr.port,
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
      webCustomRoleAdministration: { read, mutate },
    });
    const cookie = createWebAuthCookies("production", secretKey)
      .set("session", token, 900)
      .split(";")[0]!;
    const path = "/api/v1/private/admin/roles";
    function send(
      url: string,
      body?: unknown,
      auth = true,
      requestOrigin = origin,
    ) {
      const encoded = body === undefined ? undefined : JSON.stringify(body);
      const port = typeof addr === "object" && addr ? addr.port : 0;
      return new Promise<{
        status: number;
        body: string;
        cache: string | undefined;
      }>((resolve, reject) => {
        const req = request(
          {
            host: "127.0.0.1",
            port,
            path: url,
            method: encoded === undefined ? "GET" : "POST",
            headers: {
              Host: "arrpilot.example.com",
              "X-Forwarded-Proto": "https",
              "X-Forwarded-For": "203.0.113.12",
              ...(auth ? { Cookie: cookie } : {}),
              ...(encoded === undefined
                ? {}
                : {
                    "Content-Type": "application/json",
                    "Content-Length": Buffer.byteLength(encoded),
                    Origin: requestOrigin,
                    "Sec-Fetch-Site": "same-origin",
                  }),
            },
          },
          (res) => {
            let body = "";
            res.setEncoding("utf8");
            res.on("data", (x) => (body += x));
            res.on("end", () =>
              resolve({
                status: res.statusCode!,
                body,
                cache: res.headers["cache-control"],
              }),
            );
          },
        );
        req.on("error", reject);
        req.end(encoded);
      });
    }
    const proof = {
      command: {
        action: "create",
        roleKey: "custom:family",
        permissions: ["library:read"],
      },
      password: "A fictitious role proof password",
      code: "123456",
      confirmed: true,
    };
    expect((await send(path, undefined, false)).status).toBe(401);
    expect(
      (await send(path + "/command", proof, true, "https://wrong.invalid"))
        .status,
    ).toBe(403);
    expect(
      (
        await send(path + "/command", {
          ...proof,
          command: { ...proof.command, roleKey: "administrator" },
        })
      ).status,
    ).toBe(400);
    expect(mutate).not.toHaveBeenCalled();
    const view = await send(path + "?page=1");
    expect(view.status).toBe(200);
    expect(view.cache).toBe("no-store");
    expect(JSON.parse(view.body)).toEqual(snapshot);
    const changed = await send(path + "/command", proof);
    expect(changed.status).toBe(200);
    expect(JSON.parse(changed.body)).toEqual({ kind: "created" });
    mutate.mockResolvedValueOnce({ kind: "assigned" });
    expect((await send(path + "/command", proof)).status).toBe(503);
    mutate.mockImplementationOnce(async () => {
      active = false;
      return { kind: "created" };
    });
    expect((await send(path + "/command", proof)).status).toBe(401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
