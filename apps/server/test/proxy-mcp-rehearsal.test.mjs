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
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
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

test("MCP SDK reads two approved sources via real local TLS and loses access as grants change", async () => {
  const temp = await mkdtemp(join(tmpdir(), "arrpilot-mcp-tls-"));
  const oldCa = getCACertificates("default");
  const sockets = new Set();
  const calls = [];
  const allowed = new Set([sonarr, radarr]);
  let verifierReads = 0;
  let active = true;
  let scope = ["library:read"];
  let grantResource;
  let app;
  let client;
  let edge;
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
    const resource = new URL("/mcp", origin);
    const metadata = origin + "/.well-known/oauth-protected-resource/mcp";
    grantResource = resource;
    const issuer = "http://127.0.0.1:33699";
    app = buildApp({
      trustedProxyTransport: { origin, proxyAddresses: [host] },
      proxyMcpRehearsal: {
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
      },
    });
    await app.listen({ host, port: 0 });
    backendPort = app.server.address().port;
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
      (
        await request(
          header,
          body,
          "http://" + host + ":" + backendPort + "/mcp",
        )
      ).status,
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
      try {
        if (edge?.listening)
          await new Promise((resolve) => {
            edge.close(resolve);
            for (const socket of sockets) socket.destroy();
          });
        await app?.close();
      } finally {
        setDefaultCACertificates(oldCa);
        await rm(temp, { recursive: true, force: true });
      }
    }
  }
});
