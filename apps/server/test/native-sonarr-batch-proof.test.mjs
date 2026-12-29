import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { request } from "node:https";
import { test } from "node:test";
import { makeFixtureCertificate } from "./fixture-tls-material.mjs";
import { startNativeSonarrBatchAdapter } from "./native-sonarr-batch-proof.mjs";
import {
  additionBatchFictionalTvdbIds,
  fictionalTvdbId,
  metadataHost,
} from "./native-sonarr-metadata-fixture.mjs";

test("Sonarr batch fixture relays only exact unmonitored synthetic additions and loses the second accepted response", async () => {
  const { key, cert, ca } = await makeFixtureCertificate(metadataHost);
  const apiKey = "fixture-only",
    profileId = 11,
    root = "/fictional-library",
    calls = [];
  const adapter = await startNativeSonarrBatchAdapter({
    apiKey,
    key,
    cert,
    existing: fictionalTvdbId,
    profileId,
    root,
    bindAddress: "127.0.0.1",
    async api(path, method = "GET", payload, status = 200) {
      calls.push({ path, method, payload, status });
      return payload ?? [];
    },
  });
  const call = (
    path,
    method = "GET",
    body,
    auth = apiKey,
    host = metadataHost + ":" + adapter.port,
  ) =>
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
          headers: { Host: host, "X-Api-Key": auth },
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
  const [accepted, lost, tail] = additionBatchFictionalTvdbIds;
  const payload = (id) => ({
    tvdbId: id,
    title: "Fixture series " + id,
    qualityProfileId: profileId,
    rootFolderPath: root,
    seriesType: "standard",
    seasonFolder: true,
    monitored: false,
    monitorNewItems: "none",
    seasons: [0, 1, 2].map((seasonNumber) => ({
      seasonNumber,
      monitored: false,
    })),
    tags: [],
    addOptions: {
      monitor: "none",
      searchForMissingEpisodes: false,
      searchForCutoffUnmetEpisodes: false,
    },
  });
  try {
    assert.equal(
      (await call("qualityprofile", "GET", undefined, "wrong")).status,
      403,
    );
    assert.equal(
      (await call("qualityprofile", "GET", undefined, apiKey, "wrong.invalid"))
        .status,
      403,
    );
    assert.equal((await call("series?tvdbId=123")).status, 404);
    assert.equal(
      (await call("command", "POST", { name: "SeriesSearch" })).status,
      404,
    );
    assert.equal((await call("series/1", "PUT", {})).status, 404);
    for (const bad of [
      payload(fictionalTvdbId),
      { ...payload(accepted), monitored: true },
      { ...payload(accepted), qualityProfileId: 12 },
      { ...payload(accepted), rootFolderPath: "/another" },
      {
        ...payload(accepted),
        addOptions: {
          ...payload(accepted).addOptions,
          searchForMissingEpisodes: true,
        },
      },
      {
        ...payload(accepted),
        seasons: [{ seasonNumber: 0, monitored: false }],
      },
      { ...payload(accepted), title: "Wrong title" },
    ])
      assert.equal((await call("series", "POST", bad)).status, 403);
    assert.deepEqual(calls, []);
    assert.equal((await call("series?tvdbId=" + fictionalTvdbId)).status, 200);
    assert.equal(
      (await call("series/lookup?term=tvdb%3A" + accepted)).status,
      200,
    );
    assert.equal((await call("series", "POST", payload(accepted))).status, 201);
    await assert.rejects(call("series", "POST", payload(lost)));
    assert.deepEqual(adapter.posts(), [accepted, lost]);
    assert.deepEqual(
      calls
        .filter((c) => c.method === "POST")
        .map((c) => [c.payload.tvdbId, c.status]),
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
