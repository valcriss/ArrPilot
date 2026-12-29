import { Buffer } from "node:buffer";
import { createSecretKey } from "node:crypto";
import Fastify from "fastify";
import { expect, test } from "vitest";
import { createLocalPrivateWebConsentRequests } from "../application/local-mcp-oauth-consent-requests.js";
import { createWebBrowserAdmission } from "./web-browser-admission.js";
import { registerProxyReadConsent } from "./proxy-read-consent.js";

const origin = "https://arrpilot.example.test";
const source = "arr-f565db0e-21a1-448b-94bb-506d7ed92a30";
const token = "ws1_" + "A".repeat(43);
const binding = createSecretKey(Buffer.alloc(32, 42));
const csrfKey = createSecretKey(Buffer.alloc(32, 43));
const transport = createWebBrowserAdmission({
  kind: "trusted-https-edge",
  origin,
  proxyAddresses: ["127.0.0.1"],
  cookieBindingKey: binding,
});
const headers = {
  host: "arrpilot.example.test",
  "x-forwarded-proto": "https",
  "x-forwarded-for": "192.0.2.31",
  origin,
  "sec-fetch-site": "same-origin",
  cookie: transport.cookies.set("session", token, 900).split(";")[0]!,
};

test("read consent is a one-decision capability bound to the exact signed-in Web session and CSRF proof", async () => {
  const app = Fastify();
  const pending = createLocalPrivateWebConsentRequests({
    readScope: async () => new Set([source]),
    enablePreferences: true,
  });
  const id = pending.open({
    providerRequest: "fixture",
    accountId: "account",
    client: "fixture-client",
    sources: [source],
  })!;
  const writeScope = pending.open({
    providerRequest: "other",
    accountId: "account",
    client: "fixture-client",
    sources: [source],
    preferencesRead: true,
  })!;
  let signedIn = true;
  try {
    registerProxyReadConsent(
      app,
      transport,
      async (value) =>
        signedIn && value === token ? { userId: "account" } : null,
      { pending, csrfKey },
    );
    const path = "/api/v1/local-mcp/consent/" + id;
    const read = (target = path, extra: Record<string, string> = {}) =>
      app.inject({ url: target, headers: { ...headers, ...extra } });
    expect(
      (await read(path, { origin: "https://other.invalid" })).statusCode,
    ).toBe(403);
    expect((await read(path, { cookie: "" })).statusCode).toBe(401);
    expect((await read(path + "?surprise=yes")).statusCode).toBe(404);
    expect(
      (await read("/api/v1/local-mcp/consent/" + writeScope)).statusCode,
    ).toBe(404);
    const preview = await read();
    expect(preview.statusCode).toBe(200);
    const data = preview.json();
    expect(data).toMatchObject({ scope: "library:read", sources: [source] });
    expect(data.csrf).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    const decide = (
      payload: object,
      csrf: string,
      extra: Record<string, string> = {},
    ) =>
      app.inject({
        method: "POST",
        url: path,
        payload,
        headers: { ...headers, "x-arrpilot-csrf": csrf, ...extra },
      });
    expect(
      (await decide({ kind: "approve", sources: [source] }, "bad")).statusCode,
    ).toBe(403);
    expect(
      (
        await decide({ kind: "approve", sources: [source] }, data.csrf, {
          origin: "https://other.invalid",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await decide(
          { kind: "approve", sources: [source], preferencesRead: true },
          data.csrf,
        )
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await decide(
          {
            kind: "approve",
            sources: ["arr-f565db0e-21a1-448b-94bb-506d7ed92a31"],
          },
          data.csrf,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (await decide({ kind: "approve", sources: [source] }, data.csrf))
        .statusCode,
    ).toBe(204);
    expect(
      (await decide({ kind: "approve", sources: [source] }, data.csrf))
        .statusCode,
    ).toBe(404);
    const approved = await pending.take("fixture");
    expect(approved?.kind).toBe("approve");
    if (approved?.kind !== "approve") throw Error("Missing fixture consent");
    expect(await approved.stillSignedIn()).toBe(true);
    signedIn = false;
    expect(await approved.stillSignedIn()).toBe(false);
    expect((await read()).statusCode).toBe(401);
  } finally {
    await app.close();
  }
});
