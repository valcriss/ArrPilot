import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { demoSonarrResponse } from "../dist/application/demo-sonarr-fixture.js";
import { createLocalSonarrSeriesReader } from "../dist/infrastructure/local-sonarr-series-reader.js";

export async function readDemoSeriesFromLocalHttp() {
  const key = randomBytes(24).toString("base64url");
  const basePath = "/test-sonarr";
  const server = createServer((request, response) => {
    if (
      request.method !== "GET" ||
      request.url !== basePath + "/api/v3/series" ||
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
      .end(JSON.stringify(demoSonarrResponse));
  });
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const { port } = server.address();
    return await createLocalSonarrSeriesReader({ port, basePath, key })();
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}
