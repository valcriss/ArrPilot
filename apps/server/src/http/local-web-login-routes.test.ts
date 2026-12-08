import { once } from "node:events";
import { createServer } from "node:http";
import { expect, test, vi } from "vitest";
import { createLocalWebLoginRoutes } from "./local-web-login-routes.js";

const payload = "A".repeat(43);
const challenge = "wc1_" + payload;
const session = "ws1_" + payload;

test("fixture routes gate page and data, validate origin and promote credentials", async () => {
  const close = vi.fn(async () => {});
  const begin = vi.fn(async () => ({
    token: challenge,
    remainingSeconds: 100,
  }));
  const complete = vi.fn(async () => ({ token: session }));
  const identity = vi.fn(async (token: string) =>
    token === session ? { userId: "fixture" } : null,
  );
  const dataset = vi.fn(() => ({ series: [] }));
  let handle: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer(
    (request, response) => void handle(request, response),
  );
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const address = server.address();
    if (address === null || typeof address === "string")
      throw new Error("Missing test socket");
    const origin = "http://127.0.0.1:" + address.port;
    handle = createLocalWebLoginRoutes({
      port: address.port,
      login: {
        beginBrowser: begin,
        completeBrowser: complete,
        cancelBrowser: close,
      },
      resolveSession: identity,
      readSeries: dataset,
      page: {
        html: "<h1>Fixture</h1>",
        assets: new Map([
          [
            "/assets/test.js",
            { contentType: "text/javascript", body: Buffer.from("export {};") },
          ],
        ]),
      },
    });
    const post = (path: string, value: unknown, headers: HeadersInit = {}) =>
      fetch(origin + "/api/v1/demo/login/" + path, {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(value),
      });
    const creds = {
      email: "fixture@example.test",
      password: "A fixture passphrase",
    };
    const pending = "arrpilot-dev-challenge=" + challenge;
    const authenticated = "arrpilot-dev-session=" + session;
    const protectedPath = "/api/v1/demo/series";
    expect((await fetch(origin + "/", { redirect: "manual" })).status).toBe(
      303,
    );
    const login = await fetch(origin + "/");
    expect(login.headers.get("content-security-policy")).toContain(
      "form-action 'none'",
    );
    expect(await login.text()).toContain("Connexion ArrPilot");
    expect(await (await fetch(origin + "/assets/test.js")).text()).toBe(
      "export {};",
    );
    expect(
      (await fetch(origin + protectedPath, { headers: { cookie: pending } }))
        .status,
    ).toBe(401);
    expect(dataset).not.toHaveBeenCalled();
    expect(
      (
        await fetch(origin + protectedPath, {
          headers: { "x-forwarded-for": "192.0.2.1" },
        })
      ).status,
    ).toBe(403);
    expect(
      (await post("password", creds, { origin: "http://other.example.test" }))
        .status,
    ).toBe(403);
    expect((await post("password", { ...creds, extra: true })).status).toBe(
      400,
    );
    expect(
      (await post("password", creds, { "content-type": "text/plain" })).status,
    ).toBe(415);
    expect(
      (await post("password", { ...creds, password: "x".repeat(4100) })).status,
    ).toBe(413);
    expect(begin).not.toHaveBeenCalled();
    const res = await post("password", creds, { cookie: pending });
    expect(res.status).toBe(204);
    expect(res.headers.getSetCookie()).toEqual([
      expect.stringContaining(pending),
    ]);
    expect(close).toHaveBeenCalledExactlyOnceWith(challenge);
    expect((await post("totp", { code: "123456" })).status).toBe(401);
    expect(
      (await post("totp", { code: "abc" }, { cookie: pending })).status,
    ).toBe(400);
    const promoted = await post(
      "totp",
      { code: "123456" },
      { cookie: pending },
    );
    expect(promoted.status).toBe(204);
    expect(promoted.headers.getSetCookie()).toEqual([
      expect.stringContaining("Max-Age=0"),
      expect.stringContaining(authenticated),
    ]);
    const result = await fetch(origin + protectedPath, {
      headers: { cookie: authenticated },
    });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ series: [] });
    expect(dataset).toHaveBeenCalledTimes(1);
    expect(
      await (
        await fetch(origin + "/", { headers: { cookie: authenticated } })
      ).text(),
    ).toBe("<h1>Fixture</h1>");
    expect(
      (
        await fetch(origin + "/api/v1/demo/session", {
          headers: { cookie: authenticated },
        })
      ).status,
    ).toBe(204);
    expect((await fetch(origin + "/not-mounted")).status).toBe(404);
  } finally {
    await new Promise<void>((done, fail) =>
      server.close((error) => (error ? fail(error) : done())),
    );
  }
});
