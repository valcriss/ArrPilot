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
  mediaVersions: vi.fn(),
  recentlyAdded: vi.fn(),
  endpoint: vi.fn(),
  bridge: vi.fn(),
  bindingStore: vi.fn(),
  readJson: vi.fn(),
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
  createLocalPrivateOAuthTokenReader: mock.tokenReader,
  localPrivateInteractionPath: "/private-interaction/",
  localPrivateAuthorizationPath: "/auth",
}));
vi.mock("./local-mcp-private-arr.js", () => ({
  createLocalMcpApprovedCataloguePage: mock.page,
  createLocalMcpLibrarySearch: mock.librarySearch,
  createLocalMcpMediaVersions: mock.mediaVersions,
  createLocalMcpRecentlyAdded: mock.recentlyAdded,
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
const origin = "https://arrpilot.example.com",
  token = "ws1_" + Buffer.alloc(32, 9).toString("base64url");
test("explicit production OAuth resource gates exact paths, browser grant management and shutdown", async () => {
  const key = createSecretKey(Buffer.alloc(32, 8));
  const state = { close: vi.fn() },
    consent = {
      list: vi.fn(async () => ({ items: [], truncated: false })),
      read: vi.fn(),
      close: vi.fn(),
      revokeReference: vi.fn(async () => true),
    },
    material = { close: vi.fn(), renewSameKeys: vi.fn(async () => {}) },
    interaction = { handle: vi.fn(async () => {}), close: vi.fn() },
    endpoint = { close: vi.fn() },
    readToken = vi.fn();
  const lease = {
    openDurableOAuthProviderState: vi.fn(async () => state),
    openProductionOAuthReadGrants: vi.fn(async () => consent),
    listActiveArrSources: vi.fn(),
    readActiveArrBinding: vi.fn(),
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
    readWorkCatalogue: vi.fn(),
  });
  mock.page.mockReturnValue(readers);
  mock.librarySearch.mockReturnValue(vi.fn());
  mock.mediaVersions.mockReturnValue(vi.fn());
  mock.recentlyAdded.mockReturnValue(vi.fn());
  mock.endpoint.mockReturnValue(endpoint);
  const options = {
    admission: {
      origin,
      proxyAddresses: ["127.0.0.1"],
      browserCookieKey: () => key,
      oauthReadConsentKey: () => key,
      consentCsrfKey: () => key,
      oauthProviderKeys: () => ({ indexKey: key, encryptionKey: key }),
    },
    lease,
    approval: { find: () => null },
    vault: { open: vi.fn() },
    resolveSession: session,
  } as unknown as Parameters<typeof assembleProductionOAuthRuntime>[0];
  const runtime = await assembleProductionOAuthRuntime(options);
  try {
    expect(mock.endpoint.mock.lastCall?.[0]).toMatchObject({
      readEpisodes: readers.readEpisodes,
      readMixedCatalogue: readers.readMixedCatalogue,
      readWorkCatalogue: readers.readWorkCatalogue,
      listInstances: expect.any(Function),
      librarySearch: expect.any(Function),
      mediaVersions: expect.any(Function),
      recentlyAdded: expect.any(Function),
    });
    expect(mock.endpoint.mock.lastCall?.[0]).not.toHaveProperty(
      "executeTargetedSearch",
    );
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
});
