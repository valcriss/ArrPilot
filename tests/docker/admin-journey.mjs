import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { URL } from "node:url";
import {
  acquireStartupDatabase,
  issueOfflineBootstrapToken,
} from "@arrpilot/database";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { createLocalDualArrLibrary } from "./dist/application/local-dual-arr-library.js";
import { readDemoSeries } from "./dist/application/demo-series.js";
import { registerDemoLibrarySourcesReadTool } from "./dist/http/demo-series-mcp.js";
import { createPrivateWebLogin } from "./dist/application/private-web-login.js";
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
import { loadLocalWebPreviewBundle } from "./dist/infrastructure/local-web-preview-bundle.js";
import { loadExternalSecretEnvelope } from "./dist/infrastructure/external-encryption-key.js";
import { startLocalBootstrapSession } from "./dist/infrastructure/local-bootstrap-session.js";

// Test-only client: the suite injects it via stdin inside a networkless
// container. Neither the file nor the login fixture is part of runtime setup.
const database = process.env.ARRPILOT_DATABASE_FILE;
assert.equal(database, "/var/lib/arrpilot/data/arrpilot.sqlite");
const host = "127.0.0.1";
const email = "docker-first-admin@example.invalid";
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

function createKitCatalogue(lease) {
  const item = readDemoSeries().series[0];
  assert.ok(item, "expected one fictitious series");
  const series = { series: [item] };
  const movies = {
    movies: [
      {
        id: 21,
        title: "Film fictif du kit",
        year: 2026,
        monitored: true,
        hasFile: false,
      },
    ],
  };
  const requests = [];
  const read = createLocalDualArrLibrary({
    sonarr: {
      id: kitSourceIds.sonarr,
      read: async (permit) => {
        assert.equal(await permit.canContinue(), true);
        requests.push(kitSourceIds.sonarr);
        return { catalogue: series, episodes: new Map() };
      },
    },
    radarr: {
      id: kitSourceIds.radarr,
      read: async (permit) => {
        assert.equal(await permit.canContinue(), true);
        requests.push(kitSourceIds.radarr);
        return { catalogue: movies, films: new Map() };
      },
    },
    asOf: "2026-12-13",
    getScope: async (actor) => {
      const current = await lease.readArrReadScope(actor);
      return current === null ? null : new Set(current);
    },
  });
  const expected = {
    sources: [
      {
        id: kitSourceIds.radarr,
        kind: "radarr",
        status: "available",
        library: movies,
      },
      {
        id: kitSourceIds.sonarr,
        kind: "sonarr",
        status: "available",
        library: series,
      },
    ],
  };
  return {
    requests,
    expected,
    library: async (actor) => (await read(actor))?.library ?? null,
  };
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
  const authenticated = await get(origin, kitCataloguePath, session);
  assert.equal(authenticated.status, 200);
  assert.equal(authenticated.headers.get("cache-control"), "no-store");
  assert.deepEqual(await authenticated.json(), catalogue.expected);
  assert.deepEqual(
    (await readKitMcp(origin, lease, catalogue, session)).structuredContent,
    catalogue.expected,
  );
  assert.deepEqual([...catalogue.requests].sort(), [
    kitSourceIds.radarr,
    kitSourceIds.radarr,
    kitSourceIds.sonarr,
    kitSourceIds.sonarr,
  ]);

  revokeKitSonarr(accountId);
  catalogue.requests.length = 0;
  const remaining = { sources: catalogue.expected.sources.slice(0, 1) };
  const reread = await get(origin, kitCataloguePath, session);
  assert.equal(reread.status, 200);
  assert.deepEqual(await reread.json(), remaining);
  assert.deepEqual(
    (await readKitMcp(origin, lease, catalogue, session)).structuredContent,
    remaining,
  );
  assert.deepEqual(catalogue.requests, [
    kitSourceIds.radarr,
    kitSourceIds.radarr,
  ]);
  assert.equal(sessions(), 1);
}

async function verifyPackagedPreviewBoot() {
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
  );
  try {
    const origin = await Promise.race([
      address.promise,
      task.then(() => {
        throw new Error("The packaged preview did not start");
      }),
    ]);
    const port = Number(new URL(origin).port);
    requireLoopback(port);
    const response = await globalThis.fetch(origin, {
      redirect: "manual",
      signal: globalThis.AbortSignal.timeout(6000),
    });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), "/login");
    await response.body?.cancel();
  } finally {
    stopping.abort();
    assert.equal(await task, 0);
  }
  assert.equal(errors, 0);
  assert.equal(sessions(), 0);
}

async function login({ kitRead = false } = {}) {
  if (kitRead) await verifyPackagedPreviewBoot();
  const password = (await secret(passwordFile)).toString("utf8");
  const seed = await secret(seedFile);
  const vault = await loadExternalSecretEnvelope(keyConfig, "installation-v1");
  const enrolledStep = readDb(
    "SELECT last_accepted_step AS step FROM totp_factors",
  ).step;
  const catalogueAccountId = kitRead ? seedKitCatalogueGrants() : undefined;
  const page = kitRead ? await loadLocalWebPreviewBundle() : undefined;
  const lease = await acquireStartupDatabase(database);
  assert.equal(lease.status, "verified");
  const service = createPrivateWebLogin(lease, vault.open);
  const catalogue = kitRead ? createKitCatalogue(lease) : undefined;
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
    routes = createLocalWebLoginRoutes({
      port,
      login: service,
      resolveSession: (token) => resolveWebSession(token, lease.readWebSession),
      ...(catalogue ? { readLibrary: catalogue.library } : {}),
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
      const refused = await readKitMcp(origin, lease, catalogue);
      assert.equal(refused.isError, true);
      assert.equal(refused.structuredContent, undefined);
      assert.deepEqual(catalogue.requests, []);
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
      assert.deepEqual(catalogue.requests, []);
    }

    const previous = codeAt(seed, enrolledStep);
    await empty(
      await post(origin, path + "login/totp", { code: previous }, firstCookie),
      401,
    );
    let code;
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
      ) {
        code = candidate;
        break;
      }
      await delay(next - now + 200);
    }
    assert.ok(typeof code === "string", "expected a fresh fixture TOTP step");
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
      assert.match(await preview.text(), /data-packaged-preview/u);
      await verifyKitRead(
        origin,
        lease,
        catalogue,
        catalogueAccountId,
        session,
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
      await service.close();
      await lease.release();
    }
  }
  await rm(sandbox, { recursive: true });
}

switch (process.env.ARRPILOT_SMOKE_ADMIN_PHASE) {
  case "bootstrap":
    await bootstrap();
    break;
  case "enroll":
    await enroll();
    break;
  case "login":
    await login();
    break;
  case "kit-login-and-read":
    await login({ kitRead: true });
    break;
  default:
    throw new Error("Unknown local admin fixture phase");
}
