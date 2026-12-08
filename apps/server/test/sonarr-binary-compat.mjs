import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { createLocalRadarrMoviesReader } from "../dist/infrastructure/local-radarr-movies-reader.js";
import { createLocalSonarrSeriesReader } from "../dist/infrastructure/local-sonarr-series-reader.js";

async function requireIsolation() {
  const net = await readFile("/proc/net/dev", "utf8");
  const names = net
    .split("\n")
    .slice(2)
    .map((line) => line.split(":")[0].trim())
    .filter(Boolean);
  assert.deepEqual(
    names,
    ["lo"],
    "Compatibility runner must have only loopback",
  );
  const routes = await readFile("/proc/net/route", "utf8");
  assert.doesNotMatch(
    routes,
    /^\S+\s+00000000\s/m,
    "Default route is not allowed",
  );
  assert.ok(process.getuid() > 0, "Media server must not run as root");
}

async function unusedPort() {
  const probe = createServer();
  const ready = once(probe, "listening");
  probe.listen(0, "127.0.0.1");
  try {
    await ready;
    return probe.address().port;
  } finally {
    if (probe.listening) await new Promise((done) => probe.close(done));
  }
}

async function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  const force = globalThis.setTimeout(() => child.kill("SIGKILL"), 3000);
  try {
    await exited;
  } finally {
    globalThis.clearTimeout(force);
  }
}

async function waitForStatus(child, origin, key, version) {
  const deadline = Date.now() + 40_000;
  do {
    if (child.exitCode !== null || child.signalCode !== null) break;
    let response;
    try {
      response = await globalThis.fetch(
        origin + "/compat/api/v3/system/status",
        {
          headers: { "X-Api-Key": key },
          redirect: "error",
          signal: globalThis.AbortSignal.timeout(1000),
        },
      );
    } catch {
      await delay(250);
      continue;
    }
    if (response.ok) {
      assert.equal((await response.json()).version, version);
      return;
    }
    await response.body?.cancel();
    await delay(250);
  } while (Date.now() < deadline);
  throw new Error("Pinned media server did not become ready in isolation");
}

async function run(kind, binary, version) {
  await requireIsolation();
  const data = await mkdtemp(join(tmpdir(), "arrpilot-arr-compat-"));
  const key = randomBytes(16).toString("hex");
  let child;
  try {
    const port = await unusedPort();
    await writeFile(
      join(data, "config.xml"),
      `<Config>
      <BindAddress>127.0.0.1</BindAddress>
      <Port>${port}</Port>
      <UrlBase>/compat</UrlBase>
      <EnableSsl>False</EnableSsl>
      <LaunchBrowser>False</LaunchBrowser>
      <AnalyticsEnabled>False</AnalyticsEnabled>
      <AuthenticationMethod>Forms</AuthenticationMethod>
      <AuthenticationRequired>Enabled</AuthenticationRequired>
      <ApiKey>${key}</ApiKey>
    </Config>`,
      { mode: 0o600 },
    );

    child = spawn(resolve(binary), ["-nobrowser", "-data=" + data], {
      cwd: data,
      env: { HOME: data, TMPDIR: data, PATH: "/usr/bin:/bin", LANG: "C.UTF-8" },
      stdio: "ignore",
    });
    await once(child, "spawn");
    const origin = "http://127.0.0.1:" + port;
    await waitForStatus(child, origin, key, version);
    const path = kind === "sonarr" ? "series" : "movie";
    const denied = await globalThis.fetch(origin + "/compat/api/v3/" + path, {
      redirect: "manual",
      signal: globalThis.AbortSignal.timeout(1000),
    });
    assert.ok(
      [302, 401, 403].includes(denied.status),
      "Unauthenticated media read must be denied",
    );
    await denied.body?.cancel();
    const createReader =
      kind === "sonarr"
        ? createLocalSonarrSeriesReader
        : createLocalRadarrMoviesReader;
    const read = createReader({
      port,
      key,
      basePath: "/compat",
    });
    assert.deepEqual(
      await read(),
      kind === "sonarr" ? { series: [] } : { movies: [] },
      "Fresh isolated library must be empty",
    );
    process.stdout.write(
      "Read-only compatibility verified with " + kind + " " + version + "\n",
    );
  } finally {
    try {
      if (child?.pid) await stopChild(child);
    } finally {
      await rm(data, { recursive: true, force: true });
    }
  }
}

const [binary, version, kind = "sonarr"] = process.argv.slice(2);
if (
  !binary ||
  !version ||
  !/^\d+\.\d+\.\d+\.\d+$/.test(version) ||
  (kind !== "sonarr" && kind !== "radarr")
)
  throw new Error("Pass the explicit local binary path and pinned version");
await run(kind, binary, version);
