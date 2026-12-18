import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { request } from "node:http";
import { createServer } from "node:https";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { runLocalAdmin } from "../dist/cli/local-admin.js";
import { makeFixtureCertificate } from "./arr-tls-fixture.mjs";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";

const draftPath = "/api/v1/demo/instance-drafts";
const apis = { sonarr: "series", radarr: "movie" };
const fixtureAddress = "192.168.249.17";

async function openRelay(kind, native, cleanup, seriesId) {
  const identity = kind + "-native.fixture.invalid";
  const { key, cert, ca } = await makeFixtureCertificate(
    identity,
    "ArrPilot fixture CA " + kind,
  );
  const hits = [];
  const allowed = new Set([
    "/api/v3/system/status",
    "/api/v3/" + apis[kind],
    "/api/v3/qualityprofile",
    "/api/v3/rootfolder",
  ]);
  if (kind === "sonarr") {
    assert.ok(Number.isSafeInteger(seriesId) && seriesId > 0);
    allowed.add("/api/v3/episode?seriesId=" + seriesId);
  }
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
          timeout: 1500,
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
      upstream.on("timeout", () => upstream.destroy());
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

export async function assertPackagedNativeRead(sonarr, radarr) {
  const cleanup = [];
  let child;
  try {
    const natives = { sonarr, radarr };
    const f = await localPreviewFixture({
      after: (work) => cleanup.push(work),
    });
    const caPath = join(dirname(f.file), "pinned-test-ca.pem");
    const approvalFile = join(dirname(f.file), "pinned-approval.json");
    const sources = {};
    for (const kind of Object.keys(apis)) {
      const expected = await natives[kind].populate(undefined, {
        destination: true,
      });
      const relay = await openRelay(
        kind,
        natives[kind],
        cleanup,
        expected.series?.[0]?.id,
      );
      sources[kind] = { ...relay, expected };
    }

    async function start(approved) {
      child = spawn(
        process.execPath,
        [fileURLToPath(import.meta.url), "--fixture-child"],
        {
          env: {
            ...f.env,
            ...(approved
              ? {
                  NODE_EXTRA_CA_CERTS: caPath,
                  ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: approvalFile,
                }
              : {}),
            PATH: process.env.PATH,
          },
          stdio: ["ignore", "pipe", "ignore"],
        },
      );
      const first = await Promise.race([
        once(child.stdout, "data", {
          signal: globalThis.AbortSignal.timeout(8000),
        }),
        once(child, "exit").then(() => {
          throw new Error("Packaged source setup did not start");
        }),
      ]);
      const origin = first[0].toString().trim();
      assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/u);
      return (path, { cookie, csrf, json } = {}) =>
        globalThis.fetch(origin + path, {
          method: json === undefined ? "GET" : "POST",
          headers: {
            ...(cookie ? { Cookie: cookie } : {}),
            ...(csrf ? { "X-ArrPilot-Csrf": csrf } : {}),
            ...(json
              ? { Origin: origin, "Content-Type": "application/json" }
              : {}),
          },
          body: json === undefined ? undefined : JSON.stringify(json),
          signal: globalThis.AbortSignal.timeout(6000),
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

    const fetch = await start(true);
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
    const { cookie } = await login(fetch);
    assert.match(
      await (await fetch("/", { cookie })).text(),
      /data-private-source-setup/u,
    );
    const list = await (await fetch(draftPath, { cookie })).json();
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
      ["source-setup-serve"],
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
