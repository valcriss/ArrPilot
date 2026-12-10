import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { createLocalSonarrSeriesReader } from "../dist/infrastructure/local-sonarr-series-reader.js";
import { checkSonarrReadParity } from "./sonarr-read-parity.mjs";

test("the authenticated web and MCP handler share a read-only Sonarr projection", async () => {
  const key = "test-fixture-sonarr-key";
  const requests = [];
  let library = [];
  const visible = {
    id: 21,
    title: "Le Phare en carton",
    year: 2024,
    monitored: true,
  };
  const server = createServer((request, response) => {
    requests.push([request.method, request.url, request.headers["x-api-key"]]);
    response
      .writeHead(200, {
        "Content-Type": "application/json",
        Connection: "close",
      })
      .end(JSON.stringify(library));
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
      populate: async () => {
        library = [{ ...visible, overview: "Payload excluded from ArrPilot" }];
        return { series: [visible] };
      },
    });
    assert.equal(requests.length, 12);
    for (const observed of requests)
      assert.deepEqual(observed, ["GET", "/compat/api/v3/series", key]);
  } finally {
    await stop();
  }
});
