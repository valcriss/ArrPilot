import { randomBytes } from "node:crypto";
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createLocalMcpPrivateCatalogueEndpoint } from "../dist/http/local-mcp-private-catalogue-endpoint.js";
import { startLocalMcpPrivateCatalogueListener } from "../dist/http/local-mcp-private-catalogue-listener.js";
import {
  projectPrivateWanted,
  attachPrivateWantedTriage,
  attachPrivateWantedSourceSummary,
} from "../dist/application/private-arr-wanted.js";
export async function makeWantedAppBrowserFixture() {
  const source = "arr-00000000-0000-0000-0000-000000000001";
  const token = randomBytes(32).toString("base64url");
  const query = {
    source,
    mode: "missing",
    monitored: true,
    page: 1,
    triage: true,
    sourceTotals: true,
  };
  let granted = true,
    scopes = ["library:read", "quality:read", "downloads:read"];
  const reads = [];
  const at = new Date("2026-12-30T08:00:00Z");
  const listener = await startLocalMcpPrivateCatalogueListener(
    (resourceOrigin) => {
      const resource = new URL("/mcp", resourceOrigin);
      return createLocalMcpPrivateCatalogueEndpoint({
        resourceOrigin,
        issuer: resourceOrigin,
        // Loopback SDK fixture; production scope discovery is tested on the
        // trusted HTTPS edge in production-oauth-runtime.test.mjs.
        verifier: {
          async verifyAccessToken(candidate) {
            if (candidate !== token)
              throw new OAuthError(
                OAuthErrorCode.InvalidToken,
                "Invalid fixture token",
              );
            return {
              token,
              clientId: "fixture-app-host",
              resource,
              scopes,
              expiresAt: Math.floor(Date.now() / 1000) + 120,
            };
          },
        },
        readPage: async () => null,
        readWanted: async (auth, input) => {
          if (
            !granted ||
            auth.token !== token ||
            !auth.scopes.includes("quality:read") ||
            !auth.scopes.includes("downloads:read") ||
            input.source !== source ||
            input.mode !== "missing" ||
            !input.monitored ||
            input.triage !== true ||
            input.sourceTotals !== true ||
            input.selection !== undefined ||
            input.targetedSearch !== undefined
          )
            return null;
          reads.push(input);
          const records = Array.from(
            { length: input.page === 1 ? 25 : 1 },
            (_, i) => ({
              id: input.page === 1 ? i + 1 : 26,
              tmdbId: 12345 + i,
              title:
                input.page === 2
                  ? "Second page"
                  : i === 0
                    ? "<script>fixture</script>"
                    : "Synthetic " + (i + 1),
              hasFile: false,
              monitored: true,
              qualityProfileId: 11,
              isAvailable: true,
            }),
          );
          const base = projectPrivateWanted(
            "Radarr",
            input,
            { page: input.page, pageSize: 25, totalRecords: 26, records },
            at,
          );
          const triaged = attachPrivateWantedTriage(base, null, null);
          return attachPrivateWantedSourceSummary(triaged, []);
        },
      });
    },
  );
  const client = new Client({ name: "fixture-app-host", version: "1.0.0" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL("/mcp", listener.origin), {
        authProvider: { token: async () => token },
      }),
    );
  } catch (e) {
    await client.close();
    await listener.close();
    throw e;
  }
  return {
    client,
    query,
    reads: () => reads.map((item) => ({ ...item })),
    revoke: () => {
      granted = false;
    },
    dropScope: () => {
      scopes = [];
    },
    close: async () => {
      await client.close();
      await listener.close();
    },
  };
}
