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
