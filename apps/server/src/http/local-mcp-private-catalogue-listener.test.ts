import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { request } from "node:http";
import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
import { startLocalMcpPrivateCatalogueListener } from "./local-mcp-private-catalogue-listener.js";

const metadataPath = "/.well-known/oauth-protected-resource/mcp";
const testIssuer = "http://127.0.0.1:30802";

test("the private listener is loopback-only, bounded and separate from Web", async () => {
  const calls = vi.fn();
  const served = await startLocalMcpPrivateCatalogueListener((resourceOrigin) =>
    createLocalMcpPrivateCatalogueEndpoint({
      resourceOrigin,
      issuer: testIssuer,
      verifier: {
        async verifyAccessToken(token) {
          calls(token);
          return {
            token,
            clientId: "local-reader",
            scopes: ["library:read"],
            resource: new URL("/mcp", resourceOrigin),
            expiresAt: Math.floor(Date.now() / 1000) + 60,
          };
        },
      },
      readPage: async () => null,
    }),
  );
  expect(new URL(served.origin).hostname).toBe("127.0.0.1");
  const metadata = served.origin + metadataPath;
  const resource = served.origin + "/mcp";
  const client = new Client({ name: "local-contract", version: "1.0.0" });
  try {
    expect((await fetch(metadata)).status).toBe(200);
    expect((await fetch(served.origin + "/login")).status).toBe(404);
    expect((await fetch(resource + "?other=1")).status).toBe(404);
    expect(
      (await fetch(metadata, { headers: { "X-Forwarded-Proto": "https" } }))
        .status,
    ).toBe(403);
    expect(
      (await fetch(metadata, { headers: { Via: "1.1 fixture" } })).status,
    ).toBe(403);
    expect(
      (await fetch(metadata, { headers: { "Sec-Fetch-Site": "cross-site" } }))
        .status,
    ).toBe(403);
    expect(
      (
        await fetch(resource, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "a".repeat(16_385),
        })
      ).status,
    ).toBe(413);
    const chunked = await new Promise((resolve, reject) => {
      const connection = request(
        resource,
        { method: "POST", headers: { "Transfer-Encoding": "chunked" } },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      connection.once("error", reject);
      connection.write("a".repeat(8192));
      connection.end("b".repeat(8193));
    });
    expect(chunked).toBe(413);
    expect(calls).not.toHaveBeenCalled();
    const response = await fetch(resource, {
      method: "POST",
      headers: {
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "2025-11-25",
        Authorization: "Bearer mock-token",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toContain("read_local_arr_catalogue_page");
    expect(calls).toHaveBeenCalledOnce();
    await client.connect(
      new StreamableHTTPClientTransport(new URL(resource), {
        authProvider: { token: async () => "mock-token" },
      }),
    );
    const tools = (await client.listTools()).tools;
    expect(tools.map(({ name }) => name)).toEqual([
      "read_local_arr_catalogue_page",
      "get_upcoming_movies",
      "get_movie_release_dates",
    ]);
    expect(
      tools.every(
        ({ annotations }) =>
          annotations?.readOnlyHint === true &&
          annotations.destructiveHint === false,
      ),
    ).toBe(true);
  } finally {
    await client.close();
    await Promise.all([served.close(), served.close()]);
  }
});

test("a failed endpoint constructor shuts down without exposing its error", async () => {
  await expect(
    startLocalMcpPrivateCatalogueListener(() => {
      throw new Error("never print internal values");
    }),
  ).rejects.toThrow(/^Unable to start private MCP resource$/u);
});

test("disconnecting an authorized client cancels its pending catalogue read", async () => {
  let start!: () => void;
  let interrupt!: () => void;
  const started = new Promise<void>((done) => {
    start = done;
  });
  const interrupted = new Promise<void>((done) => {
    interrupt = done;
  });
  const served = await startLocalMcpPrivateCatalogueListener((resourceOrigin) =>
    createLocalMcpPrivateCatalogueEndpoint({
      resourceOrigin,
      issuer: testIssuer,
      verifier: {
        async verifyAccessToken(token) {
          return {
            token,
            clientId: "local-reader",
            scopes: ["library:read"],
            resource: new URL("/mcp", resourceOrigin),
            expiresAt: Math.floor(Date.now() / 1000) + 60,
          };
        },
      },
      async readPage(_auth, _query, signal) {
        start();
        await new Promise<void>((done) =>
          signal.addEventListener("abort", () => done(), { once: true }),
        );
        interrupt();
        return null;
      },
    }),
  );
  const controller = new AbortController();
  const outcome = fetch(served.origin + "/mcp", {
    method: "POST",
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      "MCP-Protocol-Version": "2025-11-25",
      Authorization: "Bearer mock-token",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "read_local_arr_catalogue_page",
        arguments: { source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1" },
      },
    }),
    signal: controller.signal,
  }).then(
    () => false,
    () => controller.signal.aborted,
  );
  try {
    await started;
    controller.abort();
    await interrupted;
    expect(await outcome).toBe(true);
  } finally {
    controller.abort();
    await served.close();
  }
});
