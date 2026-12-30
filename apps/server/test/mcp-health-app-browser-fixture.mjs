import { randomBytes } from "node:crypto";
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createLocalMcpPrivateCatalogueEndpoint } from "../dist/http/local-mcp-private-catalogue-endpoint.js";
import { startLocalMcpPrivateCatalogueListener } from "../dist/http/local-mcp-private-catalogue-listener.js";

export async function makeHealthAppBrowserFixture() {
  const source = "arr-00000000-0000-0000-0000-000000000001";
  const token = randomBytes(32).toString("base64url");
  const query = { source, days: 1 };
  let granted = true,
    scopes = ["library:read", "health:read"];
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
        readHealthHistory: async (auth, input) => {
          if (
            !granted ||
            auth.token !== token ||
            !auth.scopes.includes("health:read") ||
            input.source !== source ||
            input.trendPage !== undefined
          )
            return null;
          reads.push(input);
          const observedAtMs = Date.parse("2026-12-30T12:00:00Z");
          const long = input.days > 7;
          const fromMs = long
            ? Math.floor(observedAtMs / 86400000) * 86400000 -
              (input.days - 1) * 86400000
            : observedAtMs - input.days * 86400000;
          const span = observedAtMs - fromMs,
            half = span / 2;
          const stale = input.days !== 1;
          return {
            source,
            days: input.days,
            observedAtMs,
            ...(long
              ? { windowBasis: "utc-calendar-days", quantilePrecisionMs: 100 }
              : {}),
            statistics: {
              fromMs,
              toMs: observedAtMs,
              duration: {
                operational: half,
                degraded: 0,
                unavailable: 0,
                "auth-rejected": 0,
                incompatible: 0,
                maintenance: 0,
                unknown: half,
              },
              coverageRatio: 0.5,
              availableRatio: 1,
              operationalRatio: 1,
              eligibleObservedMs: half,
              observedChecks: 1,
              errorRatio: 0,
              latency: {
                count: 1,
                minMs: 42,
                maxMs: 42,
                meanMs: 42,
                medianMs: 42,
                p95Ms: 42,
              },
            },
            latest: {
              state: "operational",
              observedAtMs: observedAtMs - (stale ? 61000 : 1000),
              latencyMs: 42,
              stale,
            },
            incidents: [],
            incidentsTruncated: false,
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
