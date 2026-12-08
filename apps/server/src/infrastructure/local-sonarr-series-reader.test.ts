import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";
import { expect, test, vi } from "vitest";
import { createLocalSonarrSeriesReader } from "./local-sonarr-series-reader.js";

const key = "temporary-fixture-api-key";
const upstream = [
  {
    id: 21,
    title: "Test",
    year: 2022,
    monitored: true,
    directory: "/fixture/private",
    tvdbId: 99,
  },
];

async function withSocket(
  listener: RequestListener,
  testWithPort: (port: number) => Promise<void>,
) {
  const server = createServer(listener);
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const bound = server.address();
    if (bound === null || typeof bound === "string")
      throw new Error("No test socket");
    await testWithPort(bound.port);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done, fail) =>
      server.close((error) => (error ? fail(error) : done())),
    );
  }
}

test("reads only the declared series path and API key header, projecting only demo fields", async () => {
  const received = vi.fn();
  await withSocket(
    (request, response) => {
      received(
        request.method,
        request.url,
        request.headers["x-api-key"],
        request.headers.accept,
      );
      response
        .writeHead(200, { "Content-Type": "application/json; charset=utf-8" })
        .end(JSON.stringify(upstream));
    },
    async (port) => {
      const read = createLocalSonarrSeriesReader({
        port,
        key,
        basePath: "/media/sonarr",
      });
      expect(await read()).toEqual({
        series: [{ id: 21, title: "Test", year: 2022, monitored: true }],
      });
      expect(received).toHaveBeenCalledExactlyOnceWith(
        "GET",
        "/media/sonarr/api/v3/series",
        key,
        "application/json",
      );
    },
  );
});

test("rejects redirects without contacting the destination", async () => {
  const destination = vi.fn((_request, response) =>
    response.writeHead(500).end(),
  );
  await withSocket(destination, async (otherPort) => {
    await withSocket(
      (_request, response) => {
        response
          .writeHead(302, {
            Location: "http://127.0.0.1:" + otherPort + "/not-used",
          })
          .end();
      },
      async (port) => {
        await expect(
          createLocalSonarrSeriesReader({ port, key })(),
        ).rejects.toThrow(/^Local Sonarr series unavailable$/);
      },
    );
  });
  expect(destination).not.toHaveBeenCalled();
});

test("fails closed on denied, unexpected or oversized responses", async () => {
  const responses: RequestListener[] = [
    (_req, res) => res.writeHead(401).end("private fixture response"),
    (_req, res) =>
      res
        .writeHead(200, { "Content-Type": "text/html" })
        .end("intermediate page"),
    (_req, res) =>
      res.writeHead(200, { "Content-Type": "application/json" }).end("{broken"),
    (_req, res) =>
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify({ records: upstream })),
    (_req, res) =>
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify([...upstream, ...upstream])),
    (_req, res) =>
      res
        .writeHead(200, {
          "Content-Type": "application/json",
          "Content-Length": "262145",
        })
        .end(),
    (_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write(" ".repeat(262145));
      res.end("[]");
    },
  ];
  let hit = 0;
  await withSocket(
    (req, res) => responses[hit++]!(req, res),
    async (port) => {
      const read = createLocalSonarrSeriesReader({ port, key });
      for (let i = 0; i < responses.length; i++) {
        await expect(read()).rejects.toThrow(
          /^Local Sonarr series unavailable$/,
        );
      }
      expect(hit).toBe(responses.length);
    },
  );
});

test("enforces a deadline and rejects unsafe configuration before opening a socket", async () => {
  await withSocket(
    (_req, res) => res.writeHead(200, { "Content-Type": "application/json" }),
    async (port) => {
      await expect(
        createLocalSonarrSeriesReader({ port, key, timeoutMs: 30 })(),
      ).rejects.toThrow(/^Local Sonarr series unavailable$/);
    },
  );
  for (const options of [
    { port: 0 },
    { key: "secret\r\n" },
    { key: key + "\n" },
    { basePath: "/test\n" },
    { basePath: "//test" },
    { basePath: "/../other" },
    { basePath: "/%2fother" },
    { basePath: "/test?not=allowed" },
    { timeoutMs: 0 },
  ]) {
    expect(() =>
      createLocalSonarrSeriesReader({ port: 31881, key, ...options }),
    ).toThrow(/^Invalid local Sonarr fixture configuration$/);
  }
});
