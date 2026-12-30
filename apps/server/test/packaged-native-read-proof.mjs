import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { createInterface } from "node:readline";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { request } from "node:http";
import { createServer } from "node:https";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL, URLSearchParams } from "node:url";
import { runLocalAdmin } from "../dist/cli/local-admin.js";
import { makeFixtureCertificate } from "./arr-tls-fixture.mjs";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";

const draftPath = "/api/v1/demo/instance-drafts";
const apis = { sonarr: "series", radarr: "movie" };
const fixtureAddress = "192.168.249.17";

async function openRelay(kind, native, cleanup, target) {
  const identity = kind + "-native.fixture.invalid";
  const { key, cert, ca } = await makeFixtureCertificate(
    identity,
    "ArrPilot fixture CA " + kind,
  );
  const hits = [];
  let commandStatusFixture;
  let transferHistoryFixture, queueHistoryFixture;
  const queueHistoryPath =
    "/api/v3/queue?page=1&pageSize=25&status=downloading&protocol=torrent";
  const historyBase =
    "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" +
    (kind === "sonarr"
      ? "includeSeries=true&includeEpisode=true"
      : "includeMovie=true");
  const historyScoped =
    historyBase +
    (kind === "sonarr"
      ? "&seriesIds=" + target.seriesId + "&episodeId=" + target.episodeId
      : "&movieIds=" + target.movieId) +
    "&downloadId=synthetic-fixture-transfer";
  const allowed = new Set([
    "/api/v3/queue?page=1&pageSize=25",
    "/api/v3/system/status",
    "/api/v3/" + apis[kind],
    "/api/v3/qualityprofile",
    "/api/v3/rootfolder",
  ]);
  const wantedPath = (mode, monitored) =>
    "/api/v3/wanted/" +
    mode +
    "?page=1&pageSize=25&monitored=" +
    monitored +
    (kind === "sonarr" ? "&includeSeries=true" : "");
  for (const mode of ["missing", "cutoff"])
    for (const monitored of [true, false])
      allowed.add(wantedPath(mode, monitored));
  if (kind === "sonarr") {
    assert.ok(Number.isSafeInteger(target.seriesId) && target.seriesId > 0);
    allowed.add("/api/v3/series/" + target.seriesId);
    allowed.add("/api/v3/episode?seriesId=" + target.seriesId);
    allowed.add(
      "/api/v3/episode?seriesId=" +
        target.seriesId +
        "&includeEpisodeFile=true",
    );
    allowed.add("/api/v3/release?episodeId=" + target.episodeId);
  } else {
    allowed.add("/api/v3/movie/" + target.movieId);
    allowed.add("/api/v3/release?movieId=" + target.movieId);
  }
  const targetQuery =
    kind === "sonarr"
      ? "seriesIds=" + target.seriesId
      : "movieIds=" + target.movieId;
  allowed.add("/api/v3/queue?page=1&pageSize=25&" + targetQuery);
  allowed.add(
    "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" +
      (kind === "sonarr"
        ? "includeSeries=true&includeEpisode=true"
        : "includeMovie=true") +
      "&" +
      targetQuery,
  );
  const relay = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (incoming, response) => {
      const path = incoming.url;
      if (
        incoming.method !== "GET" ||
        !allowed.has(path) ||
        incoming.headers["x-api-key"] !== native.key
      ) {
        response.writeHead(403, { Connection: "close" }).end();
        return;
      }
      hits.push(path);
      if (path === "/api/v3/command/901" && commandStatusFixture) {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify(commandStatusFixture));
        return;
      }
      if (
        transferHistoryFixture &&
        (path === historyBase || path === historyScoped)
      ) {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify(transferHistoryFixture));
        return;
      }
      if (queueHistoryFixture && path === queueHistoryPath) {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify(queueHistoryFixture));
        return;
      }
      const upstream = request(
        {
          host: "127.0.0.1",
          port: native.port,
          path: "/compat" + path,
          method: "GET",
          headers: {
            "X-Api-Key": native.key,
            Accept: "application/json",
            Connection: "close",
          },
          timeout: path.startsWith("/api/v3/release?") ? 15000 : 1500,
          agent: false,
        },
        (reply) => {
          if (path === "/api/v3/qualityprofile") {
            let bytes = 0;
            reply.on("data", (chunk) => {
              bytes += chunk.length;
            });
            reply.once("close", () => {
              process.stdout.write(
                "Isolated " +
                  kind +
                  " native profile response: HTTP " +
                  (reply.statusCode ?? 0) +
                  ", relay bytes " +
                  bytes +
                  ", complete " +
                  reply.complete +
                  ".\n",
              );
            });
          }
          if (path.startsWith("/api/v3/wanted/")) {
            const chunks = [];
            let bytes = 0;
            reply.on("data", (chunk) => {
              bytes += chunk.length;
              if (bytes <= 1024 * 1024) chunks.push(chunk);
            });
            reply.once("close", () => {
              let shape = {};
              try {
                const value = JSON.parse(
                  Buffer.concat(chunks).toString("utf8"),
                );
                const records = Array.isArray(value.records)
                  ? value.records
                  : [];
                shape = {
                  page: value.page,
                  pageSize: value.pageSize,
                  totalRecords: value.totalRecords,
                  records: records.map((row) => ({
                    id: row.id,
                    seriesId: row.seriesId,
                    seasonNumber: row.seasonNumber,
                    episodeNumber: row.episodeNumber,
                    monitored: row.monitored,
                    hasFile: row.hasFile,
                    episodeFileId: row.episodeFileId,
                    movieFileId: row.movieFileId,
                    titleType: typeof row.title,
                    series: row.series
                      ? {
                          id: row.series.id,
                          monitored: row.series.monitored,
                          titleType: typeof row.series.title,
                        }
                      : null,
                  })),
                };
              } catch {
                /* never log unparsed native body */
              }
              process.stdout.write(
                "Isolated wanted fixture " +
                  kind +
                  " " +
                  path +
                  " HTTP " +
                  reply.statusCode +
                  " bytes " +
                  bytes +
                  " complete " +
                  reply.complete +
                  " " +
                  JSON.stringify(shape) +
                  "\n",
              );
            });
          }
          response.writeHead(reply.statusCode ?? 502, {
            "Content-Type":
              reply.headers["content-type"] ?? "application/octet-stream",
            Connection: "close",
          });
          reply.on("error", () => response.destroy());
          reply.pipe(response);
        },
      );
      response.once("close", () => upstream.destroy());
      upstream.on("timeout", () => {
        if (path.startsWith("/api/v3/wanted/"))
          process.stdout.write(
            "Isolated wanted fixture " + kind + " " + path + " relay timeout\n",
          );
        upstream.destroy();
      });
      upstream.on("error", () => {
        if (!response.headersSent)
          response.writeHead(502, { Connection: "close" }).end();
        else response.destroy();
      });
      upstream.end();
    },
  );
  const ready = once(relay, "listening");
  relay.listen(0, fixtureAddress);
  await ready;
  cleanup.push(
    () =>
      new Promise((resolve) => {
        relay.close(resolve);
        relay.closeAllConnections();
      }),
  );
  return {
    hits,
    allowImportHistory(event) {
      const code = event === "import-recorded" ? 3 : kind === "sonarr" ? 2 : 7;
      const path = historyBase + "&eventType=" + code;
      allowed.add(path);
      return path;
    },
    allowQueueHistory() {
      allowed.add(queueHistoryPath);
      const ids =
        kind === "sonarr"
          ? { seriesId: target.seriesId, episodeId: target.episodeId }
          : { movieId: target.movieId };
      queueHistoryFixture = {
        page: 1,
        pageSize: 25,
        totalRecords: 1,
        records: [
          {
            id: 600,
            ...ids,
            status: "downloading",
            protocol: "torrent",
            downloadId: "synthetic-fixture-transfer",
            title: "Fictional transfer",
          },
        ],
      };
      return ["/api/v3/system/status", queueHistoryPath, historyScoped];
    },
    allowTransferHistory() {
      allowed.add(historyBase);
      allowed.add(historyScoped);
      const ids =
        kind === "sonarr"
          ? { seriesId: target.seriesId, episodeId: target.episodeId }
          : { movieId: target.movieId };
      transferHistoryFixture = {
        page: 1,
        pageSize: 25,
        totalRecords: 2,
        records: [
          {
            id: 501,
            ...ids,
            eventType: "downloadFailed",
            date: "2026-01-03T00:02:00Z",
            downloadId: "synthetic-fixture-transfer",
            data: { path: "/fixture/private" },
          },
          {
            id: 500,
            ...ids,
            eventType: "grabbed",
            date: "2026-01-03T00:00:00Z",
            downloadId: "synthetic-fixture-transfer",
          },
        ],
      };
      return ["/api/v3/system/status", historyBase, historyScoped];
    },
    allowCommandStatus(queued) {
      allowed.add("/api/v3/command/901");
      commandStatusFixture = {
        id: 901,
        name: kind === "radarr" ? "MoviesSearch" : "EpisodeSearch",
        body:
          kind === "radarr"
            ? { movieIds: [target.movieId] }
            : { episodeIds: [target.episodeId] },
        queued,
        status: "completed",
        message: "private fixture diagnostic",
      };
    },
    allowCurrentFile(fileId) {
      assert.ok(Number.isSafeInteger(fileId) && fileId > 0);
      allowed.add(
        "/api/v3/" +
          (kind === "sonarr" ? "episodefile" : "moviefile") +
          "/" +
          fileId,
      );
    },
    ca,
    baseUrl: "https://" + identity + ":" + relay.address().port + "/",
  };
}

function sessionCookie(response, key) {
  const value = response.headers
    .getSetCookie()
    .find((item) => item.startsWith(key + "="))
    ?.split(";")[0];
  assert.ok(
    value,
    "The private session must be issued by the packaged Web mode",
  );
  return value;
}

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const stopped = once(child, "exit");
  child.kill("SIGTERM");
  const kill = globalThis.setTimeout(() => child.kill("SIGKILL"), 3000);
  try {
    await stopped;
  } finally {
    globalThis.clearTimeout(kill);
  }
}

export async function assertPackagedNativeRead(sonarr, radarr, feeds) {
  const cleanup = [];
  let child;
  try {
    const natives = { sonarr, radarr };
    const f = await localPreviewFixture(
      { after: (work) => cleanup.push(work) },
      { initializeSettings: true },
    );
    f.withDb((db) =>
      assert.equal(
        db
          .prepare("SELECT 1 AS present FROM installation_settings WHERE id=1")
          .get()?.present,
        1,
        "actual first-run must initialise preferences",
      ),
    );
    const caPath = join(dirname(f.file), "pinned-test-ca.pem");
    const approvalFile = join(dirname(f.file), "pinned-approval.json");
    const metricsFile = join(dirname(f.file), "private-metrics-token");
    const metricsToken = "mtr1_" + randomBytes(32).toString("base64url");
    await writeFile(metricsFile, metricsToken + "\n", { mode: 0o600 });
    const sources = {};
    for (const kind of Object.keys(apis)) {
      const expected = await natives[kind].populate(feeds[kind], {
        destination: true,
      });
      let target;
      if (kind === "sonarr") {
        const seriesId = expected.series[0].id;
        const response = await globalThis.fetch(
          "http://127.0.0.1:" +
            natives[kind].port +
            "/compat/api/v3/episode?seriesId=" +
            seriesId,
          {
            headers: { "X-Api-Key": natives[kind].key },
            redirect: "error",
            signal: globalThis.AbortSignal.timeout(6000),
          },
        );
        assert.equal(response.status, 200);
        const episodes = await response.json();
        assert.equal(episodes.length, 1);
        assert.equal(episodes[0].seriesId, seriesId);
        assert.equal(episodes[0].seasonNumber, 1);
        assert.equal(episodes[0].episodeNumber, 1);
        target = {
          kind: "episode",
          seriesId,
          episodeId: episodes[0].id,
          seasonNumber: 1,
          episodeNumber: 1,
        };
      } else
        target = {
          kind: "film",
          movieId: expected.movies[0].id,
          tmdbId: 2_000_000_003,
        };
      const relay = await openRelay(kind, natives[kind], cleanup, target);
      sources[kind] = { ...relay, expected, target };
    }

    const clientId = "arrpilot-local-positive";
    const redirectUri = "http://127.0.0.1:48900/client-callback";
    let issuer, resource;
    async function start(approved, activeMode = false) {
      const trial = approved && activeMode !== "setup";
      child = spawn(
        process.execPath,
        [
          fileURLToPath(import.meta.url),
          "--fixture-child",
          ...(trial ? ["trial"] : []),
        ],
        {
          env: {
            ...f.env,
            ...(approved
              ? {
                  NODE_EXTRA_CA_CERTS: caPath,
                  ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: approvalFile,
                  ...(activeMode
                    ? {
                        ARRPILOT_ACTIVE_LOCAL_SOURCES: "1",
                        ARRPILOT_METRICS: "1",
                        ARRPILOT_METRICS_TOKEN_FILE: metricsFile,
                      }
                    : {}),
                  ARRPILOT_PRIVATE_MCP_ACCOUNT: f.adminId,
                  ARRPILOT_PRIVATE_MCP_CLIENT: clientId,
                  ARRPILOT_PRIVATE_MCP_CALLBACK: redirectUri,
                  ARRPILOT_PRIVATE_MCP_DRAFTS: Object.values(sources)
                    .map(({ saved }) => saved.id)
                    .join(","),
                }
              : {}),
            PATH: process.env.PATH,
          },
          stdio: ["ignore", "pipe", "ignore"],
        },
      );
      const reader = createInterface({ input: child.stdout }),
        iterator = reader[Symbol.asyncIterator]();
      cleanup.push(() => reader.close());
      const line = async () => {
        const result = await Promise.race([
          iterator.next(),
          once(child, "exit", {
            signal: globalThis.AbortSignal.timeout(8000),
          }).then(() => {
            throw Error("Packaged source setup did not start");
          }),
        ]);
        assert.equal(result.done, false);
        return result.value.trim();
      };
      const origin = await line();
      assert.match(
        origin,
        trial ? /^http:\/\/localhost:\d+$/u : /^http:\/\/127[.]0[.]0[.]1:\d+$/u,
      );
      if (trial) {
        issuer = new URL((await line()).replace(/^OAuth issuer: /u, ""));
        resource = new URL((await line()).replace(/^Read-only MCP: /u, ""));
        assert.equal(issuer.hostname, "127.0.0.1");
        assert.equal(resource.hostname, "127.0.0.1");
        assert.equal(resource.pathname, "/mcp");
      }
      return (path, { cookie, csrf, json, bearer } = {}) =>
        globalThis.fetch(origin + path, {
          method: json === undefined ? "GET" : "POST",
          headers: {
            ...(cookie ? { Cookie: cookie } : {}),
            ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
            ...(csrf ? { "X-ArrPilot-Csrf": csrf } : {}),
            ...(json
              ? { Origin: origin, "Content-Type": "application/json" }
              : {}),
          },
          body: json === undefined ? undefined : JSON.stringify(json),
          signal: globalThis.AbortSignal.timeout(
            path.endsWith("/private-release-search") ? 30000 : 6000,
          ),
          redirect: "manual",
        });
    }

    async function login(fetch) {
      const attempt = await fetch("/api/v1/demo/login/password", {
        json: { email: f.email, password: f.password },
      });
      const challenge = sessionCookie(attempt, "arrpilot-dev-challenge");
      assert.equal((await fetch(draftPath, { cookie: challenge })).status, 401);
      const step = Math.floor(Date.now() / 30_000);
      const result = await fetch("/api/v1/demo/login/totp", {
        cookie: challenge,
        json: { code: localPreviewFixtureCode(step) },
      });
      return { cookie: sessionCookie(result, "arrpilot-dev-session"), step };
    }

    const readPath = draftPath + "/private-read";
    const setup = await start(false);
    const first = await login(setup);
    const initial = await (await setup(draftPath, first)).json();
    assert.deepEqual(initial.items, []);
    assert.notEqual(initial.privateReadAvailable, true);
    for (const [kind, source] of Object.entries(sources)) {
      const response = await setup(draftPath, {
        cookie: first.cookie,
        csrf: initial.csrf,
        json: {
          kind,
          name: kind + " local de test",
          baseUrl: source.baseUrl,
          apiKey: natives[kind].key,
        },
      });
      assert.equal(response.status, 201);
      const body = await response.text();
      assert.ok(!body.includes(natives[kind].key));
      source.saved = JSON.parse(body);
      assert.match(source.saved.id, /^arr-/u);
    }
    assert.equal(
      (
        await setup(readPath, {
          ...first,
          csrf: initial.csrf,
          json: { draftId: sources.sonarr.saved.id },
        })
      ).status,
      404,
    );
    assert.deepEqual(
      Object.values(sources).map(({ hits }) => hits.length),
      [0, 0],
    );
    await stopChild(child);
    child = undefined;

    await writeFile(
      caPath,
      Object.values(sources)
        .map(({ ca }) => ca)
        .join("\n"),
      { flag: "wx", mode: 0o600 },
    );
    await writeFile(
      approvalFile,
      JSON.stringify({
        version: 1,
        sources: Object.entries(sources).map(([kind, { saved, baseUrl }]) => ({
          draftId: saved.id,
          baseUrl,
          address: fixtureAddress,
          keySha256: createHash("sha256")
            .update(natives[kind].key)
            .digest("hex"),
        })),
      }),
      { flag: "wx", mode: 0o600 },
    );

    let fetch = await start(true);
    assert.equal((await fetch("/metrics")).status, 404);
    assert.deepEqual(await (await fetch("/health/live")).json(), {
      status: "ok",
    });
    const readiness = await fetch("/health/ready");
    assert.equal(readiness.status, 200);
    assert.deepEqual(await readiness.json(), { status: "ok" });
    assert.equal((await fetch(draftPath, first)).status, 401);
    assert.equal(
      (await fetch(readPath, { json: { draftId: sources.sonarr.saved.id } }))
        .status,
      401,
    );
    // Reuse of the enrollment step or a previously consumed code is forbidden.
    const wait = (first.step + 1) * 30_000 + 250 - Date.now();
    if (wait > 0)
      await new Promise((resolve) => globalThis.setTimeout(resolve, wait));
    let { cookie, step } = await login(fetch);
    assert.match(
      await (await fetch("/", { cookie })).text(),
      /data-private-source-setup/u,
    );
    let list = await (await fetch(draftPath, { cookie })).json();
    assert.equal(list.privateReadAvailable, true);
    assert.deepEqual(
      new Set(list.items.map(({ id }) => id)),
      new Set(Object.values(sources).map(({ saved }) => saved.id)),
    );
    assert.ok(
      list.items.every(
        ({ state, hasApiKey }) => state === "draft" && hasApiKey === true,
      ),
    );
    assert.deepEqual(
      Object.values(sources).map(({ hits }) => hits.length),
      [0, 0],
    );
    const read = async (kind) => {
      const response = await fetch(readPath, {
        cookie,
        csrf: list.csrf,
        json: { draftId: sources[kind].saved.id },
      });
      assert.equal(response.status, 200);
      const body = await response.text();
      assert.ok(Object.values(natives).every(({ key }) => !body.includes(key)));
      return JSON.parse(body);
    };
    for (const kind of Object.keys(apis)) {
      const report = await read(kind);
      assert.equal(report.state, "available");
      assert.equal(report.kind, kind);
      const catalogue = kind === "sonarr" ? "series" : "movies";
      const expected = sources[kind].expected[catalogue];
      const sonarrCatalogue = kind === "sonarr";
      assert.deepEqual(
        report.library[catalogue],
        expected.map((row) => ({
          ...row,
          canonicalId: sonarrCatalogue ? 2_000_000_001 : 2_000_000_003,
          ...(sonarrCatalogue
            ? { reportedEpisodeFiles: 0 }
            : {
                releaseDates: {
                  digitalOn: "2024-01-02",
                  physicalOn: "2024-02-02",
                },
              }),
        })),
      );
      assert.deepEqual(sources[kind].hits, [
        "/api/v3/system/status",
        "/api/v3/" + apis[kind],
      ]);
      if (kind === "sonarr") {
        const seriesId = expected[0].id;
        const selection = report.episodeSelections[seriesId];
        assert.match(selection, /^\d{13}[.][a-f0-9]{64}$/u);
        const preview = await fetch(draftPath + "/private-episodes", {
          cookie,
          csrf: list.csrf,
          json: {
            draftId: sources.sonarr.saved.id,
            seriesId,
            selection,
            seasonChoice: { mode: "latest", count: 1 },
          },
        });
        assert.equal(preview.status, 200);
        const body = await preview.json();
        assert.equal(body.state, "available");
        assert.deepEqual(body.seasonPreview, {
          state: "observed",
          rows: [
            {
              seasonNumber: 1,
              total: 1,
              reported: 0,
              noFileAired: 1,
              noFileFuture: 0,
              noFileDateUnknown: 0,
              unknown: 0,
            },
          ],
        });
        assert.deepEqual(sources.sonarr.hits.slice(2), [
          "/api/v3/episode?seriesId=" + seriesId,
        ]);
        process.stdout.write(
          "Packaged private Web previewed the observed season of an isolated native Sonarr series with one read-only episode request.\n",
        );
      }
    }
    for (const [kind, service, id] of [
      ["sonarr", "tvdb", 2_000_000_001],
      ["radarr", "tmdb", 2_000_000_003],
    ]) {
      const source = sources[kind];
      const before = source.hits.length;
      const response = await fetch(draftPath + "/private-destination", {
        cookie,
        csrf: list.csrf,
        json: { source: source.saved.id, kind, candidate: { service, id } },
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        source: source.saved.id,
        kind,
        candidate: { service, id },
        mode: "read-only",
        state: "blocked",
        registration: {
          state: "existing",
          nativeId:
            source.expected[kind === "sonarr" ? "series" : "movies"][0].id,
        },
      });
      assert.deepEqual(source.hits.slice(before), ["/api/v3/" + apis[kind]]);
    }
    process.stdout.write(
      "Packaged private destination rejected existing Sonarr and Radarr IDs with a catalogue read only.\n",
    );
    async function destination(kind, id, choice) {
      const service = kind === "sonarr" ? "tvdb" : "tmdb";
      const response = await fetch(draftPath + "/private-destination", {
        cookie,
        csrf: list.csrf,
        json: {
          source: sources[kind].saved.id,
          kind,
          candidate: { service, id },
          ...(choice ? { choice } : {}),
        },
      });
      assert.equal(response.status, 200);
      const raw = await response.text();
      assert.ok(Object.values(natives).every(({ key }) => !raw.includes(key)));
      return JSON.parse(raw);
    }
    const absentId = 2_000_000_009;
    const expectNativeReferenceCalls = (kind, from) => {
      assert.deepEqual(
        sources[kind].hits.slice(from).sort(),
        [
          "/api/v3/" + apis[kind],
          "/api/v3/qualityprofile",
          "/api/v3/rootfolder",
        ].sort(),
      );
    };
    for (const kind of Object.keys(apis)) {
      const { hits, expected } = sources[kind];
      let before = hits.length;
      const refs = await destination(kind, absentId);
      assert.equal(refs.state, "references");
      assert.equal(refs.mode, "read-only");
      assert.match(refs.proof, /^[A-Za-z0-9_-]{43}$/u);
      assert.equal(
        refs.references.profiles.state,
        "available",
        kind + " profile collection",
      );
      assert.ok(refs.references.profiles.rows.length > 0);
      assert.deepEqual(refs.references.folders, {
        state: "available",
        rows: [expected.rootFolder],
      });
      expectNativeReferenceCalls(kind, before);
      const profile = refs.references.profiles.rows[0];
      const choice = {
        proof: refs.proof,
        profile,
        folder: expected.rootFolder,
      };
      before = hits.length;
      const result = await destination(kind, absentId, choice);
      assert.equal(result.state, "preview");
      assert.equal(result.mode, "read-only");
      assert.deepEqual(result.registration, { state: "not-observed" });
      assert.deepEqual(result.destination, {
        source: sources[kind].saved.id,
        kind,
        state: "confirmed",
        profile: { state: "confirmed", value: profile },
        folder: { state: "confirmed", value: expected.rootFolder },
      });
      expectNativeReferenceCalls(kind, before);
      before = hits.length;
      const stale = await destination(kind, absentId, {
        ...choice,
        profile: { ...profile, name: "Ancien libellé de test" },
      });
      assert.equal(stale.state, "preview");
      assert.equal(stale.destination.state, "needs-review");
      assert.deepEqual(stale.destination.profile, { state: "changed" });
      expectNativeReferenceCalls(kind, before);
      before = hits.length;
      assert.equal(
        (await destination(kind, absentId + 1, choice)).state,
        "selection-changed",
      );
      assert.equal(hits.length, before);
    }
    process.stdout.write(
      "Packaged private destination confirmed current native Sonarr and Radarr profiles and folders, refused a stale label, and never forwarded writes.\n",
    );
    async function obtainToken(
      selectedSources,
      preferencesRead = false,
      preferencesWrite = false,
      supervisionRead = false,
    ) {
      const verifier = randomBytes(32).toString("base64url"),
        state = randomBytes(16).toString("base64url");
      const jar = new Map();
      let next = new URL("/auth", issuer);
      next.search = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: supervisionRead
          ? "library:read supervision:read"
          : preferencesWrite
            ? "library:read preferences:read preferences:write"
            : preferencesRead
              ? "library:read preferences:read"
              : "library:read",
        resource: resource.href,
        state,
        code_challenge_method: "S256",
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
      });
      let approved = false;
      for (let hop = 0; hop < 8; hop++) {
        assert.equal(next.origin, issuer.origin);
        const response = await globalThis.fetch(next, {
          headers: {
            Cookie: [...jar]
              .map(([key, value]) => key + "=" + value)
              .join("; "),
          },
          redirect: "manual",
          signal: globalThis.AbortSignal.timeout(6000),
        });
        for (const entry of response.headers.getSetCookie()) {
          const match = /^([^=]+)=([^;]*)/u.exec(entry);
          if (match?.[2]) jar.set(match[1], match[2]);
          else if (match) jar.delete(match[1]);
        }
        if (response.status === 200) {
          assert.equal(approved, false);
          approved = true;
          const link = new URL(
            /href="([^"]+)"/u.exec(await response.text())?.[1] ?? "",
          );
          assert.equal(link.hostname, "localhost");
          assert.equal(link.pathname, "/login");
          const handle = /^#oauth-consent=([a-f0-9]{32})$/u.exec(
            link.hash,
          )?.[1];
          assert.ok(handle);
          const consentPath = "/api/v1/local-mcp/consent/" + handle;
          assert.equal((await fetch(consentPath)).status, 401);
          const preview = await fetch(consentPath, { cookie });
          assert.equal(preview.status, 200);
          const consent = await preview.json();
          assert.deepEqual(
            [...consent.sources].sort(),
            Object.values(sources)
              .map(({ saved }) => saved.id)
              .sort(),
          );
          assert.equal(
            consent.scope,
            supervisionRead
              ? "library:read supervision:read"
              : preferencesWrite
                ? "library:read preferences:read preferences:write"
                : preferencesRead
                  ? "library:read preferences:read"
                  : "library:read",
          );
          if (preferencesRead || supervisionRead) {
            assert.equal(
              (
                await fetch(consentPath, {
                  cookie,
                  csrf: consent.csrf,
                  json: { kind: "approve", sources: selectedSources },
                })
              ).status,
              404,
            );
          }
          if (preferencesWrite)
            assert.equal(
              (
                await fetch(consentPath, {
                  cookie,
                  csrf: consent.csrf,
                  json: {
                    kind: "approve",
                    sources: selectedSources,
                    preferencesRead: true,
                  },
                })
              ).status,
              404,
            );
          const result = await fetch(consentPath, {
            cookie,
            csrf: consent.csrf,
            json: {
              kind: "approve",
              sources: selectedSources,
              ...(preferencesRead ? { preferencesRead: true } : {}),
              ...(preferencesWrite ? { preferencesWrite: true } : {}),
              ...(supervisionRead ? { supervisionRead: true } : {}),
            },
          });
          assert.equal(result.status, 204);
          continue;
        }
        assert.ok([302, 303].includes(response.status));
        const loc = response.headers.get("location");
        assert.ok(loc);
        await response.body?.cancel();
        next = new URL(loc, issuer);
        if (next.origin !== issuer.origin) {
          assert.equal(approved, true);
          assert.equal(next.origin + next.pathname, redirectUri);
          assert.equal(next.searchParams.get("state"), state);
          const code = next.searchParams.get("code");
          assert.ok(code);
          const token = await globalThis.fetch(new URL("/token", issuer), {
            method: "POST",
            body: new URLSearchParams({
              grant_type: "authorization_code",
              client_id: clientId,
              redirect_uri: redirectUri,
              code,
              code_verifier: verifier,
              resource: resource.href,
            }),
            signal: globalThis.AbortSignal.timeout(6000),
            redirect: "error",
          });
          assert.equal(token.status, 200);
          const payload = await token.json();
          assert.ok(payload.access_token);
          assert.equal(payload.refresh_token, undefined);
          return payload.access_token;
        }
      }
      throw Error("Missing registered local callback");
    }
    const webRelease = async (input) => {
      const response = await fetch(draftPath + "/private-release-search", {
        cookie,
        csrf: list.csrf,
        json: input,
      });
      assert.equal(response.status, 200);
      const raw = await response.text();
      assert.ok(Object.values(natives).every(({ key }) => !raw.includes(key)));
      assert.ok(
        !raw.includes("no-download") &&
          !raw.includes("arrpilot-disposable-release"),
      );
      return JSON.parse(raw);
    };
    for (const kind of Object.keys(apis)) {
      const source = sources[kind],
        other = sources[kind === "sonarr" ? "radarr" : "sonarr"],
        feed = feeds[kind];
      const input = {
        source: source.saved.id,
        target: source.target,
        filter: "all",
        pageSize: 1,
      };
      const before = source.hits.length,
        beforeFeed = feed.stats().searches;
      const web = await webRelease(input);
      assert.equal(web.status, "observed");
      assert.equal(web.feedHealth, "unverified");
      assert.ok(web.total >= 2);
      assert.equal(web.rows.length, 1);
      assert.equal(web.nextPage, 2);
      assert.ok(feed.stats().searches > beforeFeed);
      const targetPath =
        kind === "sonarr"
          ? "/api/v3/episode?seriesId=" + source.target.seriesId
          : "/api/v3/movie/" + source.target.movieId;
      const releasePath =
        kind === "sonarr"
          ? "/api/v3/release?episodeId=" + source.target.episodeId
          : "/api/v3/release?movieId=" + source.target.movieId;
      assert.deepEqual(source.hits.slice(before), [
        "/api/v3/system/status",
        targetPath,
        releasePath,
      ]);
      const cacheBefore = source.hits.length,
        cachedFeed = feed.stats().searches;
      const cached = await webRelease({
        ...input,
        sessionId: web.sessionId,
        pageSize: 30,
      });
      assert.equal(cached.observedAt, web.observedAt);
      assert.equal(cached.rows.length, web.total);
      const a = cached.rows.find((r) => r.sizeBytes === 525000000),
        b = cached.rows.find((r) => r.sizeBytes === 265000000);
      assert.ok(
        a && b,
        "Both distinct native fixture releases must be projected",
      );
      assert.ok(a.title.includes("1080p") && b.title.includes("720p"));
      assert.ok(a.publishedAt && b.publishedAt);
      assert.equal(a.releaseGroup?.toUpperCase(), "FIXTURE");
      if (kind === "sonarr")
        assert.ok(
          cached.rows.some((r) => r.scope === "pack"),
          "Wider native season pack must remain separate",
        );
      const comparison = await webRelease({
        ...input,
        sessionId: web.sessionId,
        compareRanks: [a.rank, b.rank],
      });
      assert.equal(comparison.comparison.status, "observed");
      assert.equal(comparison.comparison.difference.sizeBytes, -260000000);
      assert.equal(source.hits.length, cacheBefore);
      assert.equal(feed.stats().searches, cachedFeed);
      let token = await obtainToken([source.saved.id]);
      const client = new Client({ name: clientId, version: "1.0.0" });
      try {
        await client.connect(
          new StreamableHTTPClientTransport(resource, {
            authProvider: { token: async () => token },
          }),
        );
        const release = (args) =>
          client.callTool({
            name: "search_local_arr_release_page",
            arguments: args,
          });
        // Native quality profile summaries and exact detail via approved Web/MCP.
        const profileInput = { source: source.saved.id };
        const beforeProfiles = source.hits.length;
        const summaryResponse = await fetch(
          draftPath + "/private-quality-profiles",
          { cookie, csrf: list.csrf, json: profileInput },
        );
        assert.equal(summaryResponse.status, 200);
        const summary = await summaryResponse.json();
        assert.equal(summary.state, "observed");
        assert.ok(summary.profiles.length > 0);
        const profileId = summary.profiles[0].id;
        const detailInput = { ...profileInput, profileId };
        const detailResponse = await fetch(
          draftPath + "/private-quality-profiles",
          { cookie, csrf: list.csrf, json: detailInput },
        );
        assert.equal(detailResponse.status, 200);
        const detail = await detailResponse.json();
        assert.equal(detail.selected.state, "observed");
        assert.equal(detail.selected.profile.id, profileId);
        assert.equal(detail.compliance, "not-evaluated");
        assert.ok(detail.selected.profile.orderedItems.length > 0);
        const mcpDetail = await client.callTool({
          name: "read_local_arr_quality_profiles",
          arguments: detailInput,
        });
        assert.notEqual(mcpDetail.isError, true);
        assert.deepEqual(mcpDetail.structuredContent, {
          ...detail,
          observedAt: mcpDetail.structuredContent.observedAt,
        });
        assert.deepEqual(
          source.hits.slice(beforeProfiles),
          Array.from({ length: 3 }, () => [
            "/api/v3/system/status",
            "/api/v3/qualityprofile",
          ]).flat(),
        );
        // Resolve the profile actually assigned by the isolated native source, not a caller profile ID.
        const assessmentInput = {
          source: source.saved.id,
          target: source.target,
        };
        const beforeAssessment = source.hits.length,
          searchesBeforeAssessment = feed.stats().searches;
        const assessmentResponse = await fetch(
          draftPath + "/private-quality-profiles",
          { cookie, csrf: list.csrf, json: assessmentInput },
        );
        assert.equal(assessmentResponse.status, 200);
        const assessed = await assessmentResponse.json();
        assert.equal(assessed.compliance, "declared-file-axes");
        assert.deepEqual(assessed.assessment.target, source.target);
        assert.equal(assessed.assessment.source, source.saved.id);
        assert.equal(assessed.assessment.profileId, profileId);
        assert.equal(assessed.assessment.monitored, true);
        assert.equal(assessed.assessment.file.state, "none");
        assert.ok(
          Object.values(assessed.assessment.axes).every((x) => x === "unknown"),
        );
        const mcpAssessment = await client.callTool({
          name: "read_local_arr_quality_profiles",
          arguments: assessmentInput,
        });
        assert.notEqual(mcpAssessment.isError, true);
        assert.deepEqual(mcpAssessment.structuredContent, {
          ...assessed,
          observedAt: mcpAssessment.structuredContent.observedAt,
        });
        const mediaReads =
          kind === "sonarr"
            ? ["/api/v3/series/" + source.target.seriesId, targetPath]
            : [targetPath];
        assert.deepEqual(
          source.hits.slice(beforeAssessment),
          Array.from({ length: 2 }, () => [
            "/api/v3/system/status",
            ...mediaReads,
            "/api/v3/qualityprofile",
            "/api/v3/qualityprofile",
            ...mediaReads,
          ]).flat(),
        );
        assert.equal(feed.stats().searches, searchesBeforeAssessment);
        const invalidAssessment = await client.callTool({
          name: "read_local_arr_quality_profiles",
          arguments: { ...assessmentInput, profileId },
        });
        assert.equal(invalidAssessment.isError, true);
        assert.equal(
          source.hits.length,
          beforeAssessment + 2 * (3 + 2 * mediaReads.length),
        );
        // Each independent synthetic read journey gets a fresh scoped consent.
        // Production access tokens intentionally expire after 90 seconds; do not
        // extend TTL, retry an assertion, or renew after a revocation.
        token = await obtainToken([source.saved.id]);
        // Pinned native wanted endpoint with populated fictional catalogue and no files.
        for (const [mode, monitored, expectedCount] of [
          ["missing", true, 1],
          ["missing", false, 0],
          ["cutoff", true, 0],
        ]) {
          const wantedInput = {
            source: source.saved.id,
            page: 1,
            mode,
            monitored,
          };
          const beforeWanted = source.hits.length;
          const wantedResponse = await fetch(draftPath + "/private-wanted", {
            cookie,
            csrf: list.csrf,
            json: wantedInput,
          });
          assert.equal(wantedResponse.status, 200);
          const webWanted = await wantedResponse.json();
          assert.equal(
            webWanted.state,
            "observed",
            kind +
              " native " +
              mode +
              " monitored=" +
              monitored +
              "; HTTP relay hits " +
              JSON.stringify(source.hits.slice(beforeWanted)),
          );
          assert.equal(webWanted.totalRecords, expectedCount);
          assert.equal(webWanted.actionability, "not-established");
          assert.equal(webWanted.diskEvidence, "not-checked");
          if (expectedCount === 1) {
            assert.equal(webWanted.rows[0].declaredFile, "absent");
            assert.equal(webWanted.rows[0].evidence, "native-missing");
            assert.equal(
              kind === "sonarr"
                ? webWanted.rows[0].media.episodeId
                : webWanted.rows[0].media.movieId,
              kind === "sonarr"
                ? source.target.episodeId
                : source.target.movieId,
            );
          }
          assert.doesNotMatch(
            JSON.stringify(webWanted),
            /fictional-series|fictional-movie/u,
          );
          const mcpWanted = await client.callTool({
            name: "read_local_arr_wanted_page",
            arguments: wantedInput,
          });
          assert.notEqual(mcpWanted.isError, true);
          assert.deepEqual(mcpWanted.structuredContent, {
            ...webWanted,
            observedAt: mcpWanted.structuredContent.observedAt,
          });
          const path =
            "/api/v3/wanted/" +
            mode +
            "?page=1&pageSize=25&monitored=" +
            monitored +
            (kind === "sonarr" ? "&includeSeries=true" : "");
          assert.deepEqual(source.hits.slice(beforeWanted), [
            "/api/v3/system/status",
            path,
            "/api/v3/system/status",
            path,
          ]);
        }
        const triageInput = {
          source: source.saved.id,
          page: 1,
          mode: "missing",
          monitored: true,
          triage: true,
        };
        const beforeTriage = source.hits.length,
          searchesBeforeTriage = feed.stats().searches;
        const triageResponse = await fetch(draftPath + "/private-wanted", {
          cookie,
          csrf: list.csrf,
          json: triageInput,
        });
        assert.equal(triageResponse.status, 200);
        const webTriage = await triageResponse.json();
        assert.equal(webTriage.state, "observed");
        assert.equal(webTriage.transferEvidence, "first-queue-page-checked");
        assert.equal(webTriage.actionability, "not-established");
        assert.equal(webTriage.triage.rows.length, 1);
        assert.equal(webTriage.triage.queueRowsObserved, 0);
        assert.equal(
          webTriage.triage.rows[0].queueRelation,
          "not-observed-first-page",
        );
        const mcpTriage = await client.callTool({
          name: "read_local_arr_wanted_page",
          arguments: triageInput,
        });
        assert.notEqual(mcpTriage.isError, true);
        assert.equal(
          mcpTriage.structuredContent.triage.rows[0].queueRelation,
          "not-observed-first-page",
        );
        const wantedPath =
          "/api/v3/wanted/missing?page=1&pageSize=25&monitored=true" +
          (kind === "sonarr" ? "&includeSeries=true" : "");
        assert.deepEqual(source.hits.slice(beforeTriage), [
          "/api/v3/system/status",
          wantedPath,
          "/api/v3/queue?page=1&pageSize=25",
          "/api/v3/system/status",
          wantedPath,
          "/api/v3/queue?page=1&pageSize=25",
        ]);
        assert.equal(feed.stats().searches, searchesBeforeTriage);
        process.stdout.write(
          "Verified explicitly requested wanted triage via Web and MCP on isolated " +
            kind +
            ": native wanted and first queue page, no absence or search claimed.\n",
        );
        const target = source.target;
        const moved =
          kind === "sonarr"
            ? { ...target, episodeId: target.episodeId + 9999 }
            : { ...target, movieId: target.movieId + 9999 };
        const selectionInput = { ...triageInput, selection: [target, moved] };
        const beforeSelection = source.hits.length,
          beforeSelectionSearch = feed.stats().searches;
        const selectionResponse = await fetch(draftPath + "/private-wanted", {
          cookie,
          csrf: list.csrf,
          json: selectionInput,
        });
        assert.equal(selectionResponse.status, 200);
        const selection = await selectionResponse.json();
        assert.equal(selection.selectionPreview.execution, "not-authorized");
        assert.deepEqual(
          selection.selectionPreview.items.map((r) => r.state),
          ["reviewed", "not-visible-on-page"],
        );
        assert.deepEqual(
          selection.selectionPreview.items.map((r) => r.target),
          [target, moved],
        );
        const mcpSelection = await client.callTool({
          name: "read_local_arr_wanted_page",
          arguments: selectionInput,
        });
        assert.notEqual(mcpSelection.isError, true);
        assert.deepEqual(
          mcpSelection.structuredContent.selectionPreview.items.map(
            (r) => r.state,
          ),
          ["reviewed", "not-visible-on-page"],
        );
        assert.equal(feed.stats().searches, beforeSelectionSearch);
        assert.deepEqual(source.hits.slice(beforeSelection), [
          "/api/v3/system/status",
          wantedPath,
          "/api/v3/queue?page=1&pageSize=25",
          "/api/v3/system/status",
          wantedPath,
          "/api/v3/queue?page=1&pageSize=25",
        ]);
        process.stdout.write(
          "Verified explicitly chosen wanted identities on " +
            kind +
            " through Web/MCP, missing identity not substituted, no execution or search.\n",
        );
        const planInput = {
          ...triageInput,
          selection: [target],
          targetedSearch: { stage: "prepare" },
        };
        const beforePlan = source.hits.length,
          beforePlanSearch = feed.stats().searches;
        const webPlanResponse = await fetch(draftPath + "/private-wanted", {
          cookie,
          csrf: list.csrf,
          json: planInput,
        });
        assert.equal(webPlanResponse.status, 200);
        const webPlan = (await webPlanResponse.json()).targetedSearchPlan;
        const mcpPlan = await client.callTool({
          name: "read_local_arr_wanted_page",
          arguments: planInput,
        });
        assert.notEqual(mcpPlan.isError, true);
        // This is a disabled native draft: no active local journal admission.
        for (const candidate of [
          webPlan,
          mcpPlan.structuredContent.targetedSearchPlan,
        ]) {
          assert.equal(candidate.state, "blocked");
          assert.equal(candidate.execution, "not-authorized");
          assert.equal(
            candidate.nativeCommand,
            kind === "radarr" ? "MoviesSearch" : "EpisodeSearch",
          );
          assert.deepEqual(candidate.items[0].target, target);
          assert.ok(candidate.items[0].reasons.includes("journal-unavailable"));
          assert.equal(candidate.preparationRef, undefined);
        }
        const unknownConfirm = {
          ...planInput,
          targetedSearch: { stage: "confirm", preparationRef: randomUUID() },
        };
        const stale = await client.callTool({
          name: "read_local_arr_wanted_page",
          arguments: unknownConfirm,
        });
        assert.notEqual(stale.isError, true);
        assert.equal(
          stale.structuredContent.targetedSearchPlan.state,
          "expired",
        );
        assert.deepEqual(
          source.hits.slice(beforePlan),
          Array.from({ length: 3 }, () => [
            "/api/v3/system/status",
            wantedPath,
            "/api/v3/queue?page=1&pageSize=25",
          ]).flat(),
        );
        assert.equal(feed.stats().searches, beforePlanSearch);
        process.stdout.write(
          "Verified blocked targeted search preparation and expired confirmation on disabled native " +
            kind +
            " through Web/MCP; no search or command.\n",
        );
        const totalsInput = {
          source: source.saved.id,
          page: 1,
          mode: "missing",
          monitored: true,
          sourceTotals: true,
        };
        const beforeTotals = source.hits.length,
          beforeTotalsSearch = feed.stats().searches;
        const totalsResponse = await fetch(draftPath + "/private-wanted", {
          cookie,
          csrf: list.csrf,
          json: totalsInput,
        });
        assert.equal(totalsResponse.status, 200);
        const webTotals = await totalsResponse.json();
        assert.equal(webTotals.sourceSummary.state, "observed");
        assert.deepEqual(
          webTotals.sourceSummary.buckets.map((b) => b.totalRecords),
          [1, 0, 0, 0],
        );
        const mcpTotals = await client.callTool({
          name: "read_local_arr_wanted_page",
          arguments: totalsInput,
        });
        assert.notEqual(mcpTotals.isError, true);
        assert.deepEqual(
          mcpTotals.structuredContent.sourceSummary.buckets.map(
            (b) => b.totalRecords,
          ),
          [1, 0, 0, 0],
        );
        const wantedSuffix = kind === "sonarr" ? "&includeSeries=true" : "",
          nativeTotalsPaths = [
            "/api/v3/system/status",
            ...["missing", "missing", "cutoff", "cutoff"].map(
              (mode, i) =>
                "/api/v3/wanted/" +
                mode +
                "?page=1&pageSize=25&monitored=" +
                (i % 2 === 0) +
                wantedSuffix,
            ),
          ];
        assert.deepEqual(source.hits.slice(beforeTotals), [
          ...nativeTotalsPaths,
          ...nativeTotalsPaths,
        ]);
        assert.equal(feed.stats().searches, beforeTotalsSearch);
        process.stdout.write(
          "Verified explicitly requested four source-native wanted totals on " +
            kind +
            " through Web and MCP; no aggregate actionability or search.\n",
        );
        // A separate release/receipt journey, not a continuation of wanted consent timing.
        token = await obtainToken([source.saved.id]);
        const otherBefore = other.hits.length;
        assert.equal(
          (
            await release({
              ...input,
              source: other.saved.id,
              target: other.target,
            })
          ).isError,
          true,
        );
        assert.equal(other.hits.length, otherBefore);
        const mcpBefore = source.hits.length;
        assert.equal(
          (await release({ ...input, sessionId: web.sessionId }))
            .structuredContent.status,
          "unavailable",
        );
        assert.equal(source.hits.length, mcpBefore);
        const mcp = (await release({ ...input, pageSize: 30 }))
          .structuredContent;
        assert.equal(mcp.status, "observed");
        assert.equal(mcp.feedHealth, "unverified");
        assert.deepEqual(mcp.target, cached.target);
        // Native search order can vary between observations. Match by observed title and size, not rank across sessions.
        const evidence = (rows) =>
          rows
            .map((row) => ({ ...row, rank: 0 }))
            .sort((a, b) => a.title.localeCompare(b.title));
        assert.deepEqual(evidence(mcp.rows), evidence(cached.rows));
        assert.deepEqual(source.hits.slice(mcpBefore), [
          "/api/v3/system/status",
          targetPath,
          releasePath,
        ]);
        const rankA = mcp.rows.find((r) => r.sizeBytes === 525000000).rank,
          rankB = mcp.rows.find((r) => r.sizeBytes === 265000000).rank;
        const unchanged = source.hits.length,
          feedUnchanged = feed.stats().searches;
        const result = (
          await release({
            ...input,
            sessionId: mcp.sessionId,
            compareRanks: [rankA, rankB],
          })
        ).structuredContent;
        assert.equal(result.comparison.status, "observed");
        assert.equal(result.comparison.difference.sizeBytes, -260000000);
        assert.equal(source.hits.length, unchanged);
        assert.equal(feed.stats().searches, feedUnchanged);
        assert.equal(
          (await webRelease({ ...input, sessionId: mcp.sessionId })).status,
          "unavailable",
        );
        assert.equal(source.hits.length, unchanged);
        // A selected row must be re-observed from its exact native identity,
        // never matched by title. Explicit preparation is not a grab.
        const candidate = mcp.rows.find((r) => r.rank === rankA);
        assert.equal(candidate.decision, "approved");
        const prepareReads = [
          "/api/v3/system/status",
          targetPath,
          releasePath,
          targetPath,
        ];
        const beforeWebPrepare = source.hits.length;
        const webPrepared = await webRelease({
          ...input,
          sessionId: web.sessionId,
          prepareRank: a.rank,
        });
        assert.equal(webPrepared.preparation.status, "revalidated");
        assert.deepEqual(source.hits.slice(beforeWebPrepare), prepareReads);
        const beforeMcpPrepare = source.hits.length;
        const mcpPrepared = (
          await release({
            ...input,
            sessionId: mcp.sessionId,
            prepareRank: rankA,
          })
        ).structuredContent;
        assert.equal(mcpPrepared.preparation.status, "revalidated");
        assert.equal(mcpPrepared.preparation.duplicateCheck, "not-proven");
        assert.equal(mcpPrepared.preparation.execution, "not-authorized");
        assert.deepEqual(source.hits.slice(beforeMcpPrepare), prepareReads);
        assert.doesNotMatch(
          JSON.stringify(mcpPrepared),
          /arrpilot-disposable-release|no-download|indexerId|guid/u,
        );
        // A separate explicit confirmation stores only a scoped local receipt.
        // The native queue and history are empty: no duplicate absence is inferred.
        const targetQuery =
          kind === "sonarr"
            ? "seriesIds=" + source.target.seriesId
            : "movieIds=" + source.target.movieId;
        const confirmReads = [
          "/api/v3/system/status",
          targetPath,
          "/api/v3/queue?page=1&pageSize=25&" + targetQuery,
          "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" +
            (kind === "sonarr"
              ? "includeSeries=true&includeEpisode=true"
              : "includeMovie=true") +
            "&" +
            targetQuery,
          targetPath,
        ];
        const beforeConfirm = source.hits.length,
          feedBeforeConfirm = feed.stats().searches;
        const confirmWebInput = {
          ...input,
          sessionId: web.sessionId,
          confirmPreparationRef: webPrepared.preparation.preparationRef,
        };
        const confirmMcpInput = {
          ...input,
          sessionId: mcp.sessionId,
          confirmPreparationRef: mcpPrepared.preparation.preparationRef,
        };
        assert.equal(
          (
            await webRelease({
              ...confirmWebInput,
              confirmPreparationRef: mcpPrepared.preparation.preparationRef,
            })
          ).status,
          "unavailable",
        );
        assert.equal(source.hits.length, beforeConfirm);
        const confirmedWeb = await webRelease(confirmWebInput);
        assert.equal(confirmedWeb.confirmation.status, "selection-recorded");
        assert.equal(confirmedWeb.confirmation.execution, "not-authorized");
        assert.equal(confirmedWeb.confirmation.command, "not-sent");
        assert.equal(
          confirmedWeb.confirmation.duplicateEvidence.result,
          "not-proven",
        );
        assert.deepEqual(
          confirmedWeb.confirmation.duplicateEvidence.queue.matches,
          [],
        );
        assert.deepEqual(
          confirmedWeb.confirmation.duplicateEvidence.history.matches,
          [],
        );
        assert.deepEqual(source.hits.slice(beforeConfirm), confirmReads);
        const beforeMcpConfirm = source.hits.length;
        const confirmedMcp = (await release(confirmMcpInput)).structuredContent;
        assert.equal(confirmedMcp.confirmation.status, "selection-recorded");
        assert.equal(
          confirmedMcp.confirmation.duplicateEvidence.queue.state,
          "observed",
        );
        assert.equal(
          confirmedMcp.confirmation.duplicateEvidence.history.state,
          "observed",
        );
        assert.equal(
          confirmedMcp.confirmation.duplicateEvidence.result,
          "not-proven",
        );
        assert.deepEqual(source.hits.slice(beforeMcpConfirm), confirmReads);
        const afterConfirm = source.hits.length;
        assert.deepEqual(
          (await release(confirmMcpInput)).structuredContent,
          confirmedMcp,
        );
        assert.deepEqual(await webRelease(confirmWebInput), confirmedWeb);
        assert.equal(source.hits.length, afterConfirm);
        assert.equal(feed.stats().searches, feedBeforeConfirm);
        process.stdout.write(
          "Verified scoped native selection confirmation for " +
            kind +
            " through Web and OAuth MCP: exact queue/history pages, local receipt idempotent, no duplicate absence or command claimed.\n",
        );
        // A synthetic transfer-history reply on the verified TLS relay exercises
        // both entry points; the separate pinned history check uses native data.
        const historyReads = source.allowTransferHistory();
        const historyInput = {
          source: source.saved.id,
          page: 1,
          relatedTo: { page: 1, eventId: 500 },
        };
        const beforeHistory = source.hits.length;
        const webResponse = await fetch(draftPath + "/private-history", {
          cookie,
          csrf: list.csrf,
          json: historyInput,
        });
        assert.equal(webResponse.status, 200);
        const webHistory = await webResponse.json();
        assert.equal(webHistory.state, "observed");
        assert.deepEqual(
          webHistory.rows.map((row) => row.eventId),
          [501, 500],
        );
        assert.equal(
          webHistory.relatedHistory.identity,
          "same-source-native-transfer-and-media",
        );
        assert.equal(webHistory.receiptCorrelation, "not-established");
        assert.equal(webHistory.fileEvidence, "not-checked");
        assert.doesNotMatch(
          JSON.stringify(webHistory),
          /synthetic-fixture-transfer|fixture\/private/u,
        );
        assert.deepEqual(source.hits.slice(beforeHistory), historyReads);
        const beforeMcpHistory = source.hits.length;
        const mcpHistory = await client.callTool({
          name: "read_local_arr_download_history",
          arguments: historyInput,
        });
        assert.notEqual(mcpHistory.isError, true);
        assert.deepEqual(mcpHistory.structuredContent, {
          ...webHistory,
          observedAt: mcpHistory.structuredContent.observedAt,
        });
        assert.deepEqual(source.hits.slice(beforeMcpHistory), historyReads);
        const queueReads = source.allowQueueHistory();
        const queueInput = {
          source: source.saved.id,
          page: 1,
          relatedTo: {
            page: 1,
            queueId: 600,
            filters: { nativeStatus: "downloading", protocol: "torrent" },
          },
        };
        const beforeQueueHistory = source.hits.length;
        const queueResponse = await fetch(draftPath + "/private-history", {
          cookie,
          csrf: list.csrf,
          json: queueInput,
        });
        assert.equal(queueResponse.status, 200);
        const queueHistory = await queueResponse.json();
        assert.equal(queueHistory.relatedHistory.anchor.queueId, 600);
        assert.deepEqual(queueHistory.rows, webHistory.rows);
        assert.doesNotMatch(
          JSON.stringify(queueHistory),
          /synthetic-fixture-transfer/u,
        );
        assert.deepEqual(source.hits.slice(beforeQueueHistory), queueReads);
        const beforeQueueMcp = source.hits.length;
        const mcpQueueHistory = await client.callTool({
          name: "read_local_arr_download_history",
          arguments: queueInput,
        });
        assert.notEqual(mcpQueueHistory.isError, true);
        assert.deepEqual(mcpQueueHistory.structuredContent, {
          ...queueHistory,
          observedAt: mcpQueueHistory.structuredContent.observedAt,
        });
        assert.deepEqual(source.hits.slice(beforeQueueMcp), queueReads);

        // A fresh empty response cannot establish availability or feed health.
        const beforeMissing = source.hits.length,
          beforeMissingFeed = feed.stats().searches;
        feed.change("empty");
        const missing = (
          await release({
            ...input,
            sessionId: mcp.sessionId,
            prepareRank: rankA,
          })
        ).structuredContent;
        assert.equal(missing.preparation.status, "missing");
        assert.deepEqual(source.hits.slice(beforeMissing), prepareReads);
        assert.ok(feed.stats().searches > beforeMissingFeed);
        const afterMissing = source.hits.length;
        assert.equal(
          (await release(confirmMcpInput)).structuredContent.status,
          "unavailable",
        );
        assert.equal(source.hits.length, afterMissing);
        feed.change("observed");
        assert.equal(feed.stats().downloads, 0);
        process.stdout.write(
          "Verified exact native release preparation for " +
            kind +
            " through Web and OAuth MCP: re-observed identity, repeated exact target, no execution authorized.\n",
        );
        // Current-file comparison makes only bounded explicit native reads,
        // never a fresh release search. No metadata is yet attached.
        const emptyFileBefore = source.hits.length,
          feedBeforeFile = feed.stats().searches;
        const absent = (
          await release({
            ...input,
            sessionId: mcp.sessionId,
            compareFileRank: rankA,
          })
        ).structuredContent;
        assert.equal(absent.fileComparison.status, "no-file");
        assert.deepEqual(source.hits.slice(emptyFileBefore), [
          "/api/v3/system/status",
          targetPath,
        ]);
        assert.equal(feed.stats().searches, feedBeforeFile);
        if (kind === "sonarr") {
          const pack = mcp.rows.find((r) => r.scope === "pack");
          const beforePack = source.hits.length;
          assert.equal(
            (
              await release({
                ...input,
                sessionId: mcp.sessionId,
                compareFileRank: pack.rank,
              })
            ).structuredContent.fileComparison.status,
            "pack",
          );
          assert.equal(source.hits.length, beforePack);
        }
        // Insert synthetic file metadata offline in the disposable native DB.
        // No media exists on disk. The still-active observation's candidate
        // is not refreshed and its previous decision is not a new approval.
        const declared = await natives[kind].addCurrentFileMetadata(
          source.target,
        );
        source.allowCurrentFile(declared.fileId);
        const filePath =
          "/api/v3/" +
          (kind === "sonarr" ? "episodefile" : "moviefile") +
          "/" +
          declared.fileId;
        const expectedReads = [
          "/api/v3/system/status",
          targetPath,
          filePath,
          targetPath,
        ];
        const beforeWebFile = source.hits.length;
        const webFile = await webRelease({
          ...input,
          sessionId: web.sessionId,
          compareFileRank: a.rank,
        });
        assert.equal(webFile.fileComparison.status, "observed");
        assert.equal(webFile.fileComparison.file.fileId, declared.fileId);
        assert.equal(webFile.fileComparison.file.sizeBytes, declared.sizeBytes);
        assert.equal(
          webFile.fileComparison.difference.sizeBytes,
          525000000 - declared.sizeBytes,
        );
        assert.deepEqual(source.hits.slice(beforeWebFile), expectedReads);
        const beforeMcpFile = source.hits.length;
        const mcpFile = (
          await release({
            ...input,
            sessionId: mcp.sessionId,
            compareFileRank: rankA,
          })
        ).structuredContent;
        assert.equal(mcpFile.fileComparison.status, "observed");
        assert.deepEqual(
          mcpFile.fileComparison.file,
          webFile.fileComparison.file,
        );
        assert.deepEqual(
          mcpFile.fileComparison.difference,
          webFile.fileComparison.difference,
        );
        assert.equal(
          mcpFile.fileComparison.candidate.decision,
          mcp.rows.find((row) => row.rank === rankA).decision,
        );
        assert.deepEqual(source.hits.slice(beforeMcpFile), expectedReads);
        assert.equal(feed.stats().searches, feedBeforeFile);
        assert.doesNotMatch(
          JSON.stringify(mcpFile),
          /Fictional-metadata-only|fictional-series|fictional-movie/u,
        );
        const beforeQualityFile = source.hits.length;
        const qualityFileResponse = await fetch(
          draftPath + "/private-quality-profiles",
          { cookie, csrf: list.csrf, json: assessmentInput },
        );
        assert.equal(qualityFileResponse.status, 200);
        const qualityFile = await qualityFileResponse.json();
        assert.equal(qualityFile.compliance, "declared-file-axes");
        assert.equal(qualityFile.assessment.profileId, profileId);
        assert.equal(qualityFile.assessment.file.state, "observed");
        assert.deepEqual(
          qualityFile.assessment.file.file,
          webFile.fileComparison.file,
        );
        assert.ok(
          ["allowed", "not-allowed"].includes(
            qualityFile.assessment.axes.qualityAllowed,
          ),
        );
        const mcpQualityFile = await client.callTool({
          name: "read_local_arr_quality_profiles",
          arguments: assessmentInput,
        });
        assert.notEqual(mcpQualityFile.isError, true);
        assert.deepEqual(mcpQualityFile.structuredContent, {
          ...qualityFile,
          observedAt: mcpQualityFile.structuredContent.observedAt,
        });
        assert.deepEqual(
          source.hits.slice(beforeQualityFile),
          Array.from({ length: 2 }, () => [
            "/api/v3/system/status",
            ...mediaReads,
            "/api/v3/qualityprofile",
            filePath,
            "/api/v3/qualityprofile",
            ...mediaReads,
          ]).flat(),
        );
        assert.equal(feed.stats().searches, feedBeforeFile);
        assert.doesNotMatch(
          JSON.stringify(qualityFile),
          /Fictional-metadata-only|fictional-series|fictional-movie/u,
        );
        process.stdout.write(
          "Verified exact assigned native quality profile and declared file through Web and OAuth MCP: " +
            kind +
            ", no-file then known quality axes, no search or disk check.\n",
        );
        process.stdout.write(
          "Verified current native file comparison for " +
            kind +
            " through Web and OAuth MCP: no-file then declared metadata, signed difference, exact repeated pointer, no new release search or disk read.\n",
        );
        if (kind === "sonarr") {
          // The episode catalogue/file-filter journey is independent of the
          // completed release comparison; obtain fresh same-source consent before it.
          token = await obtainToken([source.saved.id]);
          const seriesId = source.target.seriesId;
          const report = await read("sonarr");
          const selection = report.episodeSelections[seriesId];
          assert.match(selection, /^\d{13}[.][a-f0-9]{64}$/u);
          const detailsPath =
            "/api/v3/episode?seriesId=" + seriesId + "&includeEpisodeFile=true";
          const beforeEpisodeWeb = source.hits.length;
          const detail = await fetch(draftPath + "/private-episodes", {
            cookie,
            csrf: list.csrf,
            json: {
              draftId: source.saved.id,
              seriesId,
              selection,
              includeFileDetails: true,
            },
          });
          assert.equal(detail.status, 200);
          const observed = await detail.json();
          assert.equal(observed.state, "available");
          const fileEpisode = observed.episodes.find(
            (row) => row.hasFile === true,
          );
          assert.equal(fileEpisode.declaredFile.sizeBytes, declared.sizeBytes);
          assert.equal(fileEpisode.declaredFile.technical.videoCodec, "hevc");
          assert.deepEqual(fileEpisode.declaredFile.audioSummary, {
            codec: "dts",
            channels: 5.1,
            streamCount: 2,
            languages: ["fra", "eng"],
          });
          assert.equal(fileEpisode.declaredFile.technical.audioTracks, null);
          assert.equal(
            source.hits
              .slice(beforeEpisodeWeb)
              .filter((path) => path === detailsPath).length,
            1,
          );
          const seriesPage = await client.callTool({
            name: "read_local_arr_catalogue_page",
            arguments: {
              source: source.saved.id,
              includeEpisodeRefs: true,
              includeNativeIds: true,
              page: 1,
            },
          });
          assert.notEqual(seriesPage.isError, true);
          const episodeRef = seriesPage.structuredContent.rows.find(
            (row) => row.nativeId === seriesId,
          )?.episodeRef;
          assert.match(episodeRef, /^eps_[A-Za-z0-9_-]{43}$/u);
          const beforeEpisodeMcp = source.hits.length;
          const filtered = await client.callTool({
            name: "list_local_sonarr_episodes",
            arguments: {
              source: source.saved.id,
              episodeRef,
              includeFileDetails: true,
              includeFileStatistics: true,
              includeDiagnostics: true,
              fileFilter: {
                videoCodec: "hevc",
                reportedAudioCodec: "dts",
                reportedAudioLanguage: "fra",
                fileQualityId: 3,
                subtitleLanguage: "fra",
              },
            },
          });
          assert.notEqual(filtered.isError, true);
          assert.equal(filtered.structuredContent.totalMatches, 1);
          assert.ok(
            Number.isSafeInteger(
              filtered.structuredContent.diagnosticsObservedAtMs,
            ),
          );
          const seasonDiagnostic =
            filtered.structuredContent.diagnosticSeasonSummary;
          assert.equal(
            seasonDiagnostic.reduce((n, s) => n + s.total, 0),
            observed.episodes.length,
          );
          for (const s of seasonDiagnostic) {
            assert.equal(
              s.total,
              s.monitored + s.unmonitored + s.monitoringUnknown,
            );
            const c = observed.seasonCoverage.find(
              (v) => v.seasonNumber === s.seasonNumber,
            );
            assert.equal(
              s.pastWithoutFile.monitored +
                s.pastWithoutFile.unmonitored +
                s.pastWithoutFile.monitoringUnknown,
              c.noFileAired,
            );
          }
          const episodeDiagnostic =
            filtered.structuredContent.rows[0].diagnostic;
          assert.equal(episodeDiagnostic.basis, "exact-episode-declarations");
          assert.deepEqual(episodeDiagnostic.findings[0], {
            code: "file-reported",
            certainty: "reported",
            severity: "information",
            recommendation: "none",
          });
          assert.deepEqual(episodeDiagnostic.limitations, [
            "no-effective-monitoring-or-profile-proof",
            "no-causal-download-or-disk-proof",
          ]);

          assert.deepEqual(
            filtered.structuredContent.fileStatistics.distributions
              .reportedAudioLanguages.buckets,
            [
              { value: "eng", count: 1 },
              { value: "fra", count: 1 },
            ],
          );
          assert.equal(
            filtered.structuredContent.fileStatistics.distributions
              .trackAudioLanguages.unknownEpisodes,
            1,
          );
          assert.deepEqual(
            filtered.structuredContent.rows[0].declaredFile,
            fileEpisode.declaredFile,
          );
          assert.equal(
            source.hits
              .slice(beforeEpisodeMcp)
              .filter((path) => path === detailsPath).length,
            1,
          );
          assert.doesNotMatch(
            JSON.stringify([observed, filtered.structuredContent]),
            /Fictional-metadata-only|fictional-series|episodeFileId/u,
          );
          assert.equal(feed.stats().searches, feedBeforeFile);
          process.stdout.write(
            "Verified exact native Sonarr episode-file declarations and flat-audio filtering through approved Web and OAuth MCP; one embedded-file GET per read, no paths or disk verification.\n",
          );
        }
      } finally {
        await client.close();
      }
      assert.equal(feed.stats().downloads, 0);
      assert.equal(feed.stats().refused, 0);
    }
    process.stdout.write(
      "Verified positive native private release observations via Web and OAuth MCP: exact metadata, packs, signed comparison, crossed scopes refused, cached pages without fresh reads, no download.\n",
    );
    // Explicit activation mode is separate from the disabled-draft trial.
    await stopChild(child);
    child = undefined;
    fetch = await start(true, "setup");
    async function freshLogin() {
      const remaining = (step + 1) * 30000 + 250 - Date.now();
      if (remaining > 0)
        await new Promise((resolve) =>
          globalThis.setTimeout(resolve, remaining),
        );
      ({ cookie, step } = await login(fetch));
      list = await (await fetch(draftPath, { cookie })).json();
      assert.equal(list.activeConnectionsAvailable, true);
    }
    await freshLogin();
    async function active(input) {
      const response = await fetch("/api/v1/local/active-arr-connections", {
        cookie,
        csrf: list.csrf,
        json: input,
      });
      assert.equal(response.status, 200);
      const raw = await response.text();
      assert.ok(Object.values(natives).every(({ key }) => !raw.includes(key)));
      return JSON.parse(raw);
    }
    const layoutHits = Object.values(sources).map(
      (source) => source.hits.length,
    );
    const initialDashboard = await active({ action: "dashboard-layout-read" });
    assert.equal(initialDashboard.result.layout.version, 0);
    const dashboardWidgets = initialDashboard.result.layout.widgets.map(
      (v) => ({ ...v }),
    );
    [dashboardWidgets[0], dashboardWidgets[1]] = [
      dashboardWidgets[1],
      dashboardWidgets[0],
    ];
    dashboardWidgets[0].visible = false;
    const savedDashboard = await active({
      action: "dashboard-layout-save",
      expectedVersion: 0,
      widgets: dashboardWidgets,
    });
    assert.equal(savedDashboard.result.layout.version, 1);
    assert.deepEqual(
      (await active({ action: "list" })).dashboardLayout,
      savedDashboard.result.layout,
    );
    assert.deepEqual(
      Object.values(sources).map((source) => source.hits.length),
      layoutHits,
    );
    {
      assert.equal((await fetch("/metrics")).status, 401);
      assert.equal((await fetch("/metrics", { cookie })).status, 401);
      assert.equal(
        (await fetch("/metrics", { bearer: "not-the-metrics-token" })).status,
        401,
      );
      const metrics = await fetch("/metrics", { bearer: metricsToken });
      assert.equal(metrics.status, 200);
      assert.match(metrics.headers.get("cache-control"), /no-store/u);
      const metricText = await metrics.text();
      assert.match(metricText, /arrpilot_database_allocated_bytes [0-9]+/u);
      assert.match(metricText, /arrpilot_sources\{state="unknown"\} [0-9]+/u);
      assert.ok(!metricText.includes(metricsToken));
      assert.ok(
        Object.values(natives).every(({ key }) => !metricText.includes(key)),
      );
      assert.doesNotMatch(metricText, /actorId|databaseFile|baseUrl|apiKey/);
      process.stdout.write(
        "Verified protected local Prometheus metrics; independent token, disabled by default, fixed aggregate labels only.\n",
      );
      const noSession = await fetch("/health/details");
      assert.equal(noSession.status, 401);
      const system = await active({ action: "system-health" });
      assert.equal(system.state, "system-health");
      assert.equal(system.result.database.journalMode, "wal");
      assert.equal(system.result.runtime.backupStatus, "unknown");
      const details = await fetch("/health/details", { cookie });
      assert.equal(details.status, 200);
      const raw = await details.text();
      assert.ok(Object.values(natives).every(({ key }) => !raw.includes(key)));
      const report = JSON.parse(raw);
      assert.equal(report.database.journalMode, "wal");
      assert.equal(report.sources.enabled, system.result.sources.enabled);
      assert.ok(report.process.uptimeSeconds >= 0);
      assert.doesNotMatch(raw, /baseUrl|apiKey|envelope|databaseFile|actorId/);
      process.stdout.write(
        "Verified authenticated system health exposes only aggregate runtime and SQLite evidence, public details denied.\n",
      );
    }
    async function personalPreference(
      action,
      source,
      target,
      extra = {},
      expectedStatus = 200,
    ) {
      const response = await fetch("/api/v1/local/personal-media-preference", {
        cookie,
        csrf: list.csrf,
        json: { action, source, target, ...extra },
      });
      assert.equal(response.status, expectedStatus);
      if (expectedStatus !== 200) return;
      const body = await response.text();
      assert.ok(Object.values(natives).every(({ key }) => !body.includes(key)));
      return JSON.parse(body);
    }
    async function activeReview(id, review, query, expectedStatus = 200) {
      const response = await fetch("/api/v1/local/active-arr-review", {
        cookie,
        csrf: list.csrf,
        json: { action: "review", draftId: id, review, query },
      });
      assert.equal(response.status, expectedStatus);
      if (expectedStatus !== 200) return;
      const body = await response.text();
      assert.ok(Object.values(natives).every(({ key }) => !body.includes(key)));
      return JSON.parse(body);
    }
    for (const kind of Object.keys(apis)) {
      const source = sources[kind],
        id = source.saved.id,
        before = source.hits.length;
      const check = await active({ action: "test", draftId: id });
      assert.equal(check.state, "tested");
      assert.deepEqual(source.hits.slice(before), [
        "/api/v3/system/status",
        "/api/v3/qualityprofile",
        "/api/v3/rootfolder",
      ]);
      assert.equal(
        (await active({ action: "activate", draftId: id, proof: check.proof }))
          .state,
        "activated",
      );
      assert.deepEqual(source.hits.slice(before + 3), [
        "/api/v3/system/status",
        "/api/v3/qualityprofile",
        "/api/v3/rootfolder",
      ]);
      assert.equal(
        (await active({ action: "activate", draftId: id, proof: check.proof }))
          .state,
        "stale",
      );
      const result = await active({ action: "read", draftId: id });
      assert.equal(result.state, "available");
      assert.equal(result.kind, kind);
      assert.equal(
        result.library[apis[kind] === "series" ? "series" : "movies"].length,
        source.expected[apis[kind] === "series" ? "series" : "movies"].length,
      );
      assert.equal((await read(kind)).state, "draft-changed");
      const beforePreference = source.hits.length;
      const initialPreference = await personalPreference(
        "preference-read",
        id,
        source.target,
      );
      assert.equal(initialPreference.state, "visible");
      assert.deepEqual(initialPreference.target, source.target);
      assert.equal(initialPreference.preference.version, 0);
      assert.equal(initialPreference.canEdit, true);
      const savedPreference = await personalPreference(
        "preference-save",
        id,
        source.target,
        {
          expectedVersion: 0,
          preference: {
            priority: "high",
            exclusion: "ignored",
            untilMs: null,
            reason: "Fixture private preference",
          },
        },
      );
      assert.equal(savedPreference.state, "saved");
      assert.equal(savedPreference.preference.version, 1);
      assert.equal(savedPreference.preference.effectiveExclusion, "ignored");
      assert.equal(savedPreference.effect, "personal-local-only");
      const conflict = await personalPreference(
        "preference-save",
        id,
        source.target,
        {
          expectedVersion: 0,
          preference: {
            priority: "low",
            exclusion: "none",
            untilMs: null,
            reason: null,
          },
        },
      );
      assert.equal(conflict.state, "conflict");
      const targetRead =
        kind === "sonarr"
          ? "/api/v3/episode?seriesId=" + source.target.seriesId
          : "/api/v3/movie/" + source.target.movieId;
      assert.deepEqual(
        source.hits.slice(beforePreference),
        Array.from({ length: 3 }, () => [
          "/api/v3/system/status",
          targetRead,
        ]).flat(),
      );
    }
    const enabled = await active({ action: "list" });
    assert.equal(enabled.state, "listed");
    assert.equal(enabled.items.length, 2);
    assert.ok(enabled.items.every((item) => item.state === "active-read-only"));
    await stopChild(child);
    child = undefined;
    // Seed fictional, terminal receipts only in the isolated local fixture
    // while no process owns its startup lease. No native command is sent.
    const fixtureReceipts = new Map(),
      fixtureDownloadIncidents = new Map();
    const ledgerDb = new DatabaseSync(f.file);
    try {
      ledgerDb.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      for (const kind of Object.keys(apis)) {
        const source = sources[kind];
        const id = randomUUID(),
          target = source.target,
          t = Date.now() - 1000;
        const movie = kind === "radarr";
        ledgerDb
          .prepare(
            `INSERT INTO arr_command_intents (id,creator_id,instance_id,operation,channel,target_kind,media_id,item_id,tmdb_id,season_number,episode_number,state,reason,created_at_ms,updated_at_ms,claim_digest,dispatch_admitted_at_ms,native_command_id,source_activation_id)
        VALUES (?,?,?,'targeted-search','web',?,?,?,?,?,?,'accepted','adapter-accepted',?,?,?,?,?,?)`,
          )
          .run(
            id,
            f.adminId,
            source.saved.id,
            target.kind,
            movie ? target.movieId : target.seriesId,
            movie ? target.movieId : target.episodeId,
            movie ? target.tmdbId : null,
            movie ? null : target.seasonNumber,
            movie ? null : target.episodeNumber,
            t,
            t + 2,
            "b".repeat(64),
            t + 1,
            901,
            ledgerDb
              .prepare(
                "SELECT activation_id FROM arr_instance_connections WHERE instance_id=?",
              )
              .get(source.saved.id).activation_id,
          );
        source.allowCommandStatus(new Date(t + 1).toISOString());
        for (const [offset, state, reason, origin] of [
          [0, "reserved", "confirmed-intent", "actor"],
          [1, "dispatching", "dispatch-intent", "actor"],
          [2, "accepted", "adapter-accepted", "adapter"],
        ])
          ledgerDb
            .prepare(
              "INSERT INTO arr_command_events (command_id,observed_at_ms,state,reason,origin) VALUES (?,?,?,?,?)",
            )
            .run(id, t + offset, state, reason, origin);
        fixtureReceipts.set(source.saved.id, id);
        // Synthetic aggregate condition episode only: no native transfer or
        // health/download observation is fabricated by the adapter.
        const incidentId = randomUUID();
        const activation = ledgerDb
          .prepare(
            "SELECT activation_id FROM arr_instance_connections WHERE instance_id=?",
          )
          .get(source.saved.id).activation_id;
        ledgerDb
          .prepare(
            "INSERT INTO arr_download_incidents(id,instance_id,activation_id,code,opened_at_ms,last_seen_ms,last_observed_count) VALUES(?,?,?,'download-queue-blocked',?,?,2)",
          )
          .run(incidentId, source.saved.id, activation, t, t);
        fixtureDownloadIncidents.set(source.saved.id, incidentId);
      }
      ledgerDb.exec("COMMIT");
    } finally {
      ledgerDb.close();
    }
    fetch = await start(true, "trial");
    await freshLogin();
    const persistedLayoutHits = Object.values(sources).map(
      (source) => source.hits.length,
    );
    assert.deepEqual(
      (await active({ action: "dashboard-layout-read" })).result.layout,
      savedDashboard.result.layout,
    );
    const resetDashboard = await active({
      action: "dashboard-layout-reset",
      expectedVersion: 1,
    });
    assert.equal(resetDashboard.result.layout.version, 2);
    assert.deepEqual(
      resetDashboard.result.layout.widgets,
      initialDashboard.result.layout.widgets,
    );
    assert.deepEqual(
      Object.values(sources).map((source) => source.hits.length),
      persistedLayoutHits,
    );
    const activeSourceIds = Object.values(sources).map(
      (source) => source.saved.id,
    );
    let token = await obtainToken(activeSourceIds);
    const activeClient = new Client({
      name: clientId,
      version: "1.0.0",
    });
    try {
      await activeClient.connect(
        new StreamableHTTPClientTransport(resource, {
          authProvider: { token: async () => token },
        }),
      );
      // The existing library:read grant is not expanded to personal preferences.
      const activeTools = await activeClient.listTools();
      assert.ok(
        !activeTools.tools.some((t) =>
          [
            "read_local_arr_personal_preference",
            "get_personal_calendar",
            "get_watch_calendar",
            "list_calendar_subscriptions",
            "create_calendar_subscription",
            "revoke_calendar_subscription",
          ].includes(t.name),
        ),
      );
      for (const name of [
        "get_scheduler_status",
        "get_maintenance_windows",
        "get_instance_health",
        "get_instance_uptime",
        "get_instance_performance",
        "get_supervision_history",
        "get_active_health_alerts",
        "get_service_versions",
        "get_available_updates",
        "get_version_compatibility",
        "get_notifications",
        "get_calendar_changes",
        "get_grouped_calendar",
        "get_daily_digest",
        "get_weekly_digest",
        "get_notification_preferences",
        "get_download_observations",
        "get_library_growth",
        "get_recently_added",
        "get_recently_imported",
        "get_media_versions",
        "get_library_statistics",
        "get_library_storage",
        "search_library",
        "list_library_movies",
        "list_library_series",
        "export_library",
        "diagnose_instance",
        "list_source_incidents",
        "diagnose_media",
        "diagnose_quality",
        "diagnose_instances",
        "get_diagnostic_report",
        "diagnose_download",
      ]) {
        const tool = activeTools.tools.find((t) => t.name === name);
        assert.equal(tool?.annotations?.readOnlyHint, true);
      }
      const personalTool = "read_local_arr_personal_preference";
      const chosen = sources.sonarr,
        other = sources.radarr;
      assert.ok(
        !activeTools.tools.some(
          (t) =>
            t.name === "get_arrpilot_health" || t.name === "get_system_health",
        ),
      );
      const diagnosticSources = [chosen.saved.id, other.saved.id];
      const hitsBeforeGroup = [chosen.hits.length, other.hits.length];
      const group = await activeClient.callTool({
        name: "diagnose_instances",
        arguments: { sources: diagnosticSources },
      });
      assert.notEqual(group.isError, true);
      assert.equal(group.structuredContent.observedSources, 2);
      assert.equal(group.structuredContent.partialSources, 2);
      assert.deepEqual(
        group.structuredContent.sources.map((s) => s.source),
        diagnosticSources,
      );
      assert.ok(
        group.structuredContent.sources.every(
          (s) => s.result.observedAtMs === group.structuredContent.observedAtMs,
        ),
      );
      const webGroup = await active({
        action: "source-diagnostics-group",
        sources: diagnosticSources,
      });
      assert.equal(webGroup.state, "source-diagnostics-group");
      assert.equal(webGroup.result.observedSources, 2);
      assert.deepEqual(
        [chosen.hits.length, other.hits.length],
        hitsBeforeGroup,
      );
      const foreignDiagnosticSource =
        "arr-00000000-0000-0000-0000-000000000099";
      const expandedGroup = await activeClient.callTool({
        name: "diagnose_instances",
        arguments: { sources: [...diagnosticSources, foreignDiagnosticSource] },
      });
      assert.notEqual(expandedGroup.isError, true);
      assert.equal(expandedGroup.structuredContent.observedSources, 2);
      assert.equal(expandedGroup.structuredContent.unavailableSources, 1);
      assert.equal(
        expandedGroup.structuredContent.basis,
        "selected-sources-same-stored-snapshot",
      );
      assert.deepEqual(expandedGroup.structuredContent.sources[2], {
        source: foreignDiagnosticSource,
        state: "unavailable",
      });
      assert.deepEqual(
        [chosen.hits.length, other.hits.length],
        hitsBeforeGroup,
      );
      const overview = await activeClient.callTool({
        name: "get_library_summary",
        arguments: { sources: diagnosticSources },
      });
      assert.equal(overview.structuredContent.observedSources, 2);
      assert.equal(overview.structuredContent.observedCopies, 2);
      assert.equal(overview.structuredContent.knownDistinctWorks, 2);
      assert.equal(overview.structuredContent.multiSourceDuplicateWorks, 0);
      assert.equal(overview.structuredContent.physicalStorageTotal, null);
      token = await obtainToken(activeSourceIds);
      const filmCopy = await activeClient.callTool({
        name: "get_media_versions",
        arguments: {
          sources: diagnosticSources,
          kind: "film",
          canonicalId: other.target.tmdbId,
          page: 1,
        },
      });
      assert.notEqual(filmCopy.isError, true);
      assert.equal(filmCopy.structuredContent.total, 1);
      assert.equal(filmCopy.structuredContent.rows[0].source, other.saved.id);
      assert.equal(
        filmCopy.structuredContent.rows[0].nativeId,
        other.target.movieId,
      );
      assert.equal(
        filmCopy.structuredContent.sources[0].state,
        "not-applicable",
      );
      assert.equal(
        filmCopy.structuredContent.physicalFileEvidence,
        "not-checked",
      );
      const webCopies = await active({
        action: "library-media-versions",
        sources: diagnosticSources,
        kind: "film",
        canonicalId: other.target.tmdbId,
        page: 1,
      });
      assert.equal(webCopies.state, "library-media-versions");
      assert.equal(
        webCopies.result.rows[0].nativeId,
        filmCopy.structuredContent.rows[0].nativeId,
      );
      const metrics = await activeClient.callTool({
        name: "get_library_storage",
        arguments: { sources: diagnosticSources },
      });
      assert.notEqual(metrics.isError, true);
      assert.equal(metrics.structuredContent.view, "storage");
      assert.equal(metrics.structuredContent.physicalStorageTotal, null);
      assert.equal(metrics.structuredContent.sources.length, 2);
      token = await obtainToken(activeSourceIds);
      const searchQuery = {
        sources: diagnosticSources,
        kind: "film",
        filters: { title: other.expected.movies[0].title },
        pageSize: 20,
      };
      const search = await activeClient.callTool({
        name: "search_library",
        arguments: searchQuery,
      });
      assert.notEqual(search.isError, true);
      assert.equal(search.structuredContent.total, 1);
      assert.equal(
        search.structuredContent.rows[0].nativeId,
        other.target.movieId,
      );
      assert.equal(search.structuredContent.rows[0].source, other.saved.id);
      assert.equal(search.structuredContent.sources[0].otherKind, 1);
      assert.equal(
        search.structuredContent.physicalFileEvidence,
        "not-checked",
      );
      const webSearch = await active({
        action: "library-search",
        query: searchQuery,
      });
      assert.equal(webSearch.state, "library-search");
      assert.deepEqual(webSearch.result.rows, search.structuredContent.rows);
      const nativeCsv = await activeClient.callTool({
        name: "export_library",
        arguments: { ...searchQuery, format: "csv" },
      });
      assert.notEqual(nativeCsv.isError, true);
      assert.equal(nativeCsv.structuredContent.format, "csv");
      assert.equal(nativeCsv.structuredContent.rowCount, 1);
      assert.ok(
        nativeCsv.structuredContent.csv.includes(
          other.expected.movies[0].title,
        ),
      );
      const webCsv = await active({
        action: "library-search",
        query: searchQuery,
        exportFormat: "csv",
      });
      assert.equal(webCsv.state, "library-search");
      assert.equal(webCsv.exported.rowCount, 1);
      assert.ok(webCsv.exported.csv.includes(other.expected.movies[0].title));
      assert.deepEqual(webCsv.result.rows, search.structuredContent.rows);
      const seriesQuery = {
        sources: [chosen.saved.id],
        kind: "series",
        filters: { title: chosen.expected.series[0].title },
      };
      const nativeSeries = await activeClient.callTool({
        name: "search_library",
        arguments: seriesQuery,
      });
      assert.notEqual(nativeSeries.isError, true);
      assert.equal(nativeSeries.structuredContent.total, 1);
      const seriesRow = nativeSeries.structuredContent.rows[0];
      // The pinned fixture's native statistics/season declarations may be
      // incomplete; compare only the explicit count evidence, never infer a season.
      const total = seriesRow.seriesStructure?.declaredTotalEpisodes ?? null;
      const files = seriesRow.declaredEpisodeFiles;
      const coverage =
        total === null || files === null || files > total
          ? "unknown"
          : total === 0
            ? "empty"
            : total === files
              ? "equal"
              : "below";
      assert.equal(seriesRow.declaredSeriesCoverage ?? "unknown", coverage);
      const filteredSeries = await activeClient.callTool({
        name: "search_library",
        arguments: {
          ...seriesQuery,
          filters: { ...seriesQuery.filters, declaredSeriesCoverage: coverage },
        },
      });
      assert.notEqual(filteredSeries.isError, true);
      assert.equal(filteredSeries.structuredContent.total, 1);
      assert.equal(
        filteredSeries.structuredContent.rows[0].nativeId,
        seriesRow.nativeId,
      );
      const overviewWeb = await active({
        action: "library-overview",
        sources: diagnosticSources,
        page: 1,
        filterKind: "all",
        duplicatesOnly: true,
      });
      assert.equal(overviewWeb.result.total, 0);
      assert.equal(overviewWeb.result.knownDistinctWorks, 2);
      // Compare fresh per-source declared distributions, no real file inspection.
      token = await obtainToken(activeSourceIds);
      const nativeMetrics = await activeClient.callTool({
        name: "get_library_statistics",
        arguments: { sources: diagnosticSources },
      });
      assert.notEqual(nativeMetrics.isError, true);
      assert.equal(nativeMetrics.structuredContent.physicalStorageTotal, null);
      for (const entry of nativeMetrics.structuredContent.sources) {
        assert.equal(entry.state, "observed");
        const stats = entry.statistics;
        assert.equal(
          stats.runtime.buckets.reduce(
            (n, b) => n + b.count,
            stats.runtime.unknownTitles,
          ),
          stats.titles,
        );
        if (stats.kind === "sonarr") {
          assert.equal(stats.seriesStructure.declaredCoverage[coverage], 1);
          assert.equal(
            stats.seriesStructure.episodeDeclarations.declaredCount,
            total === null ? null : String(total),
          );
        } else {
          assert.equal(
            Object.values(stats.quality.scoreSigns).reduce((a, b) => a + b, 0),
            stats.files.reported,
          );
          assert.equal(
            stats.quality.qualityIds.taggedFiles +
              stats.quality.qualityIds.unknownFiles,
            stats.files.reported,
          );
          for (const [key, d] of Object.entries(stats.technical)) {
            if (key !== "basis")
              assert.equal(
                d.taggedFiles + d.emptyFiles + d.unknownFiles,
                stats.files.reported,
              );
          }
        }
        const webStats = await active({
          action: "library-statistics",
          draftId: entry.source,
        });
        assert.equal(webStats.state, "library-statistics");
        assert.deepEqual(webStats.result.runtime, stats.runtime);
        if (stats.kind === "radarr") {
          assert.deepEqual(webStats.result.technical, stats.technical);
          assert.deepEqual(webStats.result.quality, stats.quality);
        } else
          assert.deepEqual(
            webStats.result.seriesStructure,
            stats.seriesStructure,
          );
      }
      // Fresh native catalogues: addition dates are distinct from the native history pages.
      token = await obtainToken(activeSourceIds);
      for (const kind of ["sonarr", "radarr"]) {
        const source = sources[kind];
        const id = source.saved.id;
        const beforeActivity = source.hits.length;
        const additions = await activeClient.callTool({
          name: "get_recently_added",
          arguments: { source: id, days: 90, page: 1 },
        });
        assert.notEqual(additions.isError, true);
        const a = additions.structuredContent;
        assert.equal(a.source, id);
        assert.equal(a.kind, kind);
        assert.equal(a.basis, "native-catalogue-registration-dates");
        assert.equal(a.observedCopies, 1);
        assert.equal(
          a.total + a.unknownDates + a.futureDates + a.olderDates,
          a.observedCopies,
        );
        assert.deepEqual(source.hits.slice(beforeActivity), [
          "/api/v3/system/status",
          "/api/v3/" + apis[kind],
        ]);
        const webAdded = await active({
          action: "library-recently-added",
          source: id,
          days: 90,
          page: 1,
        });
        assert.equal(webAdded.state, "library-recently-added");
        assert.equal(webAdded.result.observedCopies, a.observedCopies);
        assert.equal(webAdded.result.total, a.total);
        // The relay allows only these explicit native event-filter paths.
        for (const event of ["import-recorded", "folder-import-recorded"]) {
          const expectedPath = source.allowImportHistory(event);
          const beforeImport = source.hits.length;
          const imported = await activeClient.callTool({
            name: "get_recently_imported",
            arguments: { source: id, event, page: 1 },
          });
          assert.notEqual(imported.isError, true);
          assert.equal(imported.structuredContent.state, "observed");
          assert.deepEqual(imported.structuredContent.appliedFilters, {
            event,
          });
          assert.ok(
            imported.structuredContent.rows.every((row) => row.event === event),
          );
          assert.ok(source.hits.slice(beforeImport).includes(expectedPath));
        }
      }
      const supervisedToken = await obtainToken(
        [chosen.saved.id],
        false,
        false,
        true,
      );
      const supervisionClient = new Client({
        name: clientId,
        version: "1.0.0",
      });
      try {
        await supervisionClient.connect(
          new StreamableHTTPClientTransport(resource, {
            authProvider: { token: async () => supervisedToken },
          }),
        );
        const tools = await supervisionClient.listTools();
        for (const name of [
          "get_system_health",
          "get_arrpilot_health",
          "get_supervision_report",
          "get_backup_status",
        ])
          assert.equal(
            tools.tools.find((t) => t.name === name)?.annotations?.readOnlyHint,
            true,
          );
        assert.ok(
          !tools.tools.some(
            (t) => t.name === "read_local_arr_personal_preference",
          ),
        );
        const raw = await supervisionClient.callTool({
          name: "get_arrpilot_health",
          arguments: {},
        });
        assert.notEqual(raw.isError, true);
        assert.equal(raw.structuredContent.database.journalMode, "wal");
        assert.equal(raw.structuredContent.sources.enabled, 2);
        assert.equal(raw.structuredContent.runtime.backupStatus, "unknown");
        const backup = await supervisionClient.callTool({
          name: "get_backup_status",
          arguments: {},
        });
        assert.notEqual(backup.isError, true);
        assert.deepEqual(backup.structuredContent, {
          enabled: false,
          state: "unknown",
        });
        const systemNotifications = await supervisionClient.callTool({
          name: "get_supervision_notifications",
          arguments: {},
        });
        assert.notEqual(systemNotifications.isError, true);
        assert.equal(systemNotifications.structuredContent.unread, 0);

        assert.doesNotMatch(
          JSON.stringify(raw.structuredContent),
          /baseUrl|apiKey|actorId|databaseFile/,
        );
        assert.equal(
          (
            await supervisionClient.callTool({
              name: "read_local_arr_catalogue_page",
              arguments: { source: other.saved.id, page: 1 },
            })
          ).isError,
          true,
        );
        const stats = await supervisionClient.callTool({
          name: "get_mcp_statistics",
          arguments: { days: 1 },
        });
        assert.notEqual(stats.isError, true);
        assert.equal(
          stats.structuredContent.basis,
          "executed-tool-callbacks-only",
        );
        assert.ok(stats.structuredContent.summary.calls > 0);
        assert.ok(
          stats.structuredContent.tools.some(
            (t) => t.key === "get_arrpilot_health" && t.calls >= 1,
          ),
        );
        assert.ok(
          stats.structuredContent.clients.some((t) => t.key === clientId),
        );
        assert.doesNotMatch(
          JSON.stringify(stats.structuredContent),
          /baseUrl|apiKey|token|metadata|arguments|output/,
        );
        const metricsAfter = await fetch("/metrics", { bearer: metricsToken });
        assert.equal(metricsAfter.status, 200);
        const metricsAfterText = await metricsAfter.text();
        assert.ok(
          Number(
            /^arrpilot_mcp_callbacks_today ([0-9]+)$/mu.exec(
              metricsAfterText,
            )?.[1],
          ) >= stats.structuredContent.summary.calls,
        );
        const webStatistics = await active({
          action: "system-mcp-statistics",
          days: 1,
        });
        assert.equal(webStatistics.state, "system-mcp-statistics");
        assert.ok(
          webStatistics.result.summary.calls >=
            stats.structuredContent.summary.calls,
        );
        process.stdout.write(
          "Verified explicitly approved supervision:read scope exposes only global aggregate, library-only token and unselected source denied.\n",
        );
      } finally {
        await supervisionClient.close();
      }
      const preferenceToken = await obtainToken([chosen.saved.id], true);
      const preferenceClient = new Client({ name: clientId, version: "1.0.0" });
      try {
        await preferenceClient.connect(
          new StreamableHTTPClientTransport(resource, {
            authProvider: { token: async () => preferenceToken },
          }),
        );
        const tools = await preferenceClient.listTools();
        assert.ok(tools.tools.some((t) => t.name === personalTool));
        for (const name of [
          "get_personal_calendar",
          "get_watch_calendar",
          "list_calendar_subscriptions",
        ]) {
          const tool = tools.tools.find((t) => t.name === name);
          assert.equal(tool?.annotations?.readOnlyHint, true);
        }
        assert.ok(
          !tools.tools.some((t) =>
            [
              "create_calendar_subscription",
              "revoke_calendar_subscription",
            ].includes(t.name),
          ),
        );
        assert.ok(tools.tools.some((t) => t.name === "get_media_preferences"));
        assert.ok(
          tools.tools.some((t) => t.name === "get_recommendation_candidates"),
        );
        assert.ok(
          !tools.tools.some((t) => t.name === "update_media_preferences"),
        );
        const tasteBeforeHits = chosen.hits.length;
        const taste = await preferenceClient.callTool({
          name: "get_media_preferences",
          arguments: { source: chosen.saved.id },
        });
        assert.equal(taste.structuredContent.preference.version, 0);
        assert.equal(taste.structuredContent.canEdit, false);
        assert.equal(chosen.hits.length, tasteBeforeHits);
        const candidates = await preferenceClient.callTool({
          name: "get_recommendation_candidates",
          arguments: { source: chosen.saved.id, fileState: "all" },
        });
        assert.equal(candidates.isError === true, false);
        assert.equal(candidates.structuredContent.source, chosen.saved.id);
        assert.ok(candidates.structuredContent.coverage.observed > 0);
        assert.ok(candidates.structuredContent.rows.length > 0);
        const unselectedTaste = await preferenceClient.callTool({
          name: "get_media_preferences",
          arguments: { source: other.saved.id },
        });
        assert.equal(unselectedTaste.isError, true);

        assert.ok(
          !tools.tools.some(
            (t) => t.name === "write_local_arr_personal_preference",
          ),
        );
        const beforeReadOnly = chosen.hits.length;
        await assert.rejects(
          preferenceClient.callTool({
            name: "write_local_arr_personal_preference",
            arguments: {
              source: chosen.saved.id,
              target: chosen.target,
              expectedVersion: 1,
              preference: {
                priority: "low",
                exclusion: "none",
                untilMs: null,
                reason: null,
              },
            },
          }),
          (error) =>
            error instanceof Error &&
            error.code === -32602 &&
            error.message ===
              "Tool write_local_arr_personal_preference not found",
        );
        assert.equal(chosen.hits.length, beforeReadOnly);
        const beforeSearch = feeds.sonarr.stats().searches;
        const preference = await preferenceClient.callTool({
          name: personalTool,
          arguments: { source: chosen.saved.id, target: chosen.target },
        });
        assert.notEqual(preference.isError, true);
        assert.equal(
          preference.structuredContent.preference.reason,
          "Fixture private preference",
        );
        assert.equal(preference.structuredContent.canEdit, false);
        assert.equal(feeds.sonarr.stats().searches, beforeSearch);
        const before = other.hits.length;
        const hidden = await preferenceClient.callTool({
          name: personalTool,
          arguments: { source: other.saved.id, target: other.target },
        });
        assert.equal(hidden.isError, true);
        assert.equal(other.hits.length, before);
        // An unregistered tool is a JSON-RPC protocol error, not a tool
        // result. Require the exact legacy-scope refusal, not any exception.
        const beforeLegacy = chosen.hits.length;
        await assert.rejects(
          activeClient.callTool({
            name: personalTool,
            arguments: { source: chosen.saved.id, target: chosen.target },
          }),
          (error) =>
            error instanceof Error &&
            error.code === -32602 &&
            error.message === "Tool " + personalTool + " not found",
        );
        assert.equal(chosen.hits.length, beforeLegacy);
        process.stdout.write(
          "Explicit personal read grant observed its own persisted reason on selected active Sonarr, denied unselected Radarr before contact and kept the legacy grant unchanged.\n",
        );
      } finally {
        await preferenceClient.close();
      }
      const writeTool = "write_local_arr_personal_preference";
      const writerToken = await obtainToken([chosen.saved.id], true, true);
      const writer = new Client({ name: clientId, version: "1.0.0" });
      try {
        await writer.connect(
          new StreamableHTTPClientTransport(resource, {
            authProvider: { token: async () => writerToken },
          }),
        );
        const tools = await writer.listTools();
        assert.ok(tools.tools.some((t) => t.name === writeTool));
        for (const name of [
          "create_calendar_subscription",
          "revoke_calendar_subscription",
        ]) {
          const tool = tools.tools.find((t) => t.name === name);
          assert.equal(tool?.annotations?.readOnlyHint, false);
        }
        assert.ok(
          tools.tools.some((t) => t.name === "update_media_preferences"),
        );
        const beforeDeniedOverview = chosen.hits.length + other.hits.length;
        const deniedOverview = await writer.callTool({
          name: "get_library_summary",
          arguments: { sources: diagnosticSources },
        });
        assert.equal(deniedOverview.isError, true);
        assert.equal(
          chosen.hits.length + other.hits.length,
          beforeDeniedOverview,
        );
        const beforeDeniedVersions = chosen.hits.length + other.hits.length;
        const deniedSearch = await writer.callTool({
          name: "search_library",
          arguments: { sources: diagnosticSources },
        });
        assert.equal(deniedSearch.isError, true);
        assert.equal(
          chosen.hits.length + other.hits.length,
          beforeDeniedVersions,
        );

        const deniedVersions = await writer.callTool({
          name: "get_media_versions",
          arguments: {
            sources: diagnosticSources,
            kind: "film",
            canonicalId: other.target.tmdbId,
          },
        });
        assert.equal(deniedVersions.isError, true);
        const deniedStorage = await writer.callTool({
          name: "get_library_storage",
          arguments: { sources: diagnosticSources },
        });
        assert.equal(deniedStorage.isError, true);
        assert.equal(
          chosen.hits.length + other.hits.length,
          beforeDeniedVersions,
        );
        const beforeDeniedRecent = chosen.hits.length + other.hits.length;
        for (const name of ["get_recently_added", "get_recently_imported"]) {
          const result = await writer.callTool({
            name,
            arguments: { source: other.saved.id },
          });
          assert.equal(result.isError, true);
        }
        assert.equal(
          chosen.hits.length + other.hits.length,
          beforeDeniedRecent,
        );
        const tasteChange = {
          source: chosen.saved.id,
          expectedVersion: 0,
          preference: {
            likedGenres: ["drama"],
            excludedGenres: [],
            minimumRatingTenths: null,
            endedSeriesOnly: false,
          },
          confirmedByUser: true,
        };
        const tasteWriteHits = chosen.hits.length;
        const tasteSaved = await writer.callTool({
          name: "update_media_preferences",
          arguments: tasteChange,
        });
        assert.equal(tasteSaved.structuredContent.state, "saved");
        assert.equal(tasteSaved.structuredContent.preference.version, 1);
        assert.deepEqual(tasteSaved.structuredContent.preference.likedGenres, [
          "drama",
        ]);
        const tasteConflict = await writer.callTool({
          name: "update_media_preferences",
          arguments: tasteChange,
        });
        assert.equal(tasteConflict.structuredContent.state, "conflict");
        assert.equal(chosen.hits.length, tasteWriteHits);
        const webTaste = await active({
          action: "taste-read",
          draftId: other.saved.id,
        });
        assert.equal(webTaste.state, "taste-read");
        assert.deepEqual(
          webTaste.result.preference,
          tasteSaved.structuredContent.preference,
        );
        const unselectedTaste = await writer.callTool({
          name: "update_media_preferences",
          arguments: {
            ...tasteChange,
            source: other.saved.id,
            expectedVersion: 1,
          },
        });
        assert.equal(unselectedTaste.isError, true);

        const listBeforeHits = chosen.hits.length + other.hits.length;
        const createdList = await writer.callTool({
          name: "update_personal_list",
          arguments: {
            source: chosen.saved.id,
            confirmedByUser: true,
            operation: {
              action: "create",
              kind: "favorites",
              name: "Fixture favorites",
            },
          },
        });
        assert.equal(createdList.structuredContent.state, "saved");
        const listId = createdList.structuredContent.list.id;
        const addedList = await writer.callTool({
          name: "update_personal_list",
          arguments: {
            source: chosen.saved.id,
            confirmedByUser: true,
            operation: {
              action: "add-item",
              listId,
              expectedVersion: 1,
              reference: { kind: "film", canonicalId: 1234567 },
              title: null,
            },
          },
        });
        assert.equal(addedList.structuredContent.state, "saved");
        const webList = await active({
          action: "lists-read",
          draftId: other.saved.id,
          operation: { action: "read", listId, page: 1 },
        });
        assert.equal(webList.state, "lists-read");
        assert.equal(webList.result.items[0].canonicalId, 1234567);
        const deniedList = await writer.callTool({
          name: "read_personal_lists",
          arguments: {
            source: other.saved.id,
            operation: { action: "read", listId, page: 1 },
          },
        });
        assert.equal(deniedList.isError, true);
        assert.equal(chosen.hits.length + other.hits.length, listBeforeHits);
        const presence = await writer.callTool({
          name: "check_personal_list_presence",
          arguments: { source: chosen.saved.id, listId, page: 1 },
        });
        assert.equal(presence.structuredContent.rows[0].state, "other-kind");
        assert.ok(chosen.hits.length + other.hits.length > listBeforeHits);
        const afterListPresenceHits = chosen.hits.length + other.hits.length;
        const deniedPresence = await writer.callTool({
          name: "check_personal_list_presence",
          arguments: { source: other.saved.id, listId, page: 1 },
        });
        assert.equal(deniedPresence.isError, true);
        const deletedList = await active({
          action: "lists-save",
          draftId: other.saved.id,
          confirmedByUser: true,
          operation: { action: "delete", listId, expectedVersion: 2 },
        });
        assert.equal(deletedList.result.state, "deleted");
        assert.equal(
          chosen.hits.length + other.hits.length,
          afterListPresenceHits,
        );
        const watchTarget = {
          kind: "episode",
          canonicalId: 2_000_000_001,
          seasonNumber: 1,
          episodeNumber: 1,
        };
        const beforeWatchHits = chosen.hits.length + other.hits.length;
        const initialWatch = await writer.callTool({
          name: "get_watch_status",
          arguments: { source: chosen.saved.id, target: watchTarget },
        });
        assert.equal(initialWatch.structuredContent.entry.status, "unknown");
        assert.equal(initialWatch.structuredContent.entry.version, 0);
        const savedWatch = await writer.callTool({
          name: "set_watch_status",
          arguments: {
            source: chosen.saved.id,
            target: watchTarget,
            status: "watched",
            expectedVersion: 0,
            confirmedByUser: true,
          },
        });
        assert.equal(savedWatch.structuredContent.entry.status, "watched");
        assert.equal(savedWatch.structuredContent.entry.version, 1);
        const webWatch = await active({
          action: "watch-read",
          draftId: other.saved.id,
          target: watchTarget,
        });
        assert.equal(webWatch.result.entry.status, "watched");
        const deniedWatch = await writer.callTool({
          name: "get_watch_status",
          arguments: { source: other.saved.id, target: watchTarget },
        });
        assert.equal(deniedWatch.isError, true);
        assert.equal(chosen.hits.length + other.hits.length, beforeWatchHits);
        const progressWatch = await writer.callTool({
          name: "get_watch_progress",
          arguments: { source: chosen.saved.id, canonicalId: 2_000_000_001 },
        });
        assert.equal(progressWatch.structuredContent.total, 1);
        assert.equal(progressWatch.structuredContent.coverage.watched, 1);
        assert.equal(progressWatch.structuredContent.next, null);
        assert.equal(
          progressWatch.structuredContent.rows[0].fileState,
          "reported",
        );
        const webProgress = await active({
          action: "watch-series",
          draftId: chosen.saved.id,
          canonicalId: 2_000_000_001,
          page: 1,
          includeSpecials: false,
        });
        assert.equal(webProgress.result.coverage.watched, 1);
        const episodeFilter = {
          seasonNumber: 1,
          episodeNumber: 1,
          fileState: "reported",
        };
        const filteredProgress = await writer.callTool({
          name: "get_watch_progress",
          arguments: {
            source: chosen.saved.id,
            canonicalId: 2_000_000_001,
            episodeFilter,
          },
        });
        assert.notEqual(filteredProgress.isError, true);
        assert.equal(filteredProgress.structuredContent.total, 1);
        assert.deepEqual(filteredProgress.structuredContent.fileCoverage, {
          reported: 1,
          none: 0,
          unknown: 0,
        });
        const webFilteredProgress = await active({
          action: "watch-series",
          draftId: chosen.saved.id,
          canonicalId: 2_000_000_001,
          page: 1,
          includeSpecials: false,
          episodeFilter,
        });
        assert.equal(webFilteredProgress.state, "watch-series");
        assert.deepEqual(
          webFilteredProgress.result.rows,
          filteredProgress.structuredContent.rows,
        );
        const resetWatch = await active({
          action: "watch-save",
          draftId: other.saved.id,
          target: watchTarget,
          status: "unknown",
          expectedVersion: 1,
          confirmedByUser: true,
        });
        assert.equal(resetWatch.result.entry.version, 2);
        const nextWatch = await writer.callTool({
          name: "get_next_unwatched_episode",
          arguments: { source: chosen.saved.id, canonicalId: 2_000_000_001 },
        });
        assert.equal(nextWatch.structuredContent.next.status, "unknown");
        assert.equal(nextWatch.structuredContent.next.declared, true);
        assert.equal(nextWatch.structuredContent.next.fileState, "reported");
        assert.equal(nextWatch.structuredContent.coverage.unknown, 1);
        const progressDeniedHits = other.hits.length;
        const deniedProgress = await writer.callTool({
          name: "get_watch_progress",
          arguments: { source: other.saved.id, canonicalId: 2_000_000_001 },
        });
        assert.equal(deniedProgress.isError, true);
        assert.equal(other.hits.length, progressDeniedHits);
        const beforeSearch = feeds.sonarr.stats().searches;
        const observed = await writer.callTool({
          name: personalTool,
          arguments: { source: chosen.saved.id, target: chosen.target },
        });
        assert.equal(observed.structuredContent.canEdit, true);
        const change = {
          source: chosen.saved.id,
          target: chosen.target,
          expectedVersion: 1,
          preference: {
            priority: "low",
            exclusion: "ignored",
            untilMs: null,
            reason: "MCP local fixture",
          },
        };
        const saved = await writer.callTool({
          name: writeTool,
          arguments: change,
        });
        assert.equal(saved.structuredContent.state, "saved");
        assert.equal(saved.structuredContent.preference.version, 2);
        assert.equal(
          saved.structuredContent.preference.reason,
          change.preference.reason,
        );
        const stale = await writer.callTool({
          name: writeTool,
          arguments: change,
        });
        assert.equal(stale.structuredContent.state, "conflict");
        const web = await personalPreference(
          "preference-read",
          chosen.saved.id,
          chosen.target,
        );
        assert.equal(web.preference.version, 2);
        assert.equal(web.preference.reason, change.preference.reason);
        const before = other.hits.length;
        const hidden = await writer.callTool({
          name: writeTool,
          arguments: {
            ...change,
            source: other.saved.id,
            target: other.target,
          },
        });
        assert.equal(hidden.isError, true);
        assert.equal(other.hits.length, before);
        assert.equal(feeds.sonarr.stats().searches, beforeSearch);
        process.stdout.write(
          "Explicit local preference write scope saved only the user's Sonarr preference; Web observed CAS version, stale write conflicted, unselected Radarr denied without native contact.\n",
        );
      } finally {
        await writer.close();
      }
      for (const kind of Object.keys(apis)) {
        // A separate positive synthetic consent for each independent source
        // journey, rather than relying on a token issued before the extended
        // preferences/list/watch scenarios. Production OAuth TTL is unchanged.
        token = await obtainToken(activeSourceIds);
        const id = sources[kind].saved.id;
        const own = await personalPreference(
          "preference-read",
          id,
          sources[kind].target,
        );
        assert.equal(own.state, "visible");
        const currentVersion = kind === "sonarr" ? 2 : 1;
        assert.equal(own.preference.version, currentVersion);
        assert.equal(
          own.preference.reason,
          kind === "sonarr"
            ? "MCP local fixture"
            : "Fixture private preference",
        );
        const cleared = await personalPreference(
          "preference-save",
          id,
          sources[kind].target,
          {
            expectedVersion: currentVersion,
            preference: {
              priority: "normal",
              exclusion: "none",
              untilMs: null,
              reason: null,
            },
          },
        );
        assert.equal(cleared.state, "saved");
        assert.equal(cleared.preference.version, currentVersion + 1);
        assert.equal(cleared.preference.effectiveExclusion, "none");
        const result = await activeClient.callTool({
          name: "read_local_arr_catalogue_page",
          arguments: { source: id, page: 1 },
        });
        assert.equal(result.isError !== true, true);
        assert.equal(result.structuredContent.kind, kind);
        const source = sources[kind];
        const assessmentInput = { source: id, target: source.target };
        const beforeReview = source.hits.length,
          beforeSearch = feeds[kind].stats().searches;
        const quality = await activeReview(id, "quality", assessmentInput);
        assert.equal(quality.compliance, "declared-file-axes");
        assert.deepEqual(quality.assessment.target, source.target);
        assert.equal(quality.assessment.file.state, "observed");
        assert.ok(
          ["allowed", "not-allowed"].includes(
            quality.assessment.axes.qualityAllowed,
          ),
        );
        const mcpQuality = await activeClient.callTool({
          name: "read_local_arr_quality_profiles",
          arguments: assessmentInput,
        });
        assert.equal(mcpQuality.isError ?? false, false);
        assert.deepEqual(mcpQuality.structuredContent, {
          ...quality,
          observedAt: mcpQuality.structuredContent.observedAt,
        });
        const qualityDiagnosis = await activeClient.callTool({
          name: "diagnose_quality",
          arguments: assessmentInput,
        });
        assert.notEqual(qualityDiagnosis.isError, true);
        assert.deepEqual(
          qualityDiagnosis.structuredContent.target,
          source.target,
        );
        assert.deepEqual(
          qualityDiagnosis.structuredContent.diagnosis,
          quality.diagnosis,
        );
        assert.ok(
          qualityDiagnosis.structuredContent.diagnosis.findings.some(
            (f) => f.code === "declared-file-present",
          ),
        );
        assert.equal(feeds[kind].stats().searches, beforeSearch);
        const wantedInput = {
          source: id,
          mode: "missing",
          page: 1,
          monitored: true,
        };
        const wanted = await activeReview(id, "wanted", wantedInput);
        assert.equal(wanted.state, "observed");
        assert.equal(wanted.totalRecords, 0);
        assert.deepEqual(wanted.personalPreferences, {
          state: "observed",
          entries: [],
        });
        const activePlanInput = {
          ...wantedInput,
          triage: true,
          selection: [source.target],
          targetedSearch: { stage: "prepare" },
        };
        const beforePlanNative = source.hits.length,
          beforePlanSearch = feeds[kind].stats().searches;
        const webActivePlan = await activeReview(id, "wanted", activePlanInput);
        const mcpActivePlan = await activeClient.callTool({
          name: "read_local_arr_wanted_page",
          arguments: activePlanInput,
        });
        assert.notEqual(mcpActivePlan.isError, true);
        for (const candidate of [
          webActivePlan.targetedSearchPlan,
          mcpActivePlan.structuredContent.targetedSearchPlan,
        ]) {
          assert.equal(candidate.state, "blocked");
          assert.equal(candidate.items[0].localConflict, "own-unresolved");
          assert.ok(candidate.items[0].reasons.includes("not-visible"));
          assert.ok(
            candidate.items[0].reasons.includes("own-command-unresolved"),
          );
          assert.equal(candidate.execution, "not-authorized");
          assert.equal(candidate.preparationRef, undefined);
        }
        const wantedPlanPath =
          "/api/v3/wanted/missing?page=1&pageSize=25&monitored=true" +
          (kind === "sonarr" ? "&includeSeries=true" : "");
        assert.deepEqual(
          source.hits.slice(beforePlanNative),
          Array.from({ length: 2 }, () => [
            "/api/v3/system/status",
            wantedPlanPath,
            "/api/v3/queue?page=1&pageSize=25",
          ]).flat(),
        );
        assert.equal(feeds[kind].stats().searches, beforePlanSearch);
        process.stdout.write(
          "Verified active targeted search conflict probe against persisted owner-only synthetic journal on native " +
            kind +
            " through Web/MCP; no search or command.\n",
        );
        const queue = await activeReview(id, "queue", {
          source: id,
          page: 1,
          filters: { nativeStatus: "downloading", protocol: "torrent" },
        });
        assert.equal(queue.state, "observed");
        assert.equal(queue.rows[0].queueId, 600);
        const history = await activeReview(id, "history", {
          source: id,
          page: 1,
          relatedTo: {
            page: 1,
            queueId: 600,
            filters: { nativeStatus: "downloading", protocol: "torrent" },
          },
        });
        assert.equal(history.state, "observed");
        assert.equal(history.relatedHistory.anchor.queueId, 600);
        const downloadQuery = {
          source: id,
          anchor: {
            page: 1,
            queueId: 600,
            filters: { nativeStatus: "downloading", protocol: "torrent" },
          },
        };
        const beforeDownloadDiagnosis = source.hits.length,
          searchesBeforeDownloadDiagnosis = feeds[kind].stats().searches;
        const webDownloadDiagnosis = await activeReview(
          id,
          "download-diagnostics",
          downloadQuery,
        );
        assert.equal(webDownloadDiagnosis.anchor.queueId, 600);
        assert.equal(webDownloadDiagnosis.history, "linked-page");
        assert.ok(
          webDownloadDiagnosis.findings.some(
            (f) => f.code === "queue-state" && f.queueState === "downloading",
          ),
        );
        assert.ok(
          webDownloadDiagnosis.findings.some(
            (f) => f.code === "history-event-reported",
          ),
        );
        const webDiagnosisReads = source.hits.slice(beforeDownloadDiagnosis);
        assert.equal(webDiagnosisReads.length, 3);
        assert.ok(webDiagnosisReads[0].includes("/system/status"));
        assert.ok(webDiagnosisReads[1].includes("/queue?"));
        assert.ok(webDiagnosisReads[2].includes("/history?"));
        const beforeMcpDownloadDiagnosis = source.hits.length;
        const mcpDownloadDiagnosis = await activeClient.callTool({
          name: "diagnose_download",
          arguments: downloadQuery,
        });
        assert.notEqual(mcpDownloadDiagnosis.isError, true);
        assert.equal(
          mcpDownloadDiagnosis.structuredContent.history,
          "linked-page",
        );
        assert.deepEqual(
          source.hits.slice(beforeMcpDownloadDiagnosis),
          webDiagnosisReads,
        );
        assert.doesNotMatch(
          JSON.stringify(mcpDownloadDiagnosis.structuredContent),
          /synthetic-fixture-transfer|fixture\/private|downloadId/u,
        );
        assert.equal(
          feeds[kind].stats().searches,
          searchesBeforeDownloadDiagnosis,
        );

        const evidence = await activeReview(id, "media-evidence", {
          source: id,
          kind,
          nativeId:
            kind === "sonarr" ? source.target.seriesId : source.target.movieId,
          queuePage: 1,
          historyPage: 1,
        });
        assert.ok(["observed", "partial"].includes(evidence.state));
        assert.equal(
          evidence.media.nativeId,
          kind === "sonarr" ? source.target.seriesId : source.target.movieId,
        );
        const diagnosisQuery = {
          source: id,
          kind,
          nativeId: evidence.media.nativeId,
        };
        const mediaDiagnosis = await activeReview(
          id,
          "media-diagnostics",
          diagnosisQuery,
        );
        assert.equal(mediaDiagnosis.nativeId, evidence.media.nativeId);
        assert.equal(
          mediaDiagnosis.basis,
          "exact-media-first-unfiltered-pages",
        );
        const mcpDiagnosis = await activeClient.callTool({
          name: "diagnose_media",
          arguments: diagnosisQuery,
        });
        assert.notEqual(mcpDiagnosis.isError, true);
        assert.equal(
          mcpDiagnosis.structuredContent.nativeId,
          evidence.media.nativeId,
        );
        assert.equal(
          mcpDiagnosis.structuredContent.basis,
          "exact-media-first-unfiltered-pages",
        );
        assert.ok(
          mcpDiagnosis.structuredContent.findings.some(
            (f) => f.evidence === "media",
          ),
        );
        assert.equal(feeds[kind].stats().searches, beforeSearch);
        if (kind === "radarr") {
          const page = await activeReview(id, "radarr-page", {
            source: id,
            page: 1,
          });
          assert.equal(page.state, "observed");
          assert.equal(page.kind, "radarr");
          assert.ok(
            page.rows.some((row) => row.nativeId === source.target.movieId),
          );
        }
        assert.equal(feeds[kind].stats().searches, beforeSearch);
        // Only this explicit user-equivalent action may query the isolated synthetic indexer.
        const releases = await activeReview(id, "releases", {
          source: id,
          target: source.target,
          page: 1,
          filter: "all",
        });
        assert.ok(["observed", "empty"].includes(releases.status));
        if (releases.status === "observed") assert.ok(releases.total > 0);
        assert.ok(feeds[kind].stats().searches > beforeSearch);
        assert.ok(
          source.hits
            .slice(beforeReview)
            .includes(
              kind === "sonarr"
                ? "/api/v3/release?episodeId=" + source.target.episodeId
                : "/api/v3/release?movieId=" + source.target.movieId,
            ),
        );
        assert.equal(feeds[kind].stats().downloads, 0);
        const reviewHits = source.hits.length;
        assert.ok(reviewHits > beforeReview);
        const other = sources[kind === "sonarr" ? "radarr" : "sonarr"].saved.id;
        await activeReview(
          id,
          "quality",
          { ...assessmentInput, source: other },
          400,
        );
        assert.equal(source.hits.length, reviewHits);
        const invalidCsrf = await fetch("/api/v1/local/active-arr-review", {
          cookie,
          csrf: "invalid",
          json: {
            action: "review",
            draftId: id,
            review: "quality",
            query: assessmentInput,
          },
        });
        assert.equal(invalidCsrf.status, 403);
        const noDraftFallback = await fetch(
          draftPath + "/private-quality-profiles",
          { cookie, csrf: list.csrf, json: assessmentInput },
        );
        assert.equal(noDraftFallback.status, 404);
        assert.equal(source.hits.length, reviewHits);
        process.stdout.write(
          "Verified active Web reviews and scoped OAuth quality parity after restart for " +
            kind +
            ": exact assignment, native wanted, queue and linked history without search; explicit synthetic release search only.\n",
        );
        // Start the independent supervision journey with an explicitly approved
        // fresh token. Never retry a failed assertion or renew after revocation.
        token = await obtainToken(activeSourceIds);
        const before = sources[kind].hits.length;
        const startsAtMs = Date.now() + 86400000;
        const createdWindow = await active({
          action: "scheduled-maintenance-create",
          draftId: id,
          startsAtMs,
          durationMs: 60000,
          repeatMs: 0,
          endsAtMs: startsAtMs + 60000,
        });
        assert.equal(createdWindow.state, "scheduled-maintenance-created");
        const webWindows = await active({
          action: "scheduled-maintenance-list",
          draftId: id,
        });
        assert.equal(webWindows.state, "scheduled-maintenance-windows");
        const mcpWindows = await activeClient.callTool({
          name: "get_maintenance_windows",
          arguments: { source: id },
        });
        assert.notEqual(mcpWindows.isError, true);
        assert.deepEqual(
          mcpWindows.structuredContent.windows,
          webWindows.windows,
        );
        assert.equal(
          mcpWindows.structuredContent.windows[0].id,
          createdWindow.windowId,
        );
        const scheduler = await activeClient.callTool({
          name: "get_scheduler_status",
          arguments: { source: id },
        });
        assert.notEqual(scheduler.isError, true);
        assert.deepEqual(scheduler.structuredContent.rules, []);
        assert.equal(
          (
            await active({
              action: "scheduled-maintenance-cancel",
              draftId: id,
              windowId: createdWindow.windowId,
            })
          ).state,
          "scheduled-maintenance-cancelled",
        );
        const cancelled = await activeClient.callTool({
          name: "get_maintenance_windows",
          arguments: { source: id },
        });
        assert.notEqual(cancelled.isError, true);
        assert.ok(cancelled.structuredContent.windows[0].cancelledAtMs);
        assert.equal(sources[kind].hits.length, before);
        const webHealth = await active({
          action: "health-history",
          draftId: id,
          days: 1,
        });
        assert.equal(webHealth.state, "health-history");
        assert.equal(webHealth.result.statistics.availableRatio, null);
        assert.equal(webHealth.result.statistics.coverageRatio, 0);
        const health = await activeClient.callTool({
          name: "get_instance_health",
          arguments: { source: id, days: 1 },
        });
        assert.notEqual(health.isError, true);
        assert.equal(health.structuredContent.statistics.coverageRatio, 0);
        assert.equal(health.structuredContent.latest, null);
        for (const name of [
          "get_service_versions",
          "get_available_updates",
          "get_version_compatibility",
        ]) {
          const versions = await activeClient.callTool({
            name,
            arguments: { source: id },
          });
          assert.notEqual(versions.isError, true);
          assert.equal(versions.structuredContent.observed, null);
          assert.equal(
            versions.structuredContent.activationCompatibility,
            "unknown",
          );
          assert.equal(versions.structuredContent.update.state, "unknown");
        }
        const notices = await activeClient.callTool({
          name: "get_notifications",
          arguments: { source: id },
        });
        assert.notEqual(notices.isError, true);
        assert.equal(notices.structuredContent.source, id);
        assert.equal(notices.structuredContent.unread, 0);
        const calendarChanges = await activeClient.callTool({
          name: "get_calendar_changes",
          arguments: { source: id },
        });
        assert.notEqual(calendarChanges.isError, true);
        assert.equal(calendarChanges.structuredContent.source, id);
        assert.deepEqual(calendarChanges.structuredContent.items, []);
        assert.deepEqual(calendarChanges.structuredContent.calendarCollection, {
          near: null,
          far: null,
        });
        const daily = await activeClient.callTool({
          name: "get_daily_digest",
          arguments: { source: id },
        });
        assert.notEqual(
          daily.isError,
          true,
          "Daily digest must be visible using the fresh scoped consent",
        );
        assert.equal(daily.structuredContent.period, "daily");
        const alerts = await activeClient.callTool({
          name: "get_active_health_alerts",
          arguments: { source: id },
        });
        assert.notEqual(alerts.isError, true);
        assert.deepEqual(alerts.structuredContent.alerts, []);

        const trend = await activeClient.callTool({
          name: "get_supervision_history",
          arguments: { source: id, days: 365 },
        });
        assert.notEqual(trend.isError, true);
        assert.equal(trend.structuredContent.windowBasis, "utc-calendar-days");
        assert.equal(trend.structuredContent.quantilePrecisionMs, 100);
        assert.equal(trend.structuredContent.trend.total, 365);
        assert.equal(trend.structuredContent.trend.nextPage, 2);
        assert.equal(trend.structuredContent.trend.buckets.length, 31);
        assert.ok(
          trend.structuredContent.trend.buckets.every(
            (b) => b.coverageRatio === 0 && b.availableRatio === null,
          ),
        );
        // The polling collector is deliberately disabled in this fixture.
        // Querying saved aggregates is still allowed but no zero queue is inferred.
        const downloadObservations = await activeClient.callTool({
          name: "get_download_observations",
          arguments: { source: id, days: 1 },
        });
        assert.notEqual(downloadObservations.isError, true);
        assert.equal(downloadObservations.structuredContent.recordedSlots, 0);
        assert.equal(downloadObservations.structuredContent.missingSlots, 1440);
        assert.equal(downloadObservations.structuredContent.latest, null);
        assert.equal(
          downloadObservations.structuredContent.basis,
          "sampled-page-counts-not-transfer-totals",
        );

        const growth = await activeClient.callTool({
          name: "get_library_growth",
          arguments: { source: id, months: 24, page: 1 },
        });
        assert.notEqual(growth.isError, true);
        assert.equal(growth.structuredContent.source, id);
        assert.equal(growth.structuredContent.recordedDays, 0);
        assert.equal(
          growth.structuredContent.missingDays,
          growth.structuredContent.expectedDays,
        );
        assert.deepEqual(growth.structuredContent.rows, []);
        const webGrowth = await active({
          action: "library-growth",
          draftId: id,
          months: 24,
          page: 1,
        });
        assert.equal(webGrowth.state, "library-growth");
        assert.deepEqual(webGrowth.result.rows, []);
        const diagnosis = await activeClient.callTool({
          name: "diagnose_instance",
          arguments: { source: id },
        });
        assert.notEqual(diagnosis.isError, true);
        assert.equal(diagnosis.structuredContent.source, id);
        assert.equal(diagnosis.structuredContent.evidenceState, "partial");
        assert.ok(
          diagnosis.structuredContent.findings.some(
            (f) => f.code === "downloads-missing" && f.certainty === "unknown",
          ),
        );
        const webDiagnosis = await active({
          action: "source-diagnostics",
          draftId: id,
        });
        assert.equal(webDiagnosis.state, "source-diagnostics");
        assert.equal(webDiagnosis.result.source, id);
        assert.equal(webDiagnosis.result.evidenceState, "partial");
        const deep = await activeClient.callTool({
          name: "get_diagnostic_report",
          arguments: { source: id, days: 7 },
        });
        assert.notEqual(deep.isError, true);
        assert.equal(deep.structuredContent.source, id);
        assert.equal(deep.structuredContent.days, 7);
        assert.equal(deep.structuredContent.evidenceState, "partial");
        assert.equal(deep.structuredContent.downloads.missingSlots, 10080);
        assert.equal(deep.structuredContent.incidents.total, 1);
        assert.deepEqual(deep.structuredContent.scheduled, {
          hour: [],
          day: [],
          basis: "captured-utc-slots-no-backfill",
        });
        assert.equal(
          deep.structuredContent.current.observedAtMs,
          deep.structuredContent.observedAtMs,
        );
        const webReport = await active({
          action: "diagnostic-report",
          draftId: id,
          days: 7,
        });
        assert.equal(webReport.state, "diagnostic-report");
        assert.equal(webReport.result.days, 7);
        assert.equal(webReport.result.downloads.missingSlots, 10080);
        assert.deepEqual(
          webReport.result.scheduled,
          deep.structuredContent.scheduled,
        );
        const downloadPrefs = await activeClient.callTool({
          name: "get_notification_preferences",
          arguments: { source: id },
        });
        assert.notEqual(downloadPrefs.isError, true);
        assert.deepEqual(downloadPrefs.structuredContent.downloadEvents, []);
        const prefSaved = await active({
          action: "download-notification-preference",
          draftId: id,
          channel: "internal",
          mode: "individual",
        });
        assert.equal(prefSaved.state, "notification-saved");
        const opted = await activeClient.callTool({
          name: "get_notification_preferences",
          arguments: { source: id },
        });
        assert.notEqual(opted.isError, true);
        assert.deepEqual(opted.structuredContent.downloadEvents, [
          { channel: "internal", mode: "individual" },
        ]);
        const off = await active({
          action: "download-notification-preference",
          draftId: id,
          channel: "internal",
          mode: "none",
        });
        assert.equal(off.state, "notification-saved");

        const incidents = await activeClient.callTool({
          name: "list_source_incidents",
          arguments: { source: id, days: 1 },
        });
        assert.notEqual(incidents.isError, true);
        assert.equal(incidents.structuredContent.source, id);
        assert.equal(incidents.structuredContent.total, 1);
        assert.equal(
          incidents.structuredContent.incidents[0].id,
          fixtureDownloadIncidents.get(id),
        );
        assert.equal(
          incidents.structuredContent.incidents[0].code,
          "download-queue-blocked",
        );
        assert.equal(
          incidents.structuredContent.incidents[0].lastObservedCount,
          2,
        );
        const webIncidents = await active({
          action: "source-incidents",
          draftId: id,
          days: 1,
        });
        assert.equal(webIncidents.state, "source-incidents");
        assert.equal(webIncidents.result.total, 1);
        assert.equal(webIncidents.result.incidents[0].status, "open");
        const acknowledged = await active({
          action: "acknowledge-incident",
          draftId: id,
          incidentId: fixtureDownloadIncidents.get(id),
          confirmedByUser: true,
        });
        assert.equal(acknowledged.state, "incident-acknowledged");
        const readAck = await activeClient.callTool({
          name: "list_source_incidents",
          arguments: { source: id, days: 1 },
        });
        assert.notEqual(readAck.isError, true);
        assert.equal(
          readAck.structuredContent.incidents[0].status,
          "acknowledged",
        );
        assert.equal(readAck.structuredContent.incidents[0].closedAtMs, null);
        assert.equal(readAck.structuredContent.groups[0].acknowledgedOpen, 1);
        const filter = {
          code: "download-queue-blocked",
          severity: "warning",
          status: "acknowledged",
        };
        const exact = await activeClient.callTool({
          name: "list_source_incidents",
          arguments: { source: id, days: 1, filter },
        });
        assert.notEqual(exact.isError, true);
        assert.equal(exact.structuredContent.total, 1);
        assert.deepEqual(exact.structuredContent.filter, filter);
        const exactWeb = await active({
          action: "source-incidents",
          draftId: id,
          days: 1,
          filter,
        });
        assert.equal(exactWeb.state, "source-incidents");
        assert.deepEqual(exactWeb.result.filter, filter);
        assert.deepEqual(
          exactWeb.result.incidents,
          exact.structuredContent.incidents,
        );
        const noOpen = await activeClient.callTool({
          name: "list_source_incidents",
          arguments: { source: id, days: 1, filter: { status: "open" } },
        });
        assert.notEqual(noOpen.isError, true);
        assert.equal(noOpen.structuredContent.total, 0);
        // Synthetic masked episode, separate from the aggregate fixture. No
        // native download, receipt or file evidence is invented here.
        const transferId = randomUUID();
        const maskedDb = new DatabaseSync(f.file, { timeout: 500 });
        try {
          maskedDb.exec("PRAGMA foreign_keys=ON");
          const activation = maskedDb
            .prepare(
              "SELECT activation_id FROM arr_instance_connections WHERE instance_id=?",
            )
            .get(id).activation_id;
          const at = Date.now();
          maskedDb
            .prepare(
              "INSERT INTO arr_transfer_condition_episodes(id,instance_id,activation_id,scope_hash,transfer_hash,code,opened_at_ms,last_seen_ms) VALUES(?,?,?,?,?,'download-queue-blocked',?,?)",
            )
            .run(
              transferId,
              id,
              activation,
              "a".repeat(64),
              "b".repeat(64),
              at,
              at,
            );
        } finally {
          maskedDb.close();
        }
        const transferFilter = { scope: "transfer", status: "open" };
        const transferReport = await activeClient.callTool({
          name: "list_source_incidents",
          arguments: { source: id, days: 1, filter: transferFilter },
        });
        assert.notEqual(transferReport.isError, true);
        assert.equal(transferReport.structuredContent.total, 1);
        assert.equal(
          transferReport.structuredContent.incidents[0].id,
          transferId,
        );
        assert.equal(
          transferReport.structuredContent.incidents[0].scope,
          "transfer",
        );
        assert.doesNotMatch(
          JSON.stringify(transferReport.structuredContent),
          /a{64}|b{64}|transfer_hash|scope_hash/,
        );
        const transferWeb = await active({
          action: "source-incidents",
          draftId: id,
          days: 1,
          filter: transferFilter,
        });
        assert.equal(transferWeb.state, "source-incidents");
        assert.equal(transferWeb.result.incidents[0].id, transferId);
        const transferAck = await active({
          action: "acknowledge-incident",
          draftId: id,
          incidentId: transferId,
          confirmedByUser: true,
        });
        assert.equal(transferAck.state, "incident-acknowledged");
        const transferAfter = await activeClient.callTool({
          name: "list_source_incidents",
          arguments: {
            source: id,
            days: 1,
            filter: { scope: "transfer", status: "acknowledged" },
          },
        });
        assert.notEqual(transferAfter.isError, true);
        assert.equal(
          transferAfter.structuredContent.incidents[0].closedAtMs,
          null,
        );

        const falseAck = await active({
          action: "acknowledge-incident",
          draftId: id,
          incidentId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
          confirmedByUser: true,
        });
        assert.equal(falseAck.state, "denied");
        assert.equal(sources[kind].hits.length, before);
        const webJournal = await active({ action: "journal", draftId: id });
        assert.equal(webJournal.state, "journal");
        assert.equal(webJournal.next, null);
        assert.equal(webJournal.receipts.length, 1);
        assert.equal(
          webJournal.receipts[0].operationId,
          fixtureReceipts.get(id),
        );
        assert.equal(webJournal.receipts[0].sourceId, id);
        assert.equal(webJournal.receipts[0].state, "accepted");
        assert.equal(webJournal.receipts[0].nativeCommandId, 901);
        assert.equal(webJournal.receipts[0].file, "not-checked");
        assert.equal(webJournal.receipts[0].transfer, "not-checked");
        assert.equal(webJournal.receipts[0].events.length, 3);
        const mcpJournal = await activeClient.callTool({
          name: "read_local_arr_command_journal",
          arguments: { source: id },
        });
        assert.equal(mcpJournal.isError !== true, true);
        assert.deepEqual(mcpJournal.structuredContent, {
          ...webJournal,
          state: "listed",
        });
        const webSummary = await active({
          action: "journal",
          draftId: id,
          operation: "targeted-search",
          summaryDays: 30,
        });
        assert.equal(webSummary.state, "journal");
        assert.equal(webSummary.summary.total, 1);
        assert.equal(webSummary.summary.dispatchAdmitted, 1);
        assert.equal(webSummary.summary.states.accepted, 1);
        assert.equal(
          webSummary.summary.sourceBindings["current-activation"],
          1,
        );
        assert.equal(webSummary.summary.transfer, "not-checked");
        assert.equal(webSummary.summary.file, "not-checked");
        const mcpSummary = await activeClient.callTool({
          name: "read_local_arr_command_journal",
          arguments: {
            source: id,
            operation: "targeted-search",
            summaryDays: 30,
          },
        });
        assert.notEqual(mcpSummary.isError, true);
        assert.equal(mcpSummary.structuredContent.summary.total, 1);
        assert.equal(mcpSummary.structuredContent.summary.states.accepted, 1);
        const empty = await activeClient.callTool({
          name: "read_local_arr_command_journal",
          arguments: { source: id, operation: "release-grab", summaryDays: 30 },
        });
        assert.notEqual(empty.isError, true);
        assert.equal(empty.structuredContent.summary.total, 0);
        assert.equal(empty.structuredContent.receipts.length, 0);
        assert.equal(sources[kind].hits.length, before);
        process.stdout.write(
          "Journal cohort counts verified on persisted synthetic command receipts for " +
            kind +
            " through Web and MCP, no native contact or transfer outcome claimed.\n",
        );
        const webStatus = await active({
          action: "command-status",
          draftId: id,
          operationId: fixtureReceipts.get(id),
        });
        assert.equal(webStatus.state, "observed");
        assert.equal(webStatus.status, "completed");
        assert.equal(webStatus.file, "not-checked");
        assert.equal(webStatus.transfer, "not-checked");
        assert.doesNotMatch(
          JSON.stringify(webStatus),
          /private fixture diagnostic/u,
        );
        const mcpStatus = await activeClient.callTool({
          name: "read_local_arr_command_status",
          arguments: { source: id, operationId: fixtureReceipts.get(id) },
        });
        assert.equal(mcpStatus.isError !== true, true);
        assert.equal(
          mcpStatus.structuredContent.identity,
          "current-activation-command-target",
        );
        assert.equal(mcpStatus.structuredContent.status, "completed");
        assert.deepEqual(sources[kind].hits.slice(before), [
          "/api/v3/command/901",
          "/api/v3/command/901",
        ]);
      }
      process.stdout.write(
        "Both activated native catalogues were read through the new OAuth session.\n",
      );
      // Fresh positive token before deliberate source revocation, so an expired
      // token cannot accidentally stand in for the expected authorization loss.
      token = await obtainToken(activeSourceIds);
      for (const kind of Object.keys(apis)) {
        const id = sources[kind].saved.id;
        assert.equal(
          (await active({ action: "disable", draftId: id })).state,
          "disabled",
        );
        const before = sources[kind].hits.length;
        assert.equal(
          (await active({ action: "journal", draftId: id })).state,
          "denied",
        );
        await activeReview(
          id,
          "quality",
          { source: id, target: sources[kind].target },
          404,
        );
        const hiddenPreference = await personalPreference(
          "preference-read",
          id,
          sources[kind].target,
        );
        assert.deepEqual(hiddenPreference, { state: "unavailable" });
        await activeReview(
          id,
          "wanted",
          { source: id, mode: "missing", page: 1, monitored: true },
          404,
        );

        await activeClient
          .callTool({
            name: "read_local_arr_command_journal",
            arguments: { source: id },
          })
          .then(
            (result) => assert.equal(result.isError, true),
            (error) => assert.equal(error.name, "UnauthorizedError"),
          );
        for (const name of [
          "get_scheduler_status",
          "get_maintenance_windows",
          "get_instance_health",
          "get_instance_uptime",
          "get_instance_performance",
          "get_supervision_history",
          "get_active_health_alerts",
          "get_service_versions",
          "get_available_updates",
          "get_version_compatibility",
          "get_notifications",
          "get_calendar_changes",
          "get_daily_digest",
          "get_weekly_digest",
          "get_notification_preferences",
          "get_download_observations",
          "get_library_growth",
          "diagnose_instance",
          "list_source_incidents",
        ])
          await activeClient.callTool({ name, arguments: { source: id } }).then(
            (result) => assert.equal(result.isError, true),
            (error) => assert.equal(error.name, "UnauthorizedError"),
          );
        // The OAuth resource may revoke the entire token on permission loss
        // before JSON-RPC is reached. The SDK reports HTTP 401 as an exception.
        await activeClient
          .callTool({
            name: "read_local_arr_catalogue_page",
            arguments: { source: id, page: 1 },
          })
          .then(
            (result) => assert.equal(result.isError, true),
            (error) => assert.equal(error.name, "UnauthorizedError"),
          );
        assert.equal(sources[kind].hits.length, before);
      }
    } finally {
      await activeClient.close();
    }
    assert.deepEqual((await active({ action: "list" })).items, []);
    process.stdout.write(
      "Verified active native sources: local 2FA, explicit activation, persisted read grant, Web and scoped OAuth MCP after restart, disable revokes reads without contacting Arr.\n",
    );
    await sonarr.stop();
    assert.deepEqual(await read("sonarr"), {
      state: "unavailable",
      reason: "connection-unverified",
    });
    const beforeUnavailable = sources.sonarr.hits.length;
    const unavailable = await destination("sonarr", absentId);
    assert.equal(unavailable.state, "blocked");
    assert.deepEqual(unavailable.registration, { state: "unavailable" });
    assert.deepEqual(sources.sonarr.hits.slice(beforeUnavailable), [
      "/api/v3/series",
    ]);
    assert.equal((await destination("radarr", absentId)).state, "references");
    assert.equal((await read("radarr")).state, "available");
    assert.equal((await fetch("/mcp", { cookie })).status, 404);
    process.stdout.write(
      "Packaged private setup saved both drafts without contacting Arr, then reopened SQLite and verified approving each source enabled its first read.\n",
    );
    process.stdout.write(
      "Packaged private Web verified both pinned native catalogues and their external identities through independent approved HTTPS sources and preserved Radarr reads after Sonarr stopped.\n",
    );
  } finally {
    await stopChild(child);
    for (const work of cleanup.reverse()) await work();
  }
}

if (
  process.argv[1] === fileURLToPath(import.meta.url) &&
  process.argv[2] === "--fixture-child"
) {
  const control = new globalThis.AbortController();
  const stop = () => control.abort();
  process.once("SIGTERM", stop);
  try {
    process.exitCode = await runLocalAdmin(
      [process.argv[3] === "trial" ? "mcp-trial-serve" : "source-setup-serve"],
      process.env,
      {
        isTerminal: true,
        isInputTerminal: true,
        stdout: (line) => process.stdout.write(line),
        stderr: (line) => process.stderr.write(line),
      },
      control.signal,
    );
  } finally {
    process.off("SIGTERM", stop);
  }
}
