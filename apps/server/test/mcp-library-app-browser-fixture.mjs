import { randomBytes } from "node:crypto";
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import {
  privateLibraryOverviewInput,
  projectLibraryOverview,
} from "../dist/application/private-library-overview.js";
import { projectPrivateLibraryStatistics } from "../dist/application/private-library-statistics.js";
import { createLocalMcpPrivateCatalogueEndpoint } from "../dist/http/local-mcp-private-catalogue-endpoint.js";
import { startLocalMcpPrivateCatalogueListener } from "../dist/http/local-mcp-private-catalogue-listener.js";

/** Actual SDK/HTTP resource and tool handler, but only a synthetic projected
 * catalogue. The browser never receives this fixture's bearer. The host test
 * is the one caller of the authenticated SDK, with live fixture grant state. */
export async function makeLibraryAppBrowserFixture() {
  const source = "arr-00000000-0000-0000-0000-000000000001",
    other = "arr-00000000-0000-0000-0000-000000000002",
    token = randomBytes(32).toString("base64url");
  const now = "2026-12-29T11:00:00.000Z";
  const rows = Array.from({ length: 21 }, (_, i) => ({
    canonicalId: i + 1,
    title: `Fixture SDK title ${String(i + 1).padStart(2, "0")}`,
    fileState: "reported",
    monitored: true,
    resolution: 1080,
  }));
  const stats = projectPrivateLibraryStatistics(
    "radarr",
    source,
    rows.map((r) => ({
      year: 2026,
      monitored: r.monitored,
      files: r.fileState,
      reportedResolution: r.resolution,
      reportedFileBytes: 100,
    })),
    now,
  );
  let granted = true;
  const reads = [];
  const listener = await startLocalMcpPrivateCatalogueListener(
    (resourceOrigin) => {
      const resource = new URL("/mcp", resourceOrigin);
      return createLocalMcpPrivateCatalogueEndpoint({
        resourceOrigin,
        issuer: resourceOrigin,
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
              scopes: ["library:read"],
              expiresAt: Math.floor(Date.now() / 1000) + 120,
            };
          },
        },
        readPage: async () => null,
        libraryOverview: async (auth, raw, signal) => {
          const p = privateLibraryOverviewInput.safeParse(raw);
          if (
            auth.token !== token ||
            !granted ||
            signal.aborted ||
            !p.success ||
            p.data.sources.length !== 2 ||
            p.data.sources[0] !== source ||
            p.data.sources[1] !== other
          )
            return null;
          reads.push({
            sources: p.data.sources,
            page: p.data.page,
            filterKind: p.data.filterKind,
          });
          return projectLibraryOverview(
            p.data,
            [
              {
                source,
                kind: "radarr",
                observedAt: now,
                rows,
                statistics: stats,
              },
              null,
            ],
            now,
          );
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
    query: { sources: [source, other], page: 1, filterKind: "all" },
    reads: () => [...reads],
    revoke: () => {
      granted = false;
    },
    close: async () => {
      await client.close();
      await listener.close();
    },
  };
}
