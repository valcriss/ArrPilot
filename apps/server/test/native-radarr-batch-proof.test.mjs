import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { request } from "node:https";
import { test } from "node:test";
import { makeFixtureCertificate } from "./fixture-tls-material.mjs";
import { startNativeBatchAdapter } from "./native-radarr-batch-proof.mjs";
import {
  fictionalBatchMovies,
  metadataHost,
} from "./native-radarr-metadata-fixture.mjs";

test("native batch TLS adapter restricts exact synthetic routes and loses only an accepted response", async () => {
  const { key, cert, ca } = await makeFixtureCertificate(metadataHost);
  const apiKey = "fixture-only";
  const existing = 2000000101;
  const calls = [];
  const adapter = await startNativeBatchAdapter({
    apiKey,
    key,
    cert,
    existing,
    bindAddress: "127.0.0.1",
    monitoringTarget: { tmdbId: existing, nativeMovieId: 81 },
    async api(route, method = "GET", payload, status = 200) {
      calls.push({ route, method, payload, status });
      return payload ?? [];
    },
  });
  const call = (path, method = "GET", body, auth = apiKey) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port: adapter.port,
          servername: metadataHost,
          ca,
          path: "/compat/api/v3/" + path,
          method,
          timeout: 5000,
          headers: {
            Host: metadataHost + ":" + adapter.port,
            "X-Api-Key": auth,
          },
        },
        (res) => {
          const parts = [];
          res.on("data", (chunk) => parts.push(chunk));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              body: Buffer.concat(parts).toString(),
            }),
          );
          res.on("error", reject);
        },
      );
      req.on("error", reject);
      req.on("timeout", () => req.destroy(Error("fixture timeout")));
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  try {
    assert.equal(
      (await call("qualityprofile", "GET", undefined, "wrong")).status,
      403,
    );
    assert.equal((await call("movie?tmdbId=123")).status, 404);
    assert.equal(
      (await call("movie", "POST", { tmdbId: existing })).status,
      403,
    );
    for (const payload of [
      { movieIds: [81, 82], monitored: true, moveFiles: false },
      { movieIds: [82], monitored: true, moveFiles: false },
      { movieIds: [81], monitored: true, moveFiles: true },
      {
        movieIds: [81],
        monitored: true,
        moveFiles: false,
        qualityProfileId: 2,
      },
    ])
      assert.equal((await call("movie/editor", "PUT", payload)).status, 403);
    assert.equal(
      (await call("collection", "PUT", { collectionIds: [1], monitored: true }))
        .status,
      404,
    );
    assert.deepEqual(calls, []);
    assert.equal(
      (
        await call("movie/editor", "PUT", {
          movieIds: [81],
          monitored: true,
          moveFiles: false,
        })
      ).status,
      200,
    );
    assert.deepEqual(adapter.monitorWrites(), [{ id: 81, monitored: true }]);
    assert.equal((await call("movie?tmdbId=" + existing)).status, 200);
    const [accepted, lost, tail] = fictionalBatchMovies.map((f) => f.tmdbId);
    assert.equal(
      (await call("movie/lookup?term=tmdb%3A" + accepted)).status,
      200,
    );
    assert.equal(
      (await call("movie", "POST", { tmdbId: accepted })).status,
      201,
    );
    await assert.rejects(call("movie", "POST", { tmdbId: lost }));
    assert.deepEqual(adapter.posts(), [accepted, lost]);
    assert.deepEqual(
      calls
        .filter((c) => c.method === "POST")
        .map((c) => [c.payload.tmdbId, c.status]),
      [
        [accepted, 201],
        [lost, 201],
      ],
    );
    assert.ok(!adapter.posts().includes(tail));
  } finally {
    await adapter.close();
  }
});
