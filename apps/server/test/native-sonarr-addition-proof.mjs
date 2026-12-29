import { qualifyNativeSonarrBatch } from "./native-sonarr-batch-proof.mjs";
import {
  seedNativeMonitoringCutoff,
  verifyNativeMonitoringCutoff,
} from "./native-monitoring-cutoff-proof.mjs";
import { assertNativeSonarrSeasonMonitoringPolicy } from "./native-sonarr-season-policy-proof.mjs";
import { assertNativeSonarrSeriesMonitoringPolicy } from "./native-sonarr-series-policy-proof.mjs";
import assert from "node:assert/strict";
import {
  assertNativeSonarrEpisodeMonitoring,
  assertNativeEpisodeMonitoringBatch,
} from "./native-sonarr-episode-monitoring-proof.mjs";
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
import { projectNativeSeriesAdditionAcceptance } from "../dist/application/sonarr-addition-contract.js";
import {
  fictionalTvdbId,
  batchFictionalTvdbIds,
  fictionalSeriesTitle,
  metadataHost,
  startSyntheticSonarrMetadata,
} from "./native-sonarr-metadata-fixture.mjs";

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
  assert.equal(version, "4.0.20.3014");
  assert.ok(binary && certFile && keyFile && caFile);
  await requireIsolation();
  const work = await mkdtemp(
    join(tmpdir(), "arrpilot-native-sonarr-addition-"),
  );
  const data = join(work, "appdata");
  const apiKey = randomBytes(16).toString("hex");
  let child, fixture;
  try {
    await mkdir(data, { mode: 0o700 });
    fixture = await startSyntheticSonarrMetadata({
      key: await readFile(keyFile),
      cert: await readFile(certFile),
      includeBatchSeries:
        process.env.ARRPILOT_NATIVE_EPISODE_MONITORING_PROOF === "1",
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
        throw Error("Sonarr exited");
      try {
        return (await api("system/status")).version === version;
      } catch {
        return false;
      }
    }, "pinned native startup");
    assert.deepEqual(await api("series?tvdbId=" + fictionalTvdbId), []);
    const profiles = await api("qualityprofile");
    assert.ok(profiles.length > 0);
    const profileId = profiles[0].id;
    const folder = await api("rootfolder", "POST", { path: root }, 201);
    assert.ok(folder.id > 0);
    assert.equal(folder.path, root);
    const search = await api("series/lookup?term=tvdb:" + fictionalTvdbId);
    assert.equal(search.length, 1);
    assert.equal(search[0].tvdbId, fictionalTvdbId);
    assert.equal(search[0].title, fictionalSeriesTitle);
    assert.deepEqual(
      search[0].seasons.map((s) => s.seasonNumber).sort((a, b) => a - b),
      [0, 1, 2],
    );
    assert.ok(
      fixture.requestKinds().includes("initial"),
      "Lookup must use the synthetic metadata provider",
    );
    const payload = {
      tvdbId: fictionalTvdbId,
      title: fictionalSeriesTitle,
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
    };
    const accepted = await api("series", "POST", payload, 201);
    const receipt = projectNativeSeriesAdditionAcceptance(
      payload,
      201,
      accepted,
    );
    assert.equal(
      receipt.state,
      "accepted",
      "Native 201 must satisfy the exact ArrPilot intake contract",
    );
    assert.equal(receipt.tvdbId, fictionalTvdbId);
    const seriesId = receipt.nativeSeriesId;
    const registration = await api("series?tvdbId=" + fictionalTvdbId);
    assert.equal(registration.length, 1);
    assert.equal(registration[0].id, seriesId);
    assert.equal(registration[0].monitored, false);
    const checkEpisodes = async (numbers) => {
      const episodes = await api("episode?seriesId=" + seriesId);
      if (episodes.length !== numbers.length) return false;
      assert.deepEqual(
        episodes.map((e) => e.seasonNumber).sort((a, b) => a - b),
        numbers,
      );
      assert.ok(
        episodes.every(
          (e) =>
            e.monitored === false &&
            e.hasFile === false &&
            e.seriesId === seriesId,
        ),
      );
      return true;
    };
    await eventually(
      () => checkEpisodes([0, 1, 2]),
      "exact first episode monitoring",
    );
    // A provider refresh can discover a new season. This is not a search
    // command, and the fixture remains wholly disconnected from downloaders.
    fixture.revealNextSeason();
    await api(
      "command",
      "POST",
      { name: "RefreshSeries", seriesIds: [seriesId] },
      201,
    );
    await eventually(
      () => checkEpisodes([0, 1, 2, 3]),
      "new season remains unmonitored",
    );
    const refreshed = await api("series/" + seriesId);
    assert.equal(refreshed.monitored, false);
    assert.equal(refreshed.monitorNewItems, "none");
    assert.deepEqual(
      refreshed.seasons.map((s) => s.seasonNumber).sort((a, b) => a - b),
      [0, 1, 2, 3],
    );
    assert.ok(refreshed.seasons.every((s) => s.monitored === false));
    assert.ok(fixture.requestKinds().includes("new-season"));
    if (process.env.ARRPILOT_NATIVE_EPISODE_MONITORING_PROOF === "1") {
      const batchDb = join(work, "episode-batch.db");
      const additionBatchDb = join(work, "addition-batch.db");
      const policyDb = join(work, "series-policy.db");
      const seasonDb = join(work, "season-policy.db");
      const modeDb = join(work, "episode-mode.db");
      await copyFile(databaseFile, batchDb);
      await copyFile(databaseFile, additionBatchDb);
      await qualifyNativeSonarrBatch({
        api,
        apiKey,
        databaseFile: additionBatchDb,
        profileId,
        folderId: folder.id,
        root,
        existing: fictionalTvdbId,
        key: await readFile(keyFile),
        cert: await readFile(certFile),
        ca: await readFile(caFile, "utf8"),
      });
      await copyFile(databaseFile, policyDb);
      await copyFile(databaseFile, seasonDb);
      await copyFile(databaseFile, modeDb);
      await assertNativeSonarrEpisodeMonitoring(
        api,
        seriesId,
        fictionalTvdbId,
        {
          databaseFile,
          modeDatabaseFile: modeDb,
          apiKey,
          key: await readFile(keyFile),
          cert: await readFile(certFile),
          ca: await readFile(caFile, "utf8"),
        },
      );
      const additional = [];
      for (const tvdbId of batchFictionalTvdbIds) {
        const found = await api("series/lookup?term=tvdb:" + tvdbId);
        assert.equal(found.length, 1);
        assert.equal(found[0].tvdbId, tvdbId);
        const request = { ...payload, tvdbId, title: found[0].title };
        const accepted = await api("series", "POST", request, 201);
        const receipt = projectNativeSeriesAdditionAcceptance(
          request,
          201,
          accepted,
        );
        assert.equal(receipt.state, "accepted");
        const id = receipt.nativeSeriesId;
        await eventually(async () => {
          const episodes = await api("episode?seriesId=" + id);
          return (
            episodes.length === 3 &&
            episodes.every((e) => !e.monitored && !e.hasFile)
          );
        }, "synthetic group series initial episodes");
        const before = await api("series/" + id);
        assert.equal(before.monitored, false);
        await api(
          "series/" + id + "?moveFiles=false",
          "PUT",
          { ...before, monitored: true },
          202,
        );
        const check = await api("series/" + id);
        assert.equal(check.monitored, true);
        assert.ok(check.seasons.every((s) => !s.monitored));
        additional.push({ seriesId: id, tvdbId });
      }
      await assertNativeEpisodeMonitoringBatch({
        api,
        apiKey,
        databaseFile: batchDb,
        key: await readFile(keyFile),
        cert: await readFile(certFile),
        ca: await readFile(caFile, "utf8"),
        series: [
          additional[0],
          { seriesId, tvdbId: fictionalTvdbId },
          additional[1],
          additional[2],
        ],
      });
    }
    if (process.env.ARRPILOT_NATIVE_EPISODE_MONITORING_PROOF === "1")
      await assertNativeSonarrSeriesMonitoringPolicy(
        api,
        seriesId,
        fictionalTvdbId,
        {
          databaseFile: join(work, "series-policy.db"),
          apiKey,
          key: await readFile(keyFile),
          cert: await readFile(certFile),
          ca: await readFile(caFile, "utf8"),
        },
      );
    if (process.env.ARRPILOT_NATIVE_EPISODE_MONITORING_PROOF === "1")
      await assertNativeSonarrSeasonMonitoringPolicy(
        api,
        seriesId,
        fictionalTvdbId,
        {
          databaseFile: join(work, "season-policy.db"),
          apiKey,
          key: await readFile(keyFile),
          cert: await readFile(certFile),
          ca: await readFile(caFile, "utf8"),
        },
      );
    const commands = await api("command");
    assert.ok(
      !commands.some((c) => /search/i.test(c.name ?? c.commandName ?? "")),
      "No native search command expected",
    );
    const queue = await api("queue?page=1&pageSize=10");
    assert.equal(queue.totalRecords, 0);
    const history = await api("history?page=1&pageSize=10");
    assert.equal(history.totalRecords, 0);
    assert.ok(fixture.requestKinds().every((kind) => kind !== "refused"));
    process.stdout.write(
      "Pinned Sonarr native proof: exact synthetic lookup and 201, unmonitored initial and future seasons, no search or transfer.\n",
    );
    if (process.env.ARRPILOT_NATIVE_EPISODE_MONITORING_PROOF === "1") {
      const nativeSeries = await api("series/" + seriesId);
      const proofEpisodes = (await api("episode?seriesId=" + seriesId))
        .filter((e) => e.seasonNumber > 0 && !e.hasFile)
        .slice(0, 2);
      assert.equal(proofEpisodes.length, 2);
      const cutoffProfile = (await api("qualityprofile")).find(
        (p) => p.id === nativeSeries.qualityProfileId,
      );
      assert.ok(cutoffProfile);
      await stopChild(child);
      const cutoffSeed = await seedNativeMonitoringCutoff({
        kind: "sonarr",
        data,
        profile: cutoffProfile,
        targets: proofEpisodes.map((e) => ({
          seriesId,
          tvdbId: fictionalTvdbId,
          episodeId: e.id,
          seasonNumber: e.seasonNumber,
          episodeNumber: e.episodeNumber,
          monitored: nativeSeries.monitored,
        })),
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
    }
  } finally {
    await stopChild(child);
    await fixture?.close();
    await rm(work, { recursive: true, force: true });
  }
}
await main();
