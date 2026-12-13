import { randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { checkLocalFixtureMcpConnection } from "../dist/application/local-mcp-connection-check.js";
import { readDemoSeries } from "../dist/application/demo-series.js";
import { createLocalMcpOAuthCatalogue } from "../dist/http/local-mcp-oauth-catalogue.js";

const { Request, Response } = globalThis;
const origin = "http://127.0.0.1:49154";
const issuer = "http://127.0.0.1:49155";
const resource = new URL("/mcp", origin);
const metadata = new URL("/.well-known/oauth-protected-resource/mcp", origin);
const tool = "list_library_series";

/** Private in-process fixture. No sockets, credentials from Web, or test
 * traffic to an actual OAuth issuer or client app. */
export async function runLocalMcpConnectionProbe() {
  const credential = randomBytes(32).toString("base64url");
  const fixture = createLocalMcpOAuthCatalogue({
    resourceOrigin: origin,
    issuer,
    verifier: {
      async verifyAccessToken(candidate) {
        if (candidate !== credential)
          throw new OAuthError(
            OAuthErrorCode.InvalidToken,
            "Invalid fixture token",
          );
        return {
          token: credential,
          clientId: "local-check",
          resource,
          expiresAt: Math.floor(Date.now() / 1000) + 10,
          scopes: ["library:read"],
        };
      },
    },
  });
  const client = new Client({ name: "arrpilot-local-check", version: "1.0.0" });
  try {
    return await checkLocalFixtureMcpConnection({
      async discovery() {
        const response = await fixture.fetch(new Request(metadata));
        if (!response.ok) return false;
        const document = await response.json();
        return (
          document.resource === resource.href &&
          isDeepStrictEqual(document.authorization_servers, [issuer]) &&
          isDeepStrictEqual(document.scopes_supported, ["library:read"])
        );
      },
      async protectedRead() {
        const response = await fixture.fetch(
          new Request(resource, { method: "POST" }),
        );
        const challenge = response.headers.get("www-authenticate");
        return (
          response.status === 401 &&
          challenge?.startsWith("Bearer ") === true &&
          challenge.includes(`resource_metadata="${metadata.href}"`)
        );
      },
      async catalogueRead() {
        const transport = new StreamableHTTPClientTransport(resource, {
          authProvider: { token: async () => credential },
          async fetch(target, options) {
            const req = new Request(target, options);
            if (req.url !== resource.href)
              return new Response(null, { status: 404 });
            return fixture.fetch(req);
          },
        });
        await client.connect(transport, { timeout: 5000 });
        const tools = (await client.listTools(undefined, { timeout: 5000 }))
          .tools;
        if (
          !isDeepStrictEqual(
            tools.map(({ name }) => name),
            [tool],
          ) ||
          tools[0].annotations?.readOnlyHint !== true
        )
          return false;
        const report = await client.callTool(
          { name: tool, arguments: {} },
          undefined,
          { timeout: 5000 },
        );
        return (
          !report.isError &&
          isDeepStrictEqual(report.structuredContent, readDemoSeries())
        );
      },
    });
  } finally {
    await Promise.allSettled([client.close(), fixture.close()]);
  }
}
