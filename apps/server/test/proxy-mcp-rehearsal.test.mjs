import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { test } from "node:test";
import { URL, URLSearchParams } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { Provider, errors } from "oidc-provider";
import { createLocalOAuthFixtureProtocol } from "./local-mcp-oauth-fixture-protocol.mjs";
import { startLocalPrivateOAuthRuntime } from "../dist/http/local-private-oauth-runtime.js";
import { createLocalPrivateWebConsentRequests } from "../dist/application/local-mcp-oauth-consent-requests.js";
import { createLocalMcpPrivateConsent } from "../dist/application/local-mcp-private-consent.js";
import { buildApp } from "../dist/app.js";
import { projectPrivateCataloguePage } from "../dist/application/local-mcp-private-catalogue-page.js";

const host = "127.0.0.1";
const sonarr = "arr-f565db0e-21a1-448b-94bb-506d7ed92a30";
const radarr = "arr-f565db0e-21a1-448b-94bb-506d7ed92a31";
const readTool = "read_local_arr_catalogue_page";
const token = "ephemeral-mcp-rehearsal-fixture-token";

test("the MCP adapter has no default listener or untrusted transport mode", async () => {
  const capabilities = {
    issuer: "http://127.0.0.1:33699",
    verifier: {
      verifyAccessToken: async () => {
        throw new Error("never");
      },
    },
    readPage: async () => null,
  };
  assert.throws(
    () => buildApp({ proxyMcpRehearsal: capabilities }),
    /requires trusted proxy transport/u,
  );
  assert.throws(
    () =>
      buildApp({
        trustedProxyTransport: {
          origin: "https://arrpilot.example.test:33699",
          proxyAddresses: [host],
        },
        proxyMcpRehearsal: capabilities,
      }),
    /requires loopback HTTPS/u,
  );
  const app = buildApp();
  try {
    assert.equal(
      (await app.inject({ method: "POST", url: "/mcp" })).statusCode,
      404,
    );
  } finally {
    await app.close();
  }
});

async function startProxiedMcpFixture() {
  const temp = await mkdtemp(join(tmpdir(), "arrpilot-mcp-tls-"));
  const oldCa = getCACertificates("default");
  const sockets = new Set();
  let app;
  let edge;
  let closingApp;
  const closeApp = () => (closingApp ??= app?.close());
  let backendPort;
  try {
    const keyFile = join(temp, "fixture.key");
    const caFile = join(temp, "fixture.pem");
    execFileSync(
      "openssl",
      [
        "req",
        "-new",
        "-x509",
        "-nodes",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        "-days",
        "1",
        "-subj",
        "/CN=arrpilot-mcp-rehearsal.test",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
        "-keyout",
        keyFile,
        "-out",
        caFile,
      ],
      { stdio: "ignore", timeout: 5000 },
    );
    const ca = await readFile(caFile, "utf8");
    setDefaultCACertificates([...oldCa, ca]);
    edge = createServer(
      { key: await readFile(keyFile), cert: ca },
      (incoming, res) => {
        if (!backendPort) return void res.writeHead(503).end();
        const headers = [
          "Host",
          incoming.headers.host ?? "",
          "X-Forwarded-Proto",
          "https",
          "X-Forwarded-For",
          "192.0.2.31",
        ];
        for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
          const name = incoming.rawHeaders[i].toLowerCase();
          if (
            [
              "authorization",
              "origin",
              "sec-fetch-site",
              "accept",
              "content-type",
              "content-length",
              "mcp-protocol-version",
              "cookie",
            ].includes(name)
          )
            headers.push(name, incoming.rawHeaders[i + 1]);
        }
        const upstream = httpRequest(
          {
            hostname: host,
            port: backendPort,
            path: incoming.url,
            method: incoming.method,
            headers,
          },
          (reply) => {
            res.writeHead(reply.statusCode, reply.headers);
            reply.pipe(res);
          },
        );
        upstream.once("error", () => res.writeHead(502).end());
        incoming.pipe(upstream);
      },
    );
    edge.on("connection", (socket) => {
      sockets.add(socket);
      socket.once("close", () => sockets.delete(socket));
    });
    const listening = once(edge, "listening");
    edge.listen(0, host);
    await listening;
    const origin = "https://" + host + ":" + edge.address().port;
    return {
      origin,
      backend: () => "http://" + host + ":" + backendPort,
      async start(capabilities) {
        app = buildApp({
          trustedProxyTransport: { origin, proxyAddresses: [host] },
          proxyMcpRehearsal: capabilities,
        });
        await app.listen({ host, port: 0 });
        backendPort = app.server.address().port;
        return { close: closeApp };
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }

  async function close() {
    try {
      if (edge?.listening)
        await new Promise((resolve) => {
          edge.close(resolve);
          for (const socket of sockets) socket.destroy();
        });
      await closeApp();
    } finally {
      setDefaultCACertificates(oldCa);
      await rm(temp, { recursive: true, force: true });
    }
  }
}

test("MCP SDK reads two approved sources via real local TLS and loses access as grants change", async () => {
  const calls = [];
  const allowed = new Set([sonarr, radarr]);
  let verifierReads = 0;
  let active = true;
  let scope = ["library:read"];
  let grantResource;
  let client;
  const edge = await startProxiedMcpFixture();
  try {
    const { origin } = edge;
    const resource = new URL("/mcp", origin);
    const metadata = origin + "/.well-known/oauth-protected-resource/mcp";
    grantResource = resource;
    const issuer = "http://127.0.0.1:33699";
    await edge.start({
      issuer,
      verifier: {
        async verifyAccessToken(supplied) {
          verifierReads++;
          if (!active || supplied !== token)
            throw new OAuthError(
              OAuthErrorCode.InvalidToken,
              "Invalid access token",
            );
          return {
            token: supplied,
            clientId: "fixture-sdk",
            scopes: scope,
            expiresAt: Math.floor(Date.now() / 1000) + 60,
            resource: grantResource,
          };
        },
      },
      async readPage(auth, input, signal) {
        if (
          auth.clientId !== "fixture-sdk" ||
          !allowed.has(input.source) ||
          signal.aborted
        )
          return null;
        calls.push(input.source);
        const isSonarr = input.source === sonarr;
        const row = {
          id: 8,
          title: isSonarr ? "Série fictive" : "Film fictif",
          year: 2026,
          monitored: true,
        };
        return projectPrivateCataloguePage(
          isSonarr
            ? { kind: "sonarr", library: { series: [row] } }
            : {
                kind: "radarr",
                library: { movies: [{ ...row, hasFile: true }] },
              },
          input,
        );
      },
    });
    const callHeaders = {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      "MCP-Protocol-Version": "2025-11-25",
    };
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {},
    });
    function request(headers = {}, requestBody = body, url = resource) {
      return globalThis.fetch(url, {
        method: "POST",
        headers: { ...callHeaders, ...headers },
        body: requestBody,
        signal: globalThis.AbortSignal.timeout(5000),
        redirect: "error",
      });
    }
    const header = { Authorization: "Bearer " + token };
    const bare = await request({ Cookie: "__Host-arrpilot-session=fixture" });
    assert.equal(bare.status, 401);
    assert.ok(bare.headers.get("www-authenticate").includes(metadata));
    await bare.body?.cancel();
    assert.equal(verifierReads, 0);
    const doc = await (await globalThis.fetch(metadata)).json();
    assert.equal(doc.resource, resource.href);
    assert.deepEqual(doc.authorization_servers, [issuer]);
    assert.deepEqual(doc.scopes_supported, ["library:read"]);
    assert.equal(
      (await request({ ...header, Origin: "https://other.invalid" })).status,
      403,
    );
    assert.equal(
      (await request(header, body, resource.href + "?path=other")).status,
      404,
    );
    assert.equal(
      (await request(header, "x".repeat(16 * 1024 + 1))).status,
      413,
    );
    assert.equal(
      (await request(header, body, edge.backend() + "/mcp")).status,
      403,
    );
    assert.equal(verifierReads, 0);
    grantResource = new URL("https://127.0.0.1:33698/mcp");
    assert.equal((await request(header)).status, 401);
    grantResource = resource;
    scope = ["other:read"];
    assert.equal((await request(header)).status, 403);
    scope = ["library:read"];
    assert.deepEqual(calls, []);

    client = new Client({ name: "fixture-sdk", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(resource, {
        authProvider: { token: async () => token },
      }),
    );
    const tools = await client.listTools();
    assert.deepEqual(
      tools.tools.map(({ name }) => name),
      [readTool],
    );
    assert.equal(tools.tools[0].annotations.readOnlyHint, true);
    for (const [source, title] of [
      [sonarr, "Série fictive"],
      [radarr, "Film fictif"],
    ]) {
      const result = await client.callTool({
        name: readTool,
        arguments: { source },
      });
      assert.equal(result.structuredContent.rows[0].title, title);
    }
    allowed.delete(sonarr);
    const denied = await client.callTool({
      name: readTool,
      arguments: { source: sonarr },
    });
    assert.equal(denied.isError, true);
    assert.equal(denied.structuredContent, undefined);
    const retained = await client.callTool({
      name: readTool,
      arguments: { source: radarr },
    });
    assert.equal(retained.structuredContent.kind, "radarr");
    assert.deepEqual(calls, [sonarr, radarr, radarr]);
    active = false;
    assert.equal((await request(header)).status, 401);
  } finally {
    try {
      await client?.close();
    } finally {
      await edge.close();
    }
  }
});

test("real PKCE consent issues an MCP token for only the declared loopback HTTPS resource", async () => {
  const edge = await startProxiedMcpFixture();
  const clientId = "arrpilot-proxied-rehearsal";
  const redirectUri = "http://127.0.0.1:49153/pinned-arr-callback";
  const accountId = "fixture-only";
  const sourceIds = [sonarr, radarr];
  const revisions = new Map(sourceIds.map((id) => [id, "initial"]));
  const pending = createLocalPrivateWebConsentRequests({
    readScope: async (account) =>
      account === accountId ? new Set(revisions.keys()) : null,
  });
  const approvals = createLocalMcpPrivateConsent({
    readBinding: async (account, id) =>
      account === accountId && revisions.has(id)
        ? { id, revision: revisions.get(id) }
        : null,
  });
  const protocol = createLocalOAuthFixtureProtocol({
    accounts: new Map(),
    redirectUri,
    scope: "library:read",
  });
  const calls = [];
  let sessionActive = true;
  let runtime;
  let client;
  try {
    const options = {
      clientId,
      redirectUri,
      accountId,
      sourceIds,
      pending,
      approvals,
      createProvider: (authority, configuration) =>
        new Provider(authority, configuration),
      isKnownAccount: async (id) => id === accountId,
      invalidResource: () =>
        new errors.InvalidTarget("Unknown private resource"),
      invalidToken: () =>
        new OAuthError(OAuthErrorCode.InvalidToken, "Invalid access token"),
      onPending(handle, res) {
        res.writeHead(202, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ handle }));
      },
      async readPage(auth, input, signal) {
        const grant = await approvals.read(auth.extra?.consentId);
        if (!grant?.sources.includes(input.source) || signal.aborted)
          return null;
        calls.push(input.source);
        return projectPrivateCataloguePage(
          input.source === sonarr
            ? { kind: "sonarr", library: { series: [] } }
            : { kind: "radarr", library: { movies: [] } },
          input,
        );
      },
    };
    for (const origin of [
      edge.origin.replace("https:", "http:"),
      edge.origin + "/",
      edge.origin.replace("127.0.0.1", "fixture.invalid"),
    ]) {
      await assert.rejects(
        startLocalPrivateOAuthRuntime(options, {
          origin,
          start: () => assert.fail("Untrusted edge must not be started"),
        }),
        /requires exact loopback HTTPS/u,
      );
    }
    runtime = await startLocalPrivateOAuthRuntime(options, edge);
    const { issuer, resource } = runtime;
    assert.equal(resource.href, edge.origin + "/mcp");

    const fetch = (url, init) =>
      globalThis.fetch(url, {
        signal: globalThis.AbortSignal.timeout(5000),
        redirect: "error",
        ...init,
      });
    const discovery = await fetch(
      edge.origin + "/.well-known/oauth-protected-resource/mcp",
    );
    assert.equal(discovery.status, 200);
    const metadata = await discovery.json();
    assert.equal(metadata.resource, resource.href);
    assert.deepEqual(metadata.authorization_servers, [issuer]);
    const issuerMetadataResponse = await fetch(
      issuer + "/.well-known/oauth-authorization-server",
    );
    assert.equal(issuerMetadataResponse.status, 200);
    const issuerMetadata = await issuerMetadataResponse.json();
    assert.equal(issuerMetadata.issuer, issuer);
    assert.equal(new URL(issuerMetadata.authorization_endpoint).origin, issuer);
    assert.equal(new URL(issuerMetadata.token_endpoint).origin, issuer);
    const authorize = (decision) =>
      protocol.callIssuerForCode(
        new URL(issuerMetadata.authorization_endpoint),
        issuer,
        resource,
        clientId,
        async (handle) => {
          assert.deepEqual(
            (await pending.preview(accountId, handle)).sources,
            sourceIds,
          );
          assert.equal(
            await pending.decideBound(
              accountId,
              handle,
              decision,
              async () => true,
              async () => sessionActive,
            ),
            true,
          );
        },
      );
    const exchange = (choice, overrides = {}) =>
      fetch(issuerMetadata.token_endpoint, {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: clientId,
          code: choice.code,
          code_verifier: choice.verifier,
          redirect_uri: redirectUri,
          resource: resource.href,
          ...overrides,
        }),
      });

    const rejected = await authorize({ kind: "deny" });
    assert.equal(rejected.code, null);
    assert.equal(rejected.error, "access_denied");
    const approval = { kind: "approve", sources: sourceIds };
    const wrongTarget = await authorize(approval);
    assert.ok(wrongTarget.code);
    const downgraded = await exchange(wrongTarget, {
      resource: resource.href.replace("https:", "http:"),
    });
    assert.equal(downgraded.status, 400);
    assert.equal((await downgraded.json()).error, "invalid_target");
    const wrongPkce = await authorize(approval);
    assert.ok(wrongPkce.code);
    const invalidVerifier = await exchange(wrongPkce, {
      code_verifier: "a".repeat(43),
    });
    assert.equal(invalidVerifier.status, 400);
    assert.equal((await invalidVerifier.json()).error, "invalid_grant");
    assert.deepEqual(calls, []);

    const accepted = await authorize(approval);
    assert.ok(accepted.code);
    const minted = await exchange(accepted);
    assert.equal(minted.status, 200);
    const tokens = await minted.json();
    assert.equal(tokens.scope, "library:read");
    assert.equal(tokens.refresh_token, undefined);
    assert.equal(
      (await runtime.revalidate(tokens.access_token)).resource.href,
      resource.href,
    );
    const replay = await exchange(accepted);
    assert.equal(replay.status, 400);
    await replay.body?.cancel();

    // Obtain a new grant so replay-policy revocation can't affect this probe.
    const grant = await authorize(approval);
    const grantResponse = await exchange(grant);
    assert.equal(grantResponse.status, 200);
    const { access_token: accessToken } = await grantResponse.json();
    client = new Client({ name: clientId, version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(resource, {
        authProvider: { token: async () => accessToken },
      }),
    );
    const read = (source) =>
      client.callTool({ name: readTool, arguments: { source } });
    assert.deepEqual(
      (await client.listTools()).tools.map(({ name }) => name),
      [readTool],
    );
    assert.equal((await read(sonarr)).structuredContent.kind, "sonarr");
    assert.equal((await read(radarr)).structuredContent.kind, "radarr");
    revisions.set(sonarr, "replaced");
    assert.equal((await read(sonarr)).isError, true);
    assert.equal((await read(radarr)).structuredContent.kind, "radarr");
    sessionActive = false;
    await assert.rejects(read(radarr), /401|unauthorized|invalid token/iu);
    assert.deepEqual(calls, [sonarr, radarr, radarr]);
  } finally {
    try {
      await client?.close();
    } finally {
      try {
        await runtime?.close();
      } finally {
        await edge.close();
      }
    }
  }
});
