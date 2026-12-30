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
  createPrivateReleasePages,
  projectPrivateReleaseObservation,
} from "../dist/application/private-arr-release-search.js";
export async function makeReleaseAppBrowserFixture() {
  const token = randomBytes(32).toString("base64url"),
    source = "arr-00000000-0000-0000-0000-000000000001";
  const target = { kind: "film", movieId: 42, tmdbId: 12345 },
    query = { source, target, filter: "all", page: 1, pageSize: 2 };
  const pages = createPrivateReleasePages(),
    reads = [];
  let scopes = ["library:read", "releases:search"],
    granted = true,
    searches = 0;
  const native = {
    approved: true,
    rejected: false,
    temporarilyRejected: false,
    downloadAllowed: true,
    mappedMovieId: 42,
    tmdbId: 12345,
    title: "Fixture native release",
    quality: { quality: { id: 5, name: "HDTV", resolution: 1080 } },
    size: 1024,
    protocol: "torrent",
    age: 2,
    customFormatScore: 4,
    customFormats: [{ name: "Example" }],
    indexer: "Fixture indexer",
    indexerId: 21,
    guid: "private-fixture-guid",
    downloadUrl: "https://fixture.invalid/private",
    rejections: [],
  };
  const observation = projectPrivateReleaseObservation(target, [
    native,
    {
      ...native,
      title: "Fixture rejected release",
      size: 2048,
      guid: "private-guid-2",
      approved: false,
      rejected: true,
      rejections: ["Release is blocklisted"],
    },
    { ...native, title: "Fixture third release", guid: "private-guid-3" },
  ]);
  if (!observation) throw Error("Invalid synthetic release observation");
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
        readReleases: async (auth, input) => {
          if (
            !granted ||
            auth.token !== token ||
            !auth.scopes.includes("releases:search") ||
            input.source !== source ||
            input.prepareRank !== undefined ||
            input.confirmPreparationRef !== undefined ||
            input.compareFileRank !== undefined
          )
            return null;
          reads.push(input);
          if (input.sessionId === undefined) {
            searches++;
            return pages.save(
              input,
              "actor",
              "grant",
              "revision",
              target,
              observation,
            );
          }
          return pages.read(input, "actor", "grant", "revision");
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
    reads: () => reads.map((x) => ({ ...x })),
    searches: () => searches,
    revoke: () => {
      granted = false;
    },
    dropScope: () => {
      scopes = ["library:read"];
    },
    close: async () => {
      await client.close();
      await listener.close();
    },
  };
}
