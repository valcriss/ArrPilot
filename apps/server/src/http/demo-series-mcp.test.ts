import { expect, test, vi } from "vitest";
import { buildApp } from "../app.js";
import { readDemoSeries } from "../application/demo-series.js";
import { createDemoSeriesMcpHandler } from "./demo-series-mcp.js";

test("the hosted MCP protocol lists and reads the same fixed series as the Web service", async () => {
  const handler = createDemoSeriesMcpHandler();
  const version = "2025-11-25";
  async function call(method: string, params?: unknown) {
    const response = await handler.fetch(
      new Request("http://127.0.0.1:31437/mcp", {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": version,
        },
      }),
    );
    expect(response.status).toBe(200);
    if (response.headers.get("content-type")?.startsWith("text/event-stream")) {
      const body = await response.text();
      const data = body.split("\n").find((line) => line.startsWith("data: "));
      if (!data) throw new Error("Missing MCP event data");
      return JSON.parse(data.slice(6)) as unknown;
    }
    return response.json();
  }
  try {
    expect(
      await call("initialize", {
        protocolVersion: version,
        capabilities: {},
        clientInfo: { name: "fixture-test", version: "1.0.0" },
      }),
    ).toMatchObject({
      result: { protocolVersion: version, capabilities: { tools: {} } },
    });
    const listing = await call("tools/list");
    expect(listing).toMatchObject({
      result: {
        tools: [
          {
            name: "list_library_series",
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
        ],
      },
    });
    const args = { name: "list_library_series", arguments: {} };
    const result = await call("tools/call", args);
    expect(result).toMatchObject({
      result: {
        structuredContent: readDemoSeries(),
        content: [{ type: "text", text: JSON.stringify(readDemoSeries()) }],
      },
    });
    expect(JSON.stringify(result)).not.toContain("tvdbId");
    expect(
      await call("tools/call", { ...args, arguments: { monitored: true } }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await call("tools/call", { ...args, name: "change_series" }),
    ).not.toHaveProperty("result.structuredContent");
  } finally {
    await handler.close();
  }
});

test("the default app does not mount either of the demo transports", async () => {
  const server = buildApp();
  try {
    expect(
      (await server.inject({ method: "GET", url: "/api/v1/demo/series" }))
        .statusCode,
    ).toBe(404);
    for (const url of [
      "/.well-known/oauth-protected-resource/mcp",
      "/.well-known/oauth-authorization-server",
    ]) {
      expect((await server.inject({ method: "GET", url })).statusCode).toBe(
        404,
      );
    }
    expect(
      (
        await server.inject({
          method: "POST",
          url: "/api/v1/demo/episode-release-followup",
          payload: {},
        })
      ).statusCode,
    ).toBe(404);
    for (const action of ["prepare", "confirm", "receipt"]) {
      expect(
        (
          await server.inject({
            method: "POST",
            url: "/api/v1/demo/film-release-" + action,
            payload: {},
          })
        ).statusCode,
      ).toBe(404);
    }
    expect(
      (await server.inject({ method: "POST", url: "/mcp", payload: {} }))
        .statusCode,
    ).toBe(404);
  } finally {
    await server.close();
  }
});

test("missing films MCP reads only the current subject's fixture projection", async () => {
  const projection = {
    asOf: "2026-12-09",
    sources: [{ id: "movies", status: "available" as const }],
    rows: [],
    quality: [],
    collections: [
      {
        source: "movies",
        id: "archive",
        title: "Archive",
        members: [
          {
            title: "Not in catalogue",
            movieId: null,
            state: "unobserved" as const,
          },
        ],
      },
    ],
  };
  let authorized = true;
  const handler = createDemoSeriesMcpHandler(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    () => (authorized ? projection : null),
  );
  async function call(args: Record<string, unknown> = {}) {
    const response = await handler.fetch(
      new Request("http://127.0.0.1:31437/mcp", {
        method: "POST",
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "list_demo_missing_films", arguments: args },
        }),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
        },
      }),
    );
    expect(response.status).toBe(200);
    const raw = await response.text();
    const event = raw.split("\n").find((line) => line.startsWith("data: "));
    return JSON.parse(event ? event.slice(6) : raw) as unknown;
  }
  try {
    expect(await call()).toMatchObject({
      result: { structuredContent: projection },
    });
    expect(await call({ source: "hidden" })).not.toHaveProperty(
      "result.structuredContent",
    );
    authorized = false;
    expect(await call()).toMatchObject({ result: { isError: true } });
  } finally {
    await handler.close();
  }
});

test("monitoring summary is opt-in, read-only and evaluates the reader on every call", async () => {
  const snapshot = {
    sources: [
      { id: "sonarr-test", kind: "sonarr", status: "unavailable" },
    ] as const,
  };
  let authorized = true;
  const handler = createDemoSeriesMcpHandler(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    {
      readMonitoringSummary: () =>
        authorized ? { sources: [...snapshot.sources] } : null,
    },
  );
  async function call(method: string, params?: unknown) {
    const response = await handler.fetch(
      new Request("http://127.0.0.1:31437/mcp", {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
        },
      }),
    );
    expect(response.status).toBe(200);
    if (
      !response.headers.get("content-type")?.startsWith("text/event-stream")
    ) {
      return response.json();
    }
    const data = (await response.text())
      .split("\n")
      .find((line) => line.startsWith("data: "));
    if (!data) throw new Error("Missing MCP event data");
    return JSON.parse(data.slice(6)) as unknown;
  }
  try {
    expect(await call("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({
            name: "get_monitoring_summary",
            annotations: {
              title: "Read demo monitoring summary",
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          }),
        ]),
      },
    });
    const args = { name: "get_monitoring_summary", arguments: {} };
    expect(await call("tools/call", args)).toMatchObject({
      result: { structuredContent: snapshot },
    });
    expect(
      await call("tools/call", { ...args, arguments: { monitored: true } }),
    ).not.toHaveProperty("result.structuredContent");
    authorized = false;
    expect(await call("tools/call", args)).toMatchObject({
      result: { isError: true },
    });
  } finally {
    await handler.close();
  }
});

test("monitoring simulation tools advertise local writes separately and require explicit confirmation", async () => {
  const history = { asOf: "2026-12-13T19:00:00.000Z", events: [] };
  let saved = 0;
  let available = true;
  const handler = createDemoSeriesMcpHandler(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    {
      monitoringSimulations: {
        async record() {
          saved++;
          return { state: "recorded", eventIds: ["mh-trial"] };
        },
        async read() {
          return available ? history : null;
        },
        async undo() {
          return { state: "unavailable" };
        },
      },
    },
  );
  async function call(method: string, params?: unknown) {
    const response = await handler.fetch(
      new Request("http://127.0.0.1:31437/mcp", {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method, params }),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
        },
      }),
    );
    expect(response.status).toBe(200);
    const raw = await response.text();
    const data = response.headers
      .get("content-type")
      ?.startsWith("text/event-stream")
      ? raw
          .split("\n")
          .find((line) => line.startsWith("data: "))
          ?.slice(6)
      : raw;
    if (!data) throw new Error("Missing MCP response");
    return JSON.parse(data) as unknown;
  }
  const input = {
    items: [
      {
        kind: "series",
        source: "sonarr-east",
        seriesId: 7,
        title: "Test",
        year: 2020,
        expectedMonitored: false,
      },
    ],
    targetMonitored: true,
  };
  const exec = (name: string, args: object) =>
    call("tools/call", { name, arguments: args });
  try {
    expect(await call("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({
            name: "record_demo_monitoring_simulation",
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: false,
              openWorldHint: false,
            },
          }),
        ]),
      },
    });
    expect(
      await exec("record_demo_monitoring_simulation", input),
    ).not.toHaveProperty("result.structuredContent");
    expect(saved).toBe(0);
    expect(
      await exec("record_demo_monitoring_simulation", {
        ...input,
        confirmed: true,
      }),
    ).toHaveProperty("result.structuredContent", {
      state: "recorded",
      eventIds: ["mh-trial"],
    });
    expect(saved).toBe(1);
    expect(await exec("get_demo_monitoring_simulations", {})).toHaveProperty(
      "result.structuredContent",
      history,
    );
    expect(
      await exec("preview_demo_monitoring_simulation_undo", {
        eventId: "mh-trial",
      }),
    ).toHaveProperty("result.structuredContent", { state: "unavailable" });
    available = false;
    expect(
      await exec("get_demo_monitoring_simulations", {}),
    ).not.toHaveProperty("result.structuredContent");
  } finally {
    await handler.close();
  }
});

test("the optional episode followup and batch review are strictly read-only", async () => {
  const name = "read_demo_episode_release_followup";
  const input = {
    source: "sonarr-main",
    seriesId: 23,
    season: 1,
    episode: 2,
    requestId: "10203040-5060-4080-90a0-010203040506",
  };
  const expected = { status: "unavailable" } as const;
  const seen: unknown[] = [];
  const batchName = "review_demo_episode_release_batch";
  const batching: unknown[] = [];
  const receipts: unknown[] = [];
  const handler = createDemoSeriesMcpHandler(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    {
      async readEpisodeBatchReceipt(lookup) {
        receipts.push(lookup);
        return expected;
      },
      async reviewEpisodeReleaseBatch(lookup) {
        batching.push(lookup);
        return expected;
      },
      async readEpisodeReleaseFollowup(lookup) {
        seen.push(lookup);
        return expected;
      },
    },
  );
  async function call(method: string, params?: unknown) {
    const response = await handler.fetch(
      new Request("http://127.0.0.1:31437/mcp", {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 8, method, params }),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
        },
      }),
    );
    expect(response.status).toBe(200);
    const raw = await response.text();
    const payload = response.headers
      .get("content-type")
      ?.startsWith("text/event-stream")
      ? raw
          .split("\n")
          .find((line) => line.startsWith("data: "))
          ?.slice(6)
      : raw;
    if (!payload) throw new Error("Missing MCP response");
    return JSON.parse(payload) as unknown;
  }
  try {
    expect(await call("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({
            name,
            annotations: {
              readOnlyHint: true,
              idempotentHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          }),
        ]),
      },
    });
    expect(
      await call("tools/call", {
        name,
        arguments: { ...input, candidateId: "candidate-1" },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(seen).toEqual([]);
    expect(await call("tools/call", { name, arguments: input })).toMatchObject({
      result: { structuredContent: expected },
    });
    const choices = [
      {
        source: input.source,
        seriesId: input.seriesId,
        season: input.season,
        episode: input.episode,
        candidateId: "candidate-1",
        sessionId: "a".repeat(32),
        reviewRef: "b".repeat(32),
      },
    ];
    expect(await call("tools/list")).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({
            name: batchName,
            annotations: {
              readOnlyHint: true,
              idempotentHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          }),
        ]),
      },
    });
    expect(
      await call("tools/call", {
        name: batchName,
        arguments: { choices, confirmed: true },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(batching).toEqual([]);
    expect(
      await call("tools/call", { name: batchName, arguments: { choices } }),
    ).toMatchObject({
      result: { structuredContent: expected },
    });
    const receiptName = "read_demo_episode_batch_receipt";
    const listing = await call("tools/list");
    expect(listing).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({
            name: receiptName,
            annotations: {
              readOnlyHint: true,
              idempotentHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          }),
        ]),
      },
    });
    expect(JSON.stringify(listing)).not.toContain(
      '"name":"confirm_demo_episode_batch',
    );
    expect(JSON.stringify(listing)).not.toContain(
      '"name":"prepare_demo_episode_batch',
    );
    expect(
      await call("tools/call", {
        name: receiptName,
        arguments: { requestId: input.requestId, confirmed: true },
      }),
    ).not.toHaveProperty("result.structuredContent");
    expect(receipts).toEqual([]);
    expect(
      await call("tools/call", {
        name: receiptName,
        arguments: { requestId: input.requestId },
      }),
    ).toMatchObject({
      result: { structuredContent: expected },
    });
    expect(receipts).toEqual([{ requestId: input.requestId }]);
    expect(batching).toEqual([{ choices }]);
    expect(seen).toEqual([input]);
  } finally {
    await handler.close();
  }
});

test("local MCP exposes receipt retrieval only and uses the exact request ID", async () => {
  const requestId = "9a7cb441-1795-486d-9ec6-f7d63aa14a79";
  const readFilmReceipt = vi.fn(
    async () => ({ status: "unavailable" }) as const,
  );
  const handler = createDemoSeriesMcpHandler(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    { readFilmReceipt },
  );
  async function send(method: string, params?: unknown) {
    const response = await handler.fetch(
      new Request("http://127.0.0.1:31437/mcp", {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
        },
      }),
    );
    expect(response.status).toBe(200);
    const raw = await response.text();
    return JSON.parse(
      response.headers.get("content-type")?.startsWith("text/event-stream")
        ? raw
            .split("\n")
            .find((line) => line.startsWith("data: "))!
            .slice(6)
        : raw,
    ) as unknown;
  }
  try {
    const listing = await send("tools/list");
    expect(listing).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({
            name: "read_demo_film_release_receipt",
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          }),
        ]),
      },
    });
    expect(JSON.stringify(listing)).not.toMatch(
      /prepare_demo_film_release|confirm_demo_film_release/u,
    );
    const name = "read_demo_film_release_receipt";
    expect(
      await send("tools/call", { name, arguments: { requestId, source: "x" } }),
    ).not.toHaveProperty("result.structuredContent");
    expect(readFilmReceipt).not.toHaveBeenCalled();
    expect(
      await send("tools/call", { name, arguments: { requestId } }),
    ).toMatchObject({
      result: { structuredContent: { status: "unavailable" } },
    });
    expect(readFilmReceipt).toHaveBeenCalledExactlyOnceWith({ requestId });
  } finally {
    await handler.close();
  }
});
