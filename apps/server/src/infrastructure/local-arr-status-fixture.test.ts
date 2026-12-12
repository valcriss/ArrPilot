import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { expect, test, vi } from "vitest";
import { createLocalArrStatusFixture } from "./local-arr-status-fixture.js";

const key = "fixture-secret-only";

async function withFixture(
  handle: (request: IncomingMessage, response: ServerResponse) => void,
  use: (port: number) => Promise<void>,
) {
  const server = createServer(handle);
  const ready = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await ready;
    const address = server.address();
    if (address === null || typeof address === "string")
      throw new Error("Missing isolated fixture");
    await use(address.port);
  } finally {
    await new Promise<void>((done, fail) =>
      server.close((error) => (error ? fail(error) : done())),
    );
  }
}

test.each(["Sonarr", "Radarr"] as const)(
  "reads the %s status at the fixed local subpath and returns only a version",
  async (kind) => {
    const seen = vi.fn();
    await withFixture(
      (request, response) => {
        seen(request.method, request.url, request.headers["x-api-key"]);
        response.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            appName: kind,
            version: "7.0.3.10918",
            internal: key,
          }),
        );
      },
      async (port) => {
        const probe = createLocalArrStatusFixture(kind, {
          port,
          key,
          basePath: "/isolated",
        });
        expect(await probe()).toStrictEqual({
          state: "reachable",
          version: "7.0.3.10918",
        });
        expect(seen).toHaveBeenCalledExactlyOnceWith(
          "GET",
          "/isolated/api/v3/system/status",
          key,
        );
      },
    );
  },
);

test("never follows redirects or reflects errors from the fixture", async () => {
  let mode = 302;
  const visited = vi.fn();
  await withFixture(
    (request, response) => {
      visited(request.url);
      response
        .writeHead(mode, { location: "/ignored", "content-type": "text/plain" })
        .end(key);
    },
    async (port) => {
      const probe = createLocalArrStatusFixture("Sonarr", { port, key });
      expect(await probe()).toStrictEqual({ state: "unexpected-service" });
      mode = 401;
      expect(await probe()).toStrictEqual({ state: "auth-rejected" });
      mode = 503;
      expect(await probe()).toStrictEqual({ state: "unavailable" });
      expect(visited.mock.calls).toEqual(
        Array.from({ length: 3 }, () => ["/api/v3/system/status"]),
      );
    },
  );
});

test("rejects malformed, oversized and mismatched status data", async () => {
  let content = "not-json";
  let type = "application/json";
  let declared: number | undefined;
  await withFixture(
    (_request, response) => {
      response.writeHead(200, {
        "content-type": type,
        ...(declared === undefined ? {} : { "content-length": declared }),
      });
      response.write(content);
      response.end();
    },
    async (port) => {
      const probe = createLocalArrStatusFixture("Sonarr", { port, key });
      expect(await probe()).toStrictEqual({ state: "unexpected-service" });
      content = JSON.stringify({ appName: "Radarr", version: "1.2.3.4" });
      expect(await probe()).toStrictEqual({ state: "unexpected-service" });
      content = "null";
      expect(await probe()).toStrictEqual({ state: "unexpected-service" });
      content = "x".repeat(34 * 1024);
      expect(await probe()).toStrictEqual({ state: "unexpected-service" });
      declared = content.length;
      expect(await probe()).toStrictEqual({ state: "unexpected-service" });
      declared = undefined;
      type = "text/plain";
      expect(await probe()).toStrictEqual({ state: "unexpected-service" });
    },
  );
});

test("reports a stalled body or a closed fixture without network details", async () => {
  let savedPort = 0;
  await withFixture(
    (_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.write("{");
    },
    async (port) => {
      savedPort = port;
      const probe = createLocalArrStatusFixture("Radarr", {
        port,
        key,
        timeoutMs: 100,
      });
      expect(await probe()).toStrictEqual({ state: "timeout" });
    },
  );
  const closed = createLocalArrStatusFixture("Radarr", {
    port: savedPort,
    key,
  });
  expect(await closed()).toStrictEqual({ state: "unavailable" });
  expect(() => createLocalArrStatusFixture("Radarr", { port: 0, key })).toThrow(
    "Invalid local Radarr fixture configuration",
  );
});

test("uses a caller deadline to cancel an isolated status request", async () => {
  let start: () => void = () => undefined;
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  await withFixture(
    () => start(),
    async (port) => {
      const controller = new AbortController();
      const probe = createLocalArrStatusFixture("Sonarr", { port, key });
      const result = probe(controller.signal);
      await started;
      controller.abort();
      expect(await result).toStrictEqual({ state: "unavailable" });
    },
  );
});
