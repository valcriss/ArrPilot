import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { demoSonarrResponse } from "../dist/application/demo-sonarr-fixture.js";
import { demoRadarrResponse } from "../dist/application/demo-radarr-fixture.js";
import { createLocalRadarrMoviesReader } from "../dist/infrastructure/local-radarr-movies-reader.js";
import { createLocalSonarrSeriesReader } from "../dist/infrastructure/local-sonarr-series-reader.js";

async function readLocalFixture(basePath, endpoint, payload, createReader) {
  const key = randomBytes(24).toString("base64url");
  const server = createServer((request, response) => {
    if (
      request.method !== "GET" ||
      request.url !== basePath + endpoint ||
      request.socket.remoteAddress !== "127.0.0.1" ||
      request.headers["x-api-key"] !== key
    ) {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, {
        "Content-Type": "application/json",
        Connection: "close",
      })
      .end(JSON.stringify(payload));
  });
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const { port } = server.address();
    return await createReader({ port, basePath, key })();
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

export function readDemoSeriesFromLocalHttp() {
  return readLocalFixture(
    "/test-sonarr",
    "/api/v3/series",
    demoSonarrResponse,
    createLocalSonarrSeriesReader,
  );
}

export function readDemoMoviesFromLocalHttp() {
  return readLocalFixture(
    "/test-radarr",
    "/api/v3/movie",
    demoRadarrResponse,
    createLocalRadarrMoviesReader,
  );
}
