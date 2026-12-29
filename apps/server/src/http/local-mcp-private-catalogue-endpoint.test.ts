import {
  seriesAdditionBatchChildId,
  seriesAdditionBatchDigest,
} from "../application/sonarr-series-addition-batch-contract.js";
import { projectPrivateLibraryStatistics } from "../application/private-library-statistics.js";
import { privateSourceIncidentsInput } from "../application/private-source-incidents.js";
import {
  projectPrivateQualityProfiles,
  projectPrivateQualityAssignment,
  attachPrivateQualityAssessment,
} from "../application/private-arr-quality-profile.js";
import { sonarrModeChildId } from "../application/sonarr-episode-mode-execution.js";
import {
  episodeMonitoringBatchChildId,
  episodeMonitoringBatchDigest,
} from "../application/sonarr-episode-monitoring-batch-contract.js";
import {
  movieMonitoringBatchDigest,
  movieMonitoringBatchChildId,
} from "../application/radarr-movie-monitoring-batch-contract.js";
import {
  movieAdditionBatchChildId,
  movieAdditionBatchDigest,
} from "../application/radarr-movie-addition-batch-contract.js";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const origin = "http://127.0.0.1:30801";
const issuer = "http://127.0.0.1:30802";
const resource = new URL("/mcp", origin);
const testMessage = (method: string, params?: unknown) =>
  JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });

test("the dedicated local resource never registers demo, write, or download tools", async () => {
  let revoked = false;
  let visible = true;
  let tooLarge = false;
  let badReply: "throw" | "metadata" | undefined;
  let cacheEvidence = false;
  let statsEvidence: "valid" | "wrong-source" | undefined;
  const readPage = vi.fn(async (_auth: unknown, query: unknown) => {
    if (
      !visible ||
      typeof query !== "object" ||
      query === null ||
      !("source" in query) ||
      query.source !== source
    )
      return null;
    if (tooLarge)
      return {
        state: "unavailable" as const,
        reason: "catalogue-too-large" as const,
      };
    if (badReply === "throw")
      throw new Error("never serialize upstream context");
    if (
      "releaseWindow" in query ||
      ("title" in query && query.title === "tmdb:123")
    ) {
      const day = new Date().toISOString().slice(0, 10);
      return {
        state: "observed" as const,
        kind: "radarr" as const,
        page: 1,
        totalMatches: 1,
        nextPage: null,
        rows: [
          {
            title: "Test Film",
            year: 2027,
            monitored: true,
            files: "none" as const,
            releaseDates: { digitalOn: day },
          },
        ],
        ...("releaseWindow" in query
          ? { releaseCoverage: { considered: 3, outside: 1, missing: 1 } }
          : {}),
      };
    }
    if ("extendedRadarr" in query && query.extendedRadarr === true)
      return {
        state: "observed" as const,
        kind: "radarr" as const,
        page: 500,
        totalMatches: 10_000,
        nextPage: null,
        ...(statsEvidence
          ? {
              statistics: projectPrivateLibraryStatistics(
                "radarr",
                statsEvidence === "wrong-source"
                  ? "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2"
                  : source,
                Array.from({ length: 10000 }, () => ({
                  year: 2026,
                  monitored: true,
                  files: "reported" as const,
                  reportedFileBytes: 123,
                })),
                "2026-12-28T12:00:00.000Z",
              ),
            }
          : {}),
        ...(cacheEvidence
          ? {
              observation: {
                observedAt: "2026-12-28T00:00:00.000Z",
                reuse: "cached" as const,
                warning: "not-current-state-proof" as const,
              },
            }
          : {}),
        rows: Array.from({ length: 20 }, (_, i) => ({
          title: "Movie " + (9981 + i),
          year: 2026,
          monitored: true,
          files: "reported" as const,
        })),
      };
    return {
      ...(badReply === "metadata"
        ? { internal: "never return vendor metadata" }
        : {}),
      state: "observed" as const,
      kind: "sonarr" as const,
      page: 1,
      totalMatches: 1,
      nextPage: null,
      rows: [
        {
          title: "Test",
          year: 2020,
          monitored: false,
          files: "unknown" as const,
        },
      ],
    };
  });
  const target = {
    source,
    kind: "sonarr",
    candidate: { service: "tvdb", id: 401 },
  } as const;
  const readDestination = vi.fn(async () => ({
    ...target,
    mode: "read-only" as const,
    state: "blocked" as const,
    registration: { state: "existing" as const, nativeId: 31 },
  }));
  let calendarEvidence = false;
  const readSonarrCalendar = vi.fn(async () => ({
    state: "observed" as const,
    observedAt: "2027-01-02T18:00:00.000Z",
    ...(calendarEvidence
      ? {
          observation: {
            observedAt: "2027-01-02T18:00:00.000Z",
            reuse: "cached" as const,
            warning: "not-current-state-proof" as const,
          },
        }
      : {}),
    page: 1,
    totalMatches: 0,
    nextPage: null,
    rows: [],
  }));
  const readSeasonCalendar = vi.fn(async (_auth: unknown, input: unknown) => {
    const q = input as {
      mode: "schedule" | "upcoming" | "finales" | "completed";
      source: string;
      page: number;
    };
    return {
      state: "observed" as const,
      mode: q.mode,
      source: q.source,
      observedAt: "2027-01-03T10:00:00Z",
      basis: "one-source-series-episode-declarations" as const,
      page: q.page,
      totalMatches: 0,
      nextPage: null,
      counts: { candidates: 0, excluded: 0, unknown: 0 },
      rows: [],
    };
  });
  const readMixedAgenda = vi.fn(async (_auth: unknown, input: unknown) => {
    const q = input as { includeStatistics?: true; page: number };
    return {
      state: "partial" as const,
      sources: { sonarr: "observed" as const, radarr: "unavailable" as const },
      page: q.page,
      totalMatches: 0,
      nextPage: null,
      rows: [],
      ...(q.includeStatistics
        ? {
            statistics: {
              basis: "filtered-source-declared-events" as const,
              coverage: "partial" as const,
              sourceEvents: { sonarr: 0, radarr: null },
              kinds: {
                episode: 0,
                theatricalOn: 0,
                digitalOn: 0,
                physicalOn: 0,
              },
              monitoring: { monitored: 0, unmonitored: 0, unknown: 0 },
              fileState: { reported: 0, none: 0, unknown: 0 },
              days: [],
            },
          }
        : {}),
    };
  });
  const readMixedCatalogue = vi.fn(async () => ({
    state: "partial" as const,
    series: {
      state: "observed" as const,
      kind: "sonarr" as const,
      page: 1,
      totalMatches: 0,
      nextPage: null,
      rows: [],
    },
    films: { state: "unavailable" as const },
  }));
  const emptyWorkCatalogue = {
    state: "partial",
    sources: ["observed", "unavailable"],
    page: 1,
    totalGroups: 0,
    totalCopies: 0,
    nextPage: null,
    rows: [],
  };
  const readWorkCatalogue = vi
    .fn<
      NonNullable<
        Parameters<
          typeof createLocalMcpPrivateCatalogueEndpoint
        >[0]["readWorkCatalogue"]
      >
    >()
    .mockResolvedValue(emptyWorkCatalogue);
  const readQueue = vi.fn(async () => ({
    state: "observed" as const,
    kind: "radarr" as const,
    page: 1,
    totalRecords: 0,
    nextPage: null,
    beyondPageLimit: false,
    observedAt: "2026-01-01T00:00:00.000Z",
    rows: [],
  }));
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier: {
      async verifyAccessToken(token) {
        if (revoked || token !== "approved-client")
          throw new OAuthError(
            OAuthErrorCode.InvalidToken,
            "Invalid access token",
          );
        return {
          token,
          clientId: "local-reader",
          resource,
          scopes: ["library:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        };
      },
    },
    readPage,
    readDestination,
    readSonarrCalendar,
    readSeasonCalendar,
    readMixedAgenda,
    readMixedCatalogue,
    readWorkCatalogue,
    readQueue,
  });
  const post = (
    method: string,
    params?: unknown,
    extraHeaders: Record<string, string> = {},
  ) =>
    endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: testMessage(method, params),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer approved-client",
          ...extraHeaders,
        },
      }),
    );
  async function result(method: string, params?: unknown): Promise<unknown> {
    const response = await post(method, params);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    if (response.headers.get("content-type")?.startsWith("text/event-stream")) {
      const row = (await response.text())
        .split("\n")
        .find((line) => line.startsWith("data: "));
      if (!row) throw new Error("Missing MCP event data");
      return JSON.parse(row.slice(6)) as unknown;
    }
    return response.json();
  }
  const choice = {
    name: "read_local_arr_catalogue_page",
    arguments: { source },
  };
  try {
    const extended = await result("tools/call", {
      ...choice,
      arguments: { source, page: 500, extendedRadarr: true },
    });
    expect(extended).toMatchObject({
      result: {
        structuredContent: {
          kind: "radarr",
          page: 500,
          totalMatches: 10_000,
          nextPage: null,
        },
      },
    });
    expect(
      (extended as { result: { structuredContent: { rows: unknown[] } } })
        .result.structuredContent.rows,
    ).toHaveLength(20);
    const cacheChoice = {
      ...choice,
      arguments: {
        source,
        page: 500,
        extendedRadarr: true,
        reuseObservation: true,
      },
    };
    expect(await result("tools/call", cacheChoice)).toMatchObject({
      result: { isError: true },
    }); // no evidence cannot masquerade as cache
    cacheEvidence = true;
    expect(await result("tools/call", cacheChoice)).toMatchObject({
      result: {
        structuredContent: {
          observation: { reuse: "cached", warning: "not-current-state-proof" },
        },
      },
    });
    expect(
      await result("tools/call", {
        ...choice,
        arguments: { source, page: 500, extendedRadarr: true },
      }),
    ).toMatchObject({ result: { isError: true } }); // default always fresh
    cacheEvidence = false;
    const statisticsChoice = {
      ...choice,
      arguments: {
        source,
        page: 500,
        extendedRadarr: true,
        includeStatistics: true,
      },
    };
    expect(await result("tools/call", statisticsChoice)).toMatchObject({
      result: { isError: true },
    });
    statsEvidence = "valid";
    expect(await result("tools/call", statisticsChoice)).toMatchObject({
      result: {
        structuredContent: {
          statistics: {
            source,
            titles: 10000,
            storage: { declaredBytes: "1230000" },
          },
        },
      },
    });
    expect(
      await result("tools/call", {
        ...choice,
        arguments: { source, page: 500, extendedRadarr: true },
      }),
    ).toMatchObject({ result: { isError: true } });
    statsEvidence = "wrong-source";
    expect(await result("tools/call", statisticsChoice)).toMatchObject({
      result: { isError: true },
    });
    statsEvidence = undefined;
    const calls = readPage.mock.calls.length;
    expect(
      await result("tools/call", {
        ...statisticsChoice,
        arguments: { ...statisticsChoice.arguments, reuseObservation: true },
      }),
    ).toMatchObject({ result: { isError: true } });
    await result("tools/call", { ...choice, arguments: { source, page: 500 } });
    await result("tools/call", {
      ...choice,
      arguments: { source, page: 501, extendedRadarr: true },
    });
    await result("tools/call", {
      ...choice,
      arguments: { source, resolution: 2160 },
    });
    await result("tools/call", {
      ...choice,
      arguments: { source, extendedRadarr: true, resolution: "4K" },
    });
    expect(readPage).toHaveBeenCalledTimes(calls);
    const queueChoice = {
      name: "read_local_arr_download_queue",
      arguments: { source },
    };
    expect(await result("tools/call", queueChoice)).toMatchObject({
      result: {
        structuredContent: {
          state: "observed",
          kind: "radarr",
          totalRecords: 0,
        },
      },
    });
    const queueCalls = readQueue.mock.calls.length;
    await result("tools/call", {
      ...queueChoice,
      arguments: { source, page: 101 },
    });
    expect(readQueue).toHaveBeenCalledTimes(queueCalls);
    readPage.mockClear();
    const metadata = await endpoint.fetch(
      new Request(origin + "/.well-known/oauth-protected-resource/mcp"),
    );
    expect(metadata.status).toBe(200);
    expect(await metadata.json()).toMatchObject({
      resource: resource.href,
      authorization_servers: [issuer],
      scopes_supported: ["library:read"],
      resource_name: "ArrPilot private catalogue",
    });
    expect(
      (await post("tools/list", undefined, { Authorization: "" })).status,
    ).toBe(401);
    expect(
      (
        await post("tools/call", choice, {
          Origin: "https://elsewhere.invalid",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await endpoint.fetch(
          new Request(resource, {
            headers: { Authorization: "Bearer approved-client" },
          }),
        )
      ).status,
    ).toBe(405);
    expect(await result("tools/list")).toMatchObject({
      result: {
        tools: [
          {
            name: choice.name,
            annotations: { readOnlyHint: true, destructiveHint: false },
          },
          { name: "get_upcoming_movies", annotations: { readOnlyHint: true } },
          {
            name: "get_movie_release_dates",
            annotations: { readOnlyHint: true },
          },
          { name: "get_season_schedule", annotations: { readOnlyHint: true } },
          { name: "get_upcoming_seasons", annotations: { readOnlyHint: true } },
          { name: "get_season_finales", annotations: { readOnlyHint: true } },
          {
            name: "get_completed_seasons",
            annotations: { readOnlyHint: true },
          },
          {
            name: "read_local_sonarr_calendar",
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          {
            name: "get_upcoming_episodes",
            annotations: { readOnlyHint: true },
          },
          {
            name: "read_local_arr_agenda",
            annotations: { readOnlyHint: true },
          },
          { name: "get_calendar", annotations: { readOnlyHint: true } },
          {
            name: "get_calendar_statistics",
            annotations: { readOnlyHint: true },
          },
          { name: "get_recent_releases", annotations: { readOnlyHint: true } },
          {
            name: "get_unmonitored_upcoming_media",
            annotations: { readOnlyHint: true },
          },
          {
            name: "read_local_arr_mixed_catalogue",
            annotations: { readOnlyHint: true },
          },
          {
            name: "read_local_arr_work_catalogue",
            annotations: { readOnlyHint: true },
          },
          {
            name: "preview_local_arr_destination",
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          {
            name: "read_local_arr_download_queue",
            annotations: { readOnlyHint: true, destructiveHint: false },
          },
        ],
      },
    });
    expect(readPage).not.toHaveBeenCalled();
    const response = await result("tools/call", choice);
    expect(response).toMatchObject({
      result: {
        structuredContent: { state: "observed", rows: [{ title: "Test" }] },
      },
    });
    expect(readPage).toHaveBeenCalledTimes(1);
    expect(
      await result("tools/call", { ...choice, name: "add_series" }),
    ).not.toHaveProperty("result.structuredContent");
    expect(readPage).toHaveBeenCalledTimes(1);
    tooLarge = true;
    expect(await result("tools/call", choice)).toMatchObject({
      result: {
        structuredContent: {
          state: "unavailable",
          reason: "catalogue-too-large",
        },
      },
    });
    visible = false;
    expect(await result("tools/call", choice)).toMatchObject({
      result: { isError: true, content: [{ text: "Source not visible." }] },
    });
    visible = true;
    tooLarge = false;
    for (const bad of ["throw", "metadata"] as const) {
      badReply = bad;
      expect(await result("tools/call", choice)).toMatchObject({
        result: { isError: true, content: [{ text: "Source not visible." }] },
      });
    }
    const preview = {
      name: "preview_local_arr_destination",
      arguments: target,
    };
    expect(await result("tools/call", preview)).toMatchObject({
      result: {
        structuredContent: {
          state: "blocked",
          registration: { state: "existing" },
        },
      },
    });
    readDestination.mockRejectedValueOnce(
      new Error("synthetic private detail"),
    );
    const hidden = await result("tools/call", preview);
    expect(hidden).toMatchObject({
      result: { isError: true, content: [{ text: "Source not visible." }] },
    });
    expect(JSON.stringify(hidden)).not.toContain("synthetic private detail");
    const calendar = {
      name: "read_local_sonarr_calendar",
      arguments: { source, window: { from: "2027-01-02", to: "2027-01-02" } },
    };
    expect(
      await result("tools/call", {
        ...calendar,
        arguments: {
          ...calendar.arguments,
          window: { from: "2027-01-02", to: "2027-02-02" },
        },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(readSonarrCalendar).not.toHaveBeenCalled();
    expect(await result("tools/call", calendar)).toMatchObject({
      result: {
        structuredContent: { state: "observed", totalMatches: 0, rows: [] },
      },
    });
    const calendarReuse = {
      ...calendar,
      arguments: { ...calendar.arguments, reuseObservation: true },
    };
    expect(await result("tools/call", calendarReuse)).toMatchObject({
      result: { isError: true },
    });
    calendarEvidence = true;
    expect(await result("tools/call", calendarReuse)).toMatchObject({
      result: {
        structuredContent: {
          observation: { reuse: "cached", warning: "not-current-state-proof" },
        },
      },
    });
    expect(await result("tools/call", calendar)).toMatchObject({
      result: { isError: true },
    });
    calendarEvidence = false;
    readSonarrCalendar.mockRejectedValueOnce(
      new Error("private synthetic detail"),
    );
    const hiddenCalendar = await result("tools/call", calendar);
    expect(hiddenCalendar).toMatchObject({ result: { isError: true } });
    expect(JSON.stringify(hiddenCalendar)).not.toContain(
      "private synthetic detail",
    );
    const agenda = {
      name: "read_local_arr_agenda",
      arguments: {
        sonarrSource: source,
        radarrSource: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2",
        window: calendar.arguments.window,
      },
    };
    expect(
      await result("tools/call", {
        ...agenda,
        arguments: { ...agenda.arguments, radarrSource: source },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(readMixedAgenda).not.toHaveBeenCalled();
    expect(await result("tools/call", agenda)).toMatchObject({
      result: {
        structuredContent: {
          state: "partial",
          sources: { sonarr: "observed", radarr: "unavailable" },
        },
      },
    });
    expect(
      await result("tools/call", { ...agenda, name: "get_calendar" }),
    ).toMatchObject({
      result: { structuredContent: { state: "partial", totalMatches: 0 } },
    });
    expect(
      await result("tools/call", {
        ...agenda,
        name: "get_calendar_statistics",
      }),
    ).toMatchObject({
      result: {
        structuredContent: {
          statistics: {
            coverage: "partial",
            sourceEvents: { sonarr: 0, radarr: null },
          },
        },
      },
    });
    const day = new Date().toISOString().slice(0, 10);
    expect(
      await result("tools/call", {
        ...agenda,
        name: "get_unmonitored_upcoming_media",
        arguments: { ...agenda.arguments, window: { from: day, to: day } },
      }),
    ).toMatchObject({ result: { structuredContent: { state: "partial" } } });
    expect(readMixedAgenda.mock.calls.at(-1)?.[1]).toMatchObject({
      monitoring: "unmonitored",
      window: { includeUnmonitored: true },
    });
    const callsBeforeConflictingFilter = readMixedAgenda.mock.calls.length;
    for (const monitoring of ["monitored", "unknown"] as const) {
      expect(
        await result("tools/call", {
          ...agenda,
          name: "get_unmonitored_upcoming_media",
          arguments: {
            ...agenda.arguments,
            window: { from: day, to: day, includeUnmonitored: true },
            monitoring,
          },
        }),
      ).toMatchObject({ result: { isError: true } });
    }
    expect(readMixedAgenda).toHaveBeenCalledTimes(callsBeforeConflictingFilter);
    const upcomingMovies = {
      name: "get_upcoming_movies",
      arguments: { source, window: { from: day, to: day, kind: "digitalOn" } },
    };
    expect(await result("tools/call", upcomingMovies)).toMatchObject({
      result: {
        structuredContent: {
          kind: "radarr",
          totalMatches: 1,
          releaseCoverage: { missing: 1 },
        },
      },
    });
    expect(readPage.mock.calls.at(-1)?.[1]).toMatchObject({
      source,
      monitoring: "monitored",
      includeReleaseDates: true,
      includeReleaseCoverage: true,
      releaseWindow: { from: day, to: day, kind: "digitalOn" },
    });
    expect(
      await result("tools/call", {
        ...upcomingMovies,
        arguments: { ...upcomingMovies.arguments, monitoring: "unmonitored" },
      }),
    ).toMatchObject({ result: { isError: true } });
    const dates = {
      name: "get_movie_release_dates",
      arguments: { source, tmdbId: 123 },
    };
    expect(await result("tools/call", dates)).toMatchObject({
      result: {
        structuredContent: {
          kind: "radarr",
          rows: [{ releaseDates: { digitalOn: day } }],
        },
      },
    });
    expect(readPage.mock.calls.at(-1)?.[1]).toMatchObject({
      source,
      page: 1,
      title: "tmdb:123",
      includeReleaseDates: true,
    });
    expect(
      await result("tools/call", {
        ...dates,
        arguments: { source, tmdbId: 999 },
      }),
    ).toMatchObject({ result: { isError: true } });
    const movieCalls = readPage.mock.calls.length;
    expect(
      await result("tools/call", {
        ...upcomingMovies,
        arguments: { source, window: { from: "2020-01-01", to: "2020-01-02" } },
      }),
    ).toMatchObject({ result: { isError: true } });
    expect(readPage).toHaveBeenCalledTimes(movieCalls);

    const upcomingEpisodes = {
      name: "get_upcoming_episodes",
      arguments: { source, window: { from: day, to: day } },
    };
    expect(await result("tools/call", upcomingEpisodes)).toMatchObject({
      result: { structuredContent: { state: "observed", totalMatches: 0 } },
    });
    const episodeCalls = readSonarrCalendar.mock.calls.length;
    expect(
      await result("tools/call", {
        ...upcomingEpisodes,
        arguments: { source, window: { from: "2020-01-01", to: "2020-01-01" } },
      }),
    ).toMatchObject({ result: { isError: true } });
    expect(
      await result("tools/call", {
        ...upcomingEpisodes,
        arguments: { ...upcomingEpisodes.arguments, reuseObservation: true },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(readSonarrCalendar).toHaveBeenCalledTimes(episodeCalls);
    const recent = {
      name: "get_recent_releases",
      arguments: { ...agenda.arguments, window: { from: day, to: day } },
    };
    expect(await result("tools/call", recent)).toMatchObject({
      result: { structuredContent: { state: "partial" } },
    });
    const recentCalls = readMixedAgenda.mock.calls.length;
    expect(
      await result("tools/call", {
        ...recent,
        arguments: {
          ...recent.arguments,
          window: { from: "2020-01-01", to: "2020-01-02" },
        },
      }),
    ).toMatchObject({ result: { isError: true } });
    expect(readMixedAgenda).toHaveBeenCalledTimes(recentCalls);
    const selected = { source, episodeRef: "eps_" + "a".repeat(43) };
    for (const [name, mode, args] of [
      ["get_season_schedule", "schedule", { season: 1 }],
      ["get_upcoming_seasons", "upcoming", { window: { from: day, to: day } }],
      ["get_season_finales", "finales", {}],
      ["get_completed_seasons", "completed", {}],
    ] as const) {
      expect(
        await result("tools/call", {
          name,
          arguments: { ...selected, ...args },
        }),
      ).toMatchObject({
        result: { structuredContent: { mode, totalMatches: 0, source } },
      });
      expect(readSeasonCalendar.mock.calls.at(-1)?.[1]).toMatchObject({
        mode,
        source,
        episodeRef: selected.episodeRef,
      });
    }
    const beforeSeasonCalls = readSeasonCalendar.mock.calls.length;
    expect(
      await result("tools/call", {
        name: "get_upcoming_seasons",
        arguments: {
          ...selected,
          window: { from: "2020-01-01", to: "2020-01-02" },
        },
      }),
    ).toMatchObject({ result: { isError: true } });
    expect(
      await result("tools/call", {
        name: "get_season_schedule",
        arguments: { ...selected, season: 1, mode: "completed" },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(readSeasonCalendar).toHaveBeenCalledTimes(beforeSeasonCalls);
    readSeasonCalendar.mockResolvedValueOnce({
      state: "observed",
      mode: "completed",
      source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2",
      observedAt: "2027-01-03T10:00:00Z",
      basis: "one-source-series-episode-declarations",
      page: 1,
      totalMatches: 0,
      nextPage: null,
      counts: { candidates: 0, excluded: 0, unknown: 0 },
      rows: [],
    });
    expect(
      await result("tools/call", {
        name: "get_completed_seasons",
        arguments: selected,
      }),
    ).toMatchObject({ result: { isError: true } });
    const mixedCatalogue = {
      name: "read_local_arr_mixed_catalogue",
      arguments: {
        sonarrSource: source,
        radarrSource: agenda.arguments.radarrSource,
        title: "L'Étoile",
      },
    };
    expect(
      await result("tools/call", {
        ...mixedCatalogue,
        arguments: { ...mixedCatalogue.arguments, radarrSource: source },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(readMixedCatalogue).not.toHaveBeenCalled();
    expect(await result("tools/call", mixedCatalogue)).toMatchObject({
      result: {
        structuredContent: {
          state: "partial",
          series: { state: "observed", totalMatches: 0 },
          films: { state: "unavailable" },
        },
      },
    });
    readMixedCatalogue.mockRejectedValueOnce(
      new Error("private synthetic detail"),
    );
    const hiddenCatalogue = await result("tools/call", mixedCatalogue);
    expect(hiddenCatalogue).toMatchObject({ result: { isError: true } });
    expect(JSON.stringify(hiddenCatalogue)).not.toContain(
      "private synthetic detail",
    );
    const works = {
      name: "read_local_arr_work_catalogue",
      arguments: {
        firstSource: source,
        secondSource: agenda.arguments.radarrSource,
      },
    };
    expect(
      await result("tools/call", {
        ...works,
        arguments: { ...works.arguments, secondSource: source },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(readWorkCatalogue).not.toHaveBeenCalled();
    expect(await result("tools/call", works)).toMatchObject({
      result: {
        structuredContent: {
          state: "partial",
          sources: ["observed", "unavailable"],
          totalGroups: 0,
          totalCopies: 0,
        },
      },
    });
    const callsBeforeFilter = readWorkCatalogue.mock.calls.length;
    expect(
      await result("tools/call", {
        ...works,
        arguments: {
          ...works.arguments,
          resolution: "unknown",
          fileState: "none",
        },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(readWorkCatalogue).toHaveBeenCalledTimes(callsBeforeFilter);
    const selectedCopies = {
      ...works,
      arguments: { ...works.arguments, copies: "multiple-sources" },
    };
    expect(await result("tools/call", selectedCopies)).toMatchObject({
      result: { structuredContent: { state: "partial", totalGroups: 0 } },
    });
    expect(readWorkCatalogue.mock.lastCall?.[1]).toMatchObject({
      copies: "multiple-sources",
    });
    const copyCalls = readWorkCatalogue.mock.calls.length;
    expect(
      await result("tools/call", {
        ...works,
        arguments: { ...works.arguments, copies: "physical-duplicates" },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(readWorkCatalogue).toHaveBeenCalledTimes(copyCalls);
    const selectedResolution = {
      ...works,
      arguments: {
        ...works.arguments,
        includeResolution: true,
        includeFileSize: true,
        includeObservedAt: true,
        includeWorkCounts: true,
        resolution: 2160,
      },
    };
    readWorkCatalogue.mockResolvedValueOnce({
      state: "partial",
      sources: ["unavailable", "observed"],
      observedAt: [null, "2026-12-20T09:45:00.000Z"],
      page: 1,
      totalGroups: 1,
      workCounts: {
        fileReported: 1,
        allMatchingCopiesReportNoFile: 0,
        insufficientEvidence: 0,
      },
      totalCopies: 1,
      nextPage: null,
      rows: [
        {
          kind: "radarr",
          identity: null,
          copies: [
            {
              sourceSlot: 2,
              files: "reported",
              title: "Fictif",
              year: 2026,
              monitored: false,
              reportedResolution: 2160,
              reportedFileBytes: 5368709120,
            },
          ],
        },
      ],
    });
    expect(await result("tools/call", selectedResolution)).toMatchObject({
      result: {
        structuredContent: {
          workCounts: {
            fileReported: 1,
            allMatchingCopiesReportNoFile: 0,
            insufficientEvidence: 0,
          },
          observedAt: [null, "2026-12-20T09:45:00.000Z"],
          rows: [
            {
              copies: [
                { reportedResolution: 2160, reportedFileBytes: 5368709120 },
              ],
            },
          ],
        },
      },
    });
    expect(readWorkCatalogue.mock.lastCall?.[1]).toMatchObject({
      includeResolution: true,
      includeWorkCounts: true,
      resolution: 2160,
    });
    readWorkCatalogue.mockResolvedValueOnce({
      ...emptyWorkCatalogue,
      internal: "synthetic private detail",
    } as never);
    const malformed = await result("tools/call", works);
    expect(malformed).toMatchObject({ result: { isError: true } });
    expect(JSON.stringify(malformed)).not.toContain("synthetic private detail");
    const finalCalendarCalls = readSonarrCalendar.mock.calls.length;
    const finalPageCalls = readPage.mock.calls.length;
    const finalMixedCalls = readMixedAgenda.mock.calls.length;
    revoked = true;
    for (const request of [upcomingMovies, upcomingEpisodes, dates, recent])
      expect((await post("tools/call", request)).status).toBe(401);
    expect(readMixedAgenda).toHaveBeenCalledTimes(finalMixedCalls);
    expect((await post("tools/call", works)).status).toBe(401);
    expect((await post("tools/call", mixedCatalogue)).status).toBe(401);
    expect(readMixedCatalogue).toHaveBeenCalledTimes(2);
    expect((await post("tools/call", calendar)).status).toBe(401);
    expect(readSonarrCalendar).toHaveBeenCalledTimes(finalCalendarCalls); // no revoked call
    expect((await post("tools/call", preview)).status).toBe(401);
    expect(readDestination).toHaveBeenCalledTimes(2);
    expect((await post("tools/call", choice)).status).toBe(401);
    expect(readPage).toHaveBeenCalledTimes(finalPageCalls);
  } finally {
    await endpoint.close();
  }
});

test("non-loopback resources and issuers cannot be configured", () => {
  const options = {
    resourceOrigin: origin,
    issuer,
    verifier: { verifyAccessToken: vi.fn() },
    readPage: vi.fn(),
  };
  expect(() =>
    createLocalMcpPrivateCatalogueEndpoint({
      ...options,
      resourceOrigin: "https://elsewhere.invalid",
    }),
  ).toThrow(/exact loopback/);
  expect(() =>
    createLocalMcpPrivateCatalogueEndpoint({
      ...options,
      issuer: "https://elsewhere.invalid",
    }),
  ).toThrow(/exact loopback/);
});

test("scheduler inventory exposes only two consultative tools and rejects wrong source and malformed private data", async () => {
  let revoked = false;
  const observedAtMs = 1800000000000;
  const inventory = {
    source,
    observedAtMs,
    rules: [],
    rulesTruncated: false,
    windows: [],
    windowsTruncated: false,
  };
  const readSchedulerInventory = vi
    .fn<
      NonNullable<
        Parameters<
          typeof createLocalMcpPrivateCatalogueEndpoint
        >[0]["readSchedulerInventory"]
      >
    >()
    .mockResolvedValue(inventory);
  const health = {
    source,
    observedAtMs,
    days: 1 as const,
    statistics: {
      fromMs: observedAtMs - 86400000,
      toMs: observedAtMs,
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
    notifications: {
      source,
      observedAtMs,
      items: [],
      unread: 0,
      page: 1,
      nextPage: null,
      preferences: { health: "individual" as const, version: "none" as const },
    },
    calendarChanges: {
      source,
      observedAtMs,
      unread: 1,
      page: 1,
      nextPage: null,
      items: [
        {
          id: "bbb00000-1000-4000-8000-000000000001",
          source,
          category: "calendar" as const,
          code: "calendar-date-changed" as const,
          transition: "available" as const,
          severity: "info" as const,
          observedAtMs,
          candidateVersion: null,
          readAtMs: null,
          calendarDetail: {
            mediaKind: "episode" as const,
            nativeId: 123,
            seriesId: 12,
            seasonNumber: 1,
            episodeNumber: 2,
            label: "Fixture episode",
            dateKind: "air" as const,
            previousDate: "2027-01-15T10:00:00.000Z",
            currentDate: "2027-01-16T10:00:00.000Z",
          },
        },
      ],
      preferences: {
        health: "individual" as const,
        version: "none" as const,
        calendar: "individual" as const,
        calendarEvents: [],
      },
    },
    dailyDigest: {
      source,
      observedAtMs,
      period: "daily" as const,
      timeZone: "UTC",
      fromLocalDate: "2027-01-15",
      throughLocalDate: "2027-01-15",
      count: 0,
      unread: 0,
      items: [],
      truncated: false,
    },
    weeklyDigest: {
      source,
      observedAtMs,
      period: "weekly" as const,
      timeZone: "UTC",
      fromLocalDate: "2027-01-11",
      throughLocalDate: "2027-01-15",
      count: 0,
      unread: 0,
      items: [],
      truncated: false,
    },
    versions: {
      kind: "sonarr" as const,
      activationVersion: "4.0.20.3014",
      observed: null,
      activationCompatibility: "unknown" as const,
      update: {
        state: "unknown" as const,
        checkedAtMs: null,
        checkedVersion: null,
        checkedBranch: null,
        candidateVersion: null,
        stale: false,
      },
      history: [],
      historyTruncated: false,
      referenceVersion: "4.0.20.3014",
      referenceState: "unknown" as const,
      configuredBranchFamily: "unknown" as const,
      officialReleasesUrl: "https://github.com/Sonarr/Sonarr/releases" as const,
    },
  };
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier: {
      verifyAccessToken: async (token) => {
        if (revoked || token !== "approved-client")
          throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token");
        return {
          token,
          clientId: "local-reader",
          resource,
          scopes: ["library:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        };
      },
    },
    readPage: async () => null,
    readHealthHistory: async (_auth, input) => {
      if (
        typeof input === "object" &&
        input !== null &&
        "trendPage" in input &&
        input.trendPage === 1
      ) {
        return {
          ...health,
          trend: {
            page: 1,
            nextPage: null,
            total: 24,
            granularity: "hour" as const,
            buckets: Array.from({ length: 24 }, (_, i) => ({
              fromMs: observedAtMs - (i + 1) * 3600000,
              toMs: observedAtMs - i * 3600000,
              duration: { ...health.statistics.duration, unknown: 3600000 },
              coverageRatio: 0,
              availableRatio: null,
              observedChecks: 0,
              errorRatio: null,
              latency: null,
              quantilePrecisionMs: 0 as const,
            })),
          },
        };
      }
      return health;
    },
    readMediaEvidence: async (_auth, input) => {
      if (
        !input ||
        typeof input !== "object" ||
        !("nativeId" in input) ||
        input.nativeId !== 8 ||
        !("source" in input) ||
        input.source !== source ||
        !("kind" in input) ||
        input.kind !== "radarr"
      )
        return null;
      return {
        state: "partial",
        source,
        media: {
          kind: "radarr",
          nativeId: 8,
          title: "Synthetic",
          fileState: "none",
          episodeFileCount: null,
          observedAt: new Date().toISOString(),
          diagnosticFacts: { monitored: false, qualityProfileId: 2 },
        },
        queue: { state: "unavailable" },
        history: { state: "unavailable" },
        identity: "same-source-media-only",
        transferCorrelation: "not-established",
        diskEvidence: "not-checked",
      };
    },
    readQualityProfiles: async (_auth, input) => {
      if (
        !input ||
        typeof input !== "object" ||
        !("source" in input) ||
        input.source !== source ||
        !("target" in input) ||
        !input.target ||
        typeof input.target !== "object" ||
        !("movieId" in input.target) ||
        input.target.movieId !== 8
      )
        return null;
      const target = { kind: "film" as const, movieId: 8, tmdbId: 401 };
      const profile = {
        id: 7,
        name: "Example profile",
        cutoff: 3,
        upgradeAllowed: false,
        items: [
          {
            id: 0,
            name: null,
            quality: { id: 3, name: "HD" },
            allowed: true,
            items: [],
          },
        ],
        formatItems: [],
      };
      const assignment = projectPrivateQualityAssignment("Radarr", target, {
        id: 8,
        tmdbId: 401,
        monitored: false,
        qualityProfileId: 7,
        hasFile: false,
        movieFileId: 0,
      })!;
      return attachPrivateQualityAssessment(
        source,
        projectPrivateQualityProfiles("Radarr", { source, profileId: 7 }, [
          profile,
        ]),
        assignment,
        { state: "none" },
      );
    },
    readDownloadDiagnostics: async () => ({
      source,
      anchor: { page: 1, queueId: 3 },
      kind: "radarr",
      observedAt: new Date(observedAtMs).toISOString(),
      evidenceState: "partial",
      progress: null,
      sizeBytes: null,
      remainingBytes: null,
      history: "unavailable",
      findings: [
        {
          code: "queue-state",
          certainty: "reported",
          severity: "error",
          evidence: "queue",
          observedAt: new Date(observedAtMs).toISOString(),
          queueState: "import-blocked",
          recommendation: "check-arr-queue",
        },
        {
          code: "queue-progress-unknown",
          certainty: "unknown",
          severity: "information",
          evidence: "queue",
          observedAt: new Date(observedAtMs).toISOString(),
          recommendation: "wait-for-observation",
        },
        {
          code: "history-unavailable",
          certainty: "unknown",
          severity: "information",
          evidence: "history",
          observedAt: null,
          recommendation: "wait-for-observation",
        },
      ],
      basis: "fresh-queue-anchor-and-exact-native-history-page",
      limitations: [
        "reported-state-not-final-outcome",
        "no-duration-disk-or-causal-proof",
        "no-client-query-search-or-write",
      ],
    }),
    readDiagnosticReport: async () => ({
      source,
      days: 1,
      observedAtMs,
      evidenceState: "partial",
      current: {
        source,
        observedAtMs,
        evidenceState: "partial",
        findings: [
          {
            code: "health-missing",
            severity: "warning",
            certainty: "unknown",
            evidence: "health",
            observedAtMs: null,
            recommendation: "wait-for-observation",
          },
        ],
        basis: "stored-observations-only",
        limitations: [
          "no-direct-indexer-or-client-query",
          "no-disk-or-causal-proof",
          "no-search-download-or-write",
        ],
      },
      health: {
        fromMs: observedAtMs - 86400000,
        toMs: observedAtMs,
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
      downloads: {
        fromMs: Math.floor(observedAtMs / 60000) * 60000 - 86400000,
        toMs: Math.floor(observedAtMs / 60000) * 60000,
        expectedSlots: 1440,
        recordedSlots: 0,
        maintenanceSlots: 0,
        missingSlots: 1440,
        queue: {
          complete: 0,
          partial: 0,
          unavailable: 0,
          peakReportedTotal: null,
          peakDownloadingInPage: null,
        },
        history: { complete: 0, partial: 0, unavailable: 0 },
        latestStale: true,
      },
      incidents: {
        fromMs: observedAtMs - 86400000,
        total: 0,
        open: 0,
        acknowledgedOpen: 0,
        groups: [],
        detailTruncated: false,
      },
      basis: "single-stored-snapshot-current-activation",
      limitations: [
        "coverage-is-observed-time-not-guaranteed-uptime",
        "sampled-pages-not-transfer-totals",
        "retained-alert-episodes-not-all-incidents",
        "no-native-refresh-search-or-write",
      ],
    }),
    readSourceIncidents: async (_auth, input) => {
      const query = privateSourceIncidentsInput.safeParse(input);
      if (!query.success) return null;
      return {
        ...(query.data.filter ? { filter: query.data.filter } : {}),
        source,
        observedAtMs,
        days: 1,
        fromMs: observedAtMs - 86400000,
        total: 1,
        truncated: false,
        incidents: [
          {
            id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
            code: "download-queue-blocked",
            severity: "warning",
            openedAtMs: observedAtMs - 2000,
            lastSeenMs: observedAtMs - 1000,
            lastObservedCount: 2,
            acknowledgedAtMs: null,
            closedAtMs: observedAtMs,
            resolution: "condition-not-observed",
            status: "condition-ended",
            stale: false,
          },
        ],
        groups: [
          {
            code: "download-queue-blocked",
            episodes: 1,
            open: 0,
            acknowledgedOpen: 0,
          },
        ],
        basis: "retained-alert-episodes-current-activation",
      };
    },
    readSourceDiagnostics: async () => ({
      source,
      observedAtMs,
      evidenceState: "partial",
      findings: [
        {
          code: "health-missing",
          severity: "warning",
          certainty: "unknown",
          evidence: "health",
          observedAtMs: null,
          recommendation: "wait-for-observation",
        },
      ],
      basis: "stored-observations-only",
      limitations: [
        "no-direct-indexer-or-client-query",
        "no-disk-or-causal-proof",
        "no-search-download-or-write",
      ],
    }),
    readSourceDiagnosticsGroup: async () => ({
      observedAtMs,
      sources: [
        {
          source,
          state: "observed",
          highestSeverity: "warning",
          result: {
            source,
            observedAtMs,
            evidenceState: "partial",
            findings: [
              {
                code: "health-missing",
                severity: "warning",
                certainty: "unknown",
                evidence: "health",
                observedAtMs: null,
                recommendation: "wait-for-observation",
              },
            ],
            basis: "stored-observations-only",
            limitations: [
              "no-direct-indexer-or-client-query",
              "no-disk-or-causal-proof",
              "no-search-download-or-write",
            ],
          },
        },
        {
          source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
          state: "unavailable",
        },
      ],
      observedSources: 1,
      partialSources: 1,
      unavailableSources: 1,
      basis: "two-selected-sources-same-stored-snapshot",
      limitations: [
        "no-global-or-transfer-total",
        "no-search-download-or-write",
      ],
    }),
    readLibraryGrowth: async () => ({
      source,
      scope: "current-activation-source-copies",
      observedAtMs: Date.parse("2026-12-28T12:00:00Z"),
      months: 3,
      fromDayMs: Date.parse("2026-09-28T00:00:00Z"),
      throughDayMs: Date.parse("2026-12-28T00:00:00Z"),
      expectedDays: 92,
      recordedDays: 1,
      missingDays: 91,
      page: 1,
      total: 1,
      nextPage: null,
      rows: [
        {
          dayStartMs: Date.parse("2026-12-28T00:00:00Z"),
          capturedAtMs: Date.parse("2026-12-28T01:00:00Z"),
          kind: "radarr",
          titles: 2,
          monitored: 2,
          reported: 2,
          noFile: 0,
          unknownFile: 0,
          metricKnown: 1,
          metricUnknown: 1,
          declaredTotal: "90071992547409930",
          metric: "declared-file-bytes",
        },
      ],
    }),
    readDownloadObservations: async () => ({
      source,
      observedAtMs,
      days: 1,
      intervalMs: 60000,
      fromMs: observedAtMs - 86400000,
      toMs: observedAtMs,
      expectedSlots: 1440,
      recordedSlots: 0,
      maintenanceSlots: 0,
      missingSlots: 1440,
      queue: {
        complete: 0,
        partial: 0,
        unavailable: 0,
        peakReportedTotal: null,
        peakDownloadingInPage: null,
      },
      history: { complete: 0, partial: 0, unavailable: 0 },
      latest: null,
      latestStale: true,
      recent: [],
      basis: "sampled-page-counts-not-transfer-totals",
    }),

    readSchedulerInventory,
  });
  async function post(method: string, params?: unknown) {
    const res = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: testMessage(method, params),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer approved-client",
        },
      }),
    );
    if (res.status !== 200) return { status: res.status };
    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      const line = (await res.text())
        .split("\n")
        .find((x) => x.startsWith("data: "));
      if (!line) throw Error("missing event");
      return JSON.parse(line.slice(6)) as unknown;
    }
    return res.json() as Promise<unknown>;
  }
  try {
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({
            name: "get_scheduler_status",
            annotations: expect.objectContaining({
              readOnlyHint: true,
              destructiveHint: false,
            }),
          }),
          expect.objectContaining({
            name: "get_maintenance_windows",
            annotations: expect.objectContaining({
              readOnlyHint: true,
              destructiveHint: false,
            }),
          }),
        ]),
      },
    });
    const call = (name: string, args: unknown = { source }) =>
      post("tools/call", { name, arguments: args });
    expect(await call("get_scheduler_status")).toMatchObject({
      result: {
        structuredContent: {
          source,
          observedAtMs,
          rules: [],
          rulesTruncated: false,
        },
      },
    });
    expect(await call("get_maintenance_windows")).toMatchObject({
      result: {
        structuredContent: {
          source,
          observedAtMs,
          windows: [],
          windowsTruncated: false,
        },
      },
    });
    expect(await call("get_maintenance_windows")).not.toHaveProperty(
      "result.structuredContent.rules",
    );
    expect(await call("get_scheduler_status")).not.toHaveProperty(
      "result.structuredContent.windows",
    );
    expect(
      await call("get_scheduler_status", {
        source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(await call("get_instance_health")).toMatchObject({
      result: {
        structuredContent: {
          source,
          statistics: { coverageRatio: 0, availableRatio: null },
        },
      },
    });
    expect(
      await call("get_instance_health", {
        source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
      }),
    ).not.toHaveProperty("result.structuredContent");
    for (const name of [
      "get_instance_uptime",
      "get_instance_performance",
      "get_active_health_alerts",
    ]) {
      expect(await call(name)).toMatchObject({
        result: {
          structuredContent: {
            source,
            statistics: { coverageRatio: 0, availableRatio: null },
          },
        },
      });
    }
    expect(await call("get_supervision_history")).toMatchObject({
      result: {
        structuredContent: {
          source,
          trend: { page: 1, total: 24, nextPage: null },
        },
      },
    });
    for (const name of [
      "get_service_versions",
      "get_available_updates",
      "get_version_compatibility",
    ]) {
      expect(await call(name)).toMatchObject({
        result: {
          structuredContent: {
            source,
            observed: null,
            activationVersion: "4.0.20.3014",
            update: { state: "unknown" },
            referenceState: "unknown",
          },
        },
      });
      expect(
        await call(name, {
          source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
        }),
      ).not.toHaveProperty("result.structuredContent");
      expect(
        await call(name, { source, action: "install" }),
      ).not.toHaveProperty("result.structuredContent");
    }
    expect(await call("get_notifications", { source, days: 1 })).toMatchObject({
      result: { structuredContent: { source, items: [], unread: 0 } },
    });
    expect(
      await call("get_calendar_changes", { source, days: 1 }),
    ).toMatchObject({
      result: {
        structuredContent: {
          source,
          items: [
            {
              code: "calendar-date-changed",
              calendarDetail: { nativeId: 123 },
            },
          ],
        },
      },
    });
    const mediaQuery = { source, kind: "radarr", nativeId: 8 };
    expect(await call("diagnose_media", mediaQuery)).toMatchObject({
      result: {
        structuredContent: {
          source,
          nativeId: 8,
          evidenceState: "partial",
          findings: expect.arrayContaining([
            expect.objectContaining({
              code: "monitoring-off",
              certainty: "reported",
            }),
          ]),
        },
      },
    });
    expect(
      await call("diagnose_media", { ...mediaQuery, nativeId: 9 }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await call("diagnose_media", { ...mediaQuery, action: "search" }),
    ).not.toHaveProperty("result.structuredContent");
    const qualityQuery = {
      source,
      target: { kind: "film", movieId: 8, tmdbId: 401 },
    };
    expect(await call("diagnose_quality", qualityQuery)).toMatchObject({
      result: {
        structuredContent: {
          source,
          profileId: 7,
          target: qualityQuery.target,
          diagnosis: {
            findings: expect.arrayContaining([
              expect.objectContaining({ code: "effective-monitoring-off" }),
              expect.objectContaining({ code: "declared-file-missing" }),
              expect.objectContaining({ code: "upgrades-disabled" }),
            ]),
          },
        },
      },
    });
    expect(
      await call("diagnose_quality", {
        ...qualityQuery,
        target: { kind: "film", movieId: 9 },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await call("diagnose_quality", { ...qualityQuery, search: true }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await call("list_source_incidents", { source, days: 1 }),
    ).toMatchObject({
      result: {
        structuredContent: {
          source,
          total: 1,
          incidents: [
            {
              code: "download-queue-blocked",
              status: "condition-ended",
              lastObservedCount: 2,
            },
          ],
          basis: "retained-alert-episodes-current-activation",
        },
      },
    });
    expect(
      await call("list_source_incidents", {
        source,
        days: 1,
        filter: { code: "download-queue-blocked", status: "condition-ended" },
      }),
    ).toMatchObject({
      result: {
        structuredContent: {
          filter: { code: "download-queue-blocked", status: "condition-ended" },
          total: 1,
        },
      },
    });
    expect(
      await call("list_source_incidents", {
        source,
        days: 1,
        filter: { severity: "critical" },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await call("list_source_incidents", {
        source,
        days: 1,
        acknowledge: true,
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await call("list_source_incidents", {
        source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
        days: 1,
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await call("get_diagnostic_report", { source, days: 1 }),
    ).toMatchObject({
      result: {
        structuredContent: {
          source,
          days: 1,
          evidenceState: "partial",
          health: { coverageRatio: 0, availableRatio: null },
          downloads: { missingSlots: 1440 },
          incidents: { total: 0 },
        },
      },
    });
    expect(
      await call("get_diagnostic_report", { source, days: 7 }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await call("get_diagnostic_report", {
        source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
        days: 1,
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await call("get_diagnostic_report", { source, days: 1, refresh: true }),
    ).not.toHaveProperty("result.structuredContent");
    expect(await call("diagnose_instance")).toMatchObject({
      result: {
        structuredContent: {
          source,
          evidenceState: "partial",
          basis: "stored-observations-only",
          findings: [{ code: "health-missing", certainty: "unknown" }],
        },
      },
    });
    expect(
      await call("diagnose_instance", {
        source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await call("diagnose_instance", { source, action: "search" }),
    ).not.toHaveProperty("result.structuredContent");
    const transferQuery = { source, anchor: { page: 1, queueId: 3 } };
    expect(await call("diagnose_download", transferQuery)).toMatchObject({
      result: {
        structuredContent: {
          source,
          anchor: transferQuery.anchor,
          history: "unavailable",
          evidenceState: "partial",
          findings: expect.arrayContaining([
            {
              code: "queue-state",
              certainty: "reported",
              severity: "error",
              evidence: "queue",
              observedAt: new Date(observedAtMs).toISOString(),
              queueState: "import-blocked",
              recommendation: "check-arr-queue",
            },
          ]),
        },
      },
    });
    expect(
      await call("diagnose_download", {
        ...transferQuery,
        anchor: { page: 1, queueId: 4 },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await call("diagnose_download", {
        ...transferQuery,
        source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await call("diagnose_download", {
        ...transferQuery,
        anchor: { page: 1, queueId: 3, downloadId: "raw" },
      }),
    ).not.toHaveProperty("result.structuredContent");
    const otherSource = "arr-85c70004-a050-48dd-a8fa-410f31be87f1";
    expect(
      await call("diagnose_instances", { sources: [source, otherSource] }),
    ).toMatchObject({
      result: {
        structuredContent: {
          observedSources: 1,
          partialSources: 1,
          unavailableSources: 1,
          sources: [
            { source, state: "observed" },
            { source: otherSource, state: "unavailable" },
          ],
        },
      },
    });
    expect(
      await call("diagnose_instances", { sources: [otherSource, source] }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await call("diagnose_instances", { sources: [source, source] }),
    ).not.toHaveProperty("result.structuredContent");
    expect(await call("get_library_growth")).toMatchObject({
      result: {
        structuredContent: {
          source,
          months: 3,
          page: 1,
          recordedDays: 1,
          missingDays: 91,
          rows: [{ declaredTotal: "90071992547409930" }],
        },
      },
    });
    for (const input of [
      { source, months: 1 },
      { source, page: 2 },
      { source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1" },
      { source, months: 2 },
      { source, action: "collect" },
    ]) {
      expect(await call("get_library_growth", input)).not.toHaveProperty(
        "result.structuredContent",
      );
    }
    expect(await call("get_download_observations")).toMatchObject({
      result: {
        structuredContent: {
          source,
          recordedSlots: 0,
          missingSlots: 1440,
          latest: null,
          basis: "sampled-page-counts-not-transfer-totals",
        },
      },
    });
    expect(
      await call("get_calendar_changes", {
        source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(await call("get_daily_digest")).toMatchObject({
      result: { structuredContent: { source, period: "daily", count: 0 } },
    });
    expect(await call("get_weekly_digest")).toMatchObject({
      result: { structuredContent: { source, period: "weekly", count: 0 } },
    });
    expect(await call("get_notification_preferences")).toMatchObject({
      result: { structuredContent: { health: "individual", version: "none" } },
    });
    expect(
      await call("get_notifications", {
        source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(await call("mark_notifications_as_read")).not.toHaveProperty(
      "result.structuredContent",
    );
    expect(
      await call("get_download_observations", {
        source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1",
      }),
    ).not.toHaveProperty("result.structuredContent");
    const count = readSchedulerInventory.mock.calls.length;
    expect(
      await call("get_scheduler_status", { source, action: "cancel" }),
    ).not.toHaveProperty("result.structuredContent");
    expect(await call("cancel_maintenance_window")).not.toHaveProperty(
      "result.structuredContent",
    );
    expect(readSchedulerInventory).toHaveBeenCalledTimes(count);
    revoked = true;
    expect(await call("get_scheduler_status")).toEqual({ status: 401 });
    expect(await call("get_download_observations")).toEqual({ status: 401 });
    expect(await call("get_library_growth")).toEqual({ status: 401 });
    expect(await call("diagnose_instance")).toEqual({ status: 401 });
    expect(await call("get_diagnostic_report", { source, days: 1 })).toEqual({
      status: 401,
    });
    expect(await call("diagnose_download", transferQuery)).toEqual({
      status: 401,
    });
    expect(
      await call("diagnose_instances", { sources: [source, otherSource] }),
    ).toEqual({ status: 401 });
    expect(await call("diagnose_media", mediaQuery)).toEqual({ status: 401 });
  } finally {
    await endpoint.close();
  }
});

test("global health tools are absent for library-only tokens and read-only with explicitly approved supervision", async () => {
  let granted = false;
  const snapshot = {
    observedAtMs: 1800000000000,
    database: {
      journalMode: "wal" as const,
      allocatedBytes: 8192,
      reusableBytes: 0,
      schemaMigrations: 10,
    },
    sources: {
      enabled: 1,
      drafts: 0,
      operational: 0,
      degraded: 0,
      unavailable: 0,
      maintenance: 0,
      unknown: 1,
    },
    scheduler: { enabledRules: 0, suspendedRules: 0, claimedRuns: 0 },
    activeAlerts: 0,
    unresolvedCommands: 0,
    notifications: { count: 0, unread: 0, items: [], truncated: false },
    process: {
      uptimeSeconds: 3,
      rssBytes: 8192,
      heapUsedBytes: 1024,
      heapTotalBytes: 2048,
      nodeVersion: "24.1.0",
    },
    runtime: {
      scheduler: null,
      collector: null,
      mcpAvailable: true,
      backupStatus: "unknown" as const,
    },
  };
  const readSystemHealth = vi
    .fn<
      NonNullable<
        Parameters<
          typeof createLocalMcpPrivateCatalogueEndpoint
        >[0]["readSystemHealth"]
      >
    >()
    .mockResolvedValue(snapshot);
  const record = vi
    .fn<
      NonNullable<
        Parameters<
          typeof createLocalMcpPrivateCatalogueEndpoint
        >[0]["recordToolObservation"]
      >
    >()
    .mockResolvedValue(true);
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "sdk",
        resource,
        scopes: granted
          ? ["library:read", "supervision:read"]
          : ["library:read"],
        extra: { accountId: "owner", consentId: "grant" },
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
    readSystemHealth,
    recordToolObservation: record,
  });
  async function post(method: string, params?: unknown) {
    const res = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: testMessage(method, params),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer fixture-token",
        },
      }),
    );
    if (res.status !== 200) return { status: res.status };
    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      const line = (await res.text())
        .split("\n")
        .find((x) => x.startsWith("data: "));
      if (!line) throw Error("missing event");
      return JSON.parse(line.slice(6)) as unknown;
    }
    return res.json() as Promise<unknown>;
  }
  try {
    expect(await post("tools/list")).not.toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({ name: "get_arrpilot_health" }),
        ]),
      },
    });
    expect(
      await post("tools/call", { name: "get_system_health", arguments: {} }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await post("tools/call", { name: "get_backup_status", arguments: {} }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await post("tools/call", {
        name: "get_supervision_notifications",
        arguments: {},
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(readSystemHealth).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
    granted = true;
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({
            name: "get_arrpilot_health",
            annotations: expect.objectContaining({
              readOnlyHint: true,
              destructiveHint: false,
            }),
          }),
        ]),
      },
    });
    expect(
      await post("tools/call", { name: "get_system_health", arguments: {} }),
    ).toMatchObject({ result: { structuredContent: snapshot } });
    expect(record).toHaveBeenCalledWith({
      tool: "get_system_health",
      actor: "owner",
      client: "sdk",
      outcome: "success",
      latencyMs: expect.any(Number),
    });
    expect(
      await post("tools/call", { name: "get_backup_status", arguments: {} }),
    ).toMatchObject({
      result: { structuredContent: { enabled: false, state: "unknown" } },
    });
    const backup = {
      enabled: true as const,
      state: "verified" as const,
      archiveEvidence: "verified" as const,
      lastSuccessAtMs: 1800000000000,
      lastAttemptAtMs: 1800000000000,
      attemptsToday: 1,
      overdue: false,
    };
    readSystemHealth.mockResolvedValueOnce({
      ...snapshot,
      runtime: { ...snapshot.runtime, backupStatus: "verified", backup },
    });
    expect(
      await post("tools/call", { name: "get_backup_status", arguments: {} }),
    ).toMatchObject({ result: { structuredContent: backup } });
    expect(
      await post("tools/call", {
        name: "get_supervision_notifications",
        arguments: {},
      }),
    ).toMatchObject({
      result: {
        structuredContent: { count: 0, unread: 0, items: [], truncated: false },
      },
    });
    expect(Object.keys(record.mock.calls[0]?.[0] ?? {}).sort()).toEqual([
      "actor",
      "client",
      "latencyMs",
      "outcome",
      "tool",
    ]);
    expect(
      await post("tools/call", {
        name: "get_system_health",
        arguments: { source: "not-allowed" },
      }),
    ).not.toHaveProperty("result.structuredContent");
  } finally {
    await endpoint.close();
  }
});

test("metadata lookup tool is hidden for existing library tokens and advertises a distinct read-only open-world capability", async () => {
  let granted = false;
  const lookup = vi
    .fn<
      NonNullable<
        Parameters<
          typeof createLocalMcpPrivateCatalogueEndpoint
        >[0]["readRadarrLookup"]
      >
    >()
    .mockResolvedValue({
      state: "observed",
      source,
      observedAtMs: 1800000000000,
      lookupVersion: "7.0.3.10918",
      candidates: [],
      matching: 0,
      conflicting: 0,
      truncated: false,
      presence: "not-checked",
    });
  const prepare = vi
    .fn<
      NonNullable<
        Parameters<
          typeof createLocalMcpPrivateCatalogueEndpoint
        >[0]["readRadarrMoviePreparation"]
      >
    >()
    .mockResolvedValue({
      state: "existing",
      source,
      tmdbId: 420,
      movie: {
        nativeId: 5,
        tmdbId: 420,
        title: "Existing",
        year: 2025,
        monitored: false,
        profileId: 2,
        fileState: "none",
        quality: null,
      },
      registration: "observed",
      authorization: "not-granted",
    });
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "sdk",
        resource,
        scopes: granted ? ["library:read", "media:search"] : ["library:read"],
        extra: { accountId: "owner", consentId: "grant" },
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
    readRadarrLookup: lookup,
    readRadarrMoviePreparation: prepare,
  });
  async function post(method: string, params?: unknown) {
    const res = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: testMessage(method, params),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer fixture-token",
        },
      }),
    );
    if (res.status !== 200) return { status: res.status };
    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      const line = (await res.text())
        .split("\n")
        .find((x) => x.startsWith("data: "));
      if (!line) throw Error("missing event");
      return JSON.parse(line.slice(6)) as unknown;
    }
    return res.json() as Promise<unknown>;
  }
  const tool = "search_local_radarr_titles",
    args = { source, query: { mode: "tmdb", id: 420 } };
  try {
    expect(await post("tools/list")).not.toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({ name: tool }),
        ]),
      },
    });
    expect(
      await post("tools/call", { name: tool, arguments: args }),
    ).not.toHaveProperty("result.structuredContent");
    expect(lookup).not.toHaveBeenCalled();
    const preparation = "prepare_movie_addition";
    expect(await post("tools/list")).not.toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({ name: preparation }),
        ]),
      },
    });
    expect(
      await post("tools/call", {
        name: preparation,
        arguments: { source, tmdbId: 420 },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(prepare).not.toHaveBeenCalled();
    granted = true;
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({
            name: tool,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: true,
            },
          }),
        ]),
      },
    });
    expect(
      await post("tools/call", { name: tool, arguments: args }),
    ).toMatchObject({
      result: {
        structuredContent: {
          state: "observed",
          source,
          presence: "not-checked",
        },
      },
    });
    expect(lookup).toHaveBeenCalledTimes(1);
    await post("tools/call", {
      name: tool,
      arguments: { ...args, write: true },
    });
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({
            name: preparation,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: true,
            },
          }),
        ]),
      },
    });
    expect(
      await post("tools/call", {
        name: preparation,
        arguments: { source, tmdbId: 420 },
      }),
    ).toMatchObject({
      result: {
        structuredContent: {
          state: "existing",
          source,
          tmdbId: 420,
          authorization: "not-granted",
        },
      },
    });
    expect(prepare).toHaveBeenCalledTimes(1);
    await post("tools/call", {
      name: preparation,
      arguments: { source, tmdbId: 420, approve: true },
    });
    expect(prepare).toHaveBeenCalledTimes(1);
  } finally {
    await endpoint.close();
  }
});

test("Sonarr lookup requires the exact metadata-only scope and rejects unavailable or mismatched projections", async () => {
  let scopes = ["library:read"];
  const lookup = vi
    .fn<
      NonNullable<
        Parameters<
          typeof createLocalMcpPrivateCatalogueEndpoint
        >[0]["readSonarrLookup"]
      >
    >()
    .mockResolvedValue({
      state: "observed",
      source,
      observedAtMs: 1800000000000,
      lookupVersion: "4.0.20.3014",
      candidates: [],
      matching: 0,
      conflicting: 0,
      truncated: false,
      presence: "not-checked",
    });
  const prep = vi
    .fn<
      NonNullable<
        Parameters<
          typeof createLocalMcpPrivateCatalogueEndpoint
        >[0]["readSonarrSeriesPreparation"]
      >
    >()
    .mockResolvedValue({
      state: "existing",
      source,
      tvdbId: 420,
      series: {
        nativeId: 81,
        tvdbId: 420,
        title: "Existing",
        year: 2025,
        monitored: true,
        profileId: 2,
        seasons: [{ seasonNumber: 1, monitored: true }],
      },
      registration: "observed",
      authorization: "not-granted",
    });
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "sdk",
        resource,
        scopes,
        extra: { accountId: "owner", consentId: "grant" },
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
    readSonarrLookup: lookup,
    readSonarrSeriesPreparation: prep,
  });
  async function post(method: string, params?: unknown) {
    const res = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: testMessage(method, params),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer fixture-token",
        },
      }),
    );
    if (res.status !== 200) return { status: res.status };
    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      const line = (await res.text())
        .split("\n")
        .find((x) => x.startsWith("data: "));
      if (!line) throw Error("missing event");
      return JSON.parse(line.slice(6)) as unknown;
    }
    return res.json() as Promise<unknown>;
  }
  const tool = "search_local_sonarr_titles",
    args = { source, query: { mode: "tvdb", id: 420 } };
  const request = () => post("tools/call", { name: tool, arguments: args });
  const prepareCall = () =>
    post("tools/call", {
      name: "prepare_series_addition",
      arguments: { source, tvdbId: 420 },
    });
  try {
    for (const bad of [
      ["library:read"],
      ["library:read", "media:add", "media:search"],
      ["library:read", "preferences:read"],
    ]) {
      scopes = bad;
      expect(await post("tools/list")).not.toMatchObject({
        result: {
          tools: expect.arrayContaining([
            expect.objectContaining({ name: tool }),
          ]),
        },
      });
      expect(await request()).not.toHaveProperty("result.structuredContent");
      expect(await prepareCall()).not.toHaveProperty(
        "result.structuredContent",
      );
    }
    expect(lookup).not.toHaveBeenCalled();
    expect(prep).not.toHaveBeenCalled();
    scopes = ["library:read", "media:search"];
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({
            name: tool,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: true,
            },
          }),
        ]),
      },
    });
    expect(await request()).toMatchObject({
      result: {
        structuredContent: {
          state: "observed",
          source,
          lookupVersion: "4.0.20.3014",
        },
      },
    });
    expect(await prepareCall()).toMatchObject({
      result: {
        structuredContent: {
          state: "existing",
          tvdbId: 420,
          authorization: "not-granted",
        },
      },
    });
    prep.mockResolvedValueOnce({ state: "unavailable", source, tvdbId: 421 });
    expect(await prepareCall()).not.toHaveProperty("result.structuredContent");
    prep.mockRejectedValueOnce(Error("private metadata error"));
    expect(await prepareCall()).not.toHaveProperty("result.structuredContent");
    prep.mockResolvedValueOnce(null);
    expect(await prepareCall()).not.toHaveProperty("result.structuredContent");
    lookup.mockResolvedValueOnce({
      state: "unavailable",
      source: "arr-00000000-0000-0000-0000-000000000002",
    });
    expect(await request()).not.toHaveProperty("result.structuredContent");
    lookup.mockRejectedValueOnce(Error("private provider error"));
    expect(await request()).not.toHaveProperty("result.structuredContent");
    lookup.mockResolvedValueOnce(null);
    expect(await request()).not.toHaveProperty("result.structuredContent");
  } finally {
    await endpoint.close();
  }
});

test("series addition exposes only four exact owner tools with independent scope and redacted receipt projections", async () => {
  let scopes = ["library:read", "media:search"];
  const proof = "11111111-2222-4333-8444-555555555555",
    selection = {
      profileId: 2,
      folderId: 3,
      tagIds: [],
      seriesType: "standard",
      seasonFolder: true,
      mode: "unmonitored",
      seasonSelection: { kind: "none" },
      includeSpecials: false,
      futureSeasons: false,
    };
  const review = {
    state: "series-addition-review",
    source,
    tvdbId: 420,
    proof,
    expiresInMs: 120000,
    series: { title: "Fixture", year: 2025 },
    settings: {
      profile: { id: 2, label: "HD" },
      folder: { id: 3, label: "series" },
      tags: [],
      seriesType: "standard",
      seasonFolder: true,
      mode: "unmonitored",
      monitored: false,
      seasons: [{ seasonNumber: 0, monitored: false }],
      futureSeasons: false,
      searchRequested: false,
    },
    authorization: "confirmation-required",
  };
  const accepted = {
    operationId: proof,
    source,
    tvdbId: 420,
    state: "accepted",
    reason: "native-accepted",
    nativeSeriesId: 81,
    createdAtMs: 1000,
    updatedAtMs: 1001,
    monitoring: "series-reported-unmonitored",
    episodes: "not-verified",
    searchRequested: false,
    download: "not-verified",
  };
  const receipt = { state: "series-addition-receipt", receipt: accepted };
  type Options = Parameters<typeof createLocalMcpPrivateCatalogueEndpoint>[0];
  const prepare = vi
      .fn<NonNullable<Options["prepareSeriesAddition"]>>()
      .mockResolvedValue(review as never),
    execute = vi
      .fn<NonNullable<Options["executeSeriesAddition"]>>()
      .mockResolvedValue({
        state: "journal-result",
        result: { state: "recorded", receipt: accepted },
      } as never),
    read = vi
      .fn<NonNullable<Options["readSeriesAdditionReceipt"]>>()
      .mockResolvedValue(receipt as never),
    reconcile = vi
      .fn<NonNullable<Options["reconcileSeriesAdditionReceipt"]>>()
      .mockResolvedValue({
        state: "series-addition-receipt",
        receipt: {
          ...accepted,
          state: "registration-observed",
          reason: "registration-observed",
          monitoring: "not-verified",
        },
      } as never);
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "sdk",
        resource,
        scopes,
        extra: { accountId: "owner", consentId: "grant" },
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
    prepareSeriesAddition: prepare,
    executeSeriesAddition: execute,
    readSeriesAdditionReceipt: read,
    reconcileSeriesAdditionReceipt: reconcile,
  });
  async function post(method: string, params?: unknown) {
    const res = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: testMessage(method, params),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer fixture-token",
        },
      }),
    );
    if (res.status !== 200) return { status: res.status };
    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      const line = (await res.text())
        .split("\n")
        .find((x) => x.startsWith("data: "));
      if (!line) throw Error("missing event");
      return JSON.parse(line.slice(6)) as unknown;
    }
    return res.json() as Promise<unknown>;
  }
  const names = [
      "review_series_addition",
      "add_series",
      "get_series_addition_receipt",
      "reconcile_series_addition_receipt",
    ],
    args = [
      { source, tvdbId: 420, selection },
      { source, proof },
      { source, operationId: proof },
      { source, operationId: proof },
    ];
  const call = (i: number) =>
    post("tools/call", { name: names[i], arguments: args[i] });
  try {
    for (const bad of [
      ["library:read"],
      ["library:read", "media:search"],
      ["library:read", "media:add", "media:search"],
      ["library:read", "series:add"],
      ["library:read", "media:search", "series:add", "media:add"],
    ]) {
      scopes = bad;
      for (let i = 0; i < names.length; i++) {
        expect(await post("tools/list")).not.toMatchObject({
          result: {
            tools: expect.arrayContaining([
              expect.objectContaining({ name: names[i] }),
            ]),
          },
        });
        expect(await call(i)).not.toHaveProperty("result.structuredContent");
      }
    }
    for (const callback of [prepare, execute, read, reconcile])
      expect(callback).not.toHaveBeenCalled();
    scopes = ["library:read", "media:search", "series:add"];
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining(
          names.map((name) => expect.objectContaining({ name })),
        ),
      },
    });
    expect(await call(0)).toMatchObject({
      result: { structuredContent: review },
    });
    expect(await call(1)).toMatchObject({
      result: {
        structuredContent: {
          state: "journal-result",
          result: { receipt: accepted },
        },
      },
    });
    expect(await call(2)).toMatchObject({
      result: { structuredContent: receipt },
    });
    expect(await call(3)).toMatchObject({
      result: {
        structuredContent: {
          state: "series-addition-receipt",
          receipt: {
            state: "registration-observed",
            monitoring: "not-verified",
          },
        },
      },
    });
    prepare.mockResolvedValueOnce({ ...review, tvdbId: 421 } as never);
    execute.mockResolvedValueOnce({
      state: "journal-result",
      result: {
        state: "recorded",
        receipt: {
          ...accepted,
          operationId: "22222222-2222-4222-8222-222222222222",
        },
      },
    } as never);
    read.mockResolvedValueOnce({
      ...receipt,
      receipt: { ...accepted, source: "other" },
    } as never);
    reconcile.mockResolvedValueOnce(receipt as never);
    for (let i = 0; i < names.length; i++)
      expect(await call(i)).toMatchObject({ result: { isError: true } });
    prepare.mockResolvedValueOnce(null);
    execute.mockResolvedValueOnce(null);
    read.mockResolvedValueOnce(null);
    reconcile.mockResolvedValueOnce(null);
    for (let i = 0; i < names.length; i++)
      expect(await call(i)).toMatchObject({ result: { isError: true } });
  } finally {
    await endpoint.close();
  }
});
test("episode monitoring tools are independent from metadata/addition and enforce exact selected positions and receipts", async () => {
  let scopes = ["library:read"];
  const proof = "11111111-2222-4333-8444-555555555555",
    identity = { source, seriesId: 21, tvdbId: 401 },
    position = { seasonNumber: 1, episodeNumber: 1 };
  const inspect = {
    state: "episode-monitoring-inspection",
    ...identity,
    seriesMonitored: true,
    episodes: [{ ...position, monitored: false, hasFile: true }],
    searchRequested: false,
  };
  const choose = {
    ...identity,
    operation: "add-only",
    includeSpecials: false,
    positions: [position],
  };
  const review = {
    state: "episode-monitoring-review",
    ...identity,
    operation: "add-only",
    proof,
    expiresInMs: 120000,
    episodes: [{ ...position, before: false, after: true, hasFile: true }],
    includeSpecials: false,
    seriesActivationRequested: false,
    searchRequested: false,
    seasonFlagsChanged: false,
    futurePolicyChanged: false,
    authorization: "confirmation-required",
  };
  const receipt = {
    operationId: proof,
    ...identity,
    operation: "add-only",
    targets: [{ ...position, id: 12, tvdbId: 501 }],
    changedIds: [12],
    state: "reported",
    reason: "native-reported",
    createdAtMs: 1000,
    updatedAtMs: 1001,
    searchRequested: false,
    seriesActivationRequested: false,
  };
  const settled = {
    state: "episode-monitoring-receipt",
    receipt: {
      ...receipt,
      state: "change-observed",
      reason: "change-observed",
    },
  };
  type Options = Parameters<typeof createLocalMcpPrivateCatalogueEndpoint>[0];
  const inspection = vi
      .fn<NonNullable<Options["inspectEpisodeMonitoring"]>>()
      .mockResolvedValue(inspect as never),
    prepare = vi
      .fn<NonNullable<Options["prepareEpisodeMonitoring"]>>()
      .mockResolvedValue(review as never),
    execute = vi
      .fn<NonNullable<Options["executeEpisodeMonitoring"]>>()
      .mockResolvedValue({
        state: "journal-result",
        result: { state: "recorded", receipt },
      } as never),
    read = vi
      .fn<NonNullable<Options["readEpisodeMonitoringReceipt"]>>()
      .mockResolvedValue({
        state: "episode-monitoring-receipt",
        receipt,
      } as never),
    reconcile = vi
      .fn<NonNullable<Options["reconcileEpisodeMonitoringReceipt"]>>()
      .mockResolvedValue(settled as never);
  const undoProof = "22222222-2222-4222-8222-222222222222";
  const historyData = {
    state: "episode-monitoring-history",
    source,
    entries: [
      {
        actor: "owner",
        channel: "mcp",
        receipt: settled.receipt,
        undoOf: null,
        events: [
          {
            observedAtMs: 1001,
            state: "change-observed",
            reason: "change-observed",
          },
        ],
      },
    ],
    next: null,
  };
  const undoData = {
    ...review,
    state: "episode-monitoring-undo-review",
    proof: undoProof,
    undoOf: proof,
    operation: "remove-only",
    episodes: [{ ...position, before: true, after: false, hasFile: true }],
    downloadCancellation: false,
  };
  const undoReceipt = {
    ...settled.receipt,
    operationId: undoProof,
    operation: "remove-only",
  };
  const history = vi
    .fn<NonNullable<Options["readEpisodeMonitoringHistory"]>>()
    .mockResolvedValue(historyData as never);
  const undo = vi
    .fn<NonNullable<Options["prepareEpisodeMonitoringUndo"]>>()
    .mockResolvedValue(undoData as never);
  const undoExecute = vi
    .fn<NonNullable<Options["executeEpisodeMonitoringUndo"]>>()
    .mockResolvedValue({
      state: "journal-result",
      result: { state: "recorded", receipt: undoReceipt },
    } as never);
  const batchPlan = {
    items: [
      choose,
      { ...choose, tvdbId: 402, seriesId: 22, operation: "remove-only" },
    ],
  };
  const bRef = "33333333-3333-4333-8333-333333333333",
    bDigest = episodeMonitoringBatchDigest(batchPlan)!;
  const bQuery = { batchRef: bRef, planDigest: bDigest };
  const bReview = {
    state: "batch-review",
    ...bQuery,
    expiresInMs: 120000,
    confirmable: true,
    authorization: "confirmation-required",
    searchRequested: false,
    entries: batchPlan.items.map((e) => ({
      ...e,
      outcome: "ready",
      seriesMonitored: true,
      episodes: e.positions.map((p) => ({
        ...p,
        before: e.operation !== "add-only",
        after: e.operation === "add-only",
        hasFile: false,
      })),
    })),
  };
  const bResult = {
    state: "batch-result",
    ...bQuery,
    transfer: "not-verified",
    entries: batchPlan.items.map((e, i) => ({
      ...e,
      operationId: episodeMonitoringBatchChildId(bRef, batchPlan, i)!,
      outcome: "change-observed",
      searchRequested: false,
      download: "not-verified",
    })),
  };
  const bReceipts = {
    state: "batch-receipts",
    ...bQuery,
    absence: "not-established",
    entries: batchPlan.items.map((e, i) => ({
      ...e,
      operationId: episodeMonitoringBatchChildId(bRef, batchPlan, i)!,
      state: "not-visible",
    })),
  };
  const batchPrepare = vi
    .fn<NonNullable<Options["prepareEpisodeMonitoringBatch"]>>()
    .mockResolvedValue(bReview as never);
  const batchExecute = vi
    .fn<NonNullable<Options["executeEpisodeMonitoringBatch"]>>()
    .mockResolvedValue(bResult as never);
  const batchReceipts = vi
    .fn<NonNullable<Options["readEpisodeMonitoringBatchReceipts"]>>()
    .mockResolvedValue(bReceipts as never);
  const batchCancel = vi
    .fn<NonNullable<Options["cancelEpisodeMonitoringBatch"]>>()
    .mockResolvedValue({ state: "batch-cancelled", batchRef: bRef } as never);
  const modeQuery = {
    ...identity,
    strategy: "additive",
    includeSpecials: false,
    mode: { kind: "all" },
  };
  const modeProof = { source, reviewId: proof, planDigest: "f".repeat(64) };
  const child = sonarrModeChildId(proof, modeProof.planDigest, 0)!;
  const modeReview = {
    ...modeQuery,
    state: "episode-mode-review",
    asOfMs: 1000,
    summary: {
      configured: 0,
      eligible: 1,
      selected: 1,
      additions: 1,
      removals: 0,
      untouchedSpecials: 0,
      eligibleUndated: 0,
      seriesMonitored: true,
    },
    reviewId: proof,
    planDigest: modeProof.planDigest,
    expiresInMs: 120000,
    changes: [
      {
        ...position,
        before: false,
        after: true,
        beforeEffective: false,
        afterEffective: true,
        hasFile: true,
      },
    ],
    steps: [{ operation: "add-only", operationId: child, count: 1 }],
    authorization: "confirmation-required",
    atomic: false,
    searchRequested: false,
    seriesActivationRequested: false,
    seasonFlagsChanged: false,
    futurePolicyChanged: false,
    fileMoveRequested: false,
    downloadCancellation: false,
  };
  const modeResult = {
    ...identity,
    ...modeProof,
    state: "mode-execution",
    atomic: false,
    searchRequested: false,
    finalObservation: "matched",
    steps: [
      { operation: "add-only", operationId: child, outcome: "change-observed" },
    ],
  };
  const modePrepare = vi
      .fn<NonNullable<Options["prepareEpisodeMode"]>>()
      .mockResolvedValue(modeReview as never),
    modeExecute = vi
      .fn<NonNullable<Options["executeEpisodeMode"]>>()
      .mockResolvedValue(modeResult as never),
    modeCancel = vi
      .fn<NonNullable<Options["cancelEpisodeMode"]>>()
      .mockResolvedValue({
        state: "review-cancelled",
        source,
        reviewId: proof,
      } as never);
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "sdk",
        resource,
        scopes,
        extra: { accountId: "owner", consentId: "grant" },
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
    inspectEpisodeMonitoring: inspection,
    prepareEpisodeMode: modePrepare,
    executeEpisodeMode: modeExecute,
    cancelEpisodeMode: modeCancel,
    prepareEpisodeMonitoringBatch: batchPrepare,
    executeEpisodeMonitoringBatch: batchExecute,
    readEpisodeMonitoringBatchReceipts: batchReceipts,
    cancelEpisodeMonitoringBatch: batchCancel,
    readEpisodeMonitoringHistory: history,
    prepareEpisodeMonitoringUndo: undo,
    executeEpisodeMonitoringUndo: undoExecute,
    prepareEpisodeMonitoring: prepare,
    executeEpisodeMonitoring: execute,
    readEpisodeMonitoringReceipt: read,
    reconcileEpisodeMonitoringReceipt: reconcile,
  });
  async function post(method: string, params?: unknown) {
    const res = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: testMessage(method, params),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer fixture-token",
        },
      }),
    );
    if (res.status !== 200) return { status: res.status };
    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      const line = (await res.text())
        .split("\n")
        .find((x) => x.startsWith("data: "));
      if (!line) throw Error("missing event");
      return JSON.parse(line.slice(6)) as unknown;
    }
    return res.json() as Promise<unknown>;
  }
  const names = [
      "inspect_series_episode_monitoring",
      "review_episode_monitoring",
      "set_episode_monitoring",
      "get_episode_monitoring_receipt",
      "reconcile_episode_monitoring_receipt",
    ],
    args = [
      identity,
      choose,
      { source, proof },
      { source, operationId: proof },
      { source, operationId: proof },
    ];
  const call = (i: number) =>
    post("tools/call", { name: names[i], arguments: args[i] });
  try {
    for (const bad of [
      ["library:read"],
      ["library:read", "media:search"],
      ["library:read", "media:add", "media:search"],
      ["library:read", "media:search", "series:add"],
      ["library:read", "series:monitor", "series:add"],
      ["library:read", "series:monitor", "media:search"],
    ]) {
      scopes = bad;
      expect(await post("tools/list")).not.toMatchObject({
        result: {
          tools: expect.arrayContaining([
            expect.objectContaining({ name: names[2] }),
          ]),
        },
      });
      expect(await call(2)).not.toHaveProperty("result.structuredContent");
      expect(
        await post("tools/call", {
          name: "set_episode_monitoring_mode",
          arguments: { ...modeProof, confirmedByUser: true },
        }),
      ).not.toHaveProperty("result.structuredContent");

      expect(
        await post("tools/call", {
          name: "set_episode_monitoring_batch",
          arguments: { ...bQuery, confirmedByUser: true },
        }),
      ).not.toHaveProperty("result.structuredContent");
    }
    for (const cb of [
      inspection,
      prepare,
      execute,
      read,
      reconcile,
      modePrepare,
      modeExecute,
      modeCancel,
    ])
      expect(cb).not.toHaveBeenCalled();
    scopes = ["library:read", "series:monitor"];
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining(
          names.map((name) => expect.objectContaining({ name })),
        ),
      },
    });
    expect(await call(0)).toMatchObject({
      result: { structuredContent: inspect },
    });
    expect(await call(1)).toMatchObject({
      result: { structuredContent: review },
    });
    expect(await call(2)).toMatchObject({
      result: { structuredContent: { result: { receipt } } },
    });
    expect(await call(3)).toMatchObject({
      result: { structuredContent: { receipt } },
    });
    expect(await call(4)).toMatchObject({
      result: { structuredContent: settled },
    });
    expect(
      await post("tools/call", {
        name: "review_episode_monitoring_mode",
        arguments: modeQuery,
      }),
    ).toMatchObject({ result: { structuredContent: modeReview } });
    expect(
      await post("tools/call", {
        name: "set_episode_monitoring_mode",
        arguments: modeProof,
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(modeExecute).not.toHaveBeenCalled();
    expect(
      await post("tools/call", {
        name: "set_episode_monitoring_mode",
        arguments: { ...modeProof, confirmedByUser: true },
      }),
    ).toMatchObject({ result: { structuredContent: modeResult } });
    expect(
      await post("tools/call", {
        name: "cancel_episode_monitoring_mode_review",
        arguments: modeProof,
      }),
    ).toMatchObject({
      result: {
        structuredContent: {
          state: "review-cancelled",
          source,
          reviewId: proof,
        },
      },
    });
    modePrepare.mockResolvedValueOnce({ ...modeReview, tvdbId: 999 } as never);
    modeExecute.mockResolvedValueOnce({
      ...modeResult,
      planDigest: "0".repeat(64),
    } as never);
    modeCancel.mockResolvedValueOnce({
      ...modeProof,
      state: "review-cancelled",
      reviewId: undoProof,
    } as never);
    for (const [name, args] of [
      ["review_episode_monitoring_mode", modeQuery],
      ["set_episode_monitoring_mode", { ...modeProof, confirmedByUser: true }],
      ["cancel_episode_monitoring_mode_review", modeProof],
    ]) {
      expect(await post("tools/call", { name, arguments: args })).toMatchObject(
        { result: { isError: true } },
      );
    }
    const hArgs = { source, limit: 10, before: null },
      uArgs = { source, operationId: proof };
    expect(
      await post("tools/call", {
        name: "get_episode_monitoring_history",
        arguments: hArgs,
      }),
    ).toMatchObject({ result: { structuredContent: historyData } });
    expect(
      await post("tools/call", {
        name: "prepare_episode_monitoring_undo",
        arguments: uArgs,
      }),
    ).toMatchObject({ result: { structuredContent: undoData } });
    expect(
      await post("tools/call", {
        name: "undo_episode_monitoring",
        arguments: { source, proof: undoProof },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(undoExecute).not.toHaveBeenCalled();
    expect(
      await post("tools/call", {
        name: "undo_episode_monitoring",
        arguments: { source, proof: undoProof, confirmedByUser: true },
      }),
    ).toMatchObject({
      result: { structuredContent: { result: { receipt: undoReceipt } } },
    });
    history.mockResolvedValueOnce({
      ...historyData,
      entries: [{ ...historyData.entries[0], actor: "another" }],
    } as never);
    expect(
      await post("tools/call", {
        name: "get_episode_monitoring_history",
        arguments: hArgs,
      }),
    ).toMatchObject({ result: { isError: true } });
    expect(
      await post("tools/call", {
        name: "review_episode_monitoring_batch",
        arguments: batchPlan,
      }),
    ).toMatchObject({ result: { structuredContent: bReview } });
    expect(
      await post("tools/call", {
        name: "set_episode_monitoring_batch",
        arguments: bQuery,
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(batchExecute).not.toHaveBeenCalled();
    expect(
      await post("tools/call", {
        name: "set_episode_monitoring_batch",
        arguments: { ...bQuery, confirmedByUser: true },
      }),
    ).toMatchObject({ result: { structuredContent: bResult } });
    expect(
      await post("tools/call", {
        name: "get_episode_monitoring_batch_receipts",
        arguments: { batchRef: bRef, plan: batchPlan },
      }),
    ).toMatchObject({ result: { structuredContent: bReceipts } });
    expect(
      await post("tools/call", {
        name: "cancel_episode_monitoring_batch_review",
        arguments: bQuery,
      }),
    ).toMatchObject({
      result: {
        structuredContent: { state: "batch-cancelled", batchRef: bRef },
      },
    });
    batchPrepare.mockResolvedValueOnce({
      ...bReview,
      planDigest: "0".repeat(64),
    } as never);
    batchExecute.mockResolvedValueOnce({
      ...bResult,
      batchRef: proof,
    } as never);
    batchReceipts.mockResolvedValueOnce({
      ...bReceipts,
      entries: [
        { ...bReceipts.entries[0], operationId: proof },
        bReceipts.entries[1],
      ],
    } as never);
    batchCancel.mockResolvedValueOnce({
      state: "batch-cancelled",
      batchRef: proof,
    } as never);
    for (const [name, args] of [
      ["review_episode_monitoring_batch", batchPlan],
      ["set_episode_monitoring_batch", { ...bQuery, confirmedByUser: true }],
      [
        "get_episode_monitoring_batch_receipts",
        { batchRef: bRef, plan: batchPlan },
      ],
      ["cancel_episode_monitoring_batch_review", bQuery],
    ] as const)
      expect(await post("tools/call", { name, arguments: args })).toMatchObject(
        { result: { isError: true } },
      );
    inspection.mockResolvedValueOnce({ ...inspect, tvdbId: 999 } as never);
    prepare.mockResolvedValueOnce({
      ...review,
      episodes: [{ ...review.episodes[0], episodeNumber: 2 }],
    } as never);
    execute.mockResolvedValueOnce({
      state: "journal-result",
      result: { state: "recorded", receipt: { ...receipt, source: "other" } },
    } as never);
    read.mockResolvedValueOnce({
      state: "episode-monitoring-receipt",
      receipt: {
        ...receipt,
        operationId: "22222222-2222-4222-8222-222222222222",
      },
    } as never);
    reconcile.mockResolvedValueOnce({
      state: "episode-monitoring-receipt",
      receipt,
    } as never);
    for (let i = 0; i < names.length; i++)
      expect(await call(i)).toMatchObject({ result: { isError: true } });
    for (const cb of [inspection, prepare, execute, read, reconcile])
      cb.mockRejectedValueOnce(Error("private fixture secret"));
    for (let i = 0; i < names.length; i++) {
      const r = await call(i);
      expect(r).toMatchObject({ result: { isError: true } });
      expect(JSON.stringify(r)).not.toContain("private fixture secret");
    }
  } finally {
    await endpoint.close();
  }
});

test("movie monitoring tools are independent from metadata/addition and enforce exact selected movie and receipts", async () => {
  let scopes = ["library:read"];
  const proof = "11111111-2222-4333-8444-555555555555",
    identity = { source, nativeMovieId: 81, tmdbId: 401 };
  const inspect = {
    state: "movie-monitoring-inspection",
    ...identity,
    title: "Fixture",
    year: 2020,
    monitored: false,
    effectiveMonitored: false,
    hasFile: true,
    searchRequested: false,
  };
  const choose = { ...identity, monitored: true };
  const review = {
    state: "movie-monitoring-review",
    ...identity,
    title: "Fixture",
    year: 2020,
    proof,
    expiresInMs: 120000,
    before: false,
    after: true,
    hasFile: true,
    futureAutomaticSearchPossible: true,
    searchRequested: false,
    otherSettingsChanged: false,
    authorization: "confirmation-required",
  };
  const receipt = {
    operationId: proof,
    ...identity,
    channel: "mcp",
    beforeMonitored: false,
    monitored: true,
    state: "reported",
    reason: "native-reported",
    createdAtMs: 1000,
    updatedAtMs: 1001,
    searchRequested: false,
    download: "not-verified",
  };
  const settled = {
    state: "movie-monitoring-receipt",
    receipt: {
      ...receipt,
      state: "change-observed",
      reason: "change-observed",
    },
  };
  type Options = Parameters<typeof createLocalMcpPrivateCatalogueEndpoint>[0];
  const inspection = vi
      .fn<NonNullable<Options["inspectMovieMonitoring"]>>()
      .mockResolvedValue(inspect as never),
    prepare = vi
      .fn<NonNullable<Options["prepareMovieMonitoring"]>>()
      .mockResolvedValue(review as never),
    execute = vi
      .fn<NonNullable<Options["executeMovieMonitoring"]>>()
      .mockResolvedValue({
        state: "journal-result",
        result: { state: "recorded", receipt },
      } as never),
    read = vi
      .fn<NonNullable<Options["readMovieMonitoringReceipt"]>>()
      .mockResolvedValue({
        state: "movie-monitoring-receipt",
        receipt,
      } as never),
    reconcile = vi
      .fn<NonNullable<Options["reconcileMovieMonitoringReceipt"]>>()
      .mockResolvedValue(settled as never);
  const historyData = {
    state: "movie-monitoring-history",
    source,
    entries: [
      {
        actor: "owner",
        receipt: settled.receipt,
        undoOf: null,
        events: [
          {
            observedAtMs: 1001,
            state: "change-observed",
            reason: "change-observed",
          },
        ],
      },
    ],
    next: null,
  };
  const undoData = {
    ...review,
    state: "movie-monitoring-undo-review",
    proof: "22222222-2222-4222-8222-222222222222",
    undoOf: proof,
    before: true,
    after: false,
    futureAutomaticSearchPossible: false,
    downloadCancellation: false,
  };
  const history = vi
    .fn<NonNullable<Options["readMovieMonitoringHistory"]>>()
    .mockResolvedValue(historyData as never);
  const undo = vi
    .fn<NonNullable<Options["prepareMovieMonitoringUndo"]>>()
    .mockResolvedValue(undoData as never);
  const batchPlan = {
    items: [
      choose,
      { ...choose, tmdbId: 402, nativeMovieId: 82, monitored: false },
    ],
  };
  const bRef = "33333333-3333-4333-8333-333333333333",
    bDigest = movieMonitoringBatchDigest(batchPlan)!;
  const bQuery = { batchRef: bRef, planDigest: bDigest };
  const bReview = {
    state: "batch-review",
    ...bQuery,
    expiresInMs: 120000,
    confirmable: true,
    authorization: "confirmation-required",
    searchRequested: false,
    entries: batchPlan.items.map((e) => ({
      ...e,
      outcome: "ready",
      title: "Fixture",
      year: 2020,
      before: !e.monitored,
      after: e.monitored,
      hasFile: false,
      futureAutomaticSearchPossible: e.monitored,
    })),
  };
  const bResult = {
    state: "batch-result",
    ...bQuery,
    transfer: "not-verified",
    entries: batchPlan.items.map((e, i) => ({
      ...e,
      operationId: movieMonitoringBatchChildId(bRef, batchPlan, i)!,
      outcome: "change-observed",
      searchRequested: false,
      download: "not-verified",
    })),
  };
  const bReceipts = {
    state: "batch-receipts",
    ...bQuery,
    absence: "not-established",
    entries: batchPlan.items.map((e, i) => ({
      ...e,
      operationId: movieMonitoringBatchChildId(bRef, batchPlan, i)!,
      state: "not-visible",
    })),
  };
  const batchPrepare = vi
    .fn<NonNullable<Options["prepareMovieMonitoringBatch"]>>()
    .mockResolvedValue(bReview as never);
  const batchExecute = vi
    .fn<NonNullable<Options["executeMovieMonitoringBatch"]>>()
    .mockResolvedValue(bResult as never);
  const batchReceipts = vi
    .fn<NonNullable<Options["readMovieMonitoringBatchReceipts"]>>()
    .mockResolvedValue(bReceipts as never);
  const batchCancel = vi
    .fn<NonNullable<Options["cancelMovieMonitoringBatch"]>>()
    .mockResolvedValue({ state: "batch-cancelled", batchRef: bRef } as never);
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "sdk",
        resource,
        scopes,
        extra: { accountId: "owner", consentId: "grant" },
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
    inspectMovieMonitoring: inspection,
    prepareMovieMonitoringBatch: batchPrepare,
    executeMovieMonitoringBatch: batchExecute,
    readMovieMonitoringBatchReceipts: batchReceipts,
    cancelMovieMonitoringBatch: batchCancel,
    readMovieMonitoringHistory: history,
    prepareMovieMonitoringUndo: undo,
    prepareMovieMonitoring: prepare,
    executeMovieMonitoring: execute,
    readMovieMonitoringReceipt: read,
    reconcileMovieMonitoringReceipt: reconcile,
  });
  async function post(method: string, params?: unknown) {
    const res = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: testMessage(method, params),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer fixture-token",
        },
      }),
    );
    if (res.status !== 200) return { status: res.status };
    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      const line = (await res.text())
        .split("\n")
        .find((x) => x.startsWith("data: "));
      if (!line) throw Error("missing event");
      return JSON.parse(line.slice(6)) as unknown;
    }
    return res.json() as Promise<unknown>;
  }
  const names = [
      "inspect_movie_monitoring",
      "review_movie_monitoring",
      "set_movie_monitoring",
      "get_movie_monitoring_receipt",
      "reconcile_movie_monitoring_receipt",
    ],
    args = [
      identity,
      choose,
      { source, proof, confirmedByUser: true },
      { source, operationId: proof },
      { source, operationId: proof },
    ];
  const call = (i: number) =>
    post("tools/call", { name: names[i], arguments: args[i] });
  try {
    for (const bad of [
      ["library:read"],
      ["library:read", "media:search"],
      ["library:read", "media:add", "media:search"],
      ["library:read", "media:search", "series:add"],
      ["library:read", "series:monitor"],
      ["library:read", "movie:monitor", "series:add"],
      ["library:read", "movie:monitor", "media:search"],
    ]) {
      scopes = bad;
      expect(await post("tools/list")).not.toMatchObject({
        result: {
          tools: expect.arrayContaining([
            expect.objectContaining({ name: names[2] }),
          ]),
        },
      });
      expect(await call(2)).not.toHaveProperty("result.structuredContent");
    }
    for (const cb of [
      inspection,
      prepare,
      execute,
      read,
      reconcile,
      history,
      undo,
    ])
      expect(cb).not.toHaveBeenCalled();
    scopes = ["library:read", "movie:monitor"];
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining(
          names.map((name) => expect.objectContaining({ name })),
        ),
      },
    });
    expect(await call(0)).toMatchObject({
      result: { structuredContent: inspect },
    });
    expect(await call(1)).toMatchObject({
      result: { structuredContent: review },
    });
    expect(
      await post("tools/call", {
        name: names[2],
        arguments: { source, proof },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await post("tools/call", {
        name: names[2],
        arguments: { source, proof, confirmedByUser: false },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(execute).not.toHaveBeenCalled();
    expect(await call(2)).toMatchObject({
      result: { structuredContent: { result: { receipt } } },
    });
    expect(await call(3)).toMatchObject({
      result: { structuredContent: { receipt } },
    });
    expect(await call(4)).toMatchObject({
      result: { structuredContent: settled },
    });
    const hArgs = { source, limit: 10, before: null },
      uArgs = { source, operationId: proof };
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining(
          [
            { name: "get_movie_monitoring_history" },
            { name: "prepare_movie_monitoring_undo" },
          ].map((n) => expect.objectContaining(n)),
        ),
      },
    });
    expect(
      await post("tools/call", {
        name: "get_movie_monitoring_history",
        arguments: hArgs,
      }),
    ).toMatchObject({ result: { structuredContent: historyData } });
    expect(
      await post("tools/call", {
        name: "prepare_movie_monitoring_undo",
        arguments: uArgs,
      }),
    ).toMatchObject({ result: { structuredContent: undoData } });
    history.mockResolvedValueOnce({
      ...historyData,
      entries: [{ ...historyData.entries[0], actor: "different-owner" }],
    } as never);
    undo.mockResolvedValueOnce({
      ...undoData,
      undoOf: "33333333-3333-4333-8333-333333333333",
    } as never);
    expect(
      await post("tools/call", {
        name: "get_movie_monitoring_history",
        arguments: hArgs,
      }),
    ).toMatchObject({ result: { isError: true } });
    expect(
      await post("tools/call", {
        name: "prepare_movie_monitoring_undo",
        arguments: uArgs,
      }),
    ).toMatchObject({ result: { isError: true } });
    expect(
      await post("tools/call", {
        name: "get_movie_monitoring_history",
        arguments: { ...hArgs, limit: 51 },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await post("tools/call", {
        name: "review_movie_monitoring_batch",
        arguments: batchPlan,
      }),
    ).toMatchObject({ result: { structuredContent: bReview } });
    expect(
      await post("tools/call", {
        name: "set_movie_monitoring_batch",
        arguments: bQuery,
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(batchExecute).not.toHaveBeenCalled();
    expect(
      await post("tools/call", {
        name: "set_movie_monitoring_batch",
        arguments: { ...bQuery, confirmedByUser: true },
      }),
    ).toMatchObject({ result: { structuredContent: bResult } });
    expect(
      await post("tools/call", {
        name: "get_movie_monitoring_batch_receipts",
        arguments: { batchRef: bRef, plan: batchPlan },
      }),
    ).toMatchObject({ result: { structuredContent: bReceipts } });
    expect(
      await post("tools/call", {
        name: "cancel_movie_monitoring_batch_review",
        arguments: bQuery,
      }),
    ).toMatchObject({
      result: {
        structuredContent: { state: "batch-cancelled", batchRef: bRef },
      },
    });
    batchPrepare.mockResolvedValueOnce({
      ...bReview,
      planDigest: "0".repeat(64),
    } as never);
    batchExecute.mockResolvedValueOnce({
      ...bResult,
      batchRef: proof,
    } as never);
    batchReceipts.mockResolvedValueOnce({
      ...bReceipts,
      entries: [
        { ...bReceipts.entries[0], operationId: proof },
        bReceipts.entries[1],
      ],
    } as never);
    batchCancel.mockResolvedValueOnce({
      state: "batch-cancelled",
      batchRef: proof,
    } as never);
    for (const [name, args] of [
      ["review_movie_monitoring_batch", batchPlan],
      ["set_movie_monitoring_batch", { ...bQuery, confirmedByUser: true }],
      [
        "get_movie_monitoring_batch_receipts",
        { batchRef: bRef, plan: batchPlan },
      ],
      ["cancel_movie_monitoring_batch_review", bQuery],
    ] as const)
      expect(await post("tools/call", { name, arguments: args })).toMatchObject(
        { result: { isError: true } },
      );
    inspection.mockResolvedValueOnce({ ...inspect, tmdbId: 999 } as never);
    prepare.mockResolvedValueOnce({
      ...review,
      nativeMovieId: 82,
    } as never);
    execute.mockResolvedValueOnce({
      state: "journal-result",
      result: { state: "recorded", receipt: { ...receipt, source: "other" } },
    } as never);
    read.mockResolvedValueOnce({
      state: "movie-monitoring-receipt",
      receipt: {
        ...receipt,
        operationId: "22222222-2222-4222-8222-222222222222",
      },
    } as never);
    reconcile.mockResolvedValueOnce({
      state: "movie-monitoring-receipt",
      receipt,
    } as never);
    for (let i = 0; i < names.length; i++)
      expect(await call(i)).toMatchObject({ result: { isError: true } });
    for (const cb of [inspection, prepare, execute, read, reconcile])
      cb.mockRejectedValueOnce(Error("private fixture secret"));
    for (let i = 0; i < names.length; i++) {
      const r = await call(i);
      expect(r).toMatchObject({ result: { isError: true } });
      expect(JSON.stringify(r)).not.toContain("private fixture secret");
    }
  } finally {
    await endpoint.close();
  }
});

test("known Radarr collection tool is read-only, scoped and rejects substitutions or raw metadata", async () => {
  const read =
    vi.fn<
      NonNullable<
        Parameters<
          typeof createLocalMcpPrivateCatalogueEndpoint
        >[0]["readRadarrCollections"]
      >
    >();
  const otherSource = "arr-11111111-2222-4333-8444-555555555555";
  const observed = {
    state: "not-reported" as const,
    source,
    observedAtMs: 1800000000000,
    version: "7.0.3.10918" as const,
    catalogueScope: "known-by-this-radarr" as const,
    fileEvidence: "not-checked" as const,
    collectionTmdbId: 777,
  };
  read.mockResolvedValue(observed);
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "sdk",
        resource,
        scopes: ["library:read"],
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
    readRadarrCollections: read,
  });
  async function post(method: string, params?: unknown) {
    const res = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: testMessage(method, params),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer fixture-token",
        },
      }),
    );
    if (res.status !== 200) return { status: res.status };
    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      const line = (await res.text())
        .split("\n")
        .find((x) => x.startsWith("data: "));
      if (!line) throw Error("missing event");
      return JSON.parse(line.slice(6)) as unknown;
    }
    return res.json() as Promise<unknown>;
  }
  const name = "read_local_radarr_collections";
  const args = { source, selection: { mode: "tmdb", id: 777 } };
  try {
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({
            name,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          }),
        ]),
      },
    });
    expect(await post("tools/call", { name, arguments: args })).toMatchObject({
      result: { structuredContent: observed },
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(
      await post("tools/call", {
        name,
        arguments: { ...args, selection: { mode: "tmdb", id: "777&unsafe=1" } },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(read).toHaveBeenCalledTimes(1);
    read.mockResolvedValue({ ...observed, collectionTmdbId: 778 });
    expect(await post("tools/call", { name, arguments: args })).toMatchObject({
      result: { isError: true },
    });
    read.mockResolvedValue({ ...observed, source: otherSource });
    expect(await post("tools/call", { name, arguments: args })).toMatchObject({
      result: { isError: true },
    });
    read.mockRejectedValue(new Error("/private/secret"));
    expect(
      JSON.stringify(await post("tools/call", { name, arguments: args })),
    ).not.toContain("/private/secret");
  } finally {
    await endpoint.close();
  }
});

test("group movie tools require exact media:add scope and independent confirmation, and redact invalid outcomes", async () => {
  let scopes = ["library:read", "media:search"];
  type Endpoint = Parameters<typeof createLocalMcpPrivateCatalogueEndpoint>[0];
  const prepare = vi.fn<NonNullable<Endpoint["prepareMovieAdditionBatch"]>>();
  const execute = vi.fn<NonNullable<Endpoint["executeMovieAdditionBatch"]>>();
  const receipts =
    vi.fn<NonNullable<Endpoint["readMovieAdditionBatchReceipts"]>>();
  const batchRef = "11111111-2222-4333-8444-555555555555";
  const selection = {
    profileId: 2,
    folderId: 3,
    tagIds: [],
    minimumAvailability: "announced",
    mode: "unmonitored",
  } as const;
  const plan = {
    items: [
      { source, tmdbId: 420, selection },
      { source, tmdbId: 421, selection },
    ],
  };
  const planDigest = movieAdditionBatchDigest(plan)!;
  const reviewed = {
    state: "batch-review" as const,
    batchRef,
    planDigest,
    expiresInMs: 120000,
    confirmable: true,
    authorization: "confirmation-required" as const,
    entries: plan.items.map((e) => ({
      source: e.source,
      tmdbId: e.tmdbId,
      outcome: "ready" as const,
      movie: { title: "Fixture", year: 2025 },
      settings: {
        profile: { id: 2, label: "HD" },
        folder: { id: 3, label: "films" },
        tags: [],
        minimumAvailability: "announced" as const,
        mode: "unmonitored" as const,
        monitored: false,
        searchRequested: false,
      },
    })),
  };
  const result = {
    state: "batch-result" as const,
    batchRef,
    planDigest,
    fileEvidence: "not-checked" as const,
    transfer: "not-verified" as const,
    entries: plan.items.map((e, i) => ({
      source: e.source,
      tmdbId: e.tmdbId,
      operationId: movieAdditionBatchChildId(batchRef, plan, i)!,
      outcome: "not-attempted" as const,
      nativeMovieId: null,
      searchRequested: false,
      download: "not-verified" as const,
    })),
  };
  const snapshot = {
    state: "batch-receipts" as const,
    batchRef,
    planDigest,
    absence: "not-established" as const,
    entries: plan.items.map((e, i) => ({
      source: e.source,
      tmdbId: e.tmdbId,
      operationId: movieAdditionBatchChildId(batchRef, plan, i)!,
      state: "not-visible" as const,
    })),
  };
  prepare.mockResolvedValue(reviewed);
  execute.mockResolvedValue(result);
  receipts.mockResolvedValue(snapshot);
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "sdk",
        resource,
        scopes,
        extra: { accountId: "owner", consentId: "grant" },
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
    readRadarrLookup: async () => null,
    prepareMovieAddition: async () => null,
    executeMovieAddition: async () => null,
    readMovieAdditionReceipt: async () => null,
    reconcileMovieAdditionReceipt: async () => null,
    prepareMovieAdditionBatch: prepare,
    executeMovieAdditionBatch: execute,
    readMovieAdditionBatchReceipts: receipts,
  });
  async function post(method: string, params?: unknown) {
    const res = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: testMessage(method, params),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer fixture-token",
        },
      }),
    );
    if (res.status !== 200) return { status: res.status };
    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      const line = (await res.text())
        .split("\n")
        .find((x) => x.startsWith("data: "));
      if (!line) throw Error("missing event");
      return JSON.parse(line.slice(6)) as unknown;
    }
    return res.json() as Promise<unknown>;
  }
  const call = (name: string, args: unknown) =>
    post("tools/call", { name, arguments: args });
  const names = [
    "review_movie_addition_batch",
    "add_movies",
    "get_movie_addition_batch_receipts",
  ];
  try {
    expect(await post("tools/list")).not.toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({ name: names[0] }),
        ]),
      },
    });
    expect(await call(names[0]!, plan)).not.toHaveProperty(
      "result.structuredContent",
    );
    expect(prepare).not.toHaveBeenCalled();
    scopes = ["library:read", "media:search", "media:add"];
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining(
          names.map((name) => expect.objectContaining({ name })),
        ),
      },
    });
    expect(await call(names[0]!, plan)).toMatchObject({
      result: { structuredContent: reviewed },
    });
    expect(execute).not.toHaveBeenCalled();
    expect(await call(names[1]!, { batchRef, planDigest })).not.toHaveProperty(
      "result.structuredContent",
    );
    expect(execute).not.toHaveBeenCalled();
    expect(
      await call(names[1]!, { batchRef, planDigest, confirmedByUser: true }),
    ).toMatchObject({ result: { structuredContent: result } });
    expect(execute.mock.calls[0]?.[1]).toEqual({ batchRef, planDigest });
    expect(await call(names[2]!, { batchRef, plan })).toMatchObject({
      result: { structuredContent: snapshot },
    });
    prepare.mockResolvedValueOnce({ ...reviewed, planDigest: "0".repeat(64) });
    expect(await call(names[0]!, plan)).toMatchObject({
      result: { isError: true },
    });
    execute.mockResolvedValueOnce({
      ...result,
      batchRef: "66666666-7777-4888-8999-aaaaaaaaaaaa",
    });
    expect(
      await call(names[1]!, { batchRef, planDigest, confirmedByUser: true }),
    ).toMatchObject({ result: { isError: true } });
    receipts.mockResolvedValueOnce({
      ...snapshot,
      entries: [...snapshot.entries].reverse(),
    });
    expect(await call(names[2]!, { batchRef, plan })).toMatchObject({
      result: { isError: true },
    });
    prepare.mockRejectedValueOnce(Error("/private/metadata"));
    expect(JSON.stringify(await call(names[0]!, plan))).not.toContain(
      "/private/metadata",
    );
    execute.mockRejectedValueOnce(Error("/private/transport"));
    expect(
      JSON.stringify(
        await call(names[1]!, { batchRef, planDigest, confirmedByUser: true }),
      ),
    ).not.toContain("/private/transport");
    receipts.mockRejectedValueOnce(Error("/private/journal"));
    expect(
      JSON.stringify(await call(names[2]!, { batchRef, plan })),
    ).not.toContain("/private/journal");
  } finally {
    await endpoint.close();
  }
});

test("group series tools require exact series:add scope and independent confirmation, and redact invalid outcomes", async () => {
  let scopes = ["library:read", "media:search"];
  type Endpoint = Parameters<typeof createLocalMcpPrivateCatalogueEndpoint>[0];
  const prepare = vi.fn<NonNullable<Endpoint["prepareSeriesAdditionBatch"]>>();
  const execute = vi.fn<NonNullable<Endpoint["executeSeriesAdditionBatch"]>>();
  const receipts =
    vi.fn<NonNullable<Endpoint["readSeriesAdditionBatchReceipts"]>>();
  const batchRef = "11111111-2222-4333-8444-555555555555";
  const selection = {
    profileId: 2,
    folderId: 3,
    tagIds: [],
    seriesType: "standard",
    seasonFolder: true,
    mode: "unmonitored",
    seasonSelection: { kind: "none" },
    includeSpecials: false,
    futureSeasons: false,
  } as const;
  const plan = {
    items: [
      { source, tvdbId: 420, selection },
      { source, tvdbId: 421, selection },
    ],
  };
  const planDigest = seriesAdditionBatchDigest(plan)!;
  const reviewed = {
    state: "batch-review" as const,
    batchRef,
    planDigest,
    expiresInMs: 120000,
    confirmable: true,
    authorization: "confirmation-required" as const,
    entries: plan.items.map((e) => ({
      source: e.source,
      tvdbId: e.tvdbId,
      outcome: "ready" as const,
      series: { title: "Fixture", year: 2025 },
      settings: {
        profile: { id: 2, label: "HD" },
        folder: { id: 3, label: "films" },
        tags: [],
        seriesType: "standard" as const,
        seasonFolder: true,
        mode: "unmonitored" as const,
        monitored: false as const,
        seasons: [{ seasonNumber: 1, monitored: false as const }],
        futureSeasons: false as const,
        searchRequested: false as const,
      },
    })),
  };
  const result = {
    state: "batch-result" as const,
    batchRef,
    planDigest,
    fileEvidence: "not-checked" as const,
    transfer: "not-verified" as const,
    entries: plan.items.map((e, i) => ({
      source: e.source,
      tvdbId: e.tvdbId,
      operationId: seriesAdditionBatchChildId(batchRef, plan, i)!,
      outcome: "not-attempted" as const,
      nativeSeriesId: null,
      searchRequested: false as const,
      download: "not-verified" as const,
    })),
  };
  const snapshot = {
    state: "batch-receipts" as const,
    batchRef,
    planDigest,
    absence: "not-established" as const,
    entries: plan.items.map((e, i) => ({
      source: e.source,
      tvdbId: e.tvdbId,
      operationId: seriesAdditionBatchChildId(batchRef, plan, i)!,
      state: "not-visible" as const,
    })),
  };
  prepare.mockResolvedValue(reviewed);
  execute.mockResolvedValue(result);
  receipts.mockResolvedValue(snapshot);
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "sdk",
        resource,
        scopes,
        extra: { accountId: "owner", consentId: "grant" },
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
    readSonarrLookup: async () => null,
    prepareSeriesAddition: async () => null,
    executeSeriesAddition: async () => null,
    readSeriesAdditionReceipt: async () => null,
    reconcileSeriesAdditionReceipt: async () => null,
    prepareSeriesAdditionBatch: prepare,
    executeSeriesAdditionBatch: execute,
    readSeriesAdditionBatchReceipts: receipts,
  });
  async function post(method: string, params?: unknown) {
    const res = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: testMessage(method, params),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer fixture-token",
        },
      }),
    );
    if (res.status !== 200) return { status: res.status };
    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      const line = (await res.text())
        .split("\n")
        .find((x) => x.startsWith("data: "));
      if (!line) throw Error("missing event");
      return JSON.parse(line.slice(6)) as unknown;
    }
    return res.json() as Promise<unknown>;
  }
  const call = (name: string, args: unknown) =>
    post("tools/call", { name, arguments: args });
  const names = [
    "review_series_addition_batch",
    "add_multiple_series",
    "get_series_addition_batch_receipts",
  ];
  try {
    expect(await post("tools/list")).not.toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({ name: names[0] }),
        ]),
      },
    });
    expect(await call(names[0]!, plan)).not.toHaveProperty(
      "result.structuredContent",
    );
    expect(prepare).not.toHaveBeenCalled();
    scopes = ["library:read", "media:search", "media:add"];
    expect(await call(names[0]!, plan)).not.toHaveProperty(
      "result.structuredContent",
    );
    expect(prepare).not.toHaveBeenCalled();
    scopes = ["library:read", "media:search", "series:add"];
    expect(
      await call(names[0]!, {
        items: [
          plan.items[0],
          {
            ...plan.items[1],
            selection: { ...selection, futureSeasons: true },
          },
        ],
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(prepare).not.toHaveBeenCalled();
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining(
          names.map((name) => expect.objectContaining({ name })),
        ),
      },
    });
    expect(await call(names[0]!, plan)).toMatchObject({
      result: { structuredContent: reviewed },
    });
    expect(execute).not.toHaveBeenCalled();
    expect(await call(names[1]!, { batchRef, planDigest })).not.toHaveProperty(
      "result.structuredContent",
    );
    expect(execute).not.toHaveBeenCalled();
    expect(
      await call(names[1]!, { batchRef, planDigest, confirmedByUser: true }),
    ).toMatchObject({ result: { structuredContent: result } });
    expect(execute.mock.calls[0]?.[1]).toEqual({ batchRef, planDigest });
    expect(await call(names[2]!, { batchRef, plan })).toMatchObject({
      result: { structuredContent: snapshot },
    });
    prepare.mockResolvedValueOnce({ ...reviewed, planDigest: "0".repeat(64) });
    expect(await call(names[0]!, plan)).toMatchObject({
      result: { isError: true },
    });
    execute.mockResolvedValueOnce({
      ...result,
      batchRef: "66666666-7777-4888-8999-aaaaaaaaaaaa",
    });
    expect(
      await call(names[1]!, { batchRef, planDigest, confirmedByUser: true }),
    ).toMatchObject({ result: { isError: true } });
    receipts.mockResolvedValueOnce({
      ...snapshot,
      entries: [...snapshot.entries].reverse(),
    });
    expect(await call(names[2]!, { batchRef, plan })).toMatchObject({
      result: { isError: true },
    });
    prepare.mockRejectedValueOnce(Error("/private/metadata"));
    expect(JSON.stringify(await call(names[0]!, plan))).not.toContain(
      "/private/metadata",
    );
    execute.mockRejectedValueOnce(Error("/private/transport"));
    expect(
      JSON.stringify(
        await call(names[1]!, { batchRef, planDigest, confirmedByUser: true }),
      ),
    ).not.toContain("/private/transport");
    receipts.mockRejectedValueOnce(Error("/private/journal"));
    expect(
      JSON.stringify(await call(names[2]!, { batchRef, plan })),
    ).not.toContain("/private/journal");
  } finally {
    await endpoint.close();
  }
});

test("series policy MCP tools require an exact independent scope and explicit confirmation", async () => {
  let scopes = ["library:read"];
  const proof = "11111111-2222-4333-8444-555555555555",
    undoProof = "22222222-2222-4222-8222-222222222222",
    identity = { source, seriesId: 21, tvdbId: 401 };
  const before = {
      seriesMonitored: false,
      monitorNewItems: "none",
      configuredEpisodes: 2,
      effectiveEpisodes: 0,
      configuredSeasons: 1,
      totalEpisodes: 3,
    },
    after = { ...before, monitorNewItems: "all" };
  const change = { kind: "future-seasons", monitorNewItems: "all" },
    choose = { ...identity, change };
  const inspect = {
    state: "series-policy-inspection",
    ...identity,
    flags: before,
    searchRequested: false,
  };
  const review = {
    state: "series-policy-review",
    ...choose,
    proof,
    expiresInMs: 120000,
    before,
    after,
    searchRequested: false,
    fileMoveRequested: false,
    episodeFlagsChanged: false,
    seasonFlagsChanged: false,
    authorization: "confirmation-required",
  };
  const receipt = {
    operationId: proof,
    ...identity,
    channel: "mcp",
    policyKind: "future-seasons",
    beforeEnabled: false,
    enabled: true,
    state: "reported",
    reason: "native-reported",
    createdAtMs: 1000,
    updatedAtMs: 1001,
    searchRequested: false,
    download: "not-verified",
  };
  const settled = {
    state: "series-policy-receipt",
    receipt: {
      ...receipt,
      state: "change-observed",
      reason: "change-observed",
    },
  };
  const undoReview = {
    ...review,
    state: "series-policy-undo-review",
    change: { kind: "future-seasons", monitorNewItems: "none" },
    before: after,
    after: before,
    proof: undoProof,
    undoOf: proof,
    downloadCancellation: false,
  };
  const undoReceipt = {
    ...settled.receipt,
    operationId: undoProof,
    beforeEnabled: true,
    enabled: false,
  };
  const history = {
    state: "series-policy-history",
    source,
    entries: [
      {
        actor: "owner",
        receipt: settled.receipt,
        undoOf: null,
        events: [
          {
            observedAtMs: 1001,
            state: "change-observed",
            reason: "change-observed",
          },
        ],
      },
    ],
    next: null,
  };
  type Options = Parameters<typeof createLocalMcpPrivateCatalogueEndpoint>[0];
  const inspection = vi
      .fn<NonNullable<Options["inspectSeriesMonitoringPolicy"]>>()
      .mockResolvedValue(inspect as never),
    prepare = vi
      .fn<NonNullable<Options["prepareSeriesMonitoringPolicy"]>>()
      .mockResolvedValue(review as never),
    execute = vi
      .fn<NonNullable<Options["executeSeriesMonitoringPolicy"]>>()
      .mockResolvedValue({
        state: "journal-result",
        result: { state: "recorded", receipt },
      } as never),
    read = vi
      .fn<NonNullable<Options["readSeriesMonitoringPolicyReceipt"]>>()
      .mockResolvedValue({ state: "series-policy-receipt", receipt } as never),
    reconcile = vi
      .fn<NonNullable<Options["reconcileSeriesMonitoringPolicyReceipt"]>>()
      .mockResolvedValue(settled as never),
    hist = vi
      .fn<NonNullable<Options["readSeriesMonitoringPolicyHistory"]>>()
      .mockResolvedValue(history as never),
    undo = vi
      .fn<NonNullable<Options["prepareSeriesMonitoringPolicyUndo"]>>()
      .mockResolvedValue(undoReview as never),
    undoExec = vi
      .fn<NonNullable<Options["executeSeriesMonitoringPolicyUndo"]>>()
      .mockResolvedValue({
        state: "journal-result",
        result: { state: "recorded", receipt: undoReceipt },
      } as never);
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "sdk",
        resource,
        scopes,
        extra: { accountId: "owner", consentId: "grant" },
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
    inspectSeriesMonitoringPolicy: inspection,
    prepareSeriesMonitoringPolicy: prepare,
    executeSeriesMonitoringPolicy: execute,
    readSeriesMonitoringPolicyReceipt: read,
    reconcileSeriesMonitoringPolicyReceipt: reconcile,
    readSeriesMonitoringPolicyHistory: hist,
    prepareSeriesMonitoringPolicyUndo: undo,
    executeSeriesMonitoringPolicyUndo: undoExec,
  });
  async function post(method: string, params?: unknown) {
    const res = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: testMessage(method, params),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer fixture-token",
        },
      }),
    );
    if (res.status !== 200) return { status: res.status };
    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      const line = (await res.text())
        .split("\n")
        .find((x) => x.startsWith("data: "));
      if (!line) throw Error("missing event");
      return JSON.parse(line.slice(6)) as unknown;
    }
    return res.json() as Promise<unknown>;
  }
  const names = [
      "inspect_series_monitoring_policy",
      "review_series_monitoring_policy",
      "set_series_monitoring_policy",
      "get_series_monitoring_policy_receipt",
      "reconcile_series_monitoring_policy_receipt",
      "get_series_monitoring_policy_history",
      "prepare_series_monitoring_policy_undo",
      "undo_series_monitoring_policy",
    ],
    args = [
      identity,
      choose,
      { source, proof, confirmedByUser: true },
      { source, operationId: proof },
      { source, operationId: proof },
      { source, limit: 10, before: null },
      { source, operationId: proof },
      { source, proof: undoProof, confirmedByUser: true },
    ];
  const call = (i: number, override?: unknown) =>
    post("tools/call", { name: names[i], arguments: override ?? args[i] });
  try {
    for (const bad of [
      ["library:read"],
      ["library:read", "series:monitor"],
      ["library:read", "series:policy", "series:monitor"],
      ["library:read", "movie:monitor"],
      ["library:read", "series:policy", "media:search"],
    ]) {
      scopes = bad;
      expect(await post("tools/list")).not.toMatchObject({
        result: {
          tools: expect.arrayContaining([
            expect.objectContaining({ name: names[2] }),
          ]),
        },
      });
      expect(await call(2)).not.toHaveProperty("result.structuredContent");
    }
    expect(execute).not.toHaveBeenCalled();
    scopes = ["library:read", "series:policy"];
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining(
          names.map((name) => expect.objectContaining({ name })),
        ),
      },
    });
    expect(await call(0)).toMatchObject({
      result: { structuredContent: inspect },
    });
    expect(await call(1)).toMatchObject({
      result: { structuredContent: review },
    });
    expect(await call(2, { source, proof })).not.toHaveProperty(
      "result.structuredContent",
    );
    expect(execute).not.toHaveBeenCalled();
    expect(await call(2)).toMatchObject({
      result: { structuredContent: { result: { receipt } } },
    });
    expect(execute).toHaveBeenCalledWith(
      expect.anything(),
      { source, proof },
      expect.anything(),
    );
    expect(await call(3)).toMatchObject({
      result: { structuredContent: { receipt } },
    });
    expect(await call(4)).toMatchObject({
      result: { structuredContent: settled },
    });
    expect(await call(5)).toMatchObject({
      result: { structuredContent: history },
    });
    expect(await call(6)).toMatchObject({
      result: { structuredContent: undoReview },
    });
    expect(await call(7, { source, proof: undoProof })).not.toHaveProperty(
      "result.structuredContent",
    );
    expect(undoExec).not.toHaveBeenCalled();
    expect(await call(7)).toMatchObject({
      result: { structuredContent: { result: { receipt: undoReceipt } } },
    });
    prepare.mockResolvedValueOnce({
      ...review,
      after: { ...after, seriesMonitored: true, effectiveEpisodes: 2 },
    } as never);
    expect(await call(1)).toMatchObject({ result: { isError: true } });
    hist.mockResolvedValueOnce({
      ...history,
      entries: [{ ...history.entries[0], actor: "foreign" }],
    } as never);
    expect(await call(5)).toMatchObject({ result: { isError: true } });
  } finally {
    await endpoint.close();
  }
});

test("season policy MCP tools require an exact independent scope and explicit confirmation", async () => {
  let scopes = ["library:read"];
  const proof = "11111111-2222-4333-8444-555555555555",
    undoProof = "22222222-2222-4222-8222-222222222222",
    identity = { source, seriesId: 21, tvdbId: 401 };
  const before = {
      seriesMonitored: false,
      seasonNumber: 0,
      seasonConfigured: false,
      seasonEffective: false,
      monitorNewItems: "none",
      configuredEpisodes: 2,
      effectiveEpisodes: 0,
      totalEpisodes: 3,
    },
    after = { ...before, seasonConfigured: true };
  const change = { seasonNumber: 0, monitored: true, includeSpecials: true },
    choose = { ...identity, change };
  const inspect = {
    state: "season-policy-inspection",
    ...identity,
    seasonNumber: 0,
    flags: before,
    searchRequested: false,
  };
  const review = {
    state: "season-policy-review",
    ...choose,
    proof,
    expiresInMs: 120000,
    before,
    after,
    searchRequested: false,
    fileMoveRequested: false,
    episodeFlagsChanged: false,
    seriesFlagChanged: false,
    futureSeasonPolicyChanged: false,
    authorization: "confirmation-required",
  };
  const receipt = {
    operationId: proof,
    ...identity,
    channel: "mcp",
    seasonNumber: 0,
    beforeEnabled: false,
    enabled: true,
    state: "reported",
    reason: "native-reported",
    createdAtMs: 1000,
    updatedAtMs: 1001,
    searchRequested: false,
    download: "not-verified",
  };
  const settled = {
    state: "season-policy-receipt",
    receipt: {
      ...receipt,
      state: "change-observed",
      reason: "change-observed",
    },
  };
  const undoReview = {
    ...review,
    state: "season-policy-undo-review",
    change: { seasonNumber: 0, monitored: false, includeSpecials: true },
    before: after,
    after: before,
    proof: undoProof,
    undoOf: proof,
    downloadCancellation: false,
  };
  const undoReceipt = {
    ...settled.receipt,
    operationId: undoProof,
    beforeEnabled: true,
    enabled: false,
  };
  const history = {
    state: "season-policy-history",
    source,
    entries: [
      {
        actor: "owner",
        receipt: settled.receipt,
        undoOf: null,
        events: [
          {
            observedAtMs: 1001,
            state: "change-observed",
            reason: "change-observed",
          },
        ],
      },
    ],
    next: null,
  };
  type Options = Parameters<typeof createLocalMcpPrivateCatalogueEndpoint>[0];
  const inspection = vi
      .fn<NonNullable<Options["inspectSeasonMonitoringPolicy"]>>()
      .mockResolvedValue(inspect as never),
    prepare = vi
      .fn<NonNullable<Options["prepareSeasonMonitoringPolicy"]>>()
      .mockResolvedValue(review as never),
    execute = vi
      .fn<NonNullable<Options["executeSeasonMonitoringPolicy"]>>()
      .mockResolvedValue({
        state: "journal-result",
        result: { state: "recorded", receipt },
      } as never),
    read = vi
      .fn<NonNullable<Options["readSeasonMonitoringPolicyReceipt"]>>()
      .mockResolvedValue({ state: "season-policy-receipt", receipt } as never),
    reconcile = vi
      .fn<NonNullable<Options["reconcileSeasonMonitoringPolicyReceipt"]>>()
      .mockResolvedValue(settled as never),
    hist = vi
      .fn<NonNullable<Options["readSeasonMonitoringPolicyHistory"]>>()
      .mockResolvedValue(history as never),
    undo = vi
      .fn<NonNullable<Options["prepareSeasonMonitoringPolicyUndo"]>>()
      .mockResolvedValue(undoReview as never),
    undoExec = vi
      .fn<NonNullable<Options["executeSeasonMonitoringPolicyUndo"]>>()
      .mockResolvedValue({
        state: "journal-result",
        result: { state: "recorded", receipt: undoReceipt },
      } as never);
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "sdk",
        resource,
        scopes,
        extra: { accountId: "owner", consentId: "grant" },
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
    inspectSeasonMonitoringPolicy: inspection,
    prepareSeasonMonitoringPolicy: prepare,
    executeSeasonMonitoringPolicy: execute,
    readSeasonMonitoringPolicyReceipt: read,
    reconcileSeasonMonitoringPolicyReceipt: reconcile,
    readSeasonMonitoringPolicyHistory: hist,
    prepareSeasonMonitoringPolicyUndo: undo,
    executeSeasonMonitoringPolicyUndo: undoExec,
  });
  async function post(method: string, params?: unknown) {
    const res = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: testMessage(method, params),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer fixture-token",
        },
      }),
    );
    if (res.status !== 200) return { status: res.status };
    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      const line = (await res.text())
        .split("\n")
        .find((x) => x.startsWith("data: "));
      if (!line) throw Error("missing event");
      return JSON.parse(line.slice(6)) as unknown;
    }
    return res.json() as Promise<unknown>;
  }
  const names = [
      "inspect_season_monitoring_policy",
      "review_season_monitoring_policy",
      "set_season_monitoring_policy",
      "get_season_monitoring_policy_receipt",
      "reconcile_season_monitoring_policy_receipt",
      "get_season_monitoring_policy_history",
      "prepare_season_monitoring_policy_undo",
      "undo_season_monitoring_policy",
    ],
    args = [
      { ...identity, seasonNumber: 0 },
      choose,
      { source, proof, confirmedByUser: true },
      { source, operationId: proof },
      { source, operationId: proof },
      { source, limit: 10, before: null },
      { source, operationId: proof },
      { source, proof: undoProof, confirmedByUser: true },
    ];
  const call = (i: number, override?: unknown) =>
    post("tools/call", { name: names[i], arguments: override ?? args[i] });
  try {
    for (const bad of [
      ["library:read"],
      ["library:read", "series:monitor"],
      ["library:read", "series:policy"],
      ["library:read", "season:policy", "series:policy"],
      ["library:read", "season:policy", "series:monitor"],
      ["library:read", "movie:monitor"],
      ["library:read", "season:policy", "media:search"],
    ]) {
      scopes = bad;
      expect(await post("tools/list")).not.toMatchObject({
        result: {
          tools: expect.arrayContaining([
            expect.objectContaining({ name: names[2] }),
          ]),
        },
      });
      expect(await call(2)).not.toHaveProperty("result.structuredContent");
    }
    expect(execute).not.toHaveBeenCalled();
    scopes = ["library:read", "season:policy"];
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining(
          names.map((name) => expect.objectContaining({ name })),
        ),
      },
    });
    expect(await call(0)).toMatchObject({
      result: { structuredContent: inspect },
    });
    expect(await call(1)).toMatchObject({
      result: { structuredContent: review },
    });
    expect(await call(2, { source, proof })).not.toHaveProperty(
      "result.structuredContent",
    );
    expect(execute).not.toHaveBeenCalled();
    expect(await call(2)).toMatchObject({
      result: { structuredContent: { result: { receipt } } },
    });
    expect(execute).toHaveBeenCalledWith(
      expect.anything(),
      { source, proof },
      expect.anything(),
    );
    expect(await call(3)).toMatchObject({
      result: { structuredContent: { receipt } },
    });
    expect(await call(4)).toMatchObject({
      result: { structuredContent: settled },
    });
    expect(await call(5)).toMatchObject({
      result: { structuredContent: history },
    });
    expect(await call(6)).toMatchObject({
      result: { structuredContent: undoReview },
    });
    expect(await call(7, { source, proof: undoProof })).not.toHaveProperty(
      "result.structuredContent",
    );
    expect(undoExec).not.toHaveBeenCalled();
    expect(await call(7)).toMatchObject({
      result: { structuredContent: { result: { receipt: undoReceipt } } },
    });
    prepare.mockResolvedValueOnce({
      ...review,
      after: { ...after, seriesMonitored: true, effectiveEpisodes: 2 },
    } as never);
    expect(await call(1)).toMatchObject({ result: { isError: true } });
    hist.mockResolvedValueOnce({
      ...history,
      entries: [{ ...history.entries[0], actor: "foreign" }],
    } as never);
    expect(await call(5)).toMatchObject({ result: { isError: true } });
  } finally {
    await endpoint.close();
  }
});

test("explicit grab tool requires independent exact scope and confirmation; only a verified native acknowledgment is projected", async () => {
  let scopes = ["library:read"];
  const operationId = "11111111-2222-4333-8444-555555555555";
  const target = { kind: "film" as const, movieId: 8, tmdbId: 401 };
  const time = "2026-12-24T05:30:00.000Z";
  const receipt = {
    operationId,
    sourceId: source,
    target,
    operation: "release-grab" as const,
    channel: "mcp" as const,
    state: "accepted" as const,
    reason: "adapter-accepted" as const,
    createdAt: time,
    updatedAt: time,
    dispatchAdmittedAt: time,
    nativeCommandId: null,
    transfer: "not-checked" as const,
    file: "not-checked" as const,
    events: [
      {
        sequence: 3,
        state: "accepted" as const,
        reason: "adapter-accepted" as const,
        origin: "adapter" as const,
        observedAt: time,
      },
    ],
  };
  const execute = vi
    .fn<
      NonNullable<
        Parameters<
          typeof createLocalMcpPrivateCatalogueEndpoint
        >[0]["executeReleaseGrab"]
      >
    >()
    .mockResolvedValue({
      state: "staged",
      operationId,
      outcome: {
        state: "journal-result",
        result: { state: "recorded", receipt },
      },
    });
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "sdk",
        resource,
        scopes,
        extra: { accountId: "owner", consentId: "grant" },
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
    readReleases: async () => null,
    executeReleaseGrab: execute,
  });
  async function post(method: string, params?: unknown) {
    const res = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: testMessage(method, params),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer fixture-token",
        },
      }),
    );
    if (res.status !== 200) return { status: res.status };
    if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
      const row = (await res.text())
        .split("\n")
        .find((x) => x.startsWith("data: "));
      if (!row) throw Error("missing event");
      return JSON.parse(row.slice(6)) as unknown;
    }
    return res.json() as Promise<unknown>;
  }
  const name = "grab_local_arr_release",
    args = {
      source,
      target,
      sessionId: "22222222-3333-4444-8555-666666666666",
      preparationRef: "33333333-4444-4555-8666-777777777777",
      confirmed: true,
    };
  try {
    expect(await post("tools/list")).not.toMatchObject({
      result: {
        tools: expect.arrayContaining([expect.objectContaining({ name })]),
      },
    });
    expect(
      await post("tools/call", { name, arguments: args }),
    ).not.toHaveProperty("result.structuredContent");
    scopes = [
      "library:read",
      "preferences:read",
      "releases:search",
      "downloads:write",
    ];
    expect(
      await post("tools/call", { name, arguments: args }),
    ).not.toHaveProperty("result.structuredContent");
    expect(execute).not.toHaveBeenCalled();
    scopes = ["library:read", "release:grab"];
    expect(await post("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining([expect.objectContaining({ name })]),
      },
    });
    for (const bad of [
      { ...args, confirmed: false },
      { ...args, guid: "private" },
      { ...args, preparationRef: undefined },
    ]) {
      expect(
        await post("tools/call", { name, arguments: bad }),
      ).not.toHaveProperty("result.structuredContent");
    }
    expect(execute).not.toHaveBeenCalled();
    expect(await post("tools/call", { name, arguments: args })).toMatchObject({
      result: {
        structuredContent: {
          state: "staged",
          operationId,
          acknowledgment: "accepted",
          transfer: "not-checked",
          file: "not-checked",
        },
      },
    });
    expect(execute).toHaveBeenCalledTimes(1);
    execute.mockResolvedValueOnce({
      state: "staged",
      operationId,
      outcome: {
        state: "journal-result",
        result: {
          state: "recorded",
          receipt: {
            ...receipt,
            sourceId: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2",
          },
        },
      },
    });
    expect(
      await post("tools/call", { name, arguments: args }),
    ).not.toHaveProperty("result.structuredContent");
    execute.mockResolvedValueOnce({
      state: "staged",
      operationId,
      outcome: { state: "needs-reconciliation" },
    });
    expect(await post("tools/call", { name, arguments: args })).toMatchObject({
      result: {
        structuredContent: {
          state: "staged",
          operationId,
          acknowledgment: "needs-reconciliation",
        },
      },
    });
  } finally {
    endpoint.close();
  }
});
