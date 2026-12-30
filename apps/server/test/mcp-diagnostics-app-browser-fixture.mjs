import { randomBytes } from "node:crypto";
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createPrivateSourceDiagnosticsGroup } from "../dist/application/private-source-diagnostics-group.js";
import { createLocalMcpPrivateCatalogueEndpoint } from "../dist/http/local-mcp-private-catalogue-endpoint.js";
import { startLocalMcpPrivateCatalogueListener } from "../dist/http/local-mcp-private-catalogue-listener.js";

function evidence(source, at) {
  const health = {
    source,
    observedAtMs: at,
    days: 1,
    statistics: {
      fromMs: at - 86400000,
      toMs: at,
      duration: {
        operational: 0,
        degraded: 0,
        unavailable: 0,
        "auth-rejected": 0,
        incompatible: 0,
        maintenance: 0,
        unknown: 86400000,
      },
      coverageRatio: 0,
      availableRatio: null,
      operationalRatio: null,
      eligibleObservedMs: 0,
      observedChecks: 0,
      errorRatio: null,
      latency: null,
    },
    latest: null,
    incidents: [],
    incidentsTruncated: false,
  };
  const latest = {
    observedAtMs: at - 60000,
    state: "observed",
    queue: {
      total: 30,
      rows: 25,
      waiting: 10,
      downloading: 8,
      paused: 2,
      importing: 1,
      blocked: 1,
      failed: 1,
      other: 2,
      sizeKnown: 20,
      sizeBytes: 1000,
      remainingKnown: 10,
      remainingBytes: 500,
    },
    history: null,
  };
  const downloads = {
    source,
    observedAtMs: at,
    days: 1,
    intervalMs: 60000,
    fromMs: Math.floor(at / 60000) * 60000 - 86400000,
    toMs: Math.floor(at / 60000) * 60000,
    expectedSlots: 1440,
    recordedSlots: 1,
    maintenanceSlots: 0,
    missingSlots: 1439,
    queue: {
      complete: 0,
      partial: 1,
      unavailable: 0,
      peakReportedTotal: 30,
      peakDownloadingInPage: 8,
    },
    history: { complete: 0, partial: 0, unavailable: 1 },
    latest,
    latestStale: false,
    recent: [latest],
    basis: "sampled-page-counts-not-transfer-totals",
  };
  return { health, downloads };
}
export async function makeDiagnosticsAppBrowserFixture(count = 2) {
  const source = "arr-00000000-0000-0000-0000-000000000001",
    other = "arr-00000000-0000-0000-0000-000000000002",
    token = randomBytes(32).toString("base64url"),
    query = {
      sources: [
        source,
        other,
        ...Array.from(
          { length: count - 2 },
          (_, i) =>
            "arr-00000000-0000-0000-0000-" + String(i + 3).padStart(12, "0"),
        ),
      ],
    };
  let grants = new Set(query.sources),
    scopes = ["library:read"];
  const reads = [];
  const service = createPrivateSourceDiagnosticsGroup({
    async readSourceDiagnosticEvidenceGroup(actor, allowed) {
      if (actor !== "fixture-owner") throw Error("Wrong fixture actor");
      reads.push([...allowed]);
      const at = Date.now();
      return {
        observedAtMs: at,
        items: allowed.map((s) => ({ source: s, evidence: evidence(s, at) })),
      };
    },
  });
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
        readSourceDiagnosticsGroup: async (auth, raw, signal) => {
          if (auth.token !== token || !auth.scopes.includes("library:read"))
            return null;
          return service("fixture-owner", raw, {
            signal,
            stillSignedIn: async () => true,
            readRestriction: async () => new Set(grants),
          });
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
    reads: () => reads.map((s) => [...s]),
    partial: () => {
      grants = new Set([source]);
    },
    revoke: () => {
      grants.clear();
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
