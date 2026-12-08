import { once } from "node:events";
import { createServer } from "node:http";
import { expect, test, vi } from "vitest";
import { createLocalRadarrMoviesReader } from "./local-radarr-movies-reader.js";

test("reads only Radarr movies and projects values without upstream paths or IDs", async () => {
  const receive = vi.fn();
  const valid = {
    id: 8,
    title: "Movie",
    year: 2003,
    monitored: true,
    hasFile: false,
  };
  const secret = "synthetic-radarr-key";
  let payload: unknown[] = [{ ...valid, path: "/fixture/private", tmdbId: 99 }];
  const server = createServer((request, response) => {
    receive(request.method, request.url, request.headers["x-api-key"]);
    response
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify(payload));
  });
  const ready = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await ready;
    const address = server.address();
    if (address === null || typeof address === "string")
      throw new Error("Missing test socket");
    const read = createLocalRadarrMoviesReader({
      port: address.port,
      basePath: "/movies",
      key: secret,
    });
    expect(await read()).toEqual({ movies: [valid] });
    expect(receive).toHaveBeenCalledExactlyOnceWith(
      "GET",
      "/movies/api/v3/movie",
      secret,
    );
    payload = [{ ...valid, hasFile: "no" }];
    await expect(read()).rejects.toThrow(/^Local Radarr movies unavailable$/);
    payload = [{ ...valid, title: "" }];
    await expect(read()).rejects.toThrow(/^Local Radarr movies unavailable$/);
    expect(() =>
      createLocalRadarrMoviesReader({ port: 0, key: secret }),
    ).toThrow(/^Invalid local Radarr fixture configuration$/);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done, fail) =>
      server.close((error) => (error ? fail(error) : done())),
    );
  }
});
