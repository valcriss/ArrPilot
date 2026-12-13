import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { URL, URLSearchParams } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { Provider, errors } from "oidc-provider";
import { readDemoSeries } from "../dist/application/demo-series.js";
import { createLocalMcpOAuthCatalogue } from "../dist/http/local-mcp-oauth-catalogue.js";

const { AbortSignal, Request, fetch } = globalThis;
const host = "127.0.0.1";
const redirectUri = `http://${host}:49153/callback`;
const clientId = "arrpilot-fixture-client";
const accountId = "fake-catalogue-reader";
const scope = "library:read";
const version = "2025-11-25";
const bodyLimit = 256 * 1024;

async function listen(t, handler) {
  const server = createServer(handler);
  server.listen(0, host);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");
  return `http://${host}:${server.address().port}`;
}

function refuseForwarded(request, expectedOrigin) {
  return (
    request.headers.host !== new URL(expectedOrigin).host ||
    request.socket.remoteAddress !== host ||
    Object.keys(request.headers).some((key) =>
      /^(?:forwarded|x-forwarded-)/u.test(key),
    )
  );
}

function createFixtureIssuer(issuerOrigin, resource) {
  return new Provider(issuerOrigin, {
    clients: [
      {
        client_id: clientId,
        application_type: "native",
        grant_types: ["authorization_code"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        redirect_uris: [redirectUri],
      },
    ],
    responseTypes: ["code"],
    pkce: { required: () => true },
    ttl: {
      AccessToken: 90,
      AuthorizationCode: 60,
      Grant: 120,
      Interaction: 120,
      Session: 120,
    },
    cookies: { keys: [randomBytes(32).toString("base64url")] },
    features: {
      devInteractions: { enabled: false },
      resourceIndicators: {
        enabled: true,
        async getResourceServerInfo(_ctx, requested) {
          if (requested !== resource.href)
            throw new errors.InvalidTarget("Unknown fixture resource");
          return {
            scope,
            audience: resource.href,
            accessTokenFormat: "opaque",
            accessTokenTTL: 90,
          };
        },
      },
    },
    interactions: {
      url(_ctx, interaction) {
        return `/fixture-consent/${interaction.uid}`;
      },
    },
    async findAccount(_ctx, id) {
      if (id !== accountId) return undefined;
      return {
        accountId,
        async claims() {
          return { sub: accountId };
        },
      };
    },
  });
}

async function consentForFixture(provider, req, res) {
  // Not an app sign-in or a shortcut in a production login. Only this test
  // process can grant a single fictitious account's fixed read capability.
  const { prompt, params, session } = await provider.interactionDetails(
    req,
    res,
  );
  assert.equal(params.client_id, clientId);
  assert.equal(params.redirect_uri, redirectUri);
  if (prompt.name === "login") {
    await provider.interactionFinished(req, res, { login: { accountId } });
  } else if (prompt.name === "consent") {
    assert.equal(session?.accountId, accountId);
    const grant = new provider.Grant({ accountId, clientId });
    const requestedResources = prompt.details.missingResourceScopes ?? {};
    for (const [resource, value] of Object.entries(requestedResources)) {
      assert.deepEqual(value, [scope]);
      grant.addResourceScope(resource, scope);
    }
    await provider.interactionFinished(req, res, {
      consent: { grantId: await grant.save() },
    });
  } else {
    throw new Error("Unexpected fixture interaction");
  }
}

function cookieJar() {
  const jar = new Map();
  return {
    add(response) {
      for (const entry of response.headers.getSetCookie()) {
        const [pair, ...attributes] = entry.split(";");
        const delimiter = pair.indexOf("=");
        const name = pair.slice(0, delimiter);
        const value = pair.slice(delimiter + 1);
        const pathname =
          attributes
            .find((s) => /^\s*Path=/iu.test(s))
            ?.trim()
            .slice(5) ?? "/";
        const key = `${name}\n${pathname}`;
        if (value) jar.set(key, { name, value, pathname });
        else jar.delete(key);
      }
    },
    get(url) {
      return Array.from(jar.values())
        .filter(
          ({ pathname }) =>
            url.pathname === pathname ||
            url.pathname.startsWith(
              pathname.endsWith("/") ? pathname : pathname + "/",
            ),
        )
        .sort((a, b) => b.pathname.length - a.pathname.length)
        .map(({ name, value }) => `${name}=${value}`)
        .join("; ");
    },
  };
}

async function callIssuerForCode(authorization, issuer, resource) {
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const next = new URL(authorization);
  next.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope,
    resource: resource.href,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  const callback = await followConsent(next, issuer, state);
  return { code: callback.get("code"), verifier };
}

async function followConsent(next, issuer, state) {
  const jar = cookieJar();
  for (let hop = 0; hop < 10; hop++) {
    assert.equal(next.origin, issuer);
    const response = await fetch(next, {
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
      headers: { cookie: jar.get(next) },
    });
    jar.add(response);
    assert.ok(
      [302, 303].includes(response.status),
      `Unexpected issuer status ${response.status} at ${next.pathname}`,
    );
    const location = response.headers.get("location");
    assert.ok(location);
    next = new URL(location, issuer);
    await response.body?.cancel();
    if (next.origin !== issuer) {
      assert.equal(next.origin + next.pathname, redirectUri);
      assert.equal(next.searchParams.get("state"), state);
      const code = next.searchParams.get("code");
      assert.ok(
        code,
        `Fixture authorization failed: ${next.searchParams.get("error") ?? "no code"}`,
      );
      return next.searchParams;
    }
  }
  throw new Error(
    "Fixture authorization did not return to the registered callback",
  );
}

test("a local client discovers OAuth, uses PKCE and lists only its read tool until revocation", async (t) => {
  let catalogue;
  const resourceOrigin = await listen(t, (req, res) => {
    void (async () => {
      if (
        refuseForwarded(req, resourceOrigin) ||
        !req.url?.startsWith("/") ||
        req.url.startsWith("//")
      ) {
        res.writeHead(403).end();
        return;
      }
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > bodyLimit) {
          res.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const response = await catalogue.fetch(
        new Request(resourceOrigin + req.url, {
          method: req.method,
          headers: Object.entries(req.headers).flatMap(([key, value]) =>
            value === undefined
              ? []
              : Array.isArray(value)
                ? value.map((v) => [key, v])
                : [[key, value]],
          ),
          body: bytes > 0 ? Buffer.concat(chunks) : undefined,
        }),
      );
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    })().catch(() => res.writeHead(500).end());
  });
  const resource = new URL("/mcp", resourceOrigin);
  let provider;
  const issuer = await listen(t, (req, res) => {
    if (refuseForwarded(req, issuer)) {
      res.writeHead(403).end();
      return;
    }
    if (
      req.method === "GET" &&
      /^\/fixture-consent\/[A-Za-z0-9_-]+$/u.test(req.url ?? "")
    ) {
      void consentForFixture(provider, req, res).catch(() =>
        res.writeHead(500).end(),
      );
    } else {
      provider.callback()(req, res);
    }
  });
  provider = createFixtureIssuer(issuer, resource);
  catalogue = createLocalMcpOAuthCatalogue({
    resourceOrigin,
    issuer,
    verifier: {
      async verifyAccessToken(token) {
        const grantToken = await provider.AccessToken.find(token);
        if (
          !grantToken ||
          !grantToken.isValid ||
          grantToken.aud !== resource.href ||
          grantToken.clientId !== clientId ||
          grantToken.accountId !== accountId
        )
          throw new OAuthError(
            OAuthErrorCode.InvalidToken,
            "Invalid access token",
          );
        return {
          token,
          clientId,
          resource,
          expiresAt: grantToken.exp,
          scopes: grantToken.scope.split(" "),
        };
      },
    },
  });
  t.after(() => catalogue.close());

  async function send(method, token, params) {
    return fetch(resource, {
      method: "POST",
      signal: AbortSignal.timeout(5000),
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        "mcp-protocol-version": version,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  }
  const proxied = await fetch(resource, {
    headers: { "x-forwarded-host": new URL(resourceOrigin).host },
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(proxied.status, 403);
  const unauthorized = await send("tools/list");
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.headers.get("cache-control"), "no-store");
  const metadataUrl = unauthorized.headers
    .get("www-authenticate")
    .match(/resource_metadata="([^"]+)"/u)?.[1];
  assert.equal(
    metadataUrl,
    resourceOrigin + "/.well-known/oauth-protected-resource/mcp",
  );
  const discovery = await fetch(metadataUrl, {
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(discovery.status, 200);
  assert.deepEqual((await discovery.json()).authorization_servers, [issuer]);
  const authServer = await fetch(
    issuer + "/.well-known/oauth-authorization-server",
    { signal: AbortSignal.timeout(5000) },
  );
  assert.equal(authServer.status, 200);
  const metadata = await authServer.json();
  assert.equal(metadata.issuer, issuer);
  assert.equal(new URL(metadata.authorization_endpoint).origin, issuer);
  assert.equal(new URL(metadata.token_endpoint).origin, issuer);
  assert.deepEqual(metadata.code_challenge_methods_supported, ["S256"]);

  const issue = () =>
    callIssuerForCode(metadata.authorization_endpoint, issuer, resource);
  function redeem({ code, verifier }) {
    return fetch(metadata.token_endpoint, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        redirect_uri: redirectUri,
        resource: resource.href,
        code,
        code_verifier: verifier,
      }),
    });
  }
  const first = await issue();
  assert.equal(
    (
      await redeem({
        ...first,
        verifier: randomBytes(32).toString("base64url"),
      })
    ).status,
    400,
  );
  const state = randomBytes(24).toString("base64url");
  let authorization;
  let codeVerifier;
  let tokens;
  let discoveryState;
  const oauthProvider = {
    redirectUrl: redirectUri,
    clientMetadata: {
      redirect_uris: [redirectUri],
      client_name: clientId,
      token_endpoint_auth_method: "none",
      scope,
    },
    state: () => state,
    saveDiscoveryState: (value) => {
      discoveryState = value;
    },
    discoveryState: () => discoveryState,
    clientInformation: () => ({ client_id: clientId, issuer }),
    tokens: () => tokens,
    saveTokens: (next) => {
      tokens = next;
    },
    redirectToAuthorization: (url) => {
      authorization = url;
    },
    saveCodeVerifier: (verifier) => {
      codeVerifier = verifier;
    },
    codeVerifier: () => codeVerifier,
  };
  const makeTransport = () =>
    new StreamableHTTPClientTransport(resource, {
      authProvider: oauthProvider,
      fetch: async (target, options) => {
        const url = new URL(target instanceof Request ? target.url : target);
        assert.ok([resourceOrigin, issuer].includes(url.origin));
        return fetch(target, {
          ...options,
          redirect: "error",
          signal: AbortSignal.any(
            [options?.signal, AbortSignal.timeout(5000)].filter(Boolean),
          ),
        });
      },
    });
  const challengeClient = new Client({ name: clientId, version: "1.0.0" });
  t.after(() => challengeClient.close());
  const challengeTransport = makeTransport();
  await assert.rejects(
    () => challengeClient.connect(challengeTransport),
    UnauthorizedError,
  );
  assert.equal(
    authorization.origin + authorization.pathname,
    metadata.authorization_endpoint,
  );
  assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
  assert.equal(authorization.searchParams.get("resource"), resource.href);
  const callback = await followConsent(authorization, issuer, state);
  assert.equal(callback.get("iss"), issuer);
  await challengeTransport.finishAuth(callback);
  const code = callback.get("code");
  assert.equal(tokens.scope, scope);
  assert.equal(tokens.refresh_token, undefined);
  const token = tokens.access_token;
  assert.equal(typeof token, "string");

  const client = new Client({ name: clientId, version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(makeTransport());
  assert.equal(
    client.getServerVersion()?.name,
    "arrpilot-oauth-fixture-reader",
  );
  assert.deepEqual(
    (await client.listTools()).tools.map(({ name }) => name),
    ["list_library_series"],
  );
  const args = { name: "list_library_series", arguments: {} };
  assert.deepEqual(
    (await client.callTool(args)).structuredContent,
    readDemoSeries(),
  );
  // An unadvertised action remains unusable even with a valid token.
  const unlisted = await client
    .callTool({ ...args, name: "add_series" })
    .catch(() => undefined);
  assert.equal(unlisted?.structuredContent, undefined);
  const storedGrantToken = await provider.AccessToken.find(token);
  assert.ok(storedGrantToken);
  await storedGrantToken.destroy();
  assert.equal((await send("tools/call", token, args)).status, 401);
  assert.equal((await redeem({ code, verifier: codeVerifier })).status, 400);
});
