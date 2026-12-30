import { randomBytes } from "node:crypto";
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createLocalMcpPrivateCatalogueEndpoint } from "../dist/http/local-mcp-private-catalogue-endpoint.js";
import { startLocalMcpPrivateCatalogueListener } from "../dist/http/local-mcp-private-catalogue-listener.js";
import { projectPrivateQualityProfiles } from "../dist/application/private-arr-quality-profile.js";
export async function makeQualityAppBrowserFixture() {
  const source = "arr-00000000-0000-0000-0000-000000000001",
    token = randomBytes(32).toString("base64url"),
    query = { source };
  let granted = true,
    scopes = ["library:read", "quality:read"];
  const reads = [];
  const leaf = (id, name, allowed) => ({
    id: 0,
    name: null,
    quality: { id, name },
    allowed,
    items: [],
  });
  const profiles = [
    {
      id: 7,
      name: "Example profile",
      cutoff: 1001,
      upgradeAllowed: true,
      items: [
        leaf(0, "Unknown", false),
        {
          id: 1001,
          name: "1080p group",
          allowed: true,
          quality: null,
          items: [leaf(3, "HDTV-1080p", true), leaf(7, "Bluray-1080p", false)],
        },
      ],
      minFormatScore: -10,
      cutoffFormatScore: 500,
      minUpgradeFormatScore: 3,
      formatItems: [{ id: 0, format: 12, name: "Example format", score: -5 }],
    },
    {
      id: 8,
      name: "Second profile",
      cutoff: 0,
      upgradeAllowed: false,
      items: [leaf(0, "Unknown", true)],
      minFormatScore: null,
      cutoffFormatScore: null,
      minUpgradeFormatScore: null,
      formatItems: [],
    },
  ];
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
        readQualityProfiles: async (auth, input) => {
          if (
            !granted ||
            auth.token !== token ||
            !auth.scopes.includes("quality:read") ||
            input.source !== source ||
            input.target !== undefined ||
            input.reuseObservation !== undefined
          )
            return null;
          reads.push(input);
          return projectPrivateQualityProfiles(
            "Radarr",
            input,
            profiles,
            new Date("2026-12-30T08:00:00Z"),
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
