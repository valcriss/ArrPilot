import { randomBytes } from "node:crypto";
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import {
  privateGroupedCalendarMcpInput,
  projectPrivateGroupedCalendar,
} from "../dist/application/private-grouped-calendar.js";
import { createLocalMcpPrivateCatalogueEndpoint } from "../dist/http/local-mcp-private-catalogue-endpoint.js";
import { startLocalMcpPrivateCatalogueListener } from "../dist/http/local-mcp-private-catalogue-listener.js";

/** Actual SDK/HTTP resource and tool handler, but only a synthetic projected
 * calendar. The browser never receives this fixture's bearer. The host test
 * is the one caller of the authenticated SDK, with live fixture grant state. */
export async function makeCalendarAppBrowserFixture() {
  const source = "arr-00000000-0000-0000-0000-000000000001",
    other = "arr-00000000-0000-0000-0000-000000000002",
    token = randomBytes(32).toString("base64url");
  const query = {
    sources: [
      { source, kind: "radarr" },
      { source: other, kind: "radarr" },
    ],
    window: { from: "2026-12-29", to: "2027-01-04", includeUnmonitored: true },
    page: 1,
  };
  const rows = Array.from({ length: 21 }, (_, i) => ({
    id: i + 1,
    canonicalId: 100 + i,
    title:
      i === 0
        ? "<img src=x onerror=alert(1)> fixture"
        : `Fixture calendar ${String(i + 1).padStart(2, "0")}`,
    year: 2026,
    monitored: true,
    hasFile: false,
    releaseDates: { digitalOn: i === 0 ? "2026-12-29" : "2027-01-02" },
  }));
  const second = [{ ...rows[0], releaseDates: { digitalOn: "2027-01-01" } }];
  let granted = true,
    partial = false,
    scopes = ["library:read"];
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
        readGroupedCalendar: async (auth, raw, signal) => {
          const p = privateGroupedCalendarMcpInput.safeParse(raw);
          if (
            auth.token !== token ||
            !granted ||
            signal.aborted ||
            !p.success ||
            p.data.sources.length !== 2 ||
            p.data.sources[0].source !== source ||
            p.data.sources[1].source !== other ||
            p.data.sources.some((s) => s.kind !== "radarr")
          )
            return null;
          reads.push(p.data);
          return projectPrivateGroupedCalendar(p.data, [
            {
              source,
              kind: "radarr",
              observation: { state: "observed", rows },
            },
            {
              source: other,
              kind: "radarr",
              observation: partial
                ? { state: "unavailable" }
                : { state: "observed", rows: second },
            },
          ]);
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
    partial: () => {
      partial = true;
    },
    reads: () => [...reads],
    dropScope: () => {
      scopes = [];
    },
    revoke: () => {
      granted = false;
    },
    close: async () => {
      await client.close();
      await listener.close();
    },
  };
}
