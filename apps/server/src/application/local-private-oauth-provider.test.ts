import { expect, test, vi } from "vitest";
import {
  createLocalPrivateOAuthProviderConfig,
  createLocalPrivateOAuthTokenReader,
  parsePrivateOAuthScope,
} from "./local-private-oauth-provider.js";

const issuer = "http://127.0.0.1:31001";
const resource = new URL("http://127.0.0.1:31002/mcp");
const redirectUri = "http://127.0.0.1:31003/callback";
const clientId = "desktop-read";
const accountId = "owner";
const token = "local-token-for-test";
const grantId = "grant-id";

test("the local issuer allows one exact native redirect and resource, with no development interaction", async () => {
  const options = {
    issuer,
    resource,
    redirectUri,
    clientId,
    isKnownAccount: async (id: string) => id === accountId,
    invalidResource: () => new Error("Unapproved resource"),
  };
  const valid = createLocalPrivateOAuthProviderConfig(options);
  try {
    expect(valid.configuration.clients).toEqual([
      expect.objectContaining({
        client_id: clientId,
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code"],
      }),
    ]);
    expect(valid.configuration.pkce.required()).toBe(true);
    expect(valid.configuration.issueRefreshToken()).toBe(false);
    expect(valid.configuration.features.devInteractions.enabled).toBe(false);
    const resolve =
      valid.configuration.features.resourceIndicators.getResourceServerInfo;
    expect(await resolve(null, resource.href)).toMatchObject({
      scope: "library:read",
      audience: resource.href,
    });
    await expect(resolve(null, resource.href + "/other")).rejects.toThrow(
      "Unapproved resource",
    );
    expect(
      await valid.configuration.findAccount(null, "another"),
    ).toBeUndefined();
    expect(
      (await valid.configuration.findAccount(null, accountId))?.accountId,
    ).toBe(accountId);
    expect(
      valid.configuration.interactions.url(null, { uid: "only-provider" }),
    ).toBe("/private-interaction/only-provider");
  } finally {
    valid.close();
  }
  for (const invalid of [
    { issuer: "https://127.0.0.1:31001" },
    { issuer: "http://localhost:31001" },
    { issuer: "http://127.0.0.1" },
    { issuer: issuer + "/" },
    { resource: new URL(issuer + "/mcp") },
    { resource: new URL("http://127.0.0.1:31002/meta") },
    { redirectUri: issuer + "/callback" },
    { redirectUri: resource.origin + "/callback" },
    { redirectUri: redirectUri + "?query=1" },
    { redirectUri: "http://me@127.0.0.1:31003/callback" },
    { redirectUri: redirectUri + "#bad" },
    { redirectUri: "http://127.0.0.1:31003/é" },
    { clientId: "@unsupported!" },
  ])
    expect(() =>
      createLocalPrivateOAuthProviderConfig({ ...options, ...invalid }),
    ).toThrow();
});

test("production-shaped issuer remains an explicit read-only HTTPS fixture with an exact external callback", async () => {
  const externalIssuer = "https://arrpilot.example.test";
  const externalResource = new URL(externalIssuer + "/mcp");
  const options = {
    issuer: externalIssuer,
    resource: externalResource,
    redirectUri: "https://client.example.test/callback",
    clientId,
    isKnownAccount: async () => false,
    invalidResource: () => new Error("Unapproved resource"),
  };
  const configuration = createLocalPrivateOAuthProviderConfig(
    options,
    "https:",
    "trusted-https-edge",
  );
  try {
    expect(configuration.configuration.clients).toEqual([
      expect.objectContaining({
        application_type: "web",
        token_endpoint_auth_method: "none",
        redirect_uris: [options.redirectUri],
      }),
    ]);
    expect(configuration.configuration.cookies).toMatchObject({
      names: {
        session: "arrpilot_edge_oauth_session",
        interaction: "arrpilot_edge_oauth_interaction",
      },
      long: { secure: true, httpOnly: true },
      short: { secure: true, httpOnly: true },
    });
    expect(configuration.configuration.pkce.required()).toBe(true);
    expect(
      await configuration.configuration.features.resourceIndicators.getResourceServerInfo(
        null,
        externalResource.href,
      ),
    ).toMatchObject({ audience: externalResource.href, scope: "library:read" });
    await expect(
      configuration.configuration.features.resourceIndicators.getResourceServerInfo(
        null,
        externalIssuer + "/other",
      ),
    ).rejects.toThrow("Unapproved resource");
  } finally {
    configuration.close();
  }
  for (const invalid of [
    { issuer: "https://localhost" },
    { resource: new URL("https://other.invalid/mcp") },
    { redirectUri: externalIssuer + "/callback" },
    { redirectUri: "http://client.example.test/callback" },
    { redirectUri: "https://client.example.test/callback?" },
    { redirectUri: "https://client.example.test/callback#" },
    { redirectUri: "https://client.example.test/a/../callback" },
    { redirectUri: "https://client.example.test//callback" },
    { redirectUri: "https://client.example.test/callback?token=private" },
    { redirectUri: "invalid URL" },
    { enableMediaAdd: true },
    { enablePreferences: true },
  ])
    expect(() =>
      createLocalPrivateOAuthProviderConfig(
        { ...options, ...invalid },
        "https:",
        "trusted-https-edge",
      ),
    ).toThrow("Invalid HTTPS OAuth fixture registration");
});

test("validation only yields identity for a live exact audience, client, scope and grant", async () => {
  const good = {
    isValid: true,
    clientId,
    accountId,
    aud: resource.href,
    exp: 60,
    scope: "library:read",
    grantId,
  };
  const findToken = vi.fn(async () => good);
  const readConsent = vi.fn(async () => ({ id: grantId, accountId, clientId }));
  let clock = 1_000;
  const verify = createLocalPrivateOAuthTokenReader({
    resource,
    clientId,
    findToken,
    readConsent,
    now: () => clock,
  });
  expect(await verify("not valid")).toBeNull();
  expect(findToken).not.toHaveBeenCalled();
  expect(await verify(token)).toMatchObject({
    token,
    clientId,
    scopes: ["library:read"],
    extra: { accountId, consentId: grantId },
  });
  for (const invalid of [
    { isValid: false },
    { clientId: "other" },
    { aud: issuer },
    { scope: "library:read write" },
    { exp: Number.NaN },
    { accountId: "" },
    { grantId: "" },
    { exp: 1 },
  ]) {
    findToken.mockResolvedValueOnce({ ...good, ...invalid });
    expect(await verify(token)).toBeNull();
  }
  for (const invalid of [
    { id: "other" },
    { accountId: "other" },
    { clientId: "other" },
  ]) {
    readConsent.mockResolvedValueOnce({
      id: grantId,
      accountId,
      clientId,
      ...invalid,
    });
    expect(await verify(token)).toBeNull();
  }
  clock = Number.NaN;
  expect(await verify(token)).toBeNull();
  findToken.mockRejectedValueOnce(new Error("internal detail"));
  expect(await verify(token)).toBeNull();
});

test("preference access is opt-in and exact scope must match the live consent", async () => {
  let scope = "library:read preferences:read";
  let preferencesRead: true | undefined;
  const options = {
    resource,
    clientId,
    now: () => 1000,
    findToken: async () => ({
      isValid: true,
      clientId,
      accountId,
      aud: resource.href,
      exp: 60,
      scope,
      grantId,
    }),
    readConsent: async () => ({
      id: grantId,
      accountId,
      clientId,
      ...(preferencesRead ? { preferencesRead } : {}),
    }),
  };
  const enabled = createLocalPrivateOAuthTokenReader({
    ...options,
    enablePreferences: true,
  });
  const disabled = createLocalPrivateOAuthTokenReader(options);
  expect(await enabled(token)).toBeNull();
  preferencesRead = true;
  expect(await disabled(token)).toBeNull();
  expect(await enabled(token)).toMatchObject({
    scopes: ["library:read", "preferences:read"],
  });
  scope = "preferences:read library:read";
  expect(await enabled(token)).toMatchObject({
    scopes: ["library:read", "preferences:read"],
  });
  for (const invalid of [
    "preferences:read",
    "library:read preferences:write",
    "library:read preferences:read preferences:read",
    "library:read",
  ]) {
    scope = invalid;
    expect(await enabled(token)).toBeNull();
  }
  preferencesRead = undefined;
  scope = "library:read";
  expect(await enabled(token)).toMatchObject({ scopes: ["library:read"] });
  expect(await disabled(token)).toMatchObject({ scopes: ["library:read"] });
});

test("write token requires the exact separately approved scope and never upgrades a read token", async () => {
  let scope = "library:read preferences:read preferences:write";
  let preferencesWrite: true | undefined;
  const options = {
    resource,
    clientId,
    now: () => 1000,
    enablePreferences: true,
    findToken: async () => ({
      isValid: true,
      clientId,
      accountId,
      aud: resource.href,
      exp: 60,
      scope,
      grantId,
    }),
    readConsent: async () => ({
      id: grantId,
      accountId,
      clientId,
      preferencesRead: true as const,
      ...(preferencesWrite ? { preferencesWrite } : {}),
    }),
  };
  const read = createLocalPrivateOAuthTokenReader(options);
  const write = createLocalPrivateOAuthTokenReader({
    ...options,
    enablePreferenceWrite: true,
  });
  expect(await write(token)).toBeNull();
  preferencesWrite = true;
  expect(await read(token)).toBeNull();
  expect(await write(token)).toMatchObject({
    scopes: ["library:read", "preferences:read", "preferences:write"],
  });
  scope = "preferences:write library:read preferences:read";
  expect(await write(token)).toMatchObject({
    scopes: ["library:read", "preferences:read", "preferences:write"],
  });
  for (const invalid of [
    "library:read preferences:write",
    "library:read preferences:read",
    "library:read preferences:read preferences:write preferences:write",
  ]) {
    scope = invalid;
    expect(await write(token)).toBeNull();
  }
  preferencesWrite = undefined;
  scope = "library:read preferences:read";
  expect(await write(token)).toMatchObject({
    scopes: ["library:read", "preferences:read"],
  });
});

test("targeted search scope is separate, opt-in and requires both search and download scopes", () => {
  const scope = "downloads:write library:read preferences:read releases:search";
  expect(parsePrivateOAuthScope(scope, true, true, false)).toBeNull();
  expect(parsePrivateOAuthScope(scope, false, true, true)).toBeNull();
  expect(
    parsePrivateOAuthScope(
      "releases:search preferences:read library:read downloads:write",
      true,
      true,
      true,
    ),
  ).toBe(scope);
  for (const partial of [
    "library:read releases:search",
    "downloads:write library:read preferences:read",
    "downloads:write library:read releases:search",
    scope + " preferences:write",
    scope + " downloads:write",
  ])
    expect(parsePrivateOAuthScope(partial, true, true, true)).toBeNull();
});

test("global supervision scope is independent, opt-in and bound to the exact consent flag", async () => {
  const desired = "library:read supervision:read";
  expect(parsePrivateOAuthScope(desired)).toBeNull();
  expect(
    parsePrivateOAuthScope(
      "supervision:read library:read",
      false,
      false,
      false,
      true,
    ),
  ).toBe(desired);
  for (const scope of [
    "supervision:read",
    desired + " preferences:read",
    desired + " downloads:write",
    desired + " supervision:read",
  ])
    expect(parsePrivateOAuthScope(scope, true, true, true, true)).toBeNull();
  const resource = new URL("http://127.0.0.1:30801/mcp");
  let supervisionRead: true | undefined = true;
  const token = "abcdefghijklmnop123";
  const reader = createLocalPrivateOAuthTokenReader({
    resource,
    clientId: "sdk",
    enableSupervision: true,
    now: () => 1000,
    findToken: async () => ({
      isValid: true,
      clientId: "sdk",
      accountId: "owner",
      aud: resource.href,
      exp: 200,
      scope: desired,
      grantId: "grant",
    }),
    readConsent: async () => ({
      id: "grant",
      accountId: "owner",
      clientId: "sdk",
      ...(supervisionRead ? { supervisionRead } : {}),
    }),
  });
  expect(await reader(token)).toMatchObject({
    scopes: ["library:read", "supervision:read"],
  });
  supervisionRead = undefined;
  expect(await reader(token)).toBeNull();
});

test("metadata search has an independent opt-in scope and must match its exact live grant flag", async () => {
  const scope = "library:read media:search";
  expect(parsePrivateOAuthScope(scope)).toBeNull();
  expect(
    parsePrivateOAuthScope(
      "media:search library:read",
      false,
      false,
      false,
      false,
      true,
    ),
  ).toBe(scope);
  for (const s of [
    "media:search",
    scope + " supervision:read",
    scope + " preferences:read",
    scope + " media:search",
    scope + " downloads:write",
  ])
    expect(parsePrivateOAuthScope(s, true, true, true, true, true)).toBeNull();
  const resource = new URL("http://127.0.0.1:30801/mcp");
  let mediaSearch = true,
    tokenScope = scope;
  const reader = createLocalPrivateOAuthTokenReader({
    resource,
    clientId: "sdk",
    enableMediaSearch: true,
    now: () => 1000,
    findToken: async () => ({
      isValid: true,
      clientId: "sdk",
      accountId: "owner",
      aud: resource.href,
      exp: 200,
      scope: tokenScope,
      grantId: "grant",
    }),
    readConsent: async () => ({
      id: "grant",
      accountId: "owner",
      clientId: "sdk",
      ...(mediaSearch ? { mediaSearch: true as const } : {}),
    }),
  });
  expect(await reader("abcdefghijklmnop123")).toMatchObject({
    scopes: ["library:read", "media:search"],
  });
  mediaSearch = false;
  expect(await reader("abcdefghijklmnop123")).toBeNull();
  mediaSearch = true;
  tokenScope = "library:read";
  expect(await reader("abcdefghijklmnop123")).toBeNull();
});

test("movie addition requires exact independent search and add scope and matching consent flags", async () => {
  const scope = "library:read media:add media:search";
  expect(
    parsePrivateOAuthScope(scope, false, false, false, false, true, false),
  ).toBeNull();
  expect(
    parsePrivateOAuthScope(scope, false, false, false, false, false, true),
  ).toBeNull();
  expect(
    parsePrivateOAuthScope(
      "media:search media:add library:read",
      false,
      false,
      false,
      false,
      true,
      true,
    ),
  ).toBe(scope);
  for (const invalid of [
    "library:read media:add",
    scope + " media:add",
    scope + " downloads:write",
    scope + " supervision:read",
  ])
    expect(
      parsePrivateOAuthScope(invalid, true, true, true, true, true, true),
    ).toBeNull();
  const resource = new URL("http://127.0.0.1:30801/mcp");
  let mediaAdd = true,
    mediaSearch = true,
    tokenScope = scope;
  const reader = createLocalPrivateOAuthTokenReader({
    resource,
    clientId: "sdk",
    enableMediaSearch: true,
    enableMediaAdd: true,
    now: () => 1000,
    findToken: async () => ({
      isValid: true,
      clientId: "sdk",
      accountId: "owner",
      aud: resource.href,
      exp: 200,
      scope: tokenScope,
      grantId: "grant",
    }),
    readConsent: async () => ({
      id: "grant",
      accountId: "owner",
      clientId: "sdk",
      ...(mediaSearch ? { mediaSearch: true as const } : {}),
      ...(mediaAdd ? { mediaAdd: true as const } : {}),
    }),
  });
  const token = "abcdefghijklmnop123";
  expect(await reader(token)).toMatchObject({ scopes: scope.split(" ") });
  mediaAdd = false;
  expect(await reader(token)).toBeNull();
  mediaAdd = true;
  mediaSearch = false;
  expect(await reader(token)).toBeNull();
  mediaSearch = true;
  tokenScope = "library:read media:search";
  expect(await reader(token)).toBeNull();
});

test("series addition requires exact independent search and add scope and matching consent flags", async () => {
  const scope = "library:read media:search series:add";
  expect(
    parsePrivateOAuthScope(
      scope,
      false,
      false,
      false,
      false,
      true,
      true,
      false,
    ),
  ).toBeNull();
  expect(
    parsePrivateOAuthScope(
      scope,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ),
  ).toBeNull();
  expect(
    parsePrivateOAuthScope(
      "series:add media:search library:read",
      false,
      false,
      false,
      false,
      true,
      false,
      true,
    ),
  ).toBe(scope);
  for (const invalid of [
    "library:read series:add",
    scope + " series:add",
    scope + " downloads:write",
    scope + " supervision:read",
    scope + " media:add",
  ])
    expect(
      parsePrivateOAuthScope(invalid, true, true, true, true, true, true, true),
    ).toBeNull();
  const resource = new URL("http://127.0.0.1:30801/mcp");
  let movieAdd = false,
    seriesAdd = true,
    mediaSearch = true,
    tokenScope = scope;
  const reader = createLocalPrivateOAuthTokenReader({
    resource,
    clientId: "sdk",
    enableMediaSearch: true,
    enableSeriesAdd: true,
    enableMediaAdd: true,
    now: () => 1000,
    findToken: async () => ({
      isValid: true,
      clientId: "sdk",
      accountId: "owner",
      aud: resource.href,
      exp: 200,
      scope: tokenScope,
      grantId: "grant",
    }),
    readConsent: async () => ({
      id: "grant",
      accountId: "owner",
      clientId: "sdk",
      ...(mediaSearch ? { mediaSearch: true as const } : {}),
      ...(seriesAdd ? { seriesAdd: true as const } : {}),
      ...(movieAdd ? { mediaAdd: true as const } : {}),
    }),
  });
  const token = "abcdefghijklmnop123";
  expect(await reader(token)).toMatchObject({ scopes: scope.split(" ") });
  movieAdd = true;
  expect(await reader(token)).toBeNull();
  movieAdd = false;
  seriesAdd = false;
  expect(await reader(token)).toBeNull();
  seriesAdd = true;
  mediaSearch = false;
  expect(await reader(token)).toBeNull();
  mediaSearch = true;
  tokenScope = "library:read media:search";
  expect(await reader(token)).toBeNull();
});

test("resource server advertises the independent series scope only when metadata and series capability are both enabled", async () => {
  const options = {
    issuer,
    resource,
    clientId,
    redirectUri,
    isKnownAccount: async () => true,
    invalidResource: () => Error("invalid"),
  };
  for (const [search, series, expected] of [
    [false, true, "library:read"],
    [true, false, "library:read media:search"],
    [true, true, "library:read media:search series:add"],
  ] as const) {
    const provider = createLocalPrivateOAuthProviderConfig({
      ...options,
      enableMediaSearch: search,
      enableSeriesAdd: series,
    });
    try {
      expect(
        await provider.configuration.features.resourceIndicators.getResourceServerInfo(
          null,
          resource.href,
        ),
      ).toMatchObject({ scope: expected });
    } finally {
      provider.close();
    }
  }
});
test("exact episode monitoring scope is independent of metadata search/addition and requires an explicit matching flag", async () => {
  const scope = "library:read series:monitor";
  expect(
    parsePrivateOAuthScope(scope, true, true, true, true, true, true, true),
  ).toBeNull();
  expect(
    parsePrivateOAuthScope(
      "series:monitor library:read",
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ),
  ).toBe(scope);
  for (const bad of [
    scope + " media:search",
    scope + " series:add",
    scope + " media:add",
    scope + " preferences:read",
    scope + " supervision:read",
    scope + " releases:search downloads:write",
    "series:monitor",
    scope + " series:monitor",
  ])
    expect(
      parsePrivateOAuthScope(
        bad,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
      ),
    ).toBeNull();
  let seriesMonitor = true,
    tokenScope = scope,
    seriesAdd = false;
  const read = createLocalPrivateOAuthTokenReader({
    resource,
    clientId,
    enableSeriesMonitor: true,
    enableSeriesAdd: true,
    enableMediaSearch: true,
    now: () => 1000,
    findToken: async () => ({
      isValid: true,
      clientId,
      accountId,
      aud: resource.href,
      exp: 200,
      scope: tokenScope,
      grantId,
    }),
    readConsent: async () => ({
      id: grantId,
      accountId,
      clientId,
      ...(seriesMonitor ? { seriesMonitor: true as const } : {}),
      ...(seriesAdd ? { seriesAdd: true as const } : {}),
    }),
  });
  expect(await read(token)).toMatchObject({ scopes: scope.split(" ") });
  seriesAdd = true;
  expect(await read(token)).toBeNull();
  seriesAdd = false;
  seriesMonitor = false;
  expect(await read(token)).toBeNull();
  seriesMonitor = true;
  tokenScope = "library:read";
  expect(await read(token)).toBeNull();
  const provider = createLocalPrivateOAuthProviderConfig({
    issuer,
    resource,
    clientId,
    redirectUri,
    isKnownAccount: async () => true,
    invalidResource: () => Error("invalid"),
    enableSeriesMonitor: true,
  });
  try {
    expect(
      await provider.configuration.features.resourceIndicators.getResourceServerInfo(
        null,
        resource.href,
      ),
    ).toMatchObject({ scope });
  } finally {
    provider.close();
  }
});

test("exact movie monitoring scope is independent of metadata search/addition and requires an explicit matching flag", async () => {
  const scope = "library:read movie:monitor";
  expect(
    parsePrivateOAuthScope(scope, true, true, true, true, true, true, true),
  ).toBeNull();
  expect(
    parsePrivateOAuthScope(
      "movie:monitor library:read",
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ),
  ).toBe(scope);
  for (const bad of [
    scope + " media:search",
    scope + " series:monitor",
    scope + " series:add",
    scope + " media:add",
    scope + " preferences:read",
    scope + " supervision:read",
    scope + " releases:search downloads:write",
    "movie:monitor",
    scope + " movie:monitor",
  ])
    expect(
      parsePrivateOAuthScope(
        bad,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
      ),
    ).toBeNull();
  let movieMonitor = true,
    tokenScope = scope,
    seriesAdd = false;
  const read = createLocalPrivateOAuthTokenReader({
    resource,
    clientId,
    enableMovieMonitor: true,
    enableSeriesAdd: true,
    enableMediaSearch: true,
    now: () => 1000,
    findToken: async () => ({
      isValid: true,
      clientId,
      accountId,
      aud: resource.href,
      exp: 200,
      scope: tokenScope,
      grantId,
    }),
    readConsent: async () => ({
      id: grantId,
      accountId,
      clientId,
      ...(movieMonitor ? { movieMonitor: true as const } : {}),
      ...(seriesAdd ? { seriesAdd: true as const } : {}),
    }),
  });
  expect(await read(token)).toMatchObject({ scopes: scope.split(" ") });
  seriesAdd = true;
  expect(await read(token)).toBeNull();
  seriesAdd = false;
  movieMonitor = false;
  expect(await read(token)).toBeNull();
  movieMonitor = true;
  tokenScope = "library:read";
  expect(await read(token)).toBeNull();
  const provider = createLocalPrivateOAuthProviderConfig({
    issuer,
    resource,
    clientId,
    redirectUri,
    isKnownAccount: async () => true,
    invalidResource: () => Error("invalid"),
    enableMovieMonitor: true,
  });
  try {
    expect(
      await provider.configuration.features.resourceIndicators.getResourceServerInfo(
        null,
        resource.href,
      ),
    ).toMatchObject({ scope });
  } finally {
    provider.close();
  }
});

test("series policy scope is independent of every other capability and must match consent exactly", async () => {
  const scope = "library:read series:policy";
  expect(parsePrivateOAuthScope(scope)).toBeNull();
  const parse = (value: string) =>
    parsePrivateOAuthScope(
      value,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    );
  expect(parse(scope)).toEqual(scope);
  for (const other of [
    "series:monitor",
    "movie:monitor",
    "series:add",
    "media:search",
    "preferences:read",
    "downloads:write",
    "series:policy",
  ])
    expect(parse(scope + " " + other)).toBeNull();
  let flag = true,
    episode = false,
    tokenScope = scope;
  const read = createLocalPrivateOAuthTokenReader({
    resource,
    clientId,
    enableSeriesPolicy: true,
    enableSeriesMonitor: true,
    now: () => 1000,
    findToken: async () => ({
      isValid: true,
      clientId,
      accountId,
      aud: resource.href,
      exp: 200,
      scope: tokenScope,
      grantId,
    }),
    readConsent: async () => ({
      id: grantId,
      accountId,
      clientId,
      ...(flag ? { seriesPolicy: true as const } : {}),
      ...(episode ? { seriesMonitor: true as const } : {}),
    }),
  });
  expect(await read(token)).toMatchObject({ scopes: scope.split(" ") });
  episode = true;
  expect(await read(token)).toBeNull();
  episode = false;
  flag = false;
  expect(await read(token)).toBeNull();
  flag = true;
  tokenScope = "library:read series:monitor";
  expect(await read(token)).toBeNull();
});

test("season policy scope is independent of every other capability and must match consent exactly", async () => {
  const scope = "library:read season:policy";
  expect(parsePrivateOAuthScope(scope)).toBeNull();
  const parse = (value: string) =>
    parsePrivateOAuthScope(
      value,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    );
  expect(parse(scope)).toEqual(scope);
  for (const other of [
    "series:monitor",
    "series:policy",
    "movie:monitor",
    "series:add",
    "media:search",
    "preferences:read",
    "downloads:write",
    "season:policy",
  ])
    expect(parse(scope + " " + other)).toBeNull();
  let flag = true,
    episode = false,
    tokenScope = scope;
  const read = createLocalPrivateOAuthTokenReader({
    resource,
    clientId,
    enableSeasonPolicy: true,
    enableSeriesMonitor: true,
    now: () => 1000,
    findToken: async () => ({
      isValid: true,
      clientId,
      accountId,
      aud: resource.href,
      exp: 200,
      scope: tokenScope,
      grantId,
    }),
    readConsent: async () => ({
      id: grantId,
      accountId,
      clientId,
      ...(flag ? { seasonPolicy: true as const } : {}),
      ...(episode ? { seriesMonitor: true as const } : {}),
    }),
  });
  expect(await read(token)).toMatchObject({ scopes: scope.split(" ") });
  episode = true;
  expect(await read(token)).toBeNull();
  episode = false;
  flag = false;
  expect(await read(token)).toBeNull();
  flag = true;
  tokenScope = "library:read series:monitor";
  expect(await read(token)).toBeNull();
});

test("release grab tokens are opt-in and require exact independently approved scope; no generic write or preference inheritance", async () => {
  const scope = "library:read release:grab";
  const switches = [
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
  ] as const;
  expect(parsePrivateOAuthScope(scope)).toBeNull();
  expect(parsePrivateOAuthScope("release:grab library:read", ...switches)).toBe(
    scope,
  );
  for (const value of [
    "release:grab",
    scope + " release:grab",
    scope + " downloads:write",
    scope + " preferences:read",
    scope + " movie:monitor",
  ])
    expect(parsePrivateOAuthScope(value, ...switches)).toBeNull();
  const options = {
    issuer,
    resource,
    redirectUri,
    clientId,
    isKnownAccount: async () => true,
    invalidResource: () => new Error("Unapproved resource"),
  };
  const enabled = createLocalPrivateOAuthProviderConfig({
    ...options,
    enableReleaseGrab: true,
  });
  const disabled = createLocalPrivateOAuthProviderConfig(options);
  try {
    expect(
      await enabled.configuration.features.resourceIndicators.getResourceServerInfo(
        null,
        resource.href,
      ),
    ).toMatchObject({ scope });
    expect(
      await disabled.configuration.features.resourceIndicators.getResourceServerInfo(
        null,
        resource.href,
      ),
    ).toMatchObject({ scope: "library:read" });
  } finally {
    enabled.close();
    disabled.close();
  }
  const record = {
    isValid: true,
    clientId,
    accountId,
    aud: resource.href,
    exp: 60,
    scope,
    grantId,
  };
  const consent = {
    id: grantId,
    accountId,
    clientId,
    releaseGrab: true as const,
  };
  const findToken = vi.fn(async () => record);
  const readConsent = vi.fn<() => Promise<typeof consent | null>>(
    async () => consent,
  );
  const settings = {
    resource,
    clientId,
    findToken,
    readConsent,
    now: () => 1000,
  };
  expect(await createLocalPrivateOAuthTokenReader(settings)(token)).toBeNull();
  const verify = createLocalPrivateOAuthTokenReader({
    ...settings,
    enableReleaseGrab: true,
  });
  expect(await verify(token)).toMatchObject({
    scopes: ["library:read", "release:grab"],
  });
  readConsent.mockResolvedValueOnce(null);
  expect(await verify(token)).toBeNull();
  findToken.mockResolvedValueOnce({ ...record, scope: "library:read" });
  expect(await verify(token)).toBeNull();
});
