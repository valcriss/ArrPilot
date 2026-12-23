import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { request } from "node:https";
import { test } from "node:test";
import { makeFixtureCertificate } from "./fixture-tls-material.mjs";
import {
  fictionalMovies,
  fictionalBatchMovies,
  metadataHost,
  metadataPath,
  makeSyntheticRadarrMetadata,
  startSyntheticRadarrMetadata,
} from "./native-radarr-metadata-fixture.mjs";

test("fictional native Radarr metadata serves only the seven exact TLS GET identities", async () => {
  const { key, cert, ca } = await makeFixtureCertificate(metadataHost);
  const f = await startSyntheticRadarrMetadata({ key, cert, port: 0 });
  try {
    function read(
      path,
      method = "GET",
      host = metadataHost + ":" + f.port,
      identity = metadataHost,
    ) {
      return new Promise((resolve, reject) => {
        const req = request(
          {
            host: "127.0.0.1",
            port: f.port,
            servername: identity,
            ca,
            path,
            method,
            headers: { Host: host },
            timeout: 3000,
          },
          (res) => {
            const chunks = [];
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () =>
              resolve({
                status: res.statusCode,
                body: JSON.parse(Buffer.concat(chunks).toString()),
              }),
            );
            res.on("error", reject);
          },
        );
        req.on("error", reject);
        req.on("timeout", () => req.destroy(Error("fixture timeout")));
        req.end();
      });
    }
    const ids = [...fictionalMovies, ...fictionalBatchMovies].map(
      (m) => m.tmdbId,
    );
    await assert.rejects(
      read(metadataPath(ids[0]), "GET", undefined, "not-the-fixture.invalid"),
    );
    assert.deepEqual(f.requestKinds(), []);
    for (const id of ids)
      assert.deepEqual(await read(metadataPath(id)), {
        status: 200,
        body: makeSyntheticRadarrMetadata(id),
      });
    for (const [path, method, host] of [
      [metadataPath(ids[0]) + "?redirect=1", "GET", undefined],
      [metadataPath(ids[0]), "POST", undefined],
      [metadataPath(12345), "GET", undefined],
      [metadataPath(ids[0]), "GET", "wrong.invalid"],
    ])
      assert.deepEqual(await read(path, method, host), {
        status: 404,
        body: {},
      });
    assert.deepEqual(f.requestKinds(), [
      ...ids,
      "refused",
      "refused",
      "refused",
      "refused",
    ]);
  } finally {
    await f.close();
  }
});
