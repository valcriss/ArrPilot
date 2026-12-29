import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createHash } from "node:crypto";
import { createLocalPrivateWebConsentRequests } from "../application/local-mcp-oauth-consent-requests.js";
import { createLocalMcpPrivateConsent } from "../application/local-mcp-private-consent.js";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createServer, request as httpsRequest } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { expect, test, vi } from "vitest";
import {
  privateCataloguePageInput,
  projectPrivateCataloguePage,
} from "../application/local-mcp-private-catalogue-page.js";
import { registerTrustedProxyOAuthFixtureIssuer } from "./trusted-proxy-oauth-fixture-issuer.js";
import { registerTrustedProxyMcpResource } from "./trusted-proxy-mcp-resource.js";

const hostname = "arrpilot.example.test";
const source = "arr-f565db0e-21a1-448b-94bb-506d7ed92a30";
const secondSource = "arr-f565db0e-21a1-448b-94bb-506d7ed92a31";
const token = "fixture-not-a-production-token";

test("explicit production origin and peers fail closed before resource registration", async () => {
  const app = Fastify();
  const capabilities = {
    verifier: {
      verifyAccessToken: vi.fn(async () => {
        throw new Error("must not verify");
      }),
    },
    readPage: vi.fn(async () => null),
  };
  try {
    for (const origin of [
      "http://arrpilot.example.test",
      "https://127.0.0.1:8080",
      "https://arrpilot.example.test/",
      "https://arrpilot.example.test:0",
      "https://test.localhost",
    ])
      expect(() =>
        registerTrustedProxyMcpResource(
          app,
          { origin, proxyAddresses: ["127.0.0.1"] },
          capabilities,
        ),
      ).toThrow("Invalid production MCP resource origin");
    expect(() =>
      registerTrustedProxyMcpResource(
        app,
        { origin: "https://arrpilot.example.test", proxyAddresses: [] },
        capabilities,
      ),
    ).toThrow("Invalid web authentication proxy addresses");
    expect((await app.inject({ url: "/mcp" })).statusCode).toBe(404);
    expect(capabilities.verifier.verifyAccessToken).not.toHaveBeenCalled();
  } finally {
    await app.close();
  }
});

test("issuer without the explicit synthetic approval fixture cannot finish an interaction", async () => {
  const app = Fastify();
  const origin = "https://arrpilot.example.test";
  const config = {
    origin,
    proxyAddresses: ["127.0.0.1"],
    clientId: "synthetic-client",
    redirectUri: "https://client.example.test/callback",
  };
  try {
    expect(() =>
      registerTrustedProxyOAuthFixtureIssuer(app, {
        ...config,
        origin: "http://arrpilot.example.test",
      }),
    ).toThrow("Invalid HTTPS OAuth fixture origin");
    const issuer = registerTrustedProxyOAuthFixtureIssuer(app, config);
    expect(await issuer.revalidate("not-an-issued-token")).toBeNull();
    const response = await app.inject({
      url: "/private-interaction/synthetic",
      headers: {
        host: "arrpilot.example.test",
        "x-forwarded-proto": "https",
        "x-forwarded-for": "192.0.2.31",
      },
    });
    expect(response.statusCode).toBe(403);
  } finally {
    await app.close();
  }
});

test(
  "real TLS edge and SDK enforce production-shaped resource authority and read-only grants",
  { timeout: 15000 },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "arrpilot-production-mcp-"));
    const app = Fastify({ logger: false, trustProxy: false });
    const untrusted = Fastify({ logger: false, trustProxy: false });
    let edge: ReturnType<typeof createServer> | undefined;
    let client: Client | undefined;
    let backend: AddressInfo | undefined;
    let resource: URL;
    let active = true;
    let audience: URL;
    let scopes = ["library:read"];
    const accountId = "synthetic-account";
    let signedIn = true;
    let approvalHandle: string | undefined;
    const pendingRequests = createLocalPrivateWebConsentRequests({
      readScope: async () => new Set([source, secondSource]),
    });
    const approvals = createLocalMcpPrivateConsent({
      readBinding: async (account, id) =>
        account === accountId && [source, secondSource].includes(id)
          ? { id, revision: "synthetic-revision" }
          : null,
    });
    let issuer:
      ReturnType<typeof registerTrustedProxyOAuthFixtureIssuer> | undefined;
    const verifyAccessToken = vi.fn(async (supplied: string) => {
      if (supplied !== token) {
        const actual = await issuer?.revalidate(supplied);
        if (actual) return actual;
      }
      if (!active || supplied !== token)
        throw new OAuthError(
          OAuthErrorCode.InvalidToken,
          "Invalid access token",
        );
      return {
        token: supplied,
        clientId: "synthetic-client",
        scopes,
        expiresAt: Math.floor(Date.now() / 1000) + 60,
        resource: audience,
      };
    });
    const readPage = vi.fn<
      Parameters<typeof registerTrustedProxyMcpResource>[2]["readPage"]
    >(async (auth, input, signal) => {
      const parsed = privateCataloguePageInput.safeParse(input);
      if (
        auth.clientId !== "synthetic-client" ||
        !parsed.success ||
        ![source, secondSource].includes(parsed.data.source) ||
        signal.aborted
      )
        return null;
      if (auth.token !== token) {
        const consentId = auth.extra?.consentId;
        const grant =
          typeof consentId === "string"
            ? await approvals.read(consentId)
            : null;
        if (
          !grant?.sources.includes(parsed.data.source) ||
          grant.accountId !== accountId
        )
          return null;
      }
      return projectPrivateCataloguePage(
        {
          kind: "sonarr",
          library: {
            series: [
              {
                id: 8,
                title:
                  parsed.data.source === source
                    ? "Synthetic source"
                    : "Second synthetic source",
                year: 2026,
                monitored: true,
              },
            ],
          },
        },
        parsed.data,
      );
    });
    try {
      const keyFile = join(directory, "key.pem"),
        certFile = join(directory, "cert.pem");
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
          "/CN=" + hostname,
          "-addext",
          "subjectAltName=DNS:" + hostname,
          "-keyout",
          keyFile,
          "-out",
          certFile,
        ],
        { stdio: "ignore", timeout: 5000 },
      );
      const [key, cert] = await Promise.all([
        readFile(keyFile),
        readFile(certFile),
      ]);
      edge = createServer({ key, cert }, (incoming, response) => {
        if (!backend) return void response.writeHead(503).end();
        const headers = [
          "Host",
          incoming.headers.host ?? "",
          "X-Forwarded-Proto",
          "https",
          "X-Forwarded-For",
          incoming.socket.remoteAddress ?? "",
        ];
        for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
          const name = incoming.rawHeaders[i]!.toLowerCase();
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
            headers.push(name, incoming.rawHeaders[i + 1]!);
        }
        const upstream = httpRequest(
          {
            hostname: "127.0.0.1",
            port: backend.port,
            path: incoming.url,
            method: incoming.method,
            headers,
          },
          (reply) => {
            response.writeHead(reply.statusCode ?? 502, reply.headers);
            reply.pipe(response);
          },
        );
        upstream.once("error", () => response.writeHead(502).end());
        incoming.pipe(upstream);
      });
      const listen = once(edge, "listening");
      edge.listen(0, "127.0.0.1");
      await listen;
      const port = (edge.address() as AddressInfo).port;
      const origin = `https://${hostname}:${port}`;
      resource = new URL("/mcp", origin);
      audience = resource;
      const clientId = "synthetic-client";
      const callback = "https://client.example.test/oauth/callback";
      issuer = registerTrustedProxyOAuthFixtureIssuer(
        app,
        {
          origin,
          proxyAddresses: ["127.0.0.1"],
          clientId,
          redirectUri: callback,
        },
        {
          accountId,
          sourceIds: [source, secondSource],
          pending: pendingRequests,
          approvals,
          onPending(handle, response) {
            approvalHandle = handle;
            response
              .writeHead(200, { "Content-Type": "text/plain" })
              .end("Synthetic approval pending");
          },
        },
      );
      registerTrustedProxyMcpResource(
        app,
        { origin, proxyAddresses: ["127.0.0.1"] },
        { verifier: { verifyAccessToken }, readPage },
      );
      registerTrustedProxyMcpResource(
        untrusted,
        { origin, proxyAddresses: ["192.0.2.10"] },
        { verifier: { verifyAccessToken }, readPage },
      );
      await app.listen({ host: "127.0.0.1", port: 0 });
      backend = app.server.address() as AddressInfo;
      await untrusted.listen({ host: "127.0.0.1", port: 0 });
      // Real TLS with the fixture DNS name and certificate validation. DNS is
      // mapped only inside this request helper; no global DNS/store modification.
      const fixtureFetch: typeof fetch = async (input, init) => {
        const req = new Request(input, init);
        const url = new URL(req.url);
        if (url.origin !== origin)
          throw new Error("Fixture destination refused");
        const bytes = req.body ? Buffer.from(await req.arrayBuffer()) : null;
        const headers: Record<string, string> = Object.fromEntries(req.headers);
        headers.host = url.host;
        if (bytes) headers["content-length"] = String(bytes.length);
        return new Promise<Response>((resolve, reject) => {
          const outgoing = httpsRequest(
            {
              hostname: "127.0.0.1",
              port,
              servername: hostname,
              ca: cert,
              method: req.method,
              path: url.pathname + url.search,
              headers,
              signal: req.signal,
            },
            (reply) => {
              const chunks: Buffer[] = [];
              reply.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
              reply.once("error", reject);
              reply.once("end", () => {
                const status = reply.statusCode ?? 502;
                const h = new Headers();
                for (let i = 0; i < reply.rawHeaders.length; i += 2)
                  h.append(reply.rawHeaders[i]!, reply.rawHeaders[i + 1]!);
                resolve(
                  new Response(
                    [204, 205, 304].includes(status)
                      ? null
                      : new Uint8Array(Buffer.concat(chunks)),
                    { status, headers: h },
                  ),
                );
              });
            },
          );
          outgoing.setTimeout(3000, () =>
            outgoing.destroy(new Error("Fixture deadline")),
          );
          outgoing.once("error", reject);
          outgoing.end(bytes ?? undefined);
        });
      };
      // Actual OIDC discovery and authorization initiation on the same
      // production-shaped authority. Consent is a synthetic, explicitly
      // approved capability, not a production Web user or persisted MFA.
      const discovery = await fixtureFetch(
        origin + "/.well-known/oauth-authorization-server",
      );
      expect(discovery.status).toBe(200);
      expect(await discovery.json()).toMatchObject({
        issuer: origin,
        authorization_endpoint: origin + "/auth",
        token_endpoint: origin + "/token",
        code_challenge_methods_supported: ["S256"],
      });
      const verifier = "b".repeat(64);
      const authRequest = new URL("/auth", origin);
      authRequest.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: callback,
        response_type: "code",
        scope: "library:read",
        state: "synthetic-state",
        resource: resource.href,
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
        code_challenge_method: "S256",
      }).toString();
      const pending = await fixtureFetch(authRequest);
      expect([302, 303]).toContain(pending.status);
      const next = new URL(pending.headers.get("location")!, origin);
      expect(next.origin).toBe(origin);
      expect(next.pathname).toMatch(/^\/private-interaction\/[A-Za-z0-9_-]+$/u);
      expect(
        pending.headers
          .getSetCookie()
          .some(
            (c) =>
              c.includes("arrpilot_edge_oauth_interaction=") &&
              /; secure(?:;|$)/iu.test(c) &&
              /; httponly(?:;|$)/iu.test(c),
          ),
      ).toBe(true);
      expect((await fixtureFetch(next)).status).toBe(403);
      const foreign = new URL(authRequest);
      foreign.searchParams.set(
        "redirect_uri",
        "https://other.invalid/callback",
      );
      const bad = await fixtureFetch(foreign);
      expect(bad.status).toBeGreaterThanOrEqual(400);
      expect(bad.headers.get("location")).toBeNull();
      const noChallenge = new URL(authRequest);
      noChallenge.searchParams.delete("code_challenge");
      noChallenge.searchParams.delete("code_challenge_method");
      const missing = await fixtureFetch(noChallenge);
      const safeRedirect = missing.headers.get("location");
      if (safeRedirect) {
        const u = new URL(safeRedirect, origin);
        expect(u.origin).toBe(new URL(callback).origin);
        expect(u.searchParams.has("code")).toBe(false);
        expect(u.searchParams.has("error")).toBe(true);
      } else expect(missing.status).toBeGreaterThanOrEqual(400);
      expect(
        (await fixtureFetch(origin + "/reg", { method: "POST" })).status,
      ).toBe(404);
      expect(
        (
          await fetch(
            `http://127.0.0.1:${backend.port}/.well-known/oauth-authorization-server`,
          )
        ).status,
      ).toBe(403);
      const metadata = await fixtureFetch(
        origin + "/.well-known/oauth-protected-resource/mcp",
      );
      expect(metadata.status).toBe(200);
      expect(await metadata.json()).toMatchObject({
        resource: resource.href,
        authorization_servers: [origin],
        scopes_supported: ["library:read"],
      });
      const raw = () => ({
        method: "POST",
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {},
        }),
      });
      expect(
        (
          await fixtureFetch(resource, {
            ...raw(),
            headers: {
              ...raw().headers,
              Cookie: "__Host-arrpilot-session=fixture",
            },
          })
        ).status,
      ).toBe(401);
      expect(verifyAccessToken).not.toHaveBeenCalled();
      const auth = { Authorization: "Bearer " + token };
      expect(
        (
          await fixtureFetch(resource, {
            ...raw(),
            headers: {
              ...raw().headers,
              ...auth,
              Origin: "https://other.invalid",
            },
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await fixtureFetch(resource.href + "?unexpected=yes", {
            ...raw(),
            headers: { ...raw().headers, ...auth },
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await fetch(`http://127.0.0.1:${backend.port}/mcp`, {
            ...raw(),
            headers: { ...raw().headers, ...auth },
          })
        ).status,
      ).toBe(403);
      const wrongPeer = await fetch(
        `http://127.0.0.1:${(untrusted.server.address() as AddressInfo).port}/mcp`,
        {
          ...raw(),
          headers: {
            ...raw().headers,
            ...auth,
            Host: new URL(origin).host,
            "X-Forwarded-Proto": "https",
            "X-Forwarded-For": "192.0.2.10",
          },
        },
      );
      expect(wrongPeer.status).toBe(403);
      expect(verifyAccessToken).not.toHaveBeenCalled();
      audience = new URL("https://other.invalid/mcp");
      expect(
        (
          await fixtureFetch(resource, {
            ...raw(),
            headers: { ...raw().headers, ...auth },
          })
        ).status,
      ).toBe(401);
      audience = resource;
      scopes = ["other:read"];
      expect(
        (
          await fixtureFetch(resource, {
            ...raw(),
            headers: { ...raw().headers, ...auth },
          })
        ).status,
      ).toBe(403);
      scopes = ["library:read"];
      expect(readPage).not.toHaveBeenCalled();
      // Preserve provider-issued Secure cookies, explicitly approve only the
      // synthetic source, then exchange the real authorization code via PKCE.
      const jar = new Map<string, string>();
      function absorb(response: Response) {
        for (const cookie of response.headers.getSetCookie()) {
          const match = /^([^=]+)=([^;]*)/u.exec(cookie);
          if (match?.[2]) jar.set(match[1]!, match[2]);
          else if (match) jar.delete(match[1]!);
        }
      }
      absorb(pending);
      const browserHeaders = () => ({
        Cookie: [...jar].map(([key, value]) => key + "=" + value).join("; "),
      });
      const waitConsent = await fixtureFetch(next, {
        headers: browserHeaders(),
      });
      absorb(waitConsent);
      expect(waitConsent.status).toBe(200);
      expect(await waitConsent.text()).toBe("Synthetic approval pending");
      expect(approvalHandle).toBeDefined();
      expect(
        await pendingRequests.preview(accountId, approvalHandle!),
      ).toMatchObject({
        scope: "library:read",
        sources: [source, secondSource],
      });
      expect(
        await pendingRequests.decideBound(
          accountId,
          approvalHandle!,
          {
            kind: "approve",
            sources: ["arr-f565db0e-21a1-448b-94bb-506d7ed92a32"],
          },
          async () => true,
          async () => signedIn,
        ),
      ).toBe(false);
      expect(
        await pendingRequests.decideBound(
          accountId,
          approvalHandle!,
          { kind: "approve", sources: [source, secondSource] },
          async () => true,
          async () => signedIn,
          () => new Uint8Array(32).fill(8),
        ),
      ).toBe(true);
      let redirect = next;
      for (let hop = 0; hop < 5 && redirect.origin === origin; hop++) {
        const response = await fixtureFetch(redirect, {
          headers: browserHeaders(),
        });
        absorb(response);
        expect([302, 303]).toContain(response.status);
        redirect = new URL(response.headers.get("location")!, origin);
      }
      expect(redirect.origin + redirect.pathname).toBe(callback);
      expect(redirect.searchParams.get("state")).toBe("synthetic-state");
      const code = redirect.searchParams.get("code");
      expect(code).toBeTruthy();
      const exchange = () =>
        fixtureFetch(origin + "/token", {
          method: "POST",
          body: new URLSearchParams({
            grant_type: "authorization_code",
            client_id: clientId,
            redirect_uri: callback,
            code: code!,
            code_verifier: verifier,
            resource: resource.href,
          }),
        });
      const redeemed = await exchange();
      expect(redeemed.status).toBe(200);
      const issued = (await redeemed.json()) as {
        access_token: string;
        refresh_token?: string;
      };
      expect(issued.access_token).toBeTruthy();
      expect(issued.refresh_token).toBeUndefined();
      const liveGrant = await issuer!.revalidate(issued.access_token);
      expect(liveGrant).toMatchObject({
        clientId,
        scopes: ["library:read"],
        extra: { accountId },
      });
      client = new Client({
        name: "production-shaped-fixture",
        version: "1.0.0",
      });
      await client.connect(
        new StreamableHTTPClientTransport(resource, {
          fetch: fixtureFetch,
          authProvider: { token: async () => issued.access_token },
        }),
      );
      const tools = await client.listTools();
      expect(tools.tools.map((tool) => tool.name)).toEqual([
        "read_local_arr_catalogue_page",
        "get_upcoming_movies",
        "get_movie_release_dates",
      ]);
      expect(
        tools.tools.every(
          (tool) =>
            tool.annotations?.readOnlyHint === true &&
            tool.annotations.destructiveHint === false,
        ),
      ).toBe(true);
      const result = await client.callTool({
        name: "read_local_arr_catalogue_page",
        arguments: { source },
      });
      expect(result.structuredContent).toMatchObject({
        rows: [{ title: "Synthetic source" }],
      });
      expect(readPage).toHaveBeenCalledTimes(1);
      const consentId = liveGrant?.extra?.consentId;
      expect(typeof consentId).toBe("string");
      expect(
        approvals.revokeSource(accountId, consentId as string, source),
      ).toBe(true);
      const denied = await client.callTool({
        name: "read_local_arr_catalogue_page",
        arguments: { source },
      });
      expect(denied.isError).toBe(true);
      expect(denied.structuredContent).toBeUndefined();
      const retained = await client.callTool({
        name: "read_local_arr_catalogue_page",
        arguments: { source: secondSource },
      });
      expect(retained.structuredContent).toMatchObject({
        rows: [{ title: "Second synthetic source" }],
      });
      signedIn = false;
      expect(await issuer!.revalidate(issued.access_token)).toBeNull();
      expect(
        (
          await fixtureFetch(resource, {
            ...raw(),
            headers: {
              ...raw().headers,
              Authorization: "Bearer " + issued.access_token,
            },
          })
        ).status,
      ).toBe(401);
      expect((await exchange()).status).toBe(400);
      active = false;
      expect(
        (
          await fixtureFetch(resource, {
            ...raw(),
            headers: { ...raw().headers, ...auth },
          })
        ).status,
      ).toBe(401);
    } finally {
      await client?.close();
      if (edge?.listening)
        await new Promise<void>((resolve, reject) =>
          edge!.close((error) => (error ? reject(error) : resolve())),
        );
      await Promise.all([app.close(), untrusted.close()]);
      await rm(directory, { recursive: true, force: true });
    }
  },
);
