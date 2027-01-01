import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";

import { writeFile } from "node:fs/promises";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import {
  createSecretEnvelope,
  hashPassword,
  readWebSessionDigest,
} from "@arrpilot/security";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { createLocalDualArrLibrary } from "./dist/application/local-dual-arr-library.js";
import { readDemoSeries } from "./dist/application/demo-series.js";
import { registerDemoLibrarySourcesReadTool } from "./dist/http/demo-series-mcp.js";
import { resolveWebSession } from "./dist/application/resolve-web-session.js";
import { createPrivateWebLogin } from "./dist/application/private-web-login.js";
import { createLocalWebLoginRoutes } from "./dist/http/local-web-login-routes.js";
import { loadExternalSecretEnvelope } from "./dist/infrastructure/external-encryption-key.js";

const phase = process.env.ARRPILOT_SMOKE_RECOVERY_PHASE;
const database = "/var/lib/arrpilot/data/arrpilot.sqlite";
const admin = "fixture-recovery-admin";
const keyId = "installation-v1";
const fixtureEmail = "recovery-fixture@example.invalid";
const fixturePassword = "Fictitious Docker recovery fixture";
const fixtureKey = (wrong = false) => Buffer.alloc(32, wrong ? 11 : 42);
const fixtureCookie = "ws1_" + Buffer.alloc(32, 29).toString("base64url");
const digest = readWebSessionDigest(fixtureCookie);

async function seedRecovery() {
  const db = new DatabaseSync(database, { allowExtension: false });
  try {
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM user_accounts").get().n,
      0,
    );
    db.prepare(
      `INSERT INTO user_accounts VALUES (?, ?, 1, 'administrator', CURRENT_TIMESTAMP)`,
    ).run(admin, fixtureEmail);
    const password = await hashPassword(fixturePassword);
    db.prepare("INSERT INTO account_password_credentials VALUES (?, ?, 1)").run(
      admin,
      password,
    );
    const key = fixtureKey();
    const vault = createSecretEnvelope(keyId, new Map([[keyId, key]]));
    key.fill(0);
    const envelope = vault.seal(Buffer.alloc(20, 2), {
      purpose: "totp",
      ownerId: admin,
      recordId: "fixture-factor",
    });
    db.prepare("INSERT INTO totp_factors VALUES (?, ?, ?, 1, 2, 0)").run(
      "fixture-factor",
      admin,
      envelope,
    );
    const now = Date.now();
    db.prepare("INSERT INTO web_sessions VALUES (?, ?, ?, ?, ?, ?, NULL)").run(
      "fixture-old-session",
      admin,
      digest,
      now,
      now,
      now + 15 * 60_000,
    );
    // The synthetic pre-backup session represents a completed MFA login,
    // with evidence bound to this exact account, credential and factor.
    // This is test-only data, never a repair of missing production evidence.
    assert.equal(
      db
        .prepare(
          "INSERT INTO web_session_security_evidence VALUES (?, ?, 'administrator', 1, 'mfa', 'fixture-factor', 2, 1, NULL)",
        )
        .run("fixture-old-session", admin).changes,
      1,
    );
    db.prepare(
      "INSERT INTO arr_instances VALUES ('fixture-sonarr', 'sonarr', 'Fictitious Sonarr', 1)",
    ).run();
    db.prepare(
      "INSERT INTO arr_instance_grants VALUES (?, 'fixture-sonarr', 'write')",
    ).run(admin);
    db.prepare(
      "INSERT INTO monitoring_rule_intents VALUES ('fixture-dated-rule', ?, 'fixture-sonarr', 501, 0, 1, 2000, 'scheduled', NULL)",
    ).run(admin);
    db.exec(`
      INSERT INTO monitoring_rule_episode_conditions VALUES ('fixture-dated-rule', 'profile-cutoff');
      INSERT INTO monitoring_rule_episode_positions VALUES
        ('fixture-dated-rule', 1, 1, 2), ('fixture-dated-rule', 2, 1, 4);
    `);
    db.prepare(
      "INSERT INTO arr_instances VALUES ('fixture-draft', 'radarr', 'Fictitious Radarr draft', 0)",
    ).run();
    db.prepare(
      "INSERT INTO arr_instances VALUES ('fixture-radarr', 'radarr', 'Fictitious Radarr without a grant', 1)",
    ).run();
    const apiToken = Buffer.from("fictitious-recovery-credential");
    try {
      db.prepare(
        "INSERT INTO arr_instance_drafts VALUES ('fixture-draft', NULL, ?)",
      ).run(
        vault.seal(apiToken, {
          purpose: "arr-api-key",
          ownerId: "arrpilot-instance",
          recordId: "fixture-draft",
        }),
      );
    } finally {
      apiToken.fill(0);
    }
  } finally {
    db.close();
  }
}

async function verifyRecovery() {
  const db = new DatabaseSync(database, {
    readOnly: true,
    allowExtension: false,
  });
  const retained = phase === "source";
  try {
    assert.equal(
      db
        .prepare("SELECT timeZone FROM installation_settings WHERE id = 1")
        .get().timeZone,
      "Europe/Paris",
    );
    assert.equal(
      db.prepare("SELECT role_key FROM user_accounts WHERE id = ?").get(admin)
        .role_key,
      "administrator",
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM account_password_credentials WHERE user_id = ?",
        )
        .get(admin).n,
      1,
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM totp_factors WHERE user_id = ? AND confirmed_at_ms IS NOT NULL",
        )
        .get(admin).n,
      1,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
      retained ? 1 : 0,
    );
    assert.equal(
      db
        .prepare("SELECT count(*) AS n FROM web_session_security_evidence")
        .get().n,
      retained ? 1 : 0,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM arr_instance_grants").get().n,
      retained ? 1 : 0,
    );
    assert.equal(
      db
        .prepare(
          "SELECT is_enabled FROM arr_instances WHERE id = 'fixture-sonarr'",
        )
        .get().is_enabled,
      retained ? 1 : 0,
    );
    assert.equal(
      db
        .prepare(
          "SELECT is_enabled FROM arr_instances WHERE id = 'fixture-radarr'",
        )
        .get().is_enabled,
      retained ? 1 : 0,
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM arr_instance_drafts WHERE api_key_envelope IS NOT NULL",
        )
        .get().n,
      1,
    );
    const rule = db
      .prepare(
        "SELECT status, suspension_reason FROM monitoring_rule_intents WHERE id = 'fixture-dated-rule'",
      )
      .get();
    assert.equal(rule?.status, retained ? "scheduled" : "suspended");
    assert.equal(rule?.suspension_reason, retained ? null : "restored");
    const positions = db
      .prepare(
        `
      SELECT c.mode, p.season, p.episode FROM monitoring_rule_episode_conditions c
      JOIN monitoring_rule_episode_positions p ON p.rule_id = c.rule_id
      WHERE c.rule_id = 'fixture-dated-rule' ORDER BY p.ordinal
    `,
      )
      .all();
    assert.deepEqual(
      positions.map((entry) => [entry.mode, entry.season, entry.episode]),
      [
        ["profile-cutoff", 1, 2],
        ["profile-cutoff", 1, 4],
      ],
    );
    assert.equal(db.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  } finally {
    db.close();
  }
  const lease = await acquireStartupDatabase(database);
  assert.equal(lease.status, "verified");
  try {
    const session = await resolveWebSession(
      fixtureCookie,
      lease.readWebSession,
    );
    assert.equal(session?.userId ?? null, retained ? admin : null);
    const scope = await lease.readArrReadScope(admin);
    assert.deepEqual(scope, retained ? ["fixture-sonarr"] : []);
  } finally {
    await lease.release();
  }
}

// A test-only operator explicitly reconfigures the restored copy. No product
// grant route is implied, and the archived disabled draft must remain untouched.
function configureRestoredFixture(allow) {
  const db = new DatabaseSync(database, { allowExtension: false });
  try {
    db.exec("BEGIN IMMEDIATE");
    if (allow) {
      assert.equal(
        db
          .prepare(
            "UPDATE arr_instances SET is_enabled = 1 WHERE id IN ('fixture-sonarr', 'fixture-radarr') AND is_enabled = 0",
          )
          .run().changes,
        2,
      );
      db.prepare(
        "INSERT INTO arr_instance_grants VALUES (?, 'fixture-sonarr', 'read')",
      ).run(admin);
    } else {
      assert.equal(
        db
          .prepare(
            "DELETE FROM arr_instance_grants WHERE user_id = ? AND instance_id = 'fixture-sonarr' AND level = 'read'",
          )
          .run(admin).changes,
        1,
      );
    }
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

async function verifyMcpCatalogue(origin, lease, read, cookie) {
  // A new local MCP fixture client uses the verified two-factor subject. The
  // handler is invoked in memory, never published on the container listener.
  const adapter = createMcpHandler(
    () => {
      const mcp = new McpServer({
        name: "arrpilot-restored-kit-fixture",
        version: "0.0.0",
      });
      registerDemoLibrarySourcesReadTool(mcp, async () => {
        const prefix = "arrpilot-dev-session=";
        if (!cookie.startsWith(prefix)) return null;
        const session = await resolveWebSession(
          cookie.slice(prefix.length),
          lease.readWebSession,
        );
        return session ? read(session.userId) : null;
      });
      return mcp;
    },
    { maxRequestBodySize: 64 * 1024 },
  );
  try {
    const response = await adapter.fetch(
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
    await adapter.close();
  }
}

async function verifyRestoredSignIn(keyAccepted) {
  const keyFile = "/run/arrpilot-recovery/data/encryption_key";
  const vault = await loadExternalSecretEnvelope(
    { ARRPILOT_ENCRYPTION_KEY_FILE: keyFile },
    keyId,
  );
  const lease = await acquireStartupDatabase(database);
  assert.equal(lease.status, "verified");
  const login = createPrivateWebLogin(lease, vault.open);
  const oldCookie = "arrpilot-dev-session=" + fixtureCookie;

  let routes;
  const server = createServer(
    (request, response) => void routes(request, response),
  );
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const { port, address } = server.address();
    assert.equal(address, "127.0.0.1");
    const origin = "http://127.0.0.1:" + port;
    const base = "/api/v1/demo/";
    const calls = { sonarr: 0, radarr: 0 };
    const catalogue = readDemoSeries();
    assert.ok(catalogue.series.length);
    const read = createLocalDualArrLibrary({
      sonarr: {
        id: "fixture-sonarr",
        async read({ signal }) {
          signal.throwIfAborted();
          calls.sonarr++;
          return { catalogue, episodes: new Map() };
        },
      },
      radarr: {
        id: "fixture-radarr",
        async read({ signal }) {
          signal.throwIfAborted();
          calls.radarr++;
          return { catalogue: { movies: [] }, films: new Map() };
        },
      },
      asOf: "2026-12-14",
      async getScope(id) {
        const scope = await lease.readArrReadScope(id);
        return scope === null ? null : new Set(scope);
      },
    });
    let readAttempts = 0;
    async function readLibrary(id) {
      readAttempts++;
      return (await read(id))?.library ?? null;
    }
    routes = createLocalWebLoginRoutes({
      port,
      login,
      resolveSession: (token) => resolveWebSession(token, lease.readWebSession),
      readLibrary,
    });
    function request(path, cookie, body) {
      return globalThis.fetch(origin + base + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          ...(cookie === undefined ? {} : { Cookie: cookie }),
          ...(body === undefined
            ? {}
            : { Origin: origin, "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: globalThis.AbortSignal.timeout(5000),
      });
    }
    const cookieOf = (response, name) =>
      response.headers
        .getSetCookie()
        .find((item) => item.startsWith(name + "="))
        ?.split(";")[0];
    const verifyOldAccessRefused = async () => {
      for (const path of ["session", "library"]) {
        const denied = await request(path, oldCookie);
        assert.equal(denied.status, 401);
        assert.equal(await denied.text(), "");
      }
    };
    const verifyOldMcpRefused = async () => {
      const refused = await verifyMcpCatalogue(
        origin,
        lease,
        readLibrary,
        oldCookie,
      );
      assert.equal(refused.isError, true);
      assert.equal(refused.structuredContent, undefined);
    };
    const verifyBoth = async (cookie, expected) => {
      const web = await request("library", cookie);
      assert.equal(web.status, 200);
      assert.equal(web.headers.get("cache-control"), "no-store");
      assert.deepEqual(await web.json(), expected);
      const mcp = await verifyMcpCatalogue(origin, lease, readLibrary, cookie);
      assert.deepEqual(mcp.structuredContent, expected);
    };
    await verifyOldMcpRefused();
    await verifyOldAccessRefused();
    assert.equal(readAttempts, 0);

    const challenge = await request("login/password", undefined, {
      email: fixtureEmail,
      password: fixturePassword,
    });
    assert.equal(challenge.status, 204);
    const challengeCookie = cookieOf(challenge, "arrpilot-dev-challenge");
    assert.ok(challengeCookie, "expected a private fixture challenge");
    assert.equal(cookieOf(challenge, "arrpilot-dev-session"), undefined);
    const earlyRead = await request("library", challengeCookie);
    assert.equal(earlyRead.status, 401);
    await earlyRead.body?.cancel();

    const code = fixtureCode();
    const completed = await request("login/totp", challengeCookie, { code });
    assert.equal(completed.status, keyAccepted ? 204 : 401);
    const freshCookie = cookieOf(completed, "arrpilot-dev-session");
    if (keyAccepted) {
      assert.ok(
        freshCookie && freshCookie !== oldCookie,
        "expected a new private fixture session",
      );
      assert.equal((await request("session", freshCookie)).status, 204);
      await verifyBoth(freshCookie, { sources: [] });
      assert.equal(readAttempts, 2);
      assert.deepEqual(calls, { sonarr: 0, radarr: 0 });
    } else {
      assert.equal(freshCookie, undefined);
      assert.equal(readAttempts, 0);
    }
    await verifyOldAccessRefused();
    const db = new DatabaseSync(database, {
      readOnly: true,
      allowExtension: false,
    });
    try {
      assert.equal(
        db.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
        keyAccepted ? 1 : 0,
      );
      assert.equal(
        db.prepare("SELECT count(*) AS n FROM arr_instance_grants").get().n,
        0,
      );
      assert.equal(
        db
          .prepare(
            "SELECT count(*) AS n FROM arr_instances WHERE is_enabled = 1",
          )
          .get().n,
        0,
      );
    } finally {
      db.close();
    }
    if (keyAccepted) {
      assert.ok(freshCookie);
      configureRestoredFixture(true);
      await verifyBoth(freshCookie, {
        sources: [
          {
            id: "fixture-sonarr",
            kind: "sonarr",
            status: "available",
            library: catalogue,
          },
        ],
      });
      await verifyOldAccessRefused();
      await verifyOldMcpRefused();
      assert.deepEqual(calls, { sonarr: 2, radarr: 0 });
      configureRestoredFixture(false);
      await verifyBoth(freshCookie, { sources: [] });
      assert.deepEqual(calls, { sonarr: 2, radarr: 0 });
      process.stdout.write(
        "Restored catalogue: fresh 2FA, matching Web/MCP reads, no old access or ungranted source.\n",
      );
    }
  } finally {
    server.closeAllConnections();
    try {
      await new Promise((resolve) => server.close(resolve));
    } finally {
      await login.close();
      await lease.release();
    }
  }
}

function fixtureCode() {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const seed = Buffer.alloc(20, 2);
  const digest = createHmac("sha1", seed).update(counter).digest();
  seed.fill(0);
  try {
    const offset = digest[digest.length - 1] & 15;
    return String(
      (digest.readUInt32BE(offset) & 0x7fff_ffff) % 1_000_000,
    ).padStart(6, "0");
  } finally {
    digest.fill(0);
  }
}

async function writeSyntheticKey() {
  const key =
    phase === "archive-key"
      ? Buffer.alloc(32, 63)
      : phase === "wrong-archive-key"
        ? Buffer.alloc(32, 37)
        : fixtureKey(phase === "wrong-key");
  try {
    await writeFile(
      "/var/lib/arrpilot/data/encryption_key",
      key.toString("hex"),
      {
        mode: 0o600,
        flag: "wx",
      },
    );
  } finally {
    key.fill(0);
  }
}

if (["key", "wrong-key", "archive-key", "wrong-archive-key"].includes(phase)) {
  await writeSyntheticKey();
} else if (phase === "seed") {
  await seedRecovery();
} else if (phase === "source" || phase === "restored") {
  await verifyRecovery();
} else if (
  phase === "restored-wrong-key-login" ||
  phase === "restored-fresh-login"
) {
  await verifyRestoredSignIn(phase === "restored-fresh-login");
} else {
  throw new Error("Unknown recovery fixture phase");
}
digest.fill(0);
