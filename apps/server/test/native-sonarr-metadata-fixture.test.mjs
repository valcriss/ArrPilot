import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  fictionalTvdbId,
  batchFictionalTvdbIds,
  additionBatchFictionalTvdbIds,
  fictionalSeriesTitle,
  makeSyntheticSonarrMetadata,
  metadataHost,
  metadataPath,
  startSyntheticSonarrMetadata,
} from "./native-sonarr-metadata-fixture.mjs";

for (const includeBatchSeries of [false, true])
  test(
    "fictional SkyHook metadata fixture only serves allowed TLS GET and switches to explicit new season: group " +
      includeBatchSeries,
    async () => {
      const dir = await mkdtemp(
        join(tmpdir(), "arrpilot-native-metadata-unit-"),
      );
      let f;
      try {
        execFileSync(
          "openssl",
          [
            "req",
            "-x509",
            "-nodes",
            "-newkey",
            "ec",
            "-pkeyopt",
            "ec_paramgen_curve:prime256v1",
            "-days",
            "1",
            "-subj",
            "/CN=" + metadataHost,
            "-addext",
            "subjectAltName=DNS:" + metadataHost,
            "-keyout",
            "test.key",
            "-out",
            "test.pem",
          ],
          { cwd: dir, stdio: "ignore", timeout: 5000 },
        );
        const key = await readFile(join(dir, "test.key")),
          cert = await readFile(join(dir, "test.pem"));
        f = await startSyntheticSonarrMetadata({
          key,
          cert,
          port: 0,
          includeBatchSeries,
        });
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
                ca: cert,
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
        await assert.rejects(
          read(metadataPath, "GET", undefined, "not-the-fixture.invalid"),
        );
        assert.deepEqual(f.requestKinds(), []);
        const first = await read(metadataPath);
        assert.deepEqual(first, {
          status: 200,
          body: makeSyntheticSonarrMetadata(),
        });
        assert.equal(first.body.tvdbId, fictionalTvdbId);
        assert.equal(first.body.title, fictionalSeriesTitle);
        assert.deepEqual(
          first.body.episodes.map((e) => e.seasonNumber),
          [0, 1, 2],
        );
        for (const [path, method, host] of [
          [metadataPath + "?redirect=1", "GET", undefined],
          [metadataPath, "POST", undefined],
          ["/v1/tvdb/shows/en/12345", "GET", undefined],
          [metadataPath, "GET", "wrong.invalid"],
        ])
          assert.deepEqual(await read(path, method, host), {
            status: 404,
            body: {},
          });
        f.revealNextSeason();
        const second = await read(metadataPath);
        assert.deepEqual(second, {
          status: 200,
          body: makeSyntheticSonarrMetadata({ newSeason: true }),
        });
        assert.deepEqual(
          second.body.episodes.map((e) => e.seasonNumber),
          [0, 1, 2, 3],
        );
        const other = await read(
          "/v1/tvdb/shows/en/" + batchFictionalTvdbIds[0],
        );
        assert.deepEqual(
          other,
          includeBatchSeries
            ? {
                status: 200,
                body: makeSyntheticSonarrMetadata({
                  tvdbId: batchFictionalTvdbIds[0],
                }),
              }
            : { status: 404, body: {} },
        );
        const addition = await read(
          "/v1/tvdb/shows/en/" + additionBatchFictionalTvdbIds[0],
        );
        assert.deepEqual(
          addition,
          includeBatchSeries
            ? {
                status: 200,
                body: makeSyntheticSonarrMetadata({
                  tvdbId: additionBatchFictionalTvdbIds[0],
                }),
              }
            : { status: 404, body: {} },
        );
        assert.deepEqual(f.requestKinds(), [
          "initial",
          "refused",
          "refused",
          "refused",
          "refused",
          "new-season",
          includeBatchSeries ? "batch-series" : "refused",
          includeBatchSeries ? "batch-series" : "refused",
        ]);
      } finally {
        await f?.close();
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
