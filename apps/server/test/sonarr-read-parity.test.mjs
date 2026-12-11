import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { createLocalSonarrEpisodeFixture } from "../dist/infrastructure/local-arr-read-fixture.js";
import { projectDemoSonarrEpisodes } from "../dist/application/demo-sonarr-episodes.js";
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
    if (request.headers["x-api-key"] !== key) {
      response.writeHead(401, { Connection: "close" }).end();
      return;
    }
    const body =
      request.url === "/compat/api/v3/episode?seriesId=21"
        ? [
            {
              id: 8,
              seriesId: 21,
              seasonNumber: 1,
              episodeNumber: 1,
              monitored: true,
              hasFile: false,
              airDate: "2024-01-02",
            },
          ]
        : library;
    response
      .writeHead(200, {
        "Content-Type": "application/json",
        Connection: "close",
      })
      .end(JSON.stringify(body));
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
      readEpisodes: (id, reject) =>
        createLocalSonarrEpisodeFixture(
          id,
          (raw) => projectDemoSonarrEpisodes(id, raw),
          {
            port,
            key: reject ? "invalid-test-key-not-from-user" : key,
            basePath: "/compat",
          },
        )(),
      populate: async () => {
        library = [{ ...visible, overview: "Payload excluded from ArrPilot" }];
        return { series: [visible] };
      },
    });
    const episodeReads = requests.filter(([, path]) =>
      path.includes("/episode?"),
    );
    assert.deepEqual(episodeReads, [
      ["GET", "/compat/api/v3/episode?seriesId=21", key],
      ["GET", "/compat/api/v3/episode?seriesId=21", key],
      [
        "GET",
        "/compat/api/v3/episode?seriesId=21",
        "invalid-test-key-not-from-user",
      ],
      [
        "GET",
        "/compat/api/v3/episode?seriesId=21",
        "invalid-test-key-not-from-user",
      ],
    ]);
    const seriesReads = requests.filter(([, path]) => path.endsWith("/series"));
    assert.equal(seriesReads.length, 16);
    for (const observed of seriesReads)
      assert.deepEqual(observed, ["GET", "/compat/api/v3/series", key]);
    assert.equal(requests.length, seriesReads.length + episodeReads.length);
  } finally {
    await stop();
  }
});
