import { randomBytes } from "node:crypto";
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createLocalMcpPrivateCatalogueEndpoint } from "../dist/http/local-mcp-private-catalogue-endpoint.js";
import { createPrivateLookupPages } from "../dist/application/private-lookup-pagination.js";
import { startLocalMcpPrivateCatalogueListener } from "../dist/http/local-mcp-private-catalogue-listener.js";

export async function makeLookupAppBrowserFixture(kind, paged = false) {
  const token = randomBytes(32).toString("base64url"),
    source = "arr-00000000-0000-0000-0000-000000000001";
  const query = {
    source,
    query: { mode: "title", title: "Fixture", year: 2026 },
  };
  const reads = [];
  const pages = createPrivateLookupPages();
  let providerCalls = 0,
    presenceCalls = 0;
  let scopes = ["library:read", "media:search"];
  const common = {
    imdbId: "tt1234567",
    title: "Fixture title",
    originalTitle: null,
    year: 2026,
    overview: "<img src=x onerror=alert(1)>",
    genres: ["Drama"],
    runtime: 90,
    reportedNativeId: 7,
    registration: "not-checked",
  };
  const movie = {
    ...common,
    tmdbId: 42,
    excluded: null,
    rating: { provider: "tmdb", tenths: 82, votes: 50 },
    reportedStatus: "released",
    collection: { tmdbId: 321, title: "Fixture saga" },
  };
  const series = {
    ...common,
    tvdbId: 52,
    rating: { provider: "sonarr-reported", tenths: 73, votes: 12 },
    status: "continuing",
    seriesType: "standard",
    seasons: [0, 1, 2],
    nextAiring: "2027-01-02T00:00:00Z",
  };
  const read = (mode) => (auth, input) => {
    if (
      mode !== kind ||
      auth.token !== token ||
      !auth.scopes.includes("media:search") ||
      input.source !== source ||
      input.query.mode !== "title" ||
      input.query.title !== "Fixture" ||
      input.query.year !== 2026
    )
      return null;
    reads.push({ mode, input });
    const candidate = mode === "radarr" ? movie : series;
    const second =
      mode === "radarr"
        ? { ...movie, tmdbId: 43, title: "Fixture alternate" }
        : { ...series, tvdbId: 53, title: "Fixture alternate" };
    if (paged && input.sessionId !== undefined) {
      const page = pages.read(
        input,
        "fixture-actor",
        token,
        "fixture-revision",
      );
      if (input.verifyPresenceId === undefined) return page;
      if (
        !page ||
        !page.candidates.some(
          (c) =>
            (mode === "radarr" ? c.tmdbId : c.tvdbId) ===
            input.verifyPresenceId,
        )
      )
        return null;
      presenceCalls++;
      return {
        ...page,
        presenceCheck: {
          state: "registered",
          candidateId: input.verifyPresenceId,
          observedAtMs: Date.now(),
          nativeId: 7,
          profileId: 3,
          monitored: true,
          fileState: mode === "radarr" ? "reported" : "unknown",
          quality: mode === "radarr" ? "Bluray-1080p" : null,
        },
      };
    }
    ++providerCalls;
    const observation = {
      state: "observed",
      source,
      observedAtMs: 1800000000000,
      lookupVersion: mode === "radarr" ? "7.0.3.10918" : "4.0.20.3014",
      matching: paged ? 13 : 3,
      conflicting: 1,
      truncated: false,
      presence: "not-checked",
      candidates: paged
        ? Array.from({ length: 12 }, (_, i) => ({
            ...candidate,
            [mode === "radarr" ? "tmdbId" : "tvdbId"]:
              (mode === "radarr" ? 42 : 52) + i,
            title: `Fixture page ${i + 1}`,
          }))
        : [candidate, second],
    };
    return paged
      ? pages.save(
          input,
          "fixture-actor",
          token,
          "fixture-revision",
          observation,
        )
      : observation;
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
        readRadarrLookup: read("radarr"),
        readSonarrLookup: read("sonarr"),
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
    providerCalls: () => providerCalls,
    presenceCalls: () => presenceCalls,
    dropScope: () => {
      scopes = ["library:read"];
    },
    close: async () => {
      await client.close();
      await listener.close();
    },
  };
}
