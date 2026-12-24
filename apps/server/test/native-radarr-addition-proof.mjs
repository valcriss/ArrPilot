import {
  seedNativeMonitoringCutoff,
  verifyNativeMonitoringCutoff,
} from "./native-monitoring-cutoff-proof.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { once } from "node:events";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import process from "node:process";
import {
  nativeMovieAdditionPayload,
  projectNativeMovieAdditionAcceptance,
} from "../dist/application/radarr-addition-contract.js";
import {
  fictionalMovies,
  metadataHost,
  startSyntheticRadarrMetadata,
} from "./native-radarr-metadata-fixture.mjs";

import { qualifyNativeRadarrBatch } from "./native-radarr-batch-proof.mjs";
import {
  qualifyNativeRadarrMovieMonitoring,
  qualifyNativeRadarrMovieMonitoringBatch,
} from "./native-radarr-movie-monitoring-proof.mjs";

async function requireIsolation() {
  const interfaces = (await readFile("/proc/net/dev", "utf8"))
    .split("\n")
    .slice(2)
    .map((line) => line.split(":")[0].trim())
    .filter(Boolean);
  assert.deepEqual(
    interfaces,
    ["lo"],
    "Native write proof requires loopback-only network namespace",
  );
  assert.doesNotMatch(
    await readFile("/proc/net/route", "utf8"),
    /^\S+\s+00000000\s/m,
  );
  assert.ok(process.getuid() > 0, "Never run the native server as root");
  const addresses = await lookup(metadataHost, { all: true });
  assert.ok(addresses.length > 0);
  assert.ok(
    addresses.every((a) => a.address === "127.0.0.1"),
    "Fixture host must resolve solely to private loopback",
  );
}
async function unusedPort() {
  const probe = createServer(),
    ready = once(probe, "listening");
  probe.listen(0, "127.0.0.1");
  await ready;
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}
async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  const timer = globalThis.setTimeout(() => child.kill("SIGKILL"), 3000);
  try {
    await exited;
  } finally {
    globalThis.clearTimeout(timer);
  }
}
async function eventually(fn, label, timeout = 40_000) {
  const end = Date.now() + timeout;
  do {
    const value = await fn();
    if (value) return value;
    await delay(250);
  } while (Date.now() < end);
  throw Error("Native proof did not converge: " + label);
}
async function main() {
  const [binary, version, certFile, keyFile, caFile, databaseFile] =
    process.argv.slice(2);
  assert.equal(version, "7.0.3.10918");
  assert.ok(binary && certFile && keyFile && caFile && databaseFile);
  await requireIsolation();
  const work = await mkdtemp(
    join(tmpdir(), "arrpilot-native-radarr-addition-"),
  );
  const data = join(work, "appdata");
  const apiKey = randomBytes(16).toString("hex");
  let child, fixture;
  try {
    await mkdir(data, { mode: 0o700 });
    fixture = await startSyntheticRadarrMetadata({
      key: await readFile(keyFile),
      cert: await readFile(certFile),
    });
    const port = await unusedPort(),
      root = join(work, "fixture-library");
    await mkdir(root, { mode: 0o700 });
    await writeFile(
      join(data, "config.xml"),
      `<Config>
      <BindAddress>127.0.0.1</BindAddress><Port>${port}</Port><UrlBase>/compat</UrlBase>
      <EnableSsl>False</EnableSsl><LaunchBrowser>False</LaunchBrowser>
      <AnalyticsEnabled>False</AnalyticsEnabled><AuthenticationMethod>Forms</AuthenticationMethod>
      <AuthenticationRequired>Enabled</AuthenticationRequired><ApiKey>${apiKey}</ApiKey>
      <LogLevel>Warn</LogLevel></Config>`,
      { mode: 0o600 },
    );
    const startNative = async () => {
      child = spawn(resolve(binary), ["-nobrowser", "-data=" + data], {
        cwd: data,
        env: {
          HOME: data,
          TMPDIR: data,
          PATH: "/usr/bin:/bin",
          LANG: "C.UTF-8",
          SSL_CERT_FILE: resolve(caFile),
        },
        stdio: "ignore",
      });
      await once(child, "spawn");
    };
    await startNative();
    const api = async (path, method = "GET", body, expected = 200) => {
      const response = await globalThis.fetch(
        "http://127.0.0.1:" + port + "/compat/api/v3/" + path,
        {
          method,
          redirect: "manual",
          signal: globalThis.AbortSignal.timeout(15000),
          headers: {
            "X-Api-Key": apiKey,
            ...(body ? { "Content-Type": "application/json" } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        },
      );
      assert.equal(
        response.status,
        expected,
        method + " " + path + " returned unexpected status",
      );
      return response.json();
    };
    await eventually(async () => {
      if (child.exitCode !== null || child.signalCode !== null)
        throw Error("Radarr exited");
      try {
        return (await api("system/status")).version === version;
      } catch {
        return false;
      }
    }, "pinned native startup");
    const profiles = await api("qualityprofile");
    assert.ok(profiles.length > 0);
    const folder = await api("rootfolder", "POST", { path: root }, 201);
    assert.ok(folder.id > 0);
    assert.equal(folder.path, root);
    const acceptedMovies = [];
    for (const film of fictionalMovies) {
      assert.deepEqual(await api("movie?tmdbId=" + film.tmdbId), []);
      const lookup = await api("movie/lookup?term=tmdb:" + film.tmdbId);
      assert.equal(lookup.length, 1);
      assert.equal(lookup[0].tmdbId, film.tmdbId);
      assert.equal(lookup[0].title, film.title);
      assert.ok(fixture.requestKinds().includes(film.tmdbId));
      const payload = nativeMovieAdditionPayload.parse({
        tmdbId: film.tmdbId,
        title: film.title,
        qualityProfileId: profiles[0].id,
        rootFolderPath: folder.path,
        monitored: film.mode !== "unmonitored",
        minimumAvailability:
          film.mode === "manual-later" ? "announced" : "released",
        tags: [],
        addOptions: { searchForMovie: film.mode === "automatic-search" },
      });
      const reply = await api("movie", "POST", payload, 201);
      const accepted = projectNativeMovieAdditionAcceptance(
        payload,
        201,
        reply,
      );
      assert.equal(
        accepted.state,
        "accepted",
        "Native 201 must satisfy exact Radarr intake for " + film.mode,
      );
      assert.equal(accepted.tmdbId, film.tmdbId);
      const nativeMovieId = accepted.nativeMovieId;
      acceptedMovies.push({ film, payload, nativeMovieId });
      const registered = await api("movie?tmdbId=" + film.tmdbId);
      assert.equal(registered.length, 1);
      assert.equal(registered[0].id, nativeMovieId);
      assert.equal(registered[0].monitored, payload.monitored);
      assert.equal(registered[0].qualityProfileId, payload.qualityProfileId);
      assert.equal(
        registered[0].minimumAvailability,
        payload.minimumAvailability,
      );
      assert.equal(registered[0].hasFile, false);
      if (film.mode === "manual-later")
        assert.equal(registered[0].status, "announced");
      await eventually(async () => {
        const commands = await api("command");
        return commands.some(
          (c) =>
            c.name === "RefreshMovie" &&
            c.body?.movieIds?.includes(nativeMovieId) &&
            c.status === "completed",
        );
      }, "finished native post-add refresh for " + film.mode);
      if (film.mode !== "automatic-search") {
        const commands = await api("command");
        assert.ok(
          !commands.some(
            (c) =>
              c.name === "MoviesSearch" &&
              c.body?.movieIds?.includes(nativeMovieId),
          ),
          "No automatic search for " + film.mode,
        );
      }
    }
    const automatic = acceptedMovies.find(
      (row) => row.film.mode === "automatic-search",
    );
    assert.ok(automatic);
    await eventually(async () => {
      const commands = await api("command");
      return commands.some(
        (c) =>
          c.name === "MoviesSearch" &&
          c.body?.movieIds?.includes(automatic.nativeMovieId),
      );
    }, "only explicitly requested automatic search");
    const searches = (await api("command")).filter(
      (c) => c.name === "MoviesSearch",
    );
    assert.equal(searches.length, 1);
    assert.deepEqual(searches[0].body.movieIds, [automatic.nativeMovieId]);
    for (const { film, payload, nativeMovieId } of acceptedMovies) {
      const rows = await api("movie?tmdbId=" + film.tmdbId);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].id, nativeMovieId);
      assert.equal(rows[0].monitored, payload.monitored);
      assert.equal(rows[0].qualityProfileId, payload.qualityProfileId);
      assert.equal(rows[0].minimumAvailability, payload.minimumAvailability);
      assert.equal(rows[0].hasFile, false);
    }
    const films = await api("movie");
    assert.equal(films.length, 4);
    assert.equal((await api("queue?page=1&pageSize=10")).totalRecords, 0);
    assert.equal((await api("history?page=1&pageSize=10")).totalRecords, 0);
    assert.deepEqual(await api("collection"), []);
    const monitoringDatabase = join(work, "movie-monitoring.db");
    await copyFile(databaseFile, monitoringDatabase);
    await qualifyNativeRadarrMovieMonitoring({
      databaseFile: monitoringDatabase,
      api,
      apiKey,
      key: await readFile(keyFile),
      cert: await readFile(certFile),
      ca: await readFile(caFile, "utf8"),
      target: {
        tmdbId: acceptedMovies[0].film.tmdbId,
        nativeMovieId: acceptedMovies[0].nativeMovieId,
      },
      unrelatedTmdbId: acceptedMovies[1].film.tmdbId,
    });
    const monitoringGroupDatabase = join(work, "movie-monitoring-group.db");
    await copyFile(databaseFile, monitoringGroupDatabase);
    await qualifyNativeRadarrMovieMonitoringBatch({
      databaseFile: monitoringGroupDatabase,
      api,
      apiKey,
      key: await readFile(keyFile),
      cert: await readFile(certFile),
      ca: await readFile(caFile, "utf8"),
      targets: acceptedMovies.map((x) => ({
        nativeMovieId: x.nativeMovieId,
        tmdbId: x.film.tmdbId,
      })),
    });
    await qualifyNativeRadarrBatch({
      api,
      apiKey,
      databaseFile,
      key: await readFile(keyFile),
      cert: await readFile(certFile),
      ca: await readFile(caFile, "utf8"),
      profileId: profiles[0].id,
      folderId: folder.id,
      existing: acceptedMovies[0].film.tmdbId,
    });
    process.stdout.write(
      "Pinned Radarr native addition proof: four exact fictional registrations, future movie, selected profile and monitoring, only explicit automatic search command, no file or transfer.\n",
    );
    // All earlier registration, group and monitoring assertions remain
    // file-free. Only now change this disposable fixture for the read proof.
    const proofTargets = await Promise.all(
      acceptedMovies.slice(0, 2).map(async (x) => {
        const rows = await api("movie?tmdbId=" + x.film.tmdbId);
        assert.equal(rows.length, 1);
        return {
          nativeMovieId: x.nativeMovieId,
          tmdbId: x.film.tmdbId,
          monitored: rows[0].monitored,
          profileId: rows[0].qualityProfileId,
        };
      }),
    );
    assert.equal(proofTargets[0].profileId, proofTargets[1].profileId);
    const cutoffProfile = (await api("qualityprofile")).find(
      (p) => p.id === proofTargets[0].profileId,
    );
    assert.ok(cutoffProfile);
    await stopChild(child);
    const cutoffSeed = await seedNativeMonitoringCutoff({
      kind: "radarr",
      data,
      profile: cutoffProfile,
      targets: proofTargets,
    });
    await startNative();
    await eventually(async () => {
      try {
        return (await api("system/status")).version === version;
      } catch {
        return false;
      }
    }, "restarted quality fixture");
    await verifyNativeMonitoringCutoff({
      seed: cutoffSeed,
      api,
      apiKey,
      key: await readFile(keyFile),
      cert: await readFile(certFile),
      ca: await readFile(caFile, "utf8"),
      identity: metadataHost,
    });
  } finally {
    await stopChild(child);
    await fixture?.close();
    await rm(work, { recursive: true, force: true });
  }
}
await main();
