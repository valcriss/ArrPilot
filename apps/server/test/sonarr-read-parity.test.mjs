import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { createLocalSonarrSeriesReader } from "../dist/infrastructure/local-sonarr-series-reader.js";
import { checkSonarrReadParity } from "./sonarr-read-parity.mjs";

test("the authenticated web and MCP handler share a read-only Sonarr projection", async () => {
  const key = "test-fixture-sonarr-key";
  const requests = [];
  const server = createServer((request, response) => {
    requests.push([request.method, request.url, request.headers["x-api-key"]]);
    response
      .writeHead(200, {
        "Content-Type": "application/json",
        Connection: "close",
      })
      .end("[]");
  });
  const ready = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await ready;
  const { port } = server.address();
  async function stop() {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  }
  try {
    await checkSonarrReadParity({
      read: createLocalSonarrSeriesReader({ port, key, basePath: "/compat" }),
      stop,
    });
    assert.equal(requests.length, 4);
    for (const observed of requests)
      assert.deepEqual(observed, ["GET", "/compat/api/v3/series", key]);
  } finally {
    await stop();
  }
});
