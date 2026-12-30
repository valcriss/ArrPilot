import {
  libraryAppUri,
  loadLibraryOverviewApp,
  queueAppUri,
  loadDownloadQueueApp,
} from "./local-mcp-library-app.js";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
import {
  projectLibraryOverview,
  privateLibraryOverviewInput,
} from "../application/private-library-overview.js";
import {
  privateMixedAgendaRequest,
  projectPrivateMixedAgenda,
} from "../application/private-mixed-agenda.js";
import { projectPrivateLibraryStatistics } from "../application/private-library-statistics.js";

const source = "arr-00000000-0000-0000-0000-000000000001",
  foreign = "arr-00000000-0000-0000-0000-000000000002",
  now = "2026-12-29T10:00:00.000Z";
const summaryUri = "arrpilot://library/summary/" + source,
  qualityUri = "arrpilot://quality/summary/" + source,
  queueUri = "arrpilot://downloads/queue/" + source,
  healthUri = "arrpilot://system/health",
  preferenceUri = "arrpilot://preferences/me/" + source;
const queue = {
  state: "observed" as const,
  kind: "radarr" as const,
  page: 1,
  totalRecords: 0,
  nextPage: null,
  beyondPageLimit: false,
  observedAt: now,
  rows: [],
};
const health = {
  observedAtMs: 1000,
  database: {
    journalMode: "wal" as const,
    allocatedBytes: 1024,
    reusableBytes: 0,
    schemaMigrations: 10,
  },
  sources: {
    enabled: 1,
    drafts: 0,
    operational: 1,
    degraded: 0,
    unavailable: 0,
    maintenance: 0,
    unknown: 0,
  },
  scheduler: { enabledRules: 0, suspendedRules: 0, claimedRuns: 0 },
  activeAlerts: 0,
  unresolvedCommands: 0,
  process: {
    uptimeSeconds: 20,
    rssBytes: 1024,
    heapUsedBytes: 10,
    heapTotalBytes: 100,
    nodeVersion: "24.24.0",
  },
  runtime: {
    scheduler: null,
    collector: null,
    mcpAvailable: true,
    backupStatus: "unknown" as const,
  },
};
function makeOverview(input: unknown) {
  const q = privateLibraryOverviewInput.parse(input);
  return projectLibraryOverview(
    q,
    [
      {
        source,
        kind: "radarr",
        observedAt: now,
        rows: [],
        statistics: projectPrivateLibraryStatistics("radarr", source, [], now)!,
      },
    ],
    now,
  );
}
test("dynamic MCP resources only read exact authorized resource URIs through the same bounded readers", async () => {
  const resourceOrigin = "http://127.0.0.1:30801",
    resource = new URL("/mcp", resourceOrigin);
  let scopes = ["library:read"],
    live = true,
    sourceGranted = true,
    fail = false,
    extra = false,
    unavailable = false,
    wrongPage = false;
  const native = vi.fn();
  const libraryOverview = vi.fn(
    async (_auth: unknown, input: unknown, signal: AbortSignal) => {
      const q = privateLibraryOverviewInput.parse(input);
      if (!sourceGranted || q.sources[0] !== source || signal.aborted)
        return null;
      native("overview");
      if (fail) throw Error("internal secret never shown");
      const result = makeOverview(q);
      if (!result) return null;
      return extra
        ? { ...result, secret: "internal secret never shown" }
        : result;
    },
  );
  const readQueue = vi.fn(
    async (_auth: unknown, input: unknown, signal: AbortSignal) => {
      if (
        !sourceGranted ||
        (input as { source: string }).source !== source ||
        signal.aborted
      )
        return null;
      native("queue");
      return unavailable
        ? { state: "unavailable" as const }
        : wrongPage
          ? { ...queue, page: 2 }
          : queue;
    },
  );
  const radarrSource = "arr-00000000-0000-0000-0000-000000000003";
  const calendarUri =
    "arrpilot://calendar/upcoming/" + source + "/" + radarrSource;
  const readMixedAgenda = vi.fn(
    async (_auth: unknown, input: unknown, signal: AbortSignal) => {
      const q = privateMixedAgendaRequest.parse(input);
      if (
        !sourceGranted ||
        q.sonarrSource !== source ||
        q.radarrSource !== radarrSource ||
        signal.aborted
      )
        return null;
      native("calendar");
      return projectPrivateMixedAgenda(
        q,
        { state: "observed", rows: [] },
        { state: "unavailable" },
      );
    },
  );
  let canEdit = false;
  const tasteRead = vi.fn(
    async (_auth: unknown, input: unknown, signal: AbortSignal) => {
      if (
        !sourceGranted ||
        (input as { source: string }).source !== source ||
        signal.aborted
      )
        return null;
      return {
        state: "visible" as const,
        source,
        preference: {
          likedGenres: [],
          excludedGenres: [],
          minimumRatingTenths: null,
          endedSeriesOnly: false,
          version: 0,
          updatedAtMs: null,
        },
        canEdit,
        effect: "own-account-local-only" as const,
      };
    },
  );
  const tasteSave = vi.fn(async () => null),
    tasteCandidates = vi.fn(async () => null);
  const readSystemHealth = vi.fn(async () => (live ? health : null));
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin,
    issuer: "http://127.0.0.1:30802",
    verifier: {
      async verifyAccessToken(token) {
        if (!live || token !== "approved-client")
          throw new OAuthError(
            OAuthErrorCode.InvalidToken,
            "Invalid access token",
          );
        return {
          token,
          clientId: "local-reader",
          resource,
          scopes,
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        };
      },
    },
    readPage: async () => null,
    libraryOverview,
    readQueue,
    readMixedAgenda,
    readSystemHealth,
    libraryTaste: {
      read: tasteRead,
      save: tasteSave,
      candidates: tasteCandidates,
    },
  });
  const post = (method: string, params?: unknown, token = "approved-client") =>
    endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: token ? "Bearer " + token : "",
        },
      }),
    );
  async function result(method: string, params?: unknown) {
    const response = await post(method, params);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    if (response.headers.get("content-type")?.startsWith("text/event-stream")) {
      const row = (await response.text())
        .split("\n")
        .find((l) => l.startsWith("data: "));
      if (!row) throw Error("Missing event");
      return JSON.parse(row.slice(6));
    }
    return response.json();
  }
  async function read(uri: string) {
    const value = await result("resources/read", { uri });
    expect(value).toHaveProperty("result");
    const c = value.result.contents[0];
    expect(c.uri).toBe(uri);
    expect(c.mimeType).toBe("application/json");
    return JSON.parse(c.text);
  }
  async function rejected(uri: string) {
    const answer = await result("resources/read", { uri });
    expect(answer).toHaveProperty("error");
    expect(JSON.stringify(answer)).not.toContain("internal secret never shown");
  }
  try {
    const staticResources = (await result("resources/list")).result.resources
      .map((e: { uri: string }) => e.uri)
      .sort();
    expect(staticResources).toEqual(
      [
        "arrpilot://help",
        ...(loadLibraryOverviewApp() ? [libraryAppUri] : []),
        ...(loadDownloadQueueApp() ? [queueAppUri] : []),
      ].sort(),
    );
    if (loadDownloadQueueApp()) {
      const view = await result("resources/read", { uri: queueAppUri });
      expect(view.result.contents[0]).toMatchObject({
        uri: queueAppUri,
        mimeType: "text/html;profile=mcp-app",
      });
      expect(readQueue).not.toHaveBeenCalled();
      await rejected(queueAppUri + "?source=" + foreign);
    }
    const templates = await result("resources/templates/list");
    expect(
      templates.result.resourceTemplates
        .map((e: { uriTemplate: string }) => e.uriTemplate)
        .sort(),
    ).toEqual([
      "arrpilot://calendar/upcoming/{sonarr}/{radarr}",
      "arrpilot://downloads/queue/{source}",
      "arrpilot://library/summary/{source}",
      "arrpilot://quality/summary/{source}",
    ]);
    expect(JSON.stringify(templates)).not.toContain(source);
    expect(native).not.toHaveBeenCalled();
    await rejected(healthUri);
    await rejected(preferenceUri);
    expect(tasteRead).not.toHaveBeenCalled();
    expect(readSystemHealth).not.toHaveBeenCalled();
    for (const invalid of [
      summaryUri + "?page=2",
      summaryUri + "/extra",
      summaryUri + "#fragment",
      "arrpilot://library/summary/not-a-source",
      "arrpilot://library/summary/" + source.toUpperCase(),
      "arrpilot://library/summary/" + source.replace("arr-", "%61rr-"),
    ])
      await rejected(invalid);
    expect(libraryOverview).not.toHaveBeenCalled();
    expect(await read(summaryUri)).toMatchObject({
      sources: [{ source, state: "observed" }],
      partial: false,
    });
    expect(await read(qualityUri)).toMatchObject({
      view: "statistics",
      sources: [{ source, state: "observed" }],
      physicalStorageTotal: null,
    });
    expect(await read(queueUri)).toEqual(queue);
    const calendar = await read(calendarUri);
    expect(calendar).toMatchObject({
      sonarrSource: source,
      radarrSource,
      window: { includeUnmonitored: false },
      agenda: {
        state: "partial",
        sources: { sonarr: "observed", radarr: "unavailable" },
        statistics: {
          coverage: "partial",
          sourceEvents: { sonarr: 0, radarr: null },
        },
      },
    });
    expect(
      Date.parse(calendar.window.to) - Date.parse(calendar.window.from),
    ).toBe(6 * 86400000);
    await rejected("arrpilot://calendar/upcoming/" + source + "/" + source);
    await rejected(calendarUri + "?from=2020-01-01");
    expect(readMixedAgenda).toHaveBeenCalledTimes(1);
    expect(readQueue).toHaveBeenCalledWith(
      expect.objectContaining({ scopes: ["library:read"] }),
      { source, page: 1 },
      expect.any(AbortSignal),
    );
    const calls = native.mock.calls.length;
    await rejected("arrpilot://library/summary/" + foreign);
    await rejected("arrpilot://downloads/queue/" + foreign);
    expect(native).toHaveBeenCalledTimes(calls);
    unavailable = true;
    expect(await read(queueUri)).toEqual({ state: "unavailable" });
    unavailable = false;
    wrongPage = true;
    await rejected(queueUri);
    wrongPage = false;
    fail = true;
    await rejected(summaryUri);
    fail = false;
    extra = true;
    await rejected(qualityUri);
    extra = false;
    sourceGranted = false;
    await rejected(summaryUri);
    await rejected(queueUri);
    await rejected(calendarUri);
    sourceGranted = true;
    scopes = ["library:read", "preferences:read"];
    const privateTemplates = await result("resources/templates/list");
    expect(
      privateTemplates.result.resourceTemplates.map(
        (e: { uriTemplate: string }) => e.uriTemplate,
      ),
    ).toContain("arrpilot://preferences/me/{source}");
    expect(await read(preferenceUri)).toMatchObject({
      state: "visible",
      source,
      canEdit: false,
      effect: "own-account-local-only",
    });
    canEdit = true;
    await rejected(preferenceUri);
    canEdit = false;
    await rejected("arrpilot://preferences/me/" + foreign);
    expect(tasteSave).not.toHaveBeenCalled();
    expect(tasteCandidates).not.toHaveBeenCalled();
    scopes = ["library:read", "supervision:read"];
    expect(
      (await result("resources/list")).result.resources.map(
        (e: { uri: string }) => e.uri,
      ),
    ).toContain(healthUri);
    expect(await read(healthUri)).toEqual(health);
    expect(readSystemHealth).toHaveBeenCalledTimes(1);
    scopes = ["library:read", "supervision:read", "preferences:read"];
    await rejected(healthUri);
    expect(readSystemHealth).toHaveBeenCalledTimes(1);
    scopes = ["library:read"];
    expect((await post("resources/read", { uri: queueUri }, "")).status).toBe(
      401,
    );
    live = false;
    expect((await post("resources/read", { uri: summaryUri })).status).toBe(
      401,
    );
  } finally {
    await endpoint.close();
  }
});
