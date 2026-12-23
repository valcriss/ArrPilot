import assert from "node:assert/strict";
import process from "node:process";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { createServer } from "node:https";
import { request } from "node:http";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { readFile } from "node:fs/promises";
import { createArrPrivateTargetPolicy } from "../dist/network/arr-private-target.js";
import { createLocalVerifiedTargetedSearchChannel } from "../dist/network/local-verified-arr-command-channel.js";
import { createVerifiedTargetedSearchTransport } from "../dist/application/verified-targeted-search-command.js";
import { makeFixtureCertificate } from "./fixture-tls-material.mjs";

const address = "192.168.249.17";
async function fixtureOnly() {
  const network = await readFile("/proc/net/dev", "utf8");
  assert.deepEqual(
    network
      .split("\n")
      .slice(2)
      .map((row) => row.split(":")[0].trim())
      .filter(Boolean),
    ["lo"],
  );
  assert.doesNotMatch(
    await readFile("/proc/net/route", "utf8"),
    /^\S+\s+00000000\s/m,
  );
  assert.ok(process.getuid() > 0);
}

/** Real pinned native command response; deliberately no runtime route or
 * personal Arr instance. The vendor fixture has no download clients and
 * the fake feed is empty with automatic search disabled. */
export async function assertTargetedSearchNativeContract(kind, native, feed) {
  await fixtureOnly();
  assert.ok(["sonarr", "radarr"].includes(kind));
  feed.change("empty");
  const catalogue = await native.populate(feed);
  const localOrigin = "http://127.0.0.1:" + native.port + "/compat";
  async function get(path) {
    assert.match(
      path,
      /^\/api\/v3\/(?:episode\?seriesId=[1-9][0-9]*|command\/[1-9][0-9]*|queue\?page=1&pageSize=25)$/,
    );
    const r = await globalThis.fetch(localOrigin + path, {
      headers: { "X-Api-Key": native.key },
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(6000),
    });
    assert.equal(r.status, 200);
    return r.json();
  }
  let target;
  if (kind === "sonarr") {
    const seriesId = catalogue.series[0].id,
      episodes = await get("/api/v3/episode?seriesId=" + seriesId);
    assert.equal(episodes.length, 1);
    const e = episodes[0];
    assert.equal(e.hasFile, false);
    target = {
      kind: "episode",
      seriesId,
      episodeId: e.id,
      seasonNumber: e.seasonNumber,
      episodeNumber: e.episodeNumber,
    };
  } else {
    const movie = catalogue.movies[0];
    assert.equal(movie.hasFile, false);
    target = { kind: "film", movieId: movie.id, tmdbId: 2_000_000_003 };
  }
  const expected =
    target.kind === "film"
      ? { name: "MoviesSearch", movieIds: [target.movieId] }
      : { name: "EpisodeSearch", episodeIds: [target.episodeId] };
  const identity = kind + "-command.fixture.invalid",
    { key, cert, ca } = await makeFixtureCertificate(
      identity,
      "ArrPilot command fixture CA",
    );
  const seen = [];
  const relay = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (incoming, outgoing) => {
      if (
        incoming.method !== "POST" ||
        incoming.url !== "/api/v3/command" ||
        incoming.headers["x-api-key"] !== native.key
      ) {
        outgoing.writeHead(403, { Connection: "close" }).end();
        return;
      }
      const chunks = [];
      let bytes = 0;
      incoming.on("data", (chunk) => {
        bytes += chunk.length;
        if (bytes > 256) incoming.destroy();
        else chunks.push(chunk);
      });
      incoming.on("end", () => {
        let raw;
        try {
          raw = JSON.parse(Buffer.concat(chunks).toString());
          assert.deepEqual(raw, expected);
        } catch {
          outgoing.writeHead(400, { Connection: "close" }).end();
          return;
        }
        seen.push(raw);
        const body = Buffer.from(JSON.stringify(raw));
        const upstream = request(
          {
            hostname: "127.0.0.1",
            port: native.port,
            path: "/compat/api/v3/command",
            method: "POST",
            headers: {
              "X-Api-Key": native.key,
              "Content-Type": "application/json",
              "Content-Length": body.length,
              Connection: "close",
            },
            timeout: 6000,
          },
          (response) => {
            outgoing.writeHead(response.statusCode ?? 502, {
              "Content-Type":
                response.headers["content-type"] ?? "application/json",
              Connection: "close",
            });
            response.pipe(outgoing);
          },
        );
        upstream.on("timeout", () => upstream.destroy());
        upstream.on("error", () => {
          if (!outgoing.headersSent) outgoing.writeHead(502).end();
          else outgoing.destroy();
        });
        outgoing.once("close", () => upstream.destroy());
        upstream.end(body);
      });
    },
  );
  const ready = once(relay, "listening");
  relay.listen(0, address);
  await ready;
  try {
    const instanceId = kind + "-fixture",
      baseUrl = "https://" + identity + ":" + relay.address().port + "/";
    const source = {
      kind: kind === "sonarr" ? "Sonarr" : "Radarr",
      instanceId,
      storedBaseUrl: baseUrl,
      addresses: [address],
    };
    const admit = createArrPrivateTargetPolicy([
      { instanceId, baseUrl, addresses: [address] },
    ]);
    const transport = createVerifiedTargetedSearchTransport({
      admit,
      connect: createLocalVerifiedTargetedSearchChannel(ca),
      readKey: async (id) =>
        id === instanceId ? Buffer.from(native.key) : null,
    });
    assert.equal(
      (await get("/api/v3/queue?page=1&pageSize=25")).totalRecords,
      0,
    );
    const response = await transport(source, {
      signal: globalThis.AbortSignal.timeout(10000),
      canContinue: async () => true,
    })({
      sourceId: instanceId,
      operationId: randomUUID(),
      operation: "targeted-search",
      channel: "web",
      target,
    });
    assert.equal(
      response.status,
      "accepted",
      "Native POST response did not establish exact command identity",
    );
    assert.deepEqual(seen, [expected]);
    let command;
    for (let i = 0; i < 60; i++) {
      command = await get("/api/v3/command/" + response.nativeCommandId);
      assert.equal(command.id, response.nativeCommandId);
      assert.equal(command.name, expected.name);
      if (kind === "radarr")
        assert.deepEqual(command.body.movieIds, expected.movieIds);
      else assert.deepEqual(command.body.episodeIds, expected.episodeIds);
      if (
        ["completed", "failed", "aborted", "cancelled", "orphaned"].includes(
          command.status,
        )
      )
        break;
      await delay(250);
    }
    assert.ok(
      ["completed", "failed", "aborted", "cancelled", "orphaned"].includes(
        command.status,
      ),
      "Native command did not finish in isolated fixture",
    );
    assert.equal(
      (await get("/api/v3/queue?page=1&pageSize=25")).totalRecords,
      0,
    );
    assert.equal(feed.stats().downloads, 0);
    process.stdout.write(
      "Verified exact native " +
        expected.name +
        " POST and command identity on isolated " +
        kind +
        " through dedicated TLS channel; no download or monitoring change.\n",
    );
  } finally {
    relay.closeAllConnections();
    if (relay.listening)
      await new Promise((resolve, reject) =>
        relay.close((error) => (error ? reject(error) : resolve())),
      );
  }
}
