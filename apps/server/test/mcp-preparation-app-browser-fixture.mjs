import { randomBytes } from "node:crypto";
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createLocalMcpPrivateCatalogueEndpoint } from "../dist/http/local-mcp-private-catalogue-endpoint.js";
import { startLocalMcpPrivateCatalogueListener } from "../dist/http/local-mcp-private-catalogue-listener.js";
import { projectRadarrMoviePreparation } from "../dist/application/private-radarr-movie-preparation.js";
import { projectSonarrSeriesPreparation } from "../dist/application/private-sonarr-series-preparation.js";
export async function makePreparationAppBrowserFixture(kind) {
  const token = randomBytes(32).toString("base64url"),
    source = "arr-00000000-0000-0000-0000-000000000001",
    query =
      kind === "movie" ? { source, tmdbId: 12345 } : { source, tvdbId: 12346 };
  const refs = {
    profiles: [{ id: 11, label: "Fixture profile" }],
    folders: [{ id: 21, label: "Fixture folder" }],
    tags: [{ id: 31, label: "Fixture tag" }],
  };
  const common = {
    imdbId: null,
    title: "Fixture " + kind,
    originalTitle: null,
    year: 2026,
    overview: null,
    genres: null,
    runtime: null,
    reportedNativeId: null,
    registration: "not-checked",
  };
  const movie = {
    ...common,
    tmdbId: 12345,
    excluded: null,
    rating: null,
    reportedStatus: null,
    collection: null,
  };
  const series = {
    ...common,
    tvdbId: 12346,
    rating: null,
    status: "continuing",
    seriesType: "standard",
    seasons: [0, 1, 2],
    nextAiring: null,
  };
  const base = {
    state: "observed",
    source,
    observedAtMs: 1800000000000,
    matching: 1,
    conflicting: 0,
    truncated: false,
    presence: "not-checked",
  };
  let scopes = ["library:read", "media:search"],
    granted = true;
  const reads = [];
  const read = (type) => async (auth, input) => {
    if (
      !granted ||
      type !== kind ||
      auth.token !== token ||
      !auth.scopes.includes("media:search") ||
      input.source !== source ||
      (type === "movie" ? input.tmdbId !== 12345 : input.tvdbId !== 12346)
    )
      return null;
    reads.push(input);
    return type === "movie"
      ? projectRadarrMoviePreparation(
          input,
          { state: "not-observed" },
          { ...base, lookupVersion: "7.0.3.10918", candidates: [movie] },
          refs,
          1800000000000,
        )
      : projectSonarrSeriesPreparation(
          input,
          { state: "not-observed" },
          { ...base, lookupVersion: "4.0.20.3014", candidates: [series] },
          refs,
          1800000000000,
        );
  };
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
        readRadarrLookup: async () => null,
        readSonarrLookup: async () => null,
        readRadarrMoviePreparation: read("movie"),
        readSonarrSeriesPreparation: read("series"),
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
