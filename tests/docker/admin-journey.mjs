import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, request as httpRequest } from "node:http";
import {
  createServer as createHttpsServer,
  request as httpsRequest,
} from "node:https";
import { dirname, join } from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { URL, URLSearchParams } from "node:url";
import {
  acquireStartupDatabase,
  issueOfflineBootstrapToken,
} from "@arrpilot/database";

import { demoDestinationSettingsPath } from "@arrpilot/core";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import {
  readArrProfiles,
  readArrRootFolders,
} from "./dist/application/arr-default-references.js";
import {
  projectDemoRadarrWorks,
  projectDemoSonarrWorks,
} from "./dist/application/demo-work-projection.js";
import { createLocalDualArrLibrary } from "./dist/application/local-dual-arr-library.js";
import { readDemoSeries } from "./dist/application/demo-series.js";
import { registerDemoLibrarySourcesReadTool } from "./dist/http/demo-series-mcp.js";
import { createPrivateWebLogin } from "./dist/application/private-web-login.js";
import { startProxyBrowserRehearsal } from "./dist/application/start-proxy-browser-rehearsal.js";
import { resolveWebSession } from "./dist/application/resolve-web-session.js";
import { runLocalTotpServe } from "./dist/cli/local-totp-serve.js";
import { runLocalPreviewServe } from "./dist/cli/local-preview-serve.js";
import { localBootstrapPath } from "./dist/http/local-bootstrap-endpoint.js";
import { localEnrollmentAdmissionPath } from "./dist/http/local-enrollment-admission-transport.js";
import {
  localEnrollmentBeginPath,
  localEnrollmentConfirmPath,
} from "./dist/http/local-enrollment-routes.js";
import { createLocalWebLoginRoutes } from "./dist/http/local-web-login-routes.js";
import {
  createLocalArrNativeProfileFixture,
  createLocalArrReadFixture,
  createLocalArrRootFolderFixture,
} from "./dist/infrastructure/local-arr-read-fixture.js";
import { loadLocalWebPreviewBundle } from "./dist/infrastructure/local-web-preview-bundle.js";
import { loadExternalSecretEnvelope } from "./dist/infrastructure/external-encryption-key.js";
import { startLocalBootstrapSession } from "./dist/infrastructure/local-bootstrap-session.js";

// Test-only client: the suite injects it via stdin inside a networkless
// container. Neither the file nor the login fixture is part of runtime setup.
const database = process.env.ARRPILOT_DATABASE_FILE;
assert.equal(database, "/var/lib/arrpilot/data/arrpilot.sqlite");
const host = "127.0.0.1";
const email =
  process.env.ARRPILOT_SMOKE_TERMINAL_OPERATOR === "1"
    ? "terminal-first-admin@example.invalid"
    : "docker-first-admin@example.invalid";
const sandbox = join(dirname(database), ".admin-journey");
const passwordFile = join(sandbox, "password-fixture");
const keyFile = join(sandbox, "key-fixture");
const seedFile = join(sandbox, "authenticator-fixture");
const keyConfig = { ARRPILOT_ENCRYPTION_KEY_FILE: keyFile };
const stepMs = 30_000;

function readDb(query) {
  const db = new DatabaseSync(database, {
    readOnly: true,
    allowExtension: false,
  });
  try {
    return db.prepare(query).get();
  } finally {
    db.close();
  }
}

function sessions() {
  return readDb("SELECT count(*) AS n FROM web_sessions").n;
}

async function secret(path) {
  const info = await lstat(path);
  assert.ok(info.isFile() && info.nlink === 1 && (info.mode & 0o777) === 0o600);
  return readFile(path);
}
const writeSecret = (path, data) =>
  writeFile(path, data, { mode: 0o600, flag: "wx" });

function requireLoopback(port) {
  const localPort = port.toString(16).padStart(4, "0").toUpperCase();
  const sockets = (path) =>
    readFileSync(path, "utf8")
      .split("\n")
      .slice(1)
      .map((line) => line.trim().split(/\s+/))
      .filter(
        (columns) =>
          columns[3] === "0A" && columns[1]?.endsWith(":" + localPort),
      )
      .map((columns) => columns[1]);
  assert.deepEqual(sockets("/proc/net/tcp"), ["0100007F:" + localPort]);
  assert.deepEqual(sockets("/proc/net/tcp6"), []);
}

function get(origin, path, cookie) {
  return globalThis.fetch(origin + path, {
    redirect: "error",
    headers: cookie ? { Cookie: cookie } : {},
    signal: globalThis.AbortSignal.timeout(6000),
  });
}

function post(origin, path, body, cookie) {
  return globalThis.fetch(origin + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: globalThis.AbortSignal.timeout(6000),
  });
}

async function empty(response, status) {
  assert.equal(response.status, status);
  assert.ok(
    (await response.text()) === "",
    "private response must not expose a body",
  );
}

function readCookie(response, prefix) {
  const cookie = response.headers.getSetCookie().at(-1)?.split(";")[0];
  assert.ok(
    Boolean(cookie?.startsWith(prefix)),
    "expected a private fixture cookie",
  );
  return cookie;
}

function readSeed(value) {
  assert.ok(typeof value === "string", "expected a private setup response");
  // Do not surface the original URI on a parse failure.
  let uri;
  try {
    uri = new URL(value);
  } catch {
    throw new Error("Unusable fixture setup URI");
  }
  assert.equal(uri.protocol, "otpauth:");
  assert.equal(uri.hostname, "totp");
  const encoded = uri.searchParams.get("secret");
  assert.ok(/^[A-Z2-7]{32}$/.test(encoded ?? ""), "invalid fixture seed");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const seed = Buffer.alloc(20);
  let bits = 0;
  let carry = 0;
  let index = 0;
  for (const symbol of encoded) {
    carry = (carry << 5) | alphabet.indexOf(symbol);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      seed[index++] = (carry >> bits) & 255;
      carry &= (1 << bits) - 1;
    }
  }
  return seed;
}

function codeAt(seed, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", seed).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const code = (digest.readUInt32BE(offset) & 0x7fff_ffff) % 1_000_000;
  digest.fill(0);
  return String(code).padStart(6, "0");
}

async function bootstrap() {
  assert.equal(readDb("SELECT count(*) AS n FROM user_accounts").n, 0);
  await mkdir(sandbox, { mode: 0o700 });
  const password = randomBytes(24).toString("base64url");
  await writeSecret(passwordFile, password);
  await writeSecret(keyFile, randomBytes(32).toString("hex"));

  const proof = await issueOfflineBootstrapToken(database);
  assert.ok(proof !== null, "expected a first-run proof");
  const session = await startLocalBootstrapSession(database, { host, port: 0 });
  assert.equal(session.kind, "listening");
  try {
    requireLoopback(session.port);
    const origin = `http://${host}:${session.port}`;
    const page = await get(origin, "/");
    assert.equal(page.status, 200);
    assert.match(page.headers.get("cache-control"), /no-store/);
    await page.body?.cancel();
    await empty(
      await post(origin, localBootstrapPath, {
        email,
        password,
        token: proof.token,
      }),
      204,
    );
    await session.done;
  } finally {
    await session.close();
  }
  const state = readDb(
    "SELECT token_digest, completed_at_ms FROM bootstrap_state WHERE id = 1",
  );
  assert.ok(
    state.token_digest === null && Number.isSafeInteger(state.completed_at_ms),
  );
  assert.ok(
    (await issueOfflineBootstrapToken(database)) === null,
    "bootstrap proof must stay consumed",
  );
  const reopened = await startLocalBootstrapSession(database, {
    host,
    port: 0,
  });
  if (reopened.kind === "listening") await reopened.close();
  assert.equal(reopened.kind, "not_pending");
  const row = readDb(
    "SELECT count(*) AS n, sum(role_key = 'administrator' AND is_active = 1) AS active FROM user_accounts",
  );
  assert.equal(row.n, 1);
  assert.equal(row.active, 1);
  assert.equal(sessions(), 0);
}

async function enroll() {
  const password = (await secret(passwordFile)).toString("utf8");
  const abort = new globalThis.AbortController();
  const ready = Promise.withResolvers();
  let origin;
  const started = runLocalTotpServe(
    database,
    keyConfig,
    {
      stdout(line) {
        const shownOrigin = /^http:\/\/127\.0\.0\.1:[0-9]+\n$/.test(line);
        if (shownOrigin) origin = line.trim();
        else {
          const captured = /^Local enrollment code: ([^\r\n]+)\n$/.exec(
            line,
          )?.[1];
          if (origin && captured) ready.resolve({ origin, captured });
          else ready.reject(new Error("Unexpected local fixture prompt"));
        }
      },
      stderr() {
        // The product CLI owns terminal output. Never forward test prompt data.
      },
    },
    abort.signal,
  );
  try {
    const prompt = await Promise.race([
      ready.promise,
      started.then(() => {
        throw new Error("Enrollment terminated before admission");
      }),
    ]);
    requireLoopback(Number(new URL(prompt.origin).port));
    const admission = await post(prompt.origin, localEnrollmentAdmissionPath, {
      code: prompt.captured,
    });
    assert.equal(admission.status, 200);
    const { continuation } = await admission.json();
    assert.ok(typeof continuation === "string" && continuation.length === 43);
    const setup = await post(prompt.origin, localEnrollmentBeginPath, {
      continuation,
      email,
      password,
    });
    assert.equal(setup.status, 200);
    const seed = readSeed((await setup.json()).setupUri);
    try {
      const code = codeAt(seed, Math.floor(Date.now() / stepMs));
      await empty(
        await post(prompt.origin, localEnrollmentConfirmPath, {
          continuation,
          code,
        }),
        204,
      );
      assert.equal(await started, 0);
      await writeSecret(seedFile, seed);
    } finally {
      seed.fill(0);
    }
    const factor = readDb(
      "SELECT COUNT(*) AS n, MAX(confirmed_at_ms) AS confirmed FROM totp_factors",
    );
    assert.equal(factor.n, 1);
    assert.ok(Number.isSafeInteger(factor.confirmed));
    assert.equal(sessions(), 0);
  } finally {
    abort.abort();
    await started;
  }
}

const kitCataloguePath = "/api/v1/demo/library";
const kitSourceIds = {
  sonarr: "sonarr-kit-test",
  radarr: "radarr-kit-test",
};

function seedKitCatalogueGrants() {
  const db = new DatabaseSync(database, { allowExtension: false });
  try {
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM arr_instances").get().n,
      0,
    );
    const account = db
      .prepare(
        "SELECT id FROM user_accounts WHERE email_normalized = ? AND is_active = 1",
      )
      .get(email);
    assert.ok(
      account?.id,
      "expected the already enrolled fixture administrator",
    );
    db.exec("BEGIN IMMEDIATE");
    try {
      const insert = db.prepare(
        "INSERT INTO arr_instances (id,kind,name,is_enabled) VALUES (?,?,?,1)",
      );
      const grant = db.prepare(
        "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')",
      );
      for (const [kind, id] of Object.entries(kitSourceIds)) {
        insert.run(id, kind, id);
        grant.run(account.id, id);
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return account.id;
  } finally {
    db.close();
  }
}

function revokeKitSonarr(accountId) {
  const db = new DatabaseSync(database, { allowExtension: false });
  try {
    assert.equal(
      db
        .prepare(
          "DELETE FROM arr_instance_grants WHERE user_id = ? AND instance_id = ?",
        )
        .run(accountId, kitSourceIds.sonarr).changes,
      1,
    );
  } finally {
    db.close();
  }
}

function restoreKitSonarr(accountId) {
  const db = new DatabaseSync(database, { allowExtension: false });
  try {
    assert.equal(
      db
        .prepare(
          "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,'read')",
        )
        .run(accountId, kitSourceIds.sonarr).changes,
      1,
    );
  } finally {
    db.close();
  }
}

async function openKitArr(kind, cataloguePath, entries, profile, folders) {
  const key = randomBytes(24).toString("hex");
  const requests = [];
  let catalogue = entries;
  const server = createServer((request, response) => {
    requests.push(request.url);
    if (request.method !== "GET" || request.headers["x-api-key"] !== key) {
      response.writeHead(403).end();
      return;
    }
    const data =
      request.url === cataloguePath
        ? catalogue
        : request.url === "/api/v3/qualityprofile"
          ? [profile]
          : request.url === "/api/v3/rootfolder"
            ? folders
            : null;
    if (data === null) {
      response.writeHead(503).end();
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(data));
  });
  const close = async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
  };
  const listening = once(server, "listening");
  server.listen(0, host);
  try {
    await listening;
    const { port } = server.address();
    requireLoopback(port);
    const options = { port, key };
    const encode = (value) => Buffer.from(JSON.stringify(value));
    const readProfiles = createLocalArrNativeProfileFixture(
      kind,
      (value) => readArrProfiles(encode(value)),
      options,
    );
    const readFolders = createLocalArrRootFolderFixture(
      kind,
      (value) => readArrRootFolders(encode(value)),
      options,
    );
    return {
      options,
      requests,
      expectedSettings: {
        profiles: [{ id: profile.id, label: profile.name }],
        folders: folders.map(({ id, path }) => ({ id, label: path })),
      },
      setCatalogue: (value) => {
        catalogue = value;
      },
      async settings() {
        const [profiles, folders] = await Promise.all([
          readProfiles(),
          readFolders(),
        ]);
        return { profiles, folders };
      },
      close,
    };
  } catch (error) {
    if (server.listening) await close();
    throw error;
  }
}

async function createKitCatalogue(lease) {
  const item = readDemoSeries().series[0];
  assert.ok(item, "expected one fictitious series");
  const movie = {
    id: 21,
    title: "Film fictif du kit",
    year: 2026,
    monitored: true,
    hasFile: false,
  };
  // Same native IDs on the two services, to prove the destination is explicit.
  const sonarr = await openKitArr(
    "Sonarr",
    "/api/v3/series",
    [item],
    { id: 7, name: "Séries HD du kit" },
    [{ id: 1, path: "/fictif/series" }],
  );
  let radarr;
  try {
    radarr = await openKitArr(
      "Radarr",
      "/api/v3/movie",
      [movie],
      { id: 7, name: "Films HD du kit" },
      [{ id: 1, path: "/fictif/films" }],
    );
    const readSeries = createLocalArrReadFixture(
      "Sonarr",
      (value) => projectDemoSonarrWorks(kitSourceIds.sonarr, value),
      sonarr.options,
    );
    const readMovies = createLocalArrReadFixture(
      "Radarr",
      (value) => projectDemoRadarrWorks(kitSourceIds.radarr, value),
      radarr.options,
    );
    const read = createLocalDualArrLibrary({
      sonarr: {
        id: kitSourceIds.sonarr,
        read: async ({ signal }) => ({
          catalogue: (await readSeries(signal)).catalogue,
          episodes: new Map(),
        }),
      },
      radarr: {
        id: kitSourceIds.radarr,
        read: async ({ signal }) => ({
          catalogue: (await readMovies(signal)).catalogue,
          films: new Map(),
        }),
      },
      asOf: "2026-12-13",
      getScope: async (actor) => {
        const current = await lease.readArrReadScope(actor);
        return current === null ? null : new Set(current);
      },
    });
    const library = async (actor) => (await read(actor))?.library ?? null;
    return {
      sonarr,
      radarr,
      expected: {
        sources: [
          {
            id: kitSourceIds.radarr,
            kind: "radarr",
            status: "available",
            library: { movies: [movie] },
          },
          {
            id: kitSourceIds.sonarr,
            kind: "sonarr",
            status: "available",
            library: { series: [item] },
          },
        ],
      },
      library,
      async health(actor) {
        const view = await library(actor);
        return view === null
          ? null
          : {
              sources: view.sources.map(({ id, status }) => ({
                id,
                state: status,
              })),
            };
      },
      settings(source) {
        if (source === kitSourceIds.sonarr) return sonarr.settings();
        if (source === kitSourceIds.radarr) return radarr.settings();
        return null;
      },
      close: () => Promise.all([sonarr.close(), radarr.close()]),
    };
  } catch (error) {
    await Promise.all([sonarr.close(), radarr?.close()]);
    throw error;
  }
}

async function readKitMcp(origin, lease, catalogue, cookie) {
  const prefix = "arrpilot-dev-session=";
  const token = cookie?.startsWith(prefix)
    ? cookie.slice(prefix.length)
    : undefined;
  // This handler is called in memory by the test only. Its subject is the
  // actual Web session from the two-factor login, never a fixture account ID.
  const mcp = createMcpHandler(
    () => {
      const server = new McpServer({
        name: "arrpilot-kit-read-fixture",
        version: "0.0.0",
      });
      registerDemoLibrarySourcesReadTool(server, async () => {
        if (!token) return null;
        const session = await resolveWebSession(token, lease.readWebSession);
        return session ? catalogue.library(session.userId) : null;
      });
      return server;
    },
    { maxRequestBodySize: 64 * 1024 },
  );
  try {
    const response = await mcp.fetch(
      new globalThis.Request(origin + "/mcp", {
        method: "POST",
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "list_demo_library_sources", arguments: {} },
        }),
      }),
    );
    assert.equal(response.status, 200);
    const body = await response.text();
    const json = response.headers
      .get("content-type")
      ?.startsWith("text/event-stream")
      ? body
          .split("\n")
          .find((line) => line.startsWith("data: "))
          ?.slice(6)
      : body;
    assert.ok(json);
    return JSON.parse(json).result;
  } finally {
    await mcp.close();
  }
}

async function verifyKitRead(origin, lease, catalogue, accountId, session) {
  const { sonarr, radarr, expected } = catalogue;
  const verifyBoth = async (view) => {
    const web = await get(origin, kitCataloguePath, session);
    assert.equal(web.status, 200);
    assert.equal(web.headers.get("cache-control"), "no-store");
    assert.deepEqual(await web.json(), view);
    assert.deepEqual(
      (await readKitMcp(origin, lease, catalogue, session)).structuredContent,
      view,
    );
  };
  await verifyBoth(expected);
  assert.deepEqual(sonarr.requests, ["/api/v3/series", "/api/v3/series"]);
  assert.deepEqual(radarr.requests, ["/api/v3/movie", "/api/v3/movie"]);

  for (const [kind, fixture] of [
    ["sonarr", sonarr],
    ["radarr", radarr],
  ]) {
    const other = kind === "sonarr" ? radarr : sonarr;
    const source = kitSourceIds[kind];
    const otherCount = other.requests.filter((route) =>
      route.endsWith("folder"),
    ).length;
    const web = await get(
      origin,
      demoDestinationSettingsPath + "?source=" + source,
      session,
    );
    assert.equal(web.status, 200);
    assert.deepEqual(await web.json(), { source, ...fixture.expectedSettings });
    assert.equal(
      fixture.requests.filter((route) => route === "/api/v3/qualityprofile")
        .length,
      1,
    );
    assert.equal(
      fixture.requests.filter((route) => route === "/api/v3/rootfolder").length,
      1,
    );
    assert.equal(
      other.requests.filter((route) => route.endsWith("folder")).length,
      otherCount,
    );
  }

  sonarr.setCatalogue(null);
  await verifyBoth({
    sources: [
      expected.sources[0],
      { id: kitSourceIds.sonarr, kind: "sonarr", status: "unavailable" },
    ],
  });
  const unavailable = await get(
    origin,
    demoDestinationSettingsPath + "?source=" + kitSourceIds.sonarr,
    session,
  );
  await empty(unavailable, 404);
  assert.equal(
    sonarr.requests.filter((route) => route === "/api/v3/qualityprofile")
      .length,
    1,
  );

  sonarr.setCatalogue([]);
  await verifyBoth({
    sources: [
      expected.sources[0],
      { ...expected.sources[1], library: { series: [] } },
    ],
  });
  sonarr.setCatalogue(expected.sources[1].library.series);
  await verifyBoth(expected);

  revokeKitSonarr(accountId);
  sonarr.requests.length = 0;
  radarr.requests.length = 0;
  await verifyBoth({ sources: [expected.sources[0]] });
  const revoked = await get(
    origin,
    demoDestinationSettingsPath + "?source=" + kitSourceIds.sonarr,
    session,
  );
  await empty(revoked, 404);
  assert.deepEqual(sonarr.requests, []);
  assert.ok(
    radarr.requests.length >= 2 &&
      radarr.requests.every((route) => route === "/api/v3/movie"),
  );
  assert.equal(sessions(), 1);
}

async function withPackagedPreview(mode, step) {
  const stopping = new globalThis.AbortController();
  const address = Promise.withResolvers();
  let errors = 0;
  const task = runLocalPreviewServe(
    database,
    keyConfig,
    {
      stdout: (out) => address.resolve(out.trim()),
      stderr: () => errors++,
    },
    stopping.signal,
    mode,
  );
  let result;
  try {
    const origin = await Promise.race([
      address.promise,
      task.then(() => {
        throw new Error("The packaged preview did not start");
      }),
    ]);
    assert.ok(/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/u.test(origin));
    const port = Number(new URL(origin).port);
    requireLoopback(port);
    result = await step(origin);
  } finally {
    stopping.abort();
    assert.equal(await task, 0);
  }
  assert.equal(errors, 0);
  return result;
}

async function anonymousPreview(origin) {
  const response = await globalThis.fetch(origin, {
    redirect: "manual",
    signal: globalThis.AbortSignal.timeout(6000),
  });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/login");
  await response.body?.cancel();
}

async function verifyPackagedPreviewBoot(mode) {
  await withPackagedPreview(mode, async (origin) => {
    await anonymousPreview(origin);
    await empty(
      await get(origin, "/api/v1/demo/instance-drafts"),
      mode === "source-setup" ? 401 : 404,
    );
    await empty(await get(origin, "/mcp"), 404);
  });
  assert.equal(sessions(), 0);
}

async function freshCode(seed, enrolledStep) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const now = Date.now();
    const step = Math.floor(now / stepMs);
    const next = (step + 1) * stepMs;
    const candidate = codeAt(seed, step);
    if (
      step > enrolledStep &&
      next - now > 7500 &&
      candidate !== codeAt(seed, step - 1) &&
      candidate !== codeAt(seed, step + 1)
    )
      return candidate;
    await delay(next - now + 200);
  }
  throw new Error("Expected a fresh fixture TOTP step");
}

async function privateDockerWeb(stage) {
  const origin = process.env.ARRPILOT_SMOKE_PRIVATE_ORIGIN;
  assert.ok(/^http:\/\/127\.0\.0\.1:\d{1,5}$/u.test(origin ?? ""));
  const path = "/api/v1/demo/";
  const draftPath = path + "instance-drafts";
  await empty(await get(origin, draftPath), 401);
  const password = await secret(passwordFile);
  const seed = await secret(seedFile);
  const enrolledStep = readDb(
    "SELECT last_accepted_step AS step FROM totp_factors",
  ).step;
  try {
    const code = await freshCode(seed, enrolledStep);
    const attempt = await post(origin, path + "login/password", {
      email,
      password: password.toString("utf8"),
    });
    await empty(attempt, 204);
    const challenge = readCookie(attempt, "arrpilot-dev-challenge=");
    await empty(await get(origin, draftPath, challenge), 401);
    const login = await post(origin, path + "login/totp", { code }, challenge);
    await empty(login, 204);
    const cookie = readCookie(login, "arrpilot-dev-session=");
    const page = await get(origin, "/", cookie);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /data-private-source-setup/u);
    const initial = await (await get(origin, draftPath, cookie)).json();
    if (stage === "drafts") {
      let input = "";
      process.stdin.setEncoding("utf8");
      for await (const chunk of process.stdin) {
        input += chunk;
        assert.ok(input.length < 4096, "Invalid source fixture");
      }
      const sources = JSON.parse(input);
      const approvals = [];
      assert.deepEqual(initial.items, []);
      assert.notEqual(initial.privateReadAvailable, true);
      for (const kind of ["sonarr", "radarr"]) {
        const { baseUrl, address, apiKey } = sources[kind];
        assert.ok(
          new RegExp(
            "^https://" + kind + "-docker[.]fixture[.]invalid:[0-9]{1,5}/$",
          ).test(baseUrl),
          "Invalid fixture origin",
        );
        assert.equal(address, "192.168.249.17");
        assert.ok(/^[A-Za-z0-9_-]{32}$/u.test(apiKey), "Invalid fixture key");
        const response = await globalThis.fetch(origin + draftPath, {
          method: "POST",
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            "X-ArrPilot-Csrf": initial.csrf,
            Cookie: cookie,
          },
          body: JSON.stringify({
            kind,
            name: kind + " private rehearsal",
            baseUrl,
            apiKey,
          }),
          redirect: "error",
          signal: globalThis.AbortSignal.timeout(6000),
        });
        assert.equal(response.status, 201);
        const body = await response.text();
        assert.ok(!body.includes(apiKey));
        const draft = JSON.parse(body);
        assert.equal(draft.state, "draft");
        approvals.push({
          draftId: draft.id,
          baseUrl,
          address,
          keySha256: createHash("sha256").update(apiKey).digest("hex"),
        });
      }
      const saved = await (await get(origin, draftPath, cookie)).json();
      assert.deepEqual(saved.items.map(({ kind }) => kind).sort(), [
        "radarr",
        "sonarr",
      ]);
      await empty(await get(origin, draftPath + "/private-read", cookie), 404);
      process.stdout.write(
        JSON.stringify({ version: 1, sources: approvals }) + "\n",
      );
    } else {
      assert.equal(initial.privateReadAvailable, true);
      assert.equal(initial.items.length, 2);
      const observed = [];
      const readDraft = (body) =>
        globalThis.fetch(origin + draftPath + "/private-read", {
          method: "POST",
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            "X-ArrPilot-Csrf": initial.csrf,
            Cookie: cookie,
          },
          body: JSON.stringify(body),
          redirect: "error",
          signal: globalThis.AbortSignal.timeout(6000),
        });
      const missing = await readDraft({
        draftId: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
        checkApproval: true,
      });
      assert.equal(missing.status, 200);
      assert.deepEqual(await missing.json(), { state: "not-approved" });
      for (const kind of ["sonarr", "radarr"]) {
        const draft = initial.items.find((item) => item.kind === kind);
        assert.ok(draft?.state === "draft");
        const checked = await readDraft({
          draftId: draft.id,
          checkApproval: true,
        });
        assert.equal(checked.status, 200);
        assert.deepEqual(await checked.json(), { state: "approval-matched" });
        const response = await readDraft({ draftId: draft.id });
        assert.equal(response.status, 200);
        const data = await response.json();
        if (kind === "sonarr" && stage === "degraded") {
          assert.equal(data.state, "unavailable");
          assert.ok(["connection-unverified", "timeout"].includes(data.reason));
          assert.deepEqual(Object.keys(data).sort(), ["reason", "state"]);
          continue;
        }
        assert.equal(data.state, "available");
        assert.equal(data.kind, kind);
        assert.match(data.observation, /^\d{13}[.][a-f0-9]{64}$/u);
        observed.push({ draftId: draft.id, observation: data.observation });
        const entries =
          kind === "sonarr" ? data.library.series : data.library.movies;
        if (process.env.ARRPILOT_SMOKE_PRIVATE_NATIVE === "1") {
          assert.equal(entries.length, 512);
          assert.equal(
            data.version,
            kind === "sonarr" ? "4.0.20.3014" : "7.0.3.10918",
          );
          const first = entries.find(
            ({ title }) =>
              title ===
              (kind === "sonarr" ? "Le Phare en carton" : "L’Île en papier"),
          );
          assert.ok(first);
          assert.equal(first.year, 2024);
          assert.equal(first.monitored, true);
          assert.equal(
            first.canonicalId,
            kind === "sonarr" ? 2_000_000_001 : 2_000_000_003,
          );
          assert.equal("path" in first, false);
          if (kind === "radarr") {
            assert.equal(first.hasFile, false);
            assert.deepEqual(first.releaseDates, {
              digitalOn: "2024-01-02",
              physicalOn: "2024-02-02",
            });
            assert.equal("digitalRelease" in first, false);
            assert.equal("physicalRelease" in first, false);
            process.stdout.write(
              "The packaged private Web kept separate native Radarr release dates for a movie without a reported file.\n",
            );
          } else {
            assert.equal(first.reportedEpisodeFiles, 1);
            assert.equal("releaseDates" in first, false);
          }
          if (kind === "radarr") {
            const present = entries.find(
              ({ title }) => title === "Film fictif 2",
            );
            assert.ok(present?.hasFile);
            assert.equal(present.reportedResolution, 2160);
            assert.equal(present.reportedFileBytes, 5368709120);
            assert.equal("movieFile" in present, false);
            assert.equal("path" in present, false);
            process.stdout.write(
              "The packaged private Web kept declared native Radarr 2160p and size, without the file path.\n",
            );
          }
          const last = entries.find(
            ({ title }) =>
              title ===
              (kind === "sonarr" ? "Série fictive 512" : "Film fictif 512"),
          );
          assert.ok(last);
          assert.equal(last.monitored, false);
        } else {
          assert.equal(entries.length, 512);
          const titlePrefix =
            (kind === "sonarr" ? "Sonarr" : "Radarr") + " Docker fixture ";
          assert.equal(entries[0].title, titlePrefix + "1");
          assert.equal(entries[20].title, titlePrefix + "21");
          assert.equal(entries[511].title, titlePrefix + "512");
          assert.equal(entries[20].year, 0);
          assert.equal(entries[0].monitored, true);
          assert.equal(entries[20].monitored, false);
          if (kind === "radarr") {
            assert.equal(entries[0].hasFile, true);
            assert.equal(entries[20].hasFile, false);
          } else {
            assert.equal(entries[0].reportedEpisodeFiles, 1);
            assert.equal(entries[1].reportedEpisodeFiles, undefined);
            assert.equal(entries[20].reportedEpisodeFiles, 0);
          }
        }
        if (kind === "sonarr") {
          const series = entries.find(
            ({ title }) =>
              title ===
              (process.env.ARRPILOT_SMOKE_PRIVATE_NATIVE === "1"
                ? "Le Phare en carton"
                : "Sonarr Docker fixture 1"),
          );
          assert.ok(series);
          const selection = data.episodeSelections?.[series.id];
          assert.match(selection, /^\d{13}[.][a-f0-9]{64}$/u);
          const episodes = (seriesId, includeFileDetails = false) =>
            globalThis.fetch(origin + draftPath + "/private-episodes", {
              method: "POST",
              headers: {
                Origin: origin,
                "Content-Type": "application/json",
                "X-ArrPilot-Csrf": initial.csrf,
                Cookie: cookie,
              },
              body: JSON.stringify({
                draftId: draft.id,
                seriesId,
                selection,
                includeFileDetails,
              }),
              redirect: "error",
              signal: globalThis.AbortSignal.timeout(6000),
            });
          const wrong = await episodes(series.id + 1, true);
          assert.equal(wrong.status, 200);
          assert.deepEqual(await wrong.json(), { state: "selection-invalid" });
          const response = await episodes(series.id);
          assert.equal(response.status, 200);
          const result = await response.json();
          assert.equal(result.state, "available");
          const observedCoverage = [
            {
              seasonNumber: 1,
              total: 2,
              reported: 1,
              noFileAired: 1,
              noFileFuture: 0,
              noFileDateUnknown: 0,
              unknown: 0,
            },
          ];
          assert.deepEqual(result.seasonCoverage, observedCoverage);
          assert.ok(Number.isSafeInteger(result.observedAt));
          assert.deepEqual(
            result.episodes.map(({ availability }) => availability),
            ["noFileAired", "reported"],
          );
          assert.equal(result.episodes.length, 2);
          assert.equal(result.episodes[1].declaredFile, undefined);
          const enriched = await episodes(series.id, true);
          assert.equal(enriched.status, 200);
          const detail = await enriched.json();
          assert.equal(detail.state, "available");
          assert.deepEqual(detail.seasonCoverage, observedCoverage);
          assert.equal(detail.episodes[0].declaredFile, undefined);
          assert.deepEqual(detail.episodes[1].declaredFile, {
            sizeBytes: 345678901,
            resolution: "1920x1080",
            quality: {
              qualityId: 3,
              customFormatIds: [],
              customFormatScore: 0,
            },
          });
          assert.doesNotMatch(
            JSON.stringify(detail),
            /fictional-sonarr-copy|synthetic\/untrusted|episodeFileId/u,
          );
          const [first] = result.episodes;
          assert.equal(first.title, "La lumière de papier");
          assert.equal(first.seasonNumber, 1);
          assert.equal(first.episodeNumber, 1);
          assert.equal(first.hasFile, false);
          assert.equal(first.monitored, true);
          assert.equal(first.airDate, "2024-01-02");
          assert.equal(
            new Date(first.airDateUtc).toISOString(),
            "2024-01-02T20:00:00.000Z",
          );
          assert.deepEqual(Object.keys(first).sort(), [
            "airDate",
            "airDateUtc",
            "availability",
            "episodeNumber",
            "hasFile",
            "monitored",
            "seasonNumber",
            "title",
          ]);
          process.stdout.write(
            "The packaged private Web read one selected Sonarr series episode list without exposing raw episode data.\n",
          );
          const calendar = await globalThis.fetch(
            origin + draftPath + "/private-sonarr-calendar",
            {
              method: "POST",
              headers: {
                Origin: origin,
                "Content-Type": "application/json",
                "X-ArrPilot-Csrf": initial.csrf,
                Cookie: cookie,
              },
              body: JSON.stringify({
                draftId: draft.id,
                window: { from: "2024-01-09", to: "2024-01-09" },
              }),
              redirect: "error",
              signal: globalThis.AbortSignal.timeout(6000),
            },
          );
          assert.equal(calendar.status, 200);
          const agenda = await calendar.json();
          assert.equal(agenda.state, "available");
          assert.deepEqual(agenda.rows, [
            {
              seriesTitle: series.title,
              seasonNumber: 1,
              episodeNumber: 2,
              episodeTitle: "Le fichier fictif",
              airDateUtc: "2024-01-09T20:00:00.000Z",
              monitored: true,
              hasFile: true,
            },
          ]);
          process.stdout.write(
            "The packaged private Web kept just the observed Sonarr episode inside the chosen UTC day.\n",
          );
        } else {
          assert.equal(data.episodeSelections, undefined);
        }
      }
      const agendaInput = {
        sonarrSource: initial.items.find((item) => item.kind === "sonarr").id,
        radarrSource: initial.items.find((item) => item.kind === "radarr").id,
        window: { from: "2024-01-02", to: "2024-01-09" },
        fileState: "none",
      };
      const requestAgenda = (endpoint) =>
        globalThis.fetch(origin + draftPath + endpoint, {
          method: "POST",
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            "X-ArrPilot-Csrf": initial.csrf,
            Cookie: cookie,
          },
          body: JSON.stringify(agendaInput),
          redirect: "error",
          signal: globalThis.AbortSignal.timeout(13000),
        });
      const agenda = await requestAgenda("/private-mixed-agenda");
      assert.equal(agenda.status, 200);
      const mixed = await agenda.json();
      const degraded = stage === "degraded";
      assert.deepEqual(mixed.sources, {
        sonarr: degraded ? "unavailable" : "observed",
        radarr: "observed",
      });
      assert.equal(mixed.state, degraded ? "partial" : "observed");
      assert.ok(mixed.rows.every((row) => row.hasFile === false));
      assert.ok(
        mixed.rows.some(
          (row) =>
            row.kind === "movie-release" &&
            row.releaseKind === "digitalOn" &&
            row.day === "2024-01-02" &&
            !("airDateUtc" in row),
        ),
      );
      assert.equal(
        mixed.rows.some(
          (row) =>
            row.kind === "episode" &&
            row.airDateUtc === "2024-01-02T20:00:00.000Z",
        ),
        !degraded,
      );
      process.stdout.write(
        "The packaged private Web combined the native dates and preserved Radarr when Sonarr was unavailable.\n",
      );
      const calendarExport = await requestAgenda(
        "/private-mixed-agenda-export",
      );
      if (degraded) {
        await empty(calendarExport, 409);
        assert.equal(calendarExport.headers.get("content-disposition"), null);
      } else {
        assert.equal(calendarExport.status, 200);
        assert.match(
          calendarExport.headers.get("content-type") ?? "",
          /^text\/calendar\b/u,
        );
        assert.equal(
          calendarExport.headers.get("content-disposition"),
          'attachment; filename="arrpilot-agenda.ics"',
        );
        assert.equal(calendarExport.headers.get("cache-control"), "no-store");
        const ics = await calendarExport.text();
        assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n"));
        assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
        const lines = ics.replaceAll("\r\n ", "").split("\r\n");
        assert.ok(lines.includes("DTSTART:20240102T200000Z"));
        assert.ok(lines.includes("DTSTART;VALUE=DATE:20240102"));
        assert.ok(!lines.includes("DTSTART:20240109T200000Z"));
        const uids = lines.filter((line) => line.startsWith("UID:"));
        assert.equal(uids.length, mixed.totalMatches);
        assert.equal(new Set(uids).size, uids.length);
        assert.ok(
          uids.every((uid) =>
            /^UID:[a-f0-9]{64}@arrpilot[.]invalid$/u.test(uid),
          ),
        );
        for (const id of [agendaInput.sonarrSource, agendaInput.radarrSource])
          assert.ok(!ics.includes(id));
      }
      process.stdout.write(
        degraded
          ? "The packaged private Web refused a calendar export when Sonarr was unavailable.\n"
          : "The packaged private Web exported both native calendars with the selected file filter.\n",
      );
      const checkExport = (sources) =>
        globalThis.fetch(origin + draftPath + "/private-export-check", {
          method: "POST",
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            "X-ArrPilot-Csrf": initial.csrf,
            Cookie: cookie,
          },
          body: JSON.stringify({ sources }),
          redirect: "error",
          signal: globalThis.AbortSignal.timeout(6000),
        });
      const invalid = observed.map((entry) => ({
        ...entry,
        observation:
          entry.observation.slice(0, -1) +
          (entry.observation.endsWith("a") ? "b" : "a"),
      }));
      await empty(await checkExport(observed), 204);
      await empty(await checkExport(invalid), 409);
      process.stdout.write(
        "The packaged export check revalidated the observed catalogue and rejected an altered proof without reading Arr again.\n",
      );
    }
    await empty(await get(origin, "/mcp", cookie), 404);
  } finally {
    password.fill(0);
    seed.fill(0);
  }
}

async function privateDockerMcp() {
  const origin = process.env.ARRPILOT_SMOKE_PRIVATE_ORIGIN;
  const issuer = new URL(process.env.ARRPILOT_SMOKE_PRIVATE_ISSUER ?? "");
  const resource = new URL(process.env.ARRPILOT_SMOKE_PRIVATE_MCP ?? "");
  assert.match(origin, /^http:\/\/localhost:[0-9]{1,5}$/u);
  assert.match(issuer.origin, /^http:\/\/127[.]0[.]0[.]1:[0-9]{1,5}$/u);
  assert.match(resource.origin, /^http:\/\/127[.]0[.]0[.]1:[0-9]{1,5}$/u);
  assert.equal(resource.pathname, "/mcp");
  for (const endpoint of [new URL(origin), issuer, resource])
    requireLoopback(Number(endpoint.port));
  const client = "arrpilot-local-test";
  const redirect = "http://127.0.0.1:48900/client-callback";
  const tool = "read_local_arr_catalogue_page";
  const password = await secret(passwordFile);
  const seed = await secret(seedFile);
  const send = (url, options) =>
    globalThis.fetch(url, {
      redirect: "manual",
      signal: globalThis.AbortSignal.timeout(6000),
      ...options,
    });
  const jar = new Map();
  function useCookies(headers) {
    for (const row of headers.getSetCookie()) {
      const match = /^([^=]+)=([^;]*)/u.exec(row);
      if (match?.[2]) jar.set(match[1], match[2]);
      else if (match) jar.delete(match[1]);
    }
  }
  async function freshToken(session, selectedSources, matches, browserUrl) {
    const input = new URL(browserUrl ?? "/auth", issuer);
    assert.equal(input.origin, issuer.origin);
    assert.equal(input.pathname, "/auth");
    const verifier = randomBytes(32).toString("base64url");
    const state = browserUrl
      ? input.searchParams.get("state")
      : randomBytes(16).toString("base64url");
    assert.ok(state);
    if (!browserUrl)
      input.search = new URLSearchParams({
        response_type: "code",
        client_id: client,
        redirect_uri: redirect,
        scope: "library:read",
        resource: resource.href,
        state,
        code_challenge_method: "S256",
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
      });
    let next = input;
    let handled = false;
    for (let hop = 0; hop < 8; hop++) {
      assert.equal(next.origin, issuer.origin);
      const response = await send(next, {
        headers: {
          Cookie: [...jar].map(([key, value]) => key + "=" + value).join("; "),
        },
      });
      useCookies(response.headers);
      if (response.status === 200) {
        assert.equal(handled, false);
        handled = true;
        const html = await response.text();
        const href = /href="([^"]+)"/u.exec(html)?.[1];
        assert.ok(href);
        const link = new URL(href);
        assert.equal(link.origin, origin);
        assert.equal(link.pathname, "/login");
        const handle = /^#oauth-consent=([a-f0-9]{32})$/u.exec(link.hash)?.[1];
        assert.ok(handle);
        const path = "/api/v1/local-mcp/consent/" + handle;
        await empty(await get(origin, path), 401);
        const preview = await get(origin, path, session);
        assert.equal(preview.status, 200);
        const { csrf, sources } = await preview.json();
        assert.deepEqual([...sources].sort(), [...matches].sort());
        const approval = await send(origin + path, {
          method: "POST",
          headers: {
            Cookie: session,
            Origin: origin,
            "Content-Type": "application/json",
            "X-ArrPilot-Csrf": csrf,
          },
          body: JSON.stringify({ kind: "approve", sources: selectedSources }),
        });
        await empty(approval, 204);
        continue;
      }
      assert.ok([302, 303].includes(response.status));
      const location = response.headers.get("location");
      assert.ok(location);
      await response.body?.cancel();
      next = new URL(location, issuer);
      if (next.origin !== issuer.origin) {
        assert.equal(handled, true);
        assert.equal(next.origin + next.pathname, redirect);
        assert.equal(next.searchParams.get("state"), state);
        const code = next.searchParams.get("code");
        assert.ok(code);
        if (browserUrl) {
          const callback = await send(next);
          assert.equal(callback.status, 200);
          await callback.arrayBuffer();
          return null;
        }
        const exchange = await send(new URL("/token", issuer), {
          method: "POST",
          body: new URLSearchParams({
            grant_type: "authorization_code",
            client_id: client,
            redirect_uri: redirect,
            code,
            code_verifier: verifier,
            resource: resource.href,
          }),
        });
        assert.equal(exchange.status, 200);
        const tokens = await exchange.json();
        assert.ok(tokens.access_token);
        assert.equal(tokens.refresh_token, undefined);
        return tokens.access_token;
      }
    }
    throw new Error("Missing registered local callback");
  }
  async function rpc(token, method, params) {
    const response = await send(resource, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "2025-11-25",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    assert.equal(response.status, 200);
    const body = await response.text();
    const json = response.headers
      .get("content-type")
      ?.startsWith("text/event-stream")
      ? body
          .split("\n")
          .find((line) => line.startsWith("data: "))
          ?.slice(6)
      : body;
    assert.ok(json);
    return JSON.parse(json).result;
  }
  try {
    assert.equal((await send(resource)).status, 401);
    const step = readDb(
      "SELECT last_accepted_step AS step FROM totp_factors",
    ).step;
    const code = await freshCode(seed, step);
    const path = "/api/v1/demo/";
    const first = await post(origin, path + "login/password", {
      email,
      password: password.toString("utf8"),
    });
    await empty(first, 204);
    const challenge = readCookie(first, "arrpilot-dev-challenge=");
    const signed = await post(origin, path + "login/totp", { code }, challenge);
    await empty(signed, 204);
    const session = readCookie(signed, "arrpilot-dev-session=");
    const { items } = await (
      await get(origin, path + "instance-drafts", session)
    ).json();
    const sonarr = items.find((item) => item.kind === "sonarr")?.id;
    const radarr = items.find((item) => item.kind === "radarr")?.id;
    assert.ok(sonarr && radarr);
    const both = [sonarr, radarr];
    const episodeTool = "list_local_sonarr_episodes";
    const destinationTool = "preview_local_arr_destination";
    let sonarrRef;
    for (const [source, other, kind] of [
      [sonarr, radarr, "sonarr"],
      [radarr, sonarr, "radarr"],
    ]) {
      const token = await freshToken(session, [source], both);
      assert.deepEqual(
        (await rpc(token, "tools/list", {})).tools.map(({ name }) => name),
        [
          tool,
          "get_upcoming_movies",
          "get_movie_release_dates",
          episodeTool,
          "get_season_schedule",
          "get_upcoming_seasons",
          "get_season_finales",
          "get_completed_seasons",
          "read_local_sonarr_calendar",
          "get_upcoming_episodes",
          "read_local_arr_agenda",
          "get_calendar",
          "get_calendar_statistics",
          "get_recent_releases",
          "get_unmonitored_upcoming_media",
          "read_local_arr_mixed_catalogue",
          "read_local_arr_work_catalogue",
          destinationTool,
          "read_local_arr_download_queue",
          "read_local_arr_download_queues",
          "read_local_arr_quality_profiles",
          "read_local_arr_wanted_page",
          "read_local_arr_download_history",
          "read_local_arr_media_download_evidence",
          "search_local_arr_release_page",
          "get_release_rejections",
        ],
      );
      const mixed = await rpc(token, "tools/call", {
        name: "read_local_arr_agenda",
        arguments: {
          sonarrSource: sonarr,
          radarrSource: radarr,
          window: { from: "2024-01-02", to: "2024-01-09" },
        },
      });
      assert.equal(mixed.isError ?? false, false);
      assert.equal(mixed.structuredContent?.state, "partial");
      assert.deepEqual(mixed.structuredContent?.sources, {
        sonarr: kind === "sonarr" ? "observed" : "unavailable",
        radarr: kind === "radarr" ? "observed" : "unavailable",
      });
      assert.ok(mixed.structuredContent.rows.length > 0);
      assert.ok(
        mixed.structuredContent.rows.every(
          (row) =>
            row.kind === (kind === "sonarr" ? "episode" : "movie-release"),
        ),
      );
      process.stderr.write(
        "The packaged mixed agenda returned only the OAuth-consented native source and marked the other unavailable.\n",
      );
      const canonical = await rpc(token, "tools/call", {
        name: "get_calendar",
        arguments: {
          sonarrSource: sonarr,
          radarrSource: radarr,
          window: { from: "2024-01-02", to: "2024-01-09" },
        },
      });
      assert.deepEqual(canonical.structuredContent, mixed.structuredContent);
      const stats = await rpc(token, "tools/call", {
        name: "get_calendar_statistics",
        arguments: {
          sonarrSource: sonarr,
          radarrSource: radarr,
          window: { from: "2024-01-02", to: "2024-01-09" },
        },
      });
      assert.equal(stats.structuredContent?.state, "partial");
      assert.equal(
        stats.structuredContent?.totalMatches,
        mixed.structuredContent.totalMatches,
      );
      assert.equal(
        stats.structuredContent?.statistics.sourceEvents[
          kind === "sonarr" ? "radarr" : "sonarr"
        ],
        null,
      );

      const mixedCatalogue = await rpc(token, "tools/call", {
        name: "read_local_arr_mixed_catalogue",
        arguments: { sonarrSource: sonarr, radarrSource: radarr },
      });
      assert.equal(mixedCatalogue.isError ?? false, false);
      assert.equal(mixedCatalogue.structuredContent?.state, "partial");
      const selected = mixedCatalogue.structuredContent;
      const visible = selected[kind === "sonarr" ? "series" : "films"];
      const hidden = selected[kind === "sonarr" ? "films" : "series"];
      assert.deepEqual(hidden, { state: "unavailable" });
      assert.equal(visible.state, "observed");
      assert.equal(visible.kind, kind);
      assert.ok(visible.rows.length > 0);
      assert.equal(
        Object.values(visible.fileCounts).reduce((a, b) => a + b, 0),
        visible.totalMatches,
      );
      assert.ok(
        visible.rows.every(
          (row) =>
            Object.keys(row).sort().join(",") === "files,monitored,title,year",
        ),
      );
      const crossedCatalogue = await rpc(token, "tools/call", {
        name: "read_local_arr_mixed_catalogue",
        arguments: { sonarrSource: radarr, radarrSource: sonarr },
      });
      assert.deepEqual(crossedCatalogue.structuredContent, {
        state: "unavailable",
        series: { state: "unavailable" },
        films: { state: "unavailable" },
      });
      const crossedProfile = await rpc(token, "tools/call", {
        name: "read_local_arr_quality_profiles",
        arguments: { source: other, profileId: 1 },
      });
      assert.equal(crossedProfile.isError, true);
      const crossedQuality = await rpc(token, "tools/call", {
        name: "read_local_arr_quality_profiles",
        arguments: {
          source: other,
          target:
            kind === "sonarr"
              ? { kind: "film", movieId: 21 }
              : {
                  kind: "episode",
                  seriesId: 8,
                  seasonNumber: 1,
                  episodeNumber: 1,
                },
        },
      });
      assert.equal(crossedQuality.isError, true);
      const crossedWanted = await rpc(token, "tools/call", {
        name: "read_local_arr_wanted_page",
        arguments: { source: other, mode: "missing", page: 1, monitored: true },
      });
      assert.equal(crossedWanted.isError, true);
      const crossedDestination = await rpc(token, "tools/call", {
        name: destinationTool,
        arguments: {
          source: other,
          kind: kind === "sonarr" ? "radarr" : "sonarr",
          candidate: { service: kind === "sonarr" ? "tmdb" : "tvdb", id: 401 },
        },
      });
      assert.equal(crossedDestination.isError, true);
      assert.equal(
        (
          await rpc(token, "tools/call", {
            name: tool,
            arguments: { source: other, includeReleaseDates: true },
          })
        ).isError,
        true,
      );
      const result = await rpc(token, "tools/call", {
        name: tool,
        arguments: {
          source,
          page: 1,
          ...(kind === "sonarr"
            ? { includeEpisodeRefs: true }
            : {
                title: "tmdb:2000000003",
                releaseWindow: { from: "2024-01-02", to: "2024-01-31" },
              }),
        },
      });
      const {
        state,
        kind: observed,
        rows,
        page,
        totalMatches,
        nextPage,
      } = result.structuredContent;
      assert.deepEqual(
        { state, observed, page, totalMatches, nextPage },
        {
          state: "observed",
          observed: kind,
          page: 1,
          totalMatches: kind === "sonarr" ? 512 : 1,
          nextPage: kind === "sonarr" ? 2 : null,
        },
      );
      if (kind === "sonarr") {
        assert.equal(rows.length, 20);
        assert.ok(
          rows.every(
            (row) =>
              Object.keys(row).sort().join(",") ===
              "episodeRef,files,monitored,title,year",
          ),
        );
        sonarrRef = rows.find(
          ({ title }) => title === "Le Phare en carton",
        )?.episodeRef;
        assert.match(sonarrRef, /^eps_[A-Za-z0-9_-]{43}$/u);
        const episodeResult = await rpc(token, "tools/call", {
          name: episodeTool,
          arguments: {
            source: sonarr,
            episodeRef: sonarrRef,
            season: 1,
            availability: "noFileAired",
          },
        });
        const page = episodeResult.structuredContent;
        assert.equal(page.state, "observed");
        assert.deepEqual(page.seasons, [1]);
        assert.deepEqual(page.seasonCoverage, [
          {
            seasonNumber: 1,
            total: 2,
            reported: 1,
            noFileAired: 1,
            noFileFuture: 0,
            noFileDateUnknown: 0,
            unknown: 0,
          },
        ]);
        assert.equal(page.totalMatches, 1);
        assert.equal(page.nextPage, null);
        assert.equal(page.rows.length, 1);
        assert.equal(page.rows[0].title, "La lumière de papier");
        assert.equal(page.rows[0].hasFile, false);
        assert.equal("id" in page.rows[0], false);
        assert.equal("path" in page.rows[0], false);
        const enriched = await rpc(token, "tools/call", {
          name: episodeTool,
          arguments: {
            source: sonarr,
            episodeRef: sonarrRef,
            season: 1,
            includeFileDetails: true,
          },
        });
        assert.equal(
          enriched.isError ?? false,
          false,
          "Packaged MCP file details failed",
        );
        assert.equal(
          enriched.structuredContent?.state,
          "observed",
          "Packaged MCP file details unavailable",
        );
        assert.deepEqual(enriched.structuredContent?.rows?.[1]?.declaredFile, {
          sizeBytes: 345678901,
          resolution: "1920x1080",
          quality: { qualityId: 3, customFormatIds: [], customFormatScore: 0 },
        });
        assert.doesNotMatch(
          JSON.stringify(enriched),
          /fictional-sonarr-copy|episodeFileId/u,
        );
        process.stderr.write(
          "The packaged MCP filtered out present files and kept the aired episode without a file in the native Sonarr series.\n",
        );
        const agenda = await rpc(token, "tools/call", {
          name: "read_local_sonarr_calendar",
          arguments: {
            source: sonarr,
            window: { from: "2024-01-09", to: "2024-01-09" },
          },
        });
        assert.equal(agenda.isError ?? false, false);
        assert.equal(agenda.structuredContent?.state, "observed");
        assert.equal(agenda.structuredContent.totalMatches, 1);
        assert.equal(agenda.structuredContent.nextPage, null);
        assert.deepEqual(agenda.structuredContent.rows, [
          {
            seriesTitle: "Le Phare en carton",
            seasonNumber: 1,
            episodeNumber: 2,
            episodeTitle: "Le fichier fictif",
            airDateUtc: "2024-01-09T20:00:00.000Z",
            monitored: true,
            hasFile: true,
          },
        ]);
        process.stderr.write(
          "The packaged MCP read only the native Sonarr calendar episode in the consented UTC day.\n",
        );
      } else {
        assert.deepEqual(rows, [
          {
            title: "L’Île en papier",
            year: 2024,
            monitored: true,
            files: "none",
            releaseDates: { digitalOn: "2024-01-02" },
          },
        ]);
        process.stderr.write(
          "The packaged MCP kept the native Radarr date inside the requested period and excluded the later physical release.\n",
        );
        const denied = await rpc(token, "tools/call", {
          name: episodeTool,
          arguments: {
            source: sonarr,
            episodeRef: sonarrRef,
            includeFileDetails: true,
          },
        });
        assert.equal(denied.isError, true);
        assert.equal(denied.structuredContent, undefined);
        const deniedCalendar = await rpc(token, "tools/call", {
          name: "read_local_sonarr_calendar",
          arguments: {
            source: sonarr,
            window: { from: "2024-01-09", to: "2024-01-09" },
          },
        });
        assert.equal(deniedCalendar.isError, true);
        assert.equal(deniedCalendar.structuredContent, undefined);
        process.stderr.write(
          "The packaged MCP refused a Sonarr reference from another OAuth authorization.\n",
        );
      }
    }
    const lines = createInterface({ input: process.stdin });
    const commands = lines[Symbol.asyncIterator]();
    try {
      process.stdout.write("ready\n");
      // Preserve the order of run_packaged_mcp calls in installation-smoke.sh.
      // Two mixed catalogue reads and four unified work reads each need a fresh grant.
      for (const selectedSources of [
        [sonarr],
        [radarr],
        [sonarr],
        [sonarr],
        [radarr],
        [sonarr],
        [radarr],
        both,
        both,
        both,
        both,
        both,
        both,
      ]) {
        const { done, value } = await commands.next();
        assert.equal(done, false);
        assert.ok(value.length <= 2048);
        assert.ok(value.startsWith(issuer.origin + "/auth?"));
        assert.equal(
          await freshToken(session, selectedSources, both, value),
          null,
        );
        process.stdout.write("authorized\n");
      }
    } finally {
      lines.close();
      process.stdin.destroy();
    }
  } finally {
    password.fill(0);
    seed.fill(0);
  }
}

async function installationLogin() {
  const passwordBytes = await secret(passwordFile);
  const seed = await secret(seedFile);
  const enrolledStep = readDb(
    "SELECT last_accepted_step AS step FROM totp_factors",
  ).step;
  const path = "/api/v1/demo/";
  try {
    const bundle = await loadLocalWebPreviewBundle();
    assert.equal(sessions(), 0);
    const priorCookie = await withPackagedPreview("preview", async (origin) => {
      await anonymousPreview(origin);
      await empty(await get(origin, path + "session"), 401);
      const start = () =>
        post(origin, path + "login/password", {
          email,
          password: passwordBytes.toString("utf8"),
        });
      const first = await start();
      await empty(first, 204);
      const challenge = readCookie(first, "arrpilot-dev-challenge=");
      await empty(await get(origin, path + "session", challenge), 401);
      assert.equal(sessions(), 0);
      await empty(
        await post(
          origin,
          path + "login/totp",
          {
            code: codeAt(seed, enrolledStep),
          },
          challenge,
        ),
        401,
      );

      const code = await freshCode(seed, enrolledStep);
      const next = await start();
      await empty(next, 204);
      const accepted = await post(
        origin,
        path + "login/totp",
        { code },
        readCookie(next, "arrpilot-dev-challenge="),
      );
      await empty(accepted, 204);
      const token = readCookie(accepted, "arrpilot-dev-session=");
      await empty(await get(origin, path + "session", token), 204);
      const preview = await get(origin, "/", token);
      assert.equal(preview.status, 200);
      assert.match(preview.headers.get("cache-control"), /no-store/);
      const html = await preview.text();
      assert.match(html, /data-packaged-preview/u);
      const assets = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/gu)]
        .map((match) => match[1])
        .filter((route) => bundle.assets.has(route));
      assert.ok(assets.some((route) => route.endsWith(".js")));
      assert.ok(assets.some((route) => route.endsWith(".css")));
      for (const route of assets) {
        const expected = bundle.assets.get(route);
        const asset = await get(origin, route, token);
        assert.equal(asset.status, 200);
        assert.equal(asset.headers.get("content-type"), expected.contentType);
        assert.deepEqual(Buffer.from(await asset.arrayBuffer()), expected.body);
      }

      const replay = await start();
      await empty(replay, 204);
      await empty(
        await post(
          origin,
          path + "login/totp",
          { code },
          readCookie(replay, "arrpilot-dev-challenge="),
        ),
        401,
      );
      assert.equal(sessions(), 1);
      await empty(await get(origin, "/mcp", token), 404);
      await empty(await get(origin, path + "instance-drafts", token), 404);
      return token;
    });

    // A previous preview's cookie stays in memory only, and it cannot open
    // a new preview even while its underlying row is still present.
    await withPackagedPreview("preview", async (origin) => {
      await empty(await get(origin, path + "session", priorCookie), 401);
      await anonymousPreview(origin);
    });
  } finally {
    passwordBytes.fill(0);
    seed.fill(0);
    await rm(sandbox, { recursive: true });
  }
}

// The host supplies a disposable certificate for this reserved test hostname.
// Both sockets stay in the networkless runtime container on 127.0.0.1.
async function verifySqliteProxyLogin(
  password,
  seed,
  lease,
  service,
  catalogue,
  accountId,
) {
  const hostname = "arrpilot.sqlite-rehearsal.test";
  function fixturePem(name) {
    const value = process.env[`ARRPILOT_SMOKE_TLS_${name}`];
    assert.ok(value, "TLS fixture material is missing");
    return Buffer.from(value, "base64");
  }
  const ca = fixturePem("CERT");
  const key = fixturePem("KEY");
  let runtime;
  let backendPort;
  const edge = createHttpsServer({ key, cert: ca }, (incoming, response) => {
    if (backendPort === undefined) {
      response.writeHead(503).end();
      return;
    }
    const headers = {
      host: incoming.headers.host,
      "x-forwarded-proto": "https",
      "x-forwarded-for": "192.0.2.31",
    };
    for (const header of [
      "origin",
      "sec-fetch-site",
      "cookie",
      "content-type",
      "content-length",
    ]) {
      const value = incoming.headers[header];
      if (typeof value === "string") headers[header] = value;
    }
    const outgoing = httpRequest(
      {
        hostname: host,
        port: backendPort,
        path: incoming.url,
        method: incoming.method,
        headers,
      },
      (reply) => {
        response.writeHead(reply.statusCode ?? 502, reply.headers);
        reply.pipe(response);
      },
    );
    outgoing.once("error", () => response.writeHead(502).end());
    incoming.pipe(outgoing);
  });
  let port;
  let origin;
  function send(path, { cookie, from = origin, data } = {}) {
    const body = data === undefined ? undefined : JSON.stringify(data);
    return new Promise((resolve, reject) => {
      const request = httpsRequest(
        {
          hostname: host,
          port,
          servername: hostname,
          ca,
          method: body === undefined ? "GET" : "POST",
          path,
          headers: {
            host: `${hostname}:${port}`,
            origin: from,
            "sec-fetch-site": "same-origin",
            ...(cookie === undefined ? {} : { cookie }),
            ...(body === undefined
              ? {}
              : {
                  "content-type": "application/json",
                  "content-length": Buffer.byteLength(body),
                }),
          },
        },
        (response) => {
          const chunks = [];
          response.on("data", (chunk) => chunks.push(chunk));
          response.once("end", () =>
            resolve({
              statusCode: response.statusCode,
              headers: response.headers,
              body: Buffer.concat(chunks).toString("utf8"),
            }),
          );
          response.once("error", reject);
        },
      );
      request.once("error", reject);
      request.setTimeout(5000, () =>
        request.destroy(new Error("Fixture TLS request timed out")),
      );
      request.end(body);
    });
  }
  const sessionPath = "/api/v1/session";
  try {
    const listening = once(edge, "listening");
    edge.listen(0, host);
    await listening;
    ({ port } = edge.address());
    requireLoopback(port);
    origin = `https://${hostname}:${port}`;
    const options = {
      origin,
      accountId,
      accountEmail: email,
      sources: [
        { id: kitSourceIds.sonarr, kind: "sonarr" },
        { id: kitSourceIds.radarr, kind: "radarr" },
      ],
      store: lease,
      login: service,
      page: await loadLocalWebPreviewBundle(),
      readLibrary: catalogue.library,
    };
    await assert.rejects(
      () =>
        startProxyBrowserRehearsal({
          ...options,
          sources: [
            options.sources[0],
            { id: "radarr-not-approved", kind: "radarr" },
          ],
        }),
      /requires two exact approved sources/u,
    );
    runtime = await startProxyBrowserRehearsal(options);
    assert.equal(runtime.releaseReady, false);
    backendPort = runtime.port;
    requireLoopback(backendPort);
    const before = sessions();
    const previousStep = readDb(
      "SELECT last_accepted_step AS step FROM totp_factors",
    ).step;
    const credentials = { email, password };
    assert.equal((await send("/health/ready")).statusCode, 503);
    assert.equal((await send("/mcp")).statusCode, 404);
    assert.equal((await send(sessionPath)).statusCode, 401);
    const landing = await send("/");
    assert.equal(landing.statusCode, 303);
    assert.equal(landing.headers.location, "/login");
    const loginPage = await send("/login");
    assert.equal(loginPage.statusCode, 200);
    assert.ok(loginPage.body.includes('"/api/v1/session/"'));
    assert.equal((await send(kitCataloguePath)).statusCode, 401);
    assert.deepEqual(catalogue.sonarr.requests, []);
    assert.deepEqual(catalogue.radarr.requests, []);
    assert.equal(
      (
        await send(sessionPath + "/password", {
          data: credentials,
          from: "https://different-origin.test",
        })
      ).statusCode,
      403,
    );
    const code = await freshCode(seed, previousStep);
    const begun = await send(sessionPath + "/password", { data: credentials });
    assert.equal(begun.statusCode, 204);
    const pending = begun.headers["set-cookie"]?.[0]?.split(";")[0];
    assert.ok(
      pending?.startsWith("__Host-arrpilot-challenge="),
      "missing TLS challenge cookie",
    );
    assert.equal(
      (await send(sessionPath, { cookie: pending })).statusCode,
      401,
    );
    assert.equal(
      (await send(kitCataloguePath, { cookie: pending })).statusCode,
      401,
    );
    assert.deepEqual(catalogue.sonarr.requests, []);
    assert.deepEqual(catalogue.radarr.requests, []);
    assert.equal((await send("/", { cookie: pending })).statusCode, 303);
    assert.equal(sessions(), before);
    const accepted = await send(sessionPath + "/totp", {
      cookie: pending,
      data: { code },
    });
    assert.equal(accepted.statusCode, 204);
    const sessionHeader = accepted.headers["set-cookie"]?.[1];
    assert.ok(
      sessionHeader?.startsWith("__Host-arrpilot-session=") &&
        sessionHeader.includes("; Secure;"),
      "missing protected session cookie",
    );
    const cookie = sessionHeader.split(";")[0];
    assert.equal(sessions(), before + 1);
    const protectedRead = await send(sessionPath, { cookie });
    assert.equal(protectedRead.statusCode, 204);
    assert.equal(protectedRead.headers["cache-control"], "no-store");
    const page = await send("/", { cookie });
    assert.equal(page.statusCode, 200);
    assert.equal(page.headers["cache-control"], "no-store");
    assert.ok(page.body.includes("data-proxy-library-preview"));
    const assets = [
      ...page.body.matchAll(
        /(?:src|href)="(\/assets\/[a-zA-Z0-9_-]+\.(?:js|css))"/gu,
      ),
    ];
    assert.ok(assets.some((entry) => entry[1].endsWith(".js")));
    assert.ok(assets.some((entry) => entry[1].endsWith(".css")));
    for (const [, path] of assets) {
      const asset = await send(path);
      assert.equal(asset.statusCode, 200);
      assert.ok(asset.body.length > 0);
    }
    async function readCatalogue(expected) {
      const result = await send(kitCataloguePath, { cookie });
      assert.equal(result.statusCode, 200);
      assert.equal(result.headers["cache-control"], "no-store");
      assert.equal(result.headers.vary, "Cookie");
      assert.deepEqual(JSON.parse(result.body), expected);
    }
    await readCatalogue(catalogue.expected);
    assert.deepEqual(catalogue.sonarr.requests, ["/api/v3/series"]);
    assert.deepEqual(catalogue.radarr.requests, ["/api/v3/movie"]);
    revokeKitSonarr(accountId);
    await readCatalogue({ sources: [catalogue.expected.sources[0]] });
    assert.deepEqual(catalogue.sonarr.requests, ["/api/v3/series"]);
    assert.deepEqual(catalogue.radarr.requests, [
      "/api/v3/movie",
      "/api/v3/movie",
    ]);
    assert.equal(
      (await send(sessionPath + "/totp", { cookie: pending, data: { code } }))
        .statusCode,
      401,
    );
    assert.equal(sessions(), before + 1);
    // A restart never accepts a session issued by the previous runner.
    await runtime.close();
    await assert.rejects(
      () => startProxyBrowserRehearsal(options),
      /requires two exact approved sources/u,
    );
    restoreKitSonarr(accountId);
    runtime = await startProxyBrowserRehearsal(options);
    backendPort = runtime.port;
    assert.equal((await send(sessionPath, { cookie })).statusCode, 401);
  } finally {
    key.fill(0);
    try {
      if (edge.listening)
        await new Promise((resolve, reject) =>
          edge.close((error) => (error ? reject(error) : resolve())),
        );
    } finally {
      await runtime?.close();
    }
  }
}

async function login({ kitRead = false } = {}) {
  if (kitRead) {
    await verifyPackagedPreviewBoot("preview");
    await verifyPackagedPreviewBoot("source-setup");
  }
  const password = (await secret(passwordFile)).toString("utf8");
  const seed = await secret(seedFile);
  const vault = await loadExternalSecretEnvelope(keyConfig, "installation-v1");
  const enrolledStep = readDb(
    "SELECT last_accepted_step AS step FROM totp_factors",
  ).step;
  const tlsRead = process.env.ARRPILOT_SMOKE_TLS_CERT !== undefined;
  assert.ok(
    !(kitRead && tlsRead),
    "use a fresh database for each fixture journey",
  );
  const catalogueAccountId =
    kitRead || tlsRead ? seedKitCatalogueGrants() : undefined;
  const page = kitRead ? await loadLocalWebPreviewBundle() : undefined;
  const lease = await acquireStartupDatabase(database);
  assert.equal(lease.status, "verified");
  const service = createPrivateWebLogin(lease, vault.open);
  let catalogue;
  let routes;
  const server = createServer((request, response) => {
    if (routes) void routes(request, response);
    else response.writeHead(503).end();
  });
  const listening = once(server, "listening");
  server.listen(0, host);
  try {
    await listening;
    const { port } = server.address();
    requireLoopback(port);
    const origin = `http://${host}:${port}`;
    catalogue = kitRead ? await createKitCatalogue(lease) : undefined;
    routes = createLocalWebLoginRoutes({
      port,
      login: service,
      resolveSession: (token) => resolveWebSession(token, lease.readWebSession),
      ...(catalogue
        ? {
            readLibrary: catalogue.library,
            fixtureHealth: {
              read: catalogue.health,
              refresh: async () => false,
            },
            readFixtureDestinationReferences: catalogue.settings,
          }
        : {}),
      ...(page ? { page } : {}),
    });
    if (catalogue) {
      const anonymousPage = await globalThis.fetch(origin, {
        redirect: "manual",
        signal: globalThis.AbortSignal.timeout(6000),
      });
      assert.equal(anonymousPage.status, 303);
      assert.equal(anonymousPage.headers.get("location"), "/login");
      await anonymousPage.body?.cancel();
      await empty(await get(origin, kitCataloguePath), 401);
      await empty(
        await get(
          origin,
          demoDestinationSettingsPath + "?source=" + kitSourceIds.sonarr,
        ),
        401,
      );
      const refused = await readKitMcp(origin, lease, catalogue);
      assert.equal(refused.isError, true);
      assert.equal(refused.structuredContent, undefined);
      assert.deepEqual(catalogue.sonarr.requests, []);
      assert.deepEqual(catalogue.radarr.requests, []);
    }
    const path = "/api/v1/demo/";
    const start = () =>
      post(origin, path + "login/password", { email, password });
    const challenge = await start();
    assert.equal(challenge.status, 204);
    const firstCookie = readCookie(challenge, "arrpilot-dev-challenge=");
    await empty(await get(origin, path + "session", firstCookie), 401);
    assert.equal(sessions(), 0);
    if (catalogue) {
      await empty(await get(origin, kitCataloguePath, firstCookie), 401);
      assert.equal(
        (await readKitMcp(origin, lease, catalogue, firstCookie)).isError,
        true,
      );
      assert.deepEqual(catalogue.sonarr.requests, []);
      assert.deepEqual(catalogue.radarr.requests, []);
    }

    const previous = codeAt(seed, enrolledStep);
    await empty(
      await post(origin, path + "login/totp", { code: previous }, firstCookie),
      401,
    );
    const code = await freshCode(seed, enrolledStep);
    const second = await start();
    assert.equal(second.status, 204);
    const nextCookie = readCookie(second, "arrpilot-dev-challenge=");
    const promoted = await post(
      origin,
      path + "login/totp",
      { code },
      nextCookie,
    );
    assert.equal(promoted.status, 204);
    const session = readCookie(promoted, "arrpilot-dev-session=");
    const response = await get(origin, path + "session", session);
    await empty(response, 204);
    await empty(
      await post(origin, path + "login/totp", { code }, nextCookie),
      401,
    );
    const replay = await start();
    assert.equal(replay.status, 204);
    const replayCookie = readCookie(replay, "arrpilot-dev-challenge=");
    await empty(
      await post(origin, path + "login/totp", { code }, replayCookie),
      401,
    );
    assert.equal(sessions(), 1);
    if (catalogue) {
      const preview = await get(origin, "/", session);
      assert.equal(preview.status, 200);
      const html = await preview.text();
      assert.match(html, /data-packaged-preview/u);
      const references = [
        ...html.matchAll(/\b(?:src|href)=(["'])(.*?)\1/gu),
      ].map((match) => match[2]);
      assert.ok(references.some((route) => route.endsWith(".js")));
      assert.ok(references.some((route) => route.endsWith(".css")));
      for (const route of references) {
        const bundleAsset = page.assets.get(route);
        assert.ok(bundleAsset);
        const asset = await get(origin, route, session);
        assert.equal(asset.status, 200);
        assert.equal(
          asset.headers.get("content-type"),
          bundleAsset.contentType,
        );
        assert.deepEqual(
          Buffer.from(await asset.arrayBuffer()),
          bundleAsset.body,
        );
      }
      await verifyKitRead(
        origin,
        lease,
        catalogue,
        catalogueAccountId,
        session,
      );
    }
    if (tlsRead) {
      catalogue = await createKitCatalogue(lease);
      await verifySqliteProxyLogin(
        password,
        seed,
        lease,
        service,
        catalogue,
        catalogueAccountId,
      );
    }
  } finally {
    seed.fill(0);
    try {
      server.closeAllConnections();
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    } finally {
      try {
        await catalogue?.close();
        await service.close();
      } finally {
        await lease.release();
      }
    }
  }
  await rm(sandbox, { recursive: true });
}

async function recordTerminalFixture() {
  // The host PTY sends only its synthetic account material directly over an
  // attached stdin pipe. It never becomes an argument or diagnostic.
  let record = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    record += chunk;
    if (record.length > 200) throw new Error("Invalid operator fixture input");
  }
  let fixture;
  try {
    fixture = JSON.parse(record);
  } catch {
    throw new Error("Invalid operator fixture input");
  }
  const { password, seedHex } = fixture ?? {};
  if (
    typeof password !== "string" ||
    !/^[A-Za-z0-9_-]{32}$/u.test(password) ||
    typeof seedHex !== "string" ||
    !/^[0-9a-f]{40}$/u.test(seedHex)
  ) {
    throw new Error("Invalid operator fixture input");
  }
  const active = readDb(
    "SELECT COUNT(*) AS n FROM user_accounts u JOIN totp_factors f ON u.id = f.user_id WHERE u.email_normalized = 'terminal-first-admin@example.invalid' AND u.is_active = 1 AND u.role_key = 'administrator' AND f.confirmed_at_ms IS NOT NULL",
  );
  assert.equal(active.n, 1, "expected the already confirmed operator fixture");
  const seed = Buffer.from(seedHex, "hex");
  try {
    await writeSecret(passwordFile, password);
    await writeSecret(seedFile, seed);
  } finally {
    seed.fill(0);
  }
}

switch (process.env.ARRPILOT_SMOKE_ADMIN_PHASE) {
  case "record-terminal-fixture":
    await recordTerminalFixture();
    break;
  case "prepare-operator-fixture":
    await mkdir(sandbox, { mode: 0o700 });
    await writeSecret(keyFile, randomBytes(32).toString("hex"));
    break;
  case "bootstrap":
    await bootstrap();
    break;
  case "enroll":
    await enroll();
    break;
  case "login":
    await login();
    break;
  case "private-docker-mcp":
    await privateDockerMcp();
    break;
  case "private-docker-mcp-account": {
    const result = readDb(
      "SELECT id FROM user_accounts WHERE role_key = 'administrator' AND is_active = 1",
    );
    assert.match(result.id, /^[A-Za-z0-9_-]{1,128}$/u);
    process.stdout.write(result.id + "\n");
    break;
  }
  case "private-docker-drafts":
    await privateDockerWeb("drafts");
    break;
  case "private-docker-approved":
    await privateDockerWeb("approved");
    break;
  case "private-docker-degraded":
    await privateDockerWeb("degraded");
    break;
  case "installation-login":
    await installationLogin();
    break;
  case "kit-login-and-read":
    await login({ kitRead: true });
    break;
  default:
    throw new Error("Unknown local admin fixture phase");
}
