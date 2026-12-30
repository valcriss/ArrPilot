import { randomBytes } from "node:crypto";
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createLocalMcpPrivateCatalogueEndpoint } from "../dist/http/local-mcp-private-catalogue-endpoint.js";
import { startLocalMcpPrivateCatalogueListener } from "../dist/http/local-mcp-private-catalogue-listener.js";

export async function makeQueueAppBrowserFixture() {
  const source = "arr-00000000-0000-0000-0000-000000000001";
  const token = randomBytes(32).toString("base64url");
  const query = { source, page: 1, filters: { protocol: "torrent" } };
  let granted = true,
    scopes = ["library:read", "downloads:read"];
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
              scopes,
              expiresAt: Math.floor(Date.now() / 1000) + 120,
            };
          },
        },
        readPage: async () => null,
        readQueue: async (auth, input) => {
          if (
            !granted ||
            auth.token !== token ||
            !auth.scopes.includes("downloads:read") ||
            input.source !== source ||
            input.filters?.protocol !== "torrent" ||
            input.comparison !== undefined
          )
            return null;
          reads.push(input);
          return {
            state: "observed",
            kind: "radarr",
            page: input.page,
            totalRecords: 26,
            nextPage: input.page === 1 ? 2 : null,
            beyondPageLimit: false,
            observedAt: "2026-12-30T08:00:00Z",
            appliedFilters: input.filters,
            rows: [
              {
                queueId: input.page,
                label:
                  input.page === 1 ? "<script>fixture</script>" : "Second page",
                state: "downloading",
                progress: 10,
                sizeBytes: 100000000,
                remainingBytes: 90000000,
                telemetry: {
                  nativeStatus: "downloading",
                  nativeTrackedState: "downloading",
                  attention: "ok",
                  nativeMessageReported: false,
                  protocol: "torrent",
                  reportedResolution: 1080,
                  addedAt: null,
                  estimatedCompletionAt: "2026-12-30T10:00:00Z",
                  estimateProvenance: "native",
                },
              },
            ],
          };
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
    reads: () =>
      reads.map((item) => ({ ...item, filters: { ...item.filters } })),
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
