import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { createServer } from "node:net";
import { get as httpGet } from "node:http";
import { setTimeout, clearTimeout } from "node:timers";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { acquireStartupDatabase } from "@arrpilot/database";
import {
  isCanonicalBootstrapToken,
  matchesBootstrapToken,
} from "@arrpilot/security";
import { enableDatabaseWal } from "../../../packages/database/src/wal-maintenance.mjs";
import { applyMigrations } from "../../../packages/database/test/prisma-fixture.mjs";
import { runLocalAdmin } from "../dist/cli/local-admin.js";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";

function consoleCapture(isTerminal = true) {
  const out = [];
  const err = [];
  return {
    out,
    err,
    io: {
      isTerminal,
      isInputTerminal: isTerminal,
      stdout: (line) => out.push(line),
      stderr: (line) => err.push(line),
    },
  };
}

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-bootstrap-cli-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  applyMigrations(file);
  await enableDatabaseWal(file);
  const withDb = (work) => {
    const db = new DatabaseSync(file);
    try {
      return work(db);
    } finally {
      db.close();
    }
  };
  return {
    file,
    env: { ARRPILOT_DATABASE_FILE: file },
    withDb,
    digest: () =>
      withDb(
        (db) =>
          db.prepare("SELECT token_digest AS digest FROM bootstrap_state").get()
            .digest,
      ),
  };
}

test("help and invalid arguments never print supplied values; path validation fails closed", async () => {
  const c = consoleCapture();
  assert.equal(await runLocalAdmin(["--help"], {}, c.io), 0);
  assert.match(c.out.join(""), /^Usage:/);
  c.out.length = 0;
  assert.equal(
    await runLocalAdmin(["bootstrap-token", "fixture-extra"], {}, c.io),
    2,
  );
  assert.equal(await runLocalAdmin(["bootstrap-token"], {}, c.io), 2);
  assert.equal(
    await runLocalAdmin(
      ["bootstrap-token"],
      { ARRPILOT_DATABASE_FILE: "fixture-private-relative" },
      c.io,
    ),
    2,
  );
  assert.equal(c.out.length, 0);
  assert.doesNotMatch(c.err.join(""), /fixture-extra|fixture-private-relative/);
});

test("deployment settings review works without an interactive terminal and redacts input", async () => {
  const c = consoleCapture(false);
  const marker = "fixture-input-do-not-print";
  assert.equal(
    await runLocalAdmin(
      ["review-deployment"],
      {
        ARRPILOT_PUBLIC_URL: "http://" + marker,
      },
      c.io,
    ),
    3,
  );
  assert.equal(JSON.parse(c.out[0]).checks.publicOrigin, "invalid");
  assert.doesNotMatch(c.out[0], new RegExp(marker));
  c.out.length = 0;
  assert.equal(
    await runLocalAdmin(
      ["review-deployment"],
      {
        ARRPILOT_PUBLIC_URL: "https://arrpilot.example.invalid",
        ARRPILOT_ENCRYPTION_KEY: "ab".repeat(32),
        ARRPILOT_SESSION_SECRET: "cd".repeat(32),
      },
      c.io,
    ),
    0,
  );
  assert.equal(JSON.parse(c.out[0]).readiness, "not-assessed");
  assert.equal(c.err.length, 0);
  assert.doesNotMatch(
    c.out[0],
    /arrpilot\.example\.invalid|(?:ab){32}|(?:cd){32}/u,
  );
});

test("production preflight blocks incomplete settings without a terminal or disclosing inputs", async () => {
  const c = consoleCapture(false);
  assert.equal(
    await runLocalAdmin(
      ["preflight-production"],
      { ARRPILOT_PUBLIC_URL: "https://fixture-private.invalid" },
      c.io,
    ),
    3,
  );
  assert.equal(JSON.parse(c.out[0]).status, "blocked");
  assert.equal(JSON.parse(c.out[0]).readiness, "not-assessed");
  assert.doesNotMatch(c.out[0], /fixture-private/u);
  assert.deepEqual(c.err, []);
});

test(
  "production preflight reports only local preparation, never readiness",
  { skip: process.platform !== "linux" || (process.geteuid?.() ?? 0) === 0 },
  async (t) => {
    const c = consoleCapture(false);
    const dir = await mkdtemp(join(tmpdir(), "arrpilot-cli-prod-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const data = join(dir, "data"),
      backup = join(dir, "backup");
    await mkdir(data, { mode: 0o700 });
    await mkdir(backup, { mode: 0o700 });
    const env = {
      ARRPILOT_PUBLIC_URL: "https://fixture-private.invalid",
      ARRPILOT_TRUST_PROXY: "192.0.2.1",
      ARRPILOT_DATA_PATH: data,
      ARRPILOT_BACKUP_PATH: backup,
      ARRPILOT_ENCRYPTION_KEY: "ab".repeat(32),
      ARRPILOT_SESSION_SECRET: "cd".repeat(32),
    };
    assert.equal(await runLocalAdmin(["preflight-production"], env, c.io), 0);
    const result = JSON.parse(c.out[0]);
    assert.equal(result.status, "configuration-and-local-access-checked");
    assert.equal(result.readiness, "not-assessed");
    for (const value of Object.values(env))
      assert.ok(!c.out[0].includes(value));
    assert.deepEqual(c.err, []);
  },
);

test("preview serve requires an interactive terminal and respects an already-aborted invocation", async () => {
  const env = {
    ARRPILOT_DATABASE_FILE: "/tmp/arrpilot-preview-do-not-open.sqlite",
  };
  const redirected = consoleCapture(false);
  assert.equal(await runLocalAdmin(["preview-serve"], env, redirected.io), 2);
  assert.equal(redirected.out.length, 0);
  assert.match(redirected.err.join(""), /interactive terminal/u);
  const active = consoleCapture();
  assert.equal(
    await runLocalAdmin(
      ["preview-serve"],
      env,
      active.io,
      globalThis.AbortSignal.abort(),
    ),
    0,
  );
  assert.deepEqual(active.out, []);
  assert.deepEqual(active.err, []);
});

test("private service starts on an explicit loopback port without a terminal, preserves bootstrap proof and shuts down on SIGTERM", async (t) => {
  const { env, file, digest } = await fixture(t);
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-private-service-key-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const keyFile = join(dir, "fixture.key");
  await writeFile(keyFile, "ab".repeat(32), { mode: 0o600 });
  const reservation = createServer();
  await new Promise((resolve) => reservation.listen(0, "127.0.0.1", resolve));
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  const serviceEnv = {
    ...env,
    ARRPILOT_ENCRYPTION_KEY_FILE: keyFile,
    ARRPILOT_PORT: String(port),
    ARRPILOT_PRIVATE_SERVICE_MODE: "setup",
  };
  const redirected = consoleCapture(false);
  assert.equal(
    await runLocalAdmin(
      ["private-service-serve"],
      { ...serviceEnv, ARRPILOT_BIND_ADDRESS: "0.0.0.0" },
      redirected.io,
    ),
    2,
  );
  assert.equal(redirected.out.length, 0);
  assert.doesNotMatch(redirected.err.join(""), /0\.0\.0\.0|fixture\.key/);
  const entry = fileURLToPath(
    new URL("../dist/local-admin.js", import.meta.url),
  );
  const cleanEnv = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("ARRPILOT_")),
  );
  const before = digest();
  const child = spawn(process.execPath, [entry, "private-service-serve"], {
    env: { ...cleanEnv, ...serviceEnv },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const exited = once(child, "exit");
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGKILL");
    await exited;
  });
  let stdout = "",
    stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk) => {
    stderr += chunk;
  });
  child.stdout.setEncoding("utf8");
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("Service did not announce fixed local origin")),
      10_000,
    );
    child.once("exit", () => {
      clearTimeout(timeout);
      reject(new Error("Service exited before local startup"));
    });
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      if (stdout.includes("\n")) {
        clearTimeout(timeout);
        resolve();
      }
    });
  });
  const origin = `http://127.0.0.1:${port}`;
  assert.equal(stdout.trim(), origin);
  assert.deepEqual(
    await (await globalThis.fetch(origin + "/health/live")).json(),
    {
      status: "ok",
    },
  );
  assert.equal(
    (await globalThis.fetch(origin + "/", { redirect: "manual" })).status,
    303,
  );
  assert.equal(
    (await globalThis.fetch(origin + "/api/v1/demo/instance-drafts")).status,
    401,
  );
  const forged = await new Promise((resolve, reject) => {
    const request = httpGet(
      origin + "/health/live",
      {
        headers: { Host: "fixture.invalid" },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    );
    request.once("error", reject);
    request.setTimeout(4000, () =>
      request.destroy(new Error("Fixture timeout")),
    );
  });
  assert.equal(forged, 403);
  child.kill("SIGTERM");
  assert.deepEqual(await exited, [0, null]);
  assert.equal(stderr, "");
  assert.equal(digest(), before);
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  await lease.release();
  await assert.rejects(globalThis.fetch(origin + "/health/live"));
});

test("active private-service admission accepts a pinned synthetic file, rejects old sessions and preserves MFA", async (t) => {
  const f = await localPreviewFixture(t);
  const approval = join(dirname(f.file), "pinned-fixture-approval.json");
  // This is an invented, non-resolving source identity, not an actual Arr
  // instance. No draft or activation exists and no native call is possible.
  await writeFile(
    approval,
    JSON.stringify({
      version: 1,
      sources: [
        {
          draftId: "arr-00000000-0000-4000-8000-000000000001",
          baseUrl: "https://sonarr-private-fixture.invalid/",
          address: "192.168.249.17",
          keySha256: "ab".repeat(32),
        },
      ],
    }),
    { mode: 0o600 },
  );
  const reservation = createServer();
  await new Promise((resolve) => reservation.listen(0, "127.0.0.1", resolve));
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  const env = {
    ...f.env,
    ARRPILOT_PORT: String(port),
    ARRPILOT_PRIVATE_SERVICE_MODE: "active",
    ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: approval,
  };
  const failed = consoleCapture(false);
  assert.equal(
    await runLocalAdmin(
      ["private-service-serve"],
      {
        ...env,
        ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: join(
          dirname(f.file),
          "missing-fixture.json",
        ),
      },
      failed.io,
    ),
    1,
  );
  assert.equal(failed.out.length, 0);
  assert.doesNotMatch(
    failed.err.join(""),
    /missing-fixture|private-fixture\.invalid/,
  );

  const publicPin = join(dirname(f.file), "public-fixture-approval.json");
  await writeFile(
    publicPin,
    JSON.stringify({
      version: 1,
      sources: [
        {
          draftId: "arr-00000000-0000-4000-8000-000000000001",
          baseUrl: "https://sonarr-private-fixture.invalid/",
          address: "203.0.113.7",
          keySha256: "ab".repeat(32),
        },
      ],
    }),
    { mode: 0o600 },
  );
  const refused = consoleCapture(false);
  assert.equal(
    await runLocalAdmin(
      ["private-service-serve"],
      {
        ...env,
        ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: publicPin,
      },
      refused.io,
    ),
    1,
  );
  assert.equal(refused.out.length, 0);
  assert.doesNotMatch(refused.err.join(""), /203\.0\.113\.7|public-fixture/);

  const control = new globalThis.AbortController();
  const c = consoleCapture(false);
  let announce;
  const ready = new Promise((resolve) => {
    announce = resolve;
  });
  const task = runLocalAdmin(
    ["private-service-serve"],
    env,
    {
      ...c.io,
      stdout: (line) => {
        c.out.push(line);
        announce(line.trim());
      },
    },
    control.signal,
  );
  try {
    const origin = await Promise.race([
      ready,
      task.then((code) => {
        throw new Error("Private service stopped before admission: " + code);
      }),
    ]);
    assert.equal(origin, `http://127.0.0.1:${port}`);
    const old = await globalThis.fetch(origin + "/", {
      headers: { Cookie: "arrpilot-dev-session=" + f.previous },
      redirect: "manual",
    });
    assert.equal(old.status, 303);
    await old.body?.cancel();
    const login = await globalThis.fetch(
      origin + "/api/v1/demo/login/password",
      {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ email: f.email, password: f.password }),
      },
    );
    assert.equal(login.status, 204);
    const challenge = login.headers
      .getSetCookie()
      .find((entry) => entry.startsWith("arrpilot-dev-challenge="))
      ?.split(";")[0];
    assert.ok(challenge);
    const signed = await globalThis.fetch(origin + "/api/v1/demo/login/totp", {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        Cookie: challenge,
      },
      body: JSON.stringify({ code: localPreviewFixtureCode() }),
    });
    assert.equal(signed.status, 204);
    const session = signed.headers
      .getSetCookie()
      .find((entry) => entry.startsWith("arrpilot-dev-session="))
      ?.split(";")[0];
    assert.ok(session);
    const page = await globalThis.fetch(origin + "/", {
      headers: { Cookie: session },
    });
    assert.equal(page.status, 200);
    await page.body?.cancel();
    const drafts = await globalThis.fetch(
      origin + "/api/v1/demo/instance-drafts",
      { headers: { Cookie: session } },
    );
    assert.equal(drafts.status, 200);
    const result = await drafts.json();
    assert.deepEqual(result.items, []);
    assert.deepEqual(c.err, []);
    assert.equal(c.out.length, 1);
  } finally {
    control.abort();
    assert.equal(await task, 0);
  }
  const lease = await acquireStartupDatabase(f.file);
  assert.equal(lease.status, "verified");
  await lease.release();
});

test("compiled CLI refuses piped stdout without changing the pending proof", async (t) => {
  const { env, digest } = await fixture(t);
  const entry = fileURLToPath(
    new URL("../dist/local-admin.js", import.meta.url),
  );
  for (const command of [
    "bootstrap-token",
    "bootstrap-serve",
    "totp-serve",
    "bootstrap-terminal",
    "totp-terminal",
    "totp-rotate-terminal",
    "account-create-terminal",
    "account-disable-terminal",
    "password-reset-terminal",
    "invitation-issue-terminal",
    "invitation-cancel-terminal",
    "invitation-accept-terminal",
    "password-reset-issue-terminal",
    "password-reset-cancel-terminal",
    "recovery-codes-terminal",
  ]) {
    const result = spawnSync(process.execPath, [entry, command], {
      encoding: "utf8",
      env: { ...process.env, ...env },
      timeout: 10_000,
    });
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /interactive terminal/);
  }
  assert.equal(digest(), null);
});

test("a private terminal receives a token once; lock or completed bootstrap emits none", async (t) => {
  const { env, file, digest, withDb } = await fixture(t);
  const redirect = consoleCapture(false);
  assert.equal(await runLocalAdmin(["bootstrap-token"], env, redirect.io), 2);
  assert.equal(digest(), null);

  const locked = consoleCapture();
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  try {
    assert.equal(await runLocalAdmin(["bootstrap-token"], env, locked.io), 1);
    assert.equal(locked.out.length, 0);
    assert.match(locked.err.join(""), /Stop the server/);
  } finally {
    await lease.release();
  }

  const c = consoleCapture();
  assert.equal(await runLocalAdmin(["bootstrap-token"], env, c.io), 0);
  assert.equal(c.out.length, 1);
  assert.equal(c.err.length, 0);
  const token = c.out[0].trim();
  assert.ok(isCanonicalBootstrapToken(token), "expected a canonical proof");
  assert.ok(
    matchesBootstrapToken(token, digest()),
    "displayed proof must match its stored digest",
  );

  withDb((db) => {
    db.prepare(
      "UPDATE bootstrap_state SET token_digest = NULL, expires_at_ms = NULL, completed_at_ms = ? WHERE id = 1",
    ).run(Date.now());
  });
  const closed = consoleCapture();
  assert.equal(await runLocalAdmin(["bootstrap-token"], env, closed.io), 1);
  assert.equal(closed.out.length, 0);
  assert.match(closed.err.join(""), /not available/);
});

test("database and output failures are sanitized and use a nonzero exit code", async (t) => {
  const { file, env, digest } = await fixture(t);
  const invalid = consoleCapture();
  assert.equal(
    await runLocalAdmin(
      ["bootstrap-token"],
      { ARRPILOT_DATABASE_FILE: file + ".missing" },
      invalid.io,
    ),
    1,
  );
  assert.equal(invalid.out.length, 0);
  assert.doesNotMatch(invalid.err.join(""), /fixture\.db/);
  const badOutput = consoleCapture();
  assert.equal(
    await runLocalAdmin(["bootstrap-token"], env, {
      ...badOutput.io,
      stdout: () => {
        throw new Error("Untrusted fixture output error");
      },
    }),
    1,
  );
  assert.match(badOutput.err.join(""), /Token output failed/);
  assert.equal(typeof digest(), "string");
});

test("bootstrap-serve requires a private interactive input and an already issued token", async (t) => {
  const { env, digest } = await fixture(t);
  const c = consoleCapture();
  assert.equal(
    await runLocalAdmin(["bootstrap-serve", "fixture-extra-secret"], env, c.io),
    2,
  );
  assert.equal(
    await runLocalAdmin(["bootstrap-serve"], env, {
      ...c.io,
      isInputTerminal: false,
    }),
    2,
  );
  assert.equal(await runLocalAdmin(["bootstrap-serve"], env, c.io), 1);
  assert.match(c.err.join(""), /No active first-run token/);
  assert.doesNotMatch(c.err.join(""), /fixture-extra-secret|fixture\.db/);
  assert.equal(c.out.length, 0);
  assert.equal(digest(), null);
});

test("bootstrap-serve discards output errors and releases SQLite without rotating the token", async (t) => {
  const { env, file, digest } = await fixture(t);
  const issued = consoleCapture();
  assert.equal(await runLocalAdmin(["bootstrap-token"], env, issued.io), 0);
  const before = digest();
  const c = consoleCapture();
  assert.equal(
    await runLocalAdmin(["bootstrap-serve"], env, {
      ...c.io,
      stdout: () => {
        throw new Error("Fictitious output detail");
      },
    }),
    1,
  );
  assert.deepEqual(c.err, [
    "The local setup session could not be completed.\n",
  ]);
  assert.equal(digest(), before);
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  await lease.release();
});

for (const command of ["bootstrap-serve", "totp-serve"]) {
  test(
    `compiled ${command} confines output to a PTY and drains on SIGTERM`,
    { skip: process.platform !== "linux", timeout: 15_000 },
    async (t) => {
      const { env, file, digest } = await fixture(t);
      const issued = consoleCapture();
      assert.equal(await runLocalAdmin(["bootstrap-token"], env, issued.io), 0);
      const before = digest();
      const totp = command === "totp-serve";
      const entry = fileURLToPath(
        new URL("../dist/local-admin.js", import.meta.url),
      );
      // The test wrapper prints its own PID, then execs the CLI so the test
      // can signal the CLI directly without relying on the wrapper to forward.
      const child = spawn(
        "script",
        [
          "-qefc",
          'printf "%s\\n" "$$"; exec "$ARRPILOT_FIXTURE_NODE" "$ARRPILOT_FIXTURE_ENTRY" "$ARRPILOT_FIXTURE_COMMAND"',
          "/dev/null",
        ],
        {
          env: {
            ...process.env,
            ...env,
            ARRPILOT_ENCRYPTION_KEY: "83".repeat(32),
            ARRPILOT_FIXTURE_COMMAND: command,
            ARRPILOT_FIXTURE_NODE: process.execPath,
            ARRPILOT_FIXTURE_ENTRY: entry,
          },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      const exited = once(child, "close");
      t.after(() => {
        if (child.exitCode === null && child.signalCode === null)
          child.kill("SIGTERM");
      });
      let capture = "";
      let seen = false;
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        capture += chunk;
        const match = /^(\d+)\r?\nhttp:\/\/127\.0\.0\.1:(\d+)\r?\n/.exec(
          capture,
        );
        if (
          match &&
          !seen &&
          (!totp ||
            /Local enrollment code: [A-Za-z0-9_-]{43}\r?\n$/.test(capture))
        ) {
          seen = true;
          process.kill(Number(match[1]), "SIGTERM");
        }
      });
      const [exitCode, signal] = await exited;
      assert.equal(exitCode, 0);
      assert.equal(signal, null);
      assert.match(
        capture,
        totp
          ? /^\d+\r?\nhttp:\/\/127\.0\.0\.1:\d+\r?\nLocal enrollment code: [A-Za-z0-9_-]{43}\r?\n$/
          : /^\d+\r?\nhttp:\/\/127\.0\.0\.1:\d+\r?\n$/,
      );
      assert.equal(digest(), before);
      const lease = await acquireStartupDatabase(file);
      assert.equal(lease.status, "verified");
      await lease.release();
    },
  );
}

test("totp-serve does not open a port without an interactive terminal, valid key and free database", async (t) => {
  const { env, file, digest } = await fixture(t);
  const c = consoleCapture();
  const valid = { ...env, ARRPILOT_ENCRYPTION_KEY: "83".repeat(32) };
  assert.equal(
    await runLocalAdmin(["totp-serve"], valid, {
      ...c.io,
      isInputTerminal: false,
    }),
    2,
  );
  assert.equal(await runLocalAdmin(["totp-serve"], env, c.io), 1);
  assert.equal(
    await runLocalAdmin(
      ["totp-serve"],
      { ...env, ARRPILOT_ENCRYPTION_KEY: "fixture-private" },
      c.io,
    ),
    1,
  );
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  try {
    assert.equal(await runLocalAdmin(["totp-serve"], valid, c.io), 1);
    assert.equal(c.out.length, 0);
    assert.doesNotMatch(c.err.join(""), /fixture-private|fixture\.db/);
    assert.equal(digest(), null);
  } finally {
    await lease.release();
  }
});

test("totp-serve abort or console failure closes the listener and releases SQLite", async (t) => {
  const { env, file } = await fixture(t);
  const valid = { ...env, ARRPILOT_ENCRYPTION_KEY: "83".repeat(32) };
  const cancel = new globalThis.AbortController();
  const before = consoleCapture();
  cancel.abort();
  assert.equal(
    await runLocalAdmin(["totp-serve"], valid, before.io, cancel.signal),
    0,
  );
  assert.deepEqual(before.out, []);
  const c = consoleCapture();
  let origin;
  assert.equal(
    await runLocalAdmin(["totp-serve"], valid, {
      ...c.io,
      stdout: (line) => {
        if (!origin) {
          origin = line.trim();
          return;
        }
        throw new Error("fictional private details");
      },
    }),
    1,
  );
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.doesNotMatch(c.err.join(""), /fictional private details/);
  await assert.rejects(
    globalThis.fetch(origin, { signal: globalThis.AbortSignal.timeout(2_000) }),
  );
  const probe = await acquireStartupDatabase(file);
  assert.equal(probe.status, "verified");
  await probe.release();
});

test("version and doctor can be piped without relaxing setup TTY guards", async (t) => {
  const { env, digest } = await fixture(t);
  const c = consoleCapture(false);
  assert.equal(await runLocalAdmin(["version"], env, c.io), 0);
  assert.equal(JSON.parse(c.out.pop()).component, "@arrpilot/server");
  assert.equal(
    await runLocalAdmin(["doctor"], { ...env, ARRPILOT_PORT: "invalid" }, c.io),
    0,
  );
  assert.deepEqual(JSON.parse(c.out.pop()), {
    database: "verified",
    administrator: "missing",
    secondFactor: "unchecked",
    process: "invalid-configuration",
    encryptionKey: "not-configured",
    readiness: "not-assessed",
  });
  assert.equal(c.err.length, 0);
  assert.equal(digest(), null);
});

test("terminal bootstrap requires hidden input, a live proof and exclusive database access", async (t) => {
  const { env, file, digest } = await fixture(t);
  const c = consoleCapture();
  assert.equal(await runLocalAdmin(["bootstrap-terminal"], env, c.io), 2);
  assert.match(c.err.pop(), /Private terminal input is unavailable/u);
  const neverPrompt = {
    ...c.io,
    prompt: () => assert.fail("input should not be requested"),
  };
  assert.equal(
    await runLocalAdmin(["bootstrap-terminal"], env, neverPrompt),
    1,
  );

  const issued = consoleCapture();
  assert.equal(await runLocalAdmin(["bootstrap-token"], env, issued.io), 0);
  const token = issued.out[0].trim();
  const before = digest();
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  try {
    assert.equal(
      await runLocalAdmin(["bootstrap-terminal"], env, neverPrompt),
      1,
    );
    assert.match(c.err.pop(), /Stop the regular server/u);
  } finally {
    await lease.release();
  }

  const email = "fixture-operator@example.invalid";
  const password = "fictitious-operator-password";
  const prompts = [];
  const run = (values) =>
    runLocalAdmin(["bootstrap-terminal"], env, {
      ...c.io,
      prompt: async (label) => {
        prompts.push(label);
        assert.ok(values.length > 0, "unexpected hidden prompt");
        return values.shift();
      },
    });
  assert.equal(await run([token, email, null]), 1);
  assert.ok(prompts.some((label) => label.includes("12–128 characters")));
  assert.equal(await run([token, email, "too-short"]), 1);
  assert.match(
    c.err.join(""),
    /Password must contain 12–128 supported characters/u,
  );
  assert.equal(await run([token, email, password, "mismatch"]), 1);
  assert.match(c.err.join(""), /Passwords do not match/u);
  assert.equal(digest(), before);
  assert.equal(await run([token, email, password, password]), 0);
  assert.equal(digest(), null);
  assert.equal(
    await runLocalAdmin(["bootstrap-terminal"], env, neverPrompt),
    1,
  );
  assert.deepEqual(c.out, [
    "First administrator created. Enroll two-factor authentication next.\n",
  ]);
  assert.ok(!(c.out.join("") + c.err.join("")).includes(password));
  assert.ok(!(c.out.join("") + c.err.join("")).includes(token));
  assert.doesNotMatch(
    c.out.join("") + c.err.join(""),
    /too-short|fixture-operator@example\.invalid/u,
  );
});

test("terminal 2FA rejects non-private keys and cancellation does not retain the database lease", async (t) => {
  const { env, file } = await fixture(t);
  const keyFile = file + ".key";
  await writeFile(keyFile, "ab".repeat(32), { mode: 0o644 });
  const c = consoleCapture();
  const io = { ...c.io, prompt: async () => null };
  assert.equal(
    await runLocalAdmin(
      ["totp-terminal"],
      { ...env, ARRPILOT_ENCRYPTION_KEY_FILE: keyFile },
      io,
    ),
    1,
  );
  assert.equal(
    await runLocalAdmin(
      ["totp-terminal"],
      { ...env, ARRPILOT_ENCRYPTION_KEY: "ab".repeat(32) },
      io,
    ),
    1,
  );
  assert.deepEqual(c.out, []);
  assert.ok(c.err.every((line) => /private encryption key file/u.test(line)));
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  await lease.release();
});

test("cancelling after the private URI leaves only the existing expiring pending factor", async (t) => {
  const { env, file, withDb } = await fixture(t);
  const keyFile = file + ".key";
  await writeFile(keyFile, "ab".repeat(32), { mode: 0o600 });
  const issued = consoleCapture();
  assert.equal(await runLocalAdmin(["bootstrap-token"], env, issued.io), 0);
  const email = "fixture-operator@example.invalid";
  const password = "fictitious-operator-password";
  const values = [issued.out[0].trim(), email, password, password];
  const c = consoleCapture();
  assert.equal(
    await runLocalAdmin(["bootstrap-terminal"], env, {
      ...c.io,
      prompt: async () => values.shift() ?? null,
    }),
    0,
  );

  const readFactor = () =>
    withDb((db) =>
      db.prepare("SELECT id, confirmed_at_ms FROM totp_factors").get(),
    );
  const stopping = new globalThis.AbortController();
  const keyEnv = { ...env, ARRPILOT_ENCRYPTION_KEY_FILE: keyFile };
  let uriCount = 0;
  let codePrompts = 0;
  const noTranscript = {
    ...c.io,
    stdout: (line) => {
      if (line.includes("otpauth://")) uriCount += 1;
    },
    prompt: async (label) => {
      if (label.startsWith("Administrator email")) return email;
      if (label.startsWith("Current administrator password")) return password;
      codePrompts += 1;
      stopping.abort();
      return null;
    },
  };
  assert.equal(
    await runLocalAdmin(
      ["totp-terminal"],
      keyEnv,
      noTranscript,
      stopping.signal,
    ),
    1,
  );
  const pending = readFactor();
  assert.ok(pending?.id);
  assert.equal(pending.confirmed_at_ms, null);
  assert.equal(await runLocalAdmin(["totp-terminal"], keyEnv, noTranscript), 1);
  assert.equal(uriCount, 1);
  assert.equal(codePrompts, 1);
  assert.deepEqual(readFactor(), pending);
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  await lease.release();
});

test("notification sealing requires private terminal input and delegates only context-bound ciphertext", async (t) => {
  const absent = consoleCapture();
  assert.equal(await runLocalAdmin(["notification-seal"], {}, absent.io), 2);
  assert.match(absent.err.join(""), /Private terminal input is unavailable/u);
  assert.deepEqual(absent.out, []);
  const redirected = consoleCapture(false);
  assert.equal(
    await runLocalAdmin(["notification-seal"], {}, redirected.io),
    2,
  );
  assert.match(redirected.err.join(""), /interactive terminal/u);
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-notification-cli-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "test-envelope.key");
  await writeFile(file, "ab".repeat(32), { mode: 0o600 });
  const env = { ARRPILOT_ENCRYPTION_KEY_FILE: file };
  const secret = "07".repeat(32),
    routeId = "bbb00000-1000-4000-8000-000000000001",
    actorId = "fixture-actor";
  const values = [routeId, actorId, "webhook", secret];
  const c = consoleCapture();
  const io = { ...c.io, prompt: async () => values.shift() ?? null };
  assert.equal(await runLocalAdmin(["notification-seal"], env, io), 0);
  assert.equal(c.out.length, 1);
  assert.deepEqual(c.err, []);
  assert.doesNotMatch(c.out[0], new RegExp(secret));
  const { loadExternalSecretEnvelope } =
    await import("../dist/infrastructure/external-encryption-key.js");
  const vault = await loadExternalSecretEnvelope(env, "installation-v1", {
    privateFile: true,
  });
  const context = {
    purpose: "notification-webhook-hmac",
    ownerId: actorId,
    recordId: routeId,
  };
  const decoded = vault.open(c.out[0].trim(), context);
  assert.equal(decoded.toString("hex"), secret);
  decoded.fill(0);
  assert.equal(
    vault.open(c.out[0].trim(), { ...context, ownerId: "other" }),
    null,
  );
  const aborted = consoleCapture();
  assert.equal(
    await runLocalAdmin(
      ["notification-seal"],
      env,
      { ...aborted.io, prompt: async () => null },
      globalThis.AbortSignal.abort(),
    ),
    2,
  );
  assert.deepEqual(aborted.out, []);
});

test("offline authenticator rotation requires confirmed account, private terminal and explicit approval", async (t) => {
  const f = await localPreviewFixture(t);
  const c = consoleCapture();
  const cmd = ["totp-rotate-terminal"];
  const before = f.withDb((db) => ({
    factor: db.prepare("SELECT * FROM totp_factors").get(),
    session: db.prepare("SELECT * FROM web_sessions").get(),
  }));
  const current = () =>
    f.withDb((db) => ({
      factor: db.prepare("SELECT * FROM totp_factors").get(),
      session: db.prepare("SELECT * FROM web_sessions").get(),
    }));
  const redirect = consoleCapture(false);
  assert.equal(await runLocalAdmin(cmd, f.env, redirect.io), 2);
  assert.equal(await runLocalAdmin(cmd, f.env, c.io), 2);
  assert.equal(await runLocalAdmin([...cmd, "fixture-extra"], f.env, c.io), 2);
  const lease = await acquireStartupDatabase(f.file);
  assert.equal(lease.status, "verified");
  try {
    assert.equal(
      await runLocalAdmin(cmd, f.env, {
        ...c.io,
        prompt: async () => assert.fail("locked database must not prompt"),
      }),
      1,
    );
  } finally {
    await lease.release();
  }
  const run = (values) =>
    runLocalAdmin(cmd, f.env, {
      ...c.io,
      prompt: async () => values.shift() ?? null,
    });
  assert.equal(await run([f.email, f.password, "NO"]), 1);
  assert.equal(await run([f.email, "invalid fixture passphrase", "ROTATE"]), 1);
  assert.ok(c.out.every((line) => !line.includes("otpauth://")));
  assert.deepEqual(current(), before);
  let seed = null,
    uriCount = 0;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  function decodeSeed(uri) {
    const secret = new URL(uri).searchParams.get("secret");
    assert.match(secret, /^[A-Z2-7]{32}$/);
    const bytes = Buffer.alloc(20);
    let bits = 0,
      carry = 0,
      offset = 0;
    for (const char of secret) {
      carry = (carry << 5) | alphabet.indexOf(char);
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        bytes[offset++] = (carry >> bits) & 255;
        carry &= (1 << bits) - 1;
      }
    }
    assert.equal(offset, 20);
    return bytes;
  }
  function code() {
    const block = Buffer.alloc(8);
    block.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
    const mac = createHmac("sha1", seed).update(block).digest();
    try {
      return String(
        (mac.readUInt32BE(mac[mac.length - 1] & 15) & 0x7fffffff) % 1000000,
      ).padStart(6, "0");
    } finally {
      mac.fill(0);
    }
  }
  let codePrompts = 0;
  const io = {
    ...c.io,
    stdout: (line) => {
      const uri = line
        .split("\n")
        .find((value) => value.startsWith("otpauth://"));
      if (uri) {
        seed?.fill(0);
        seed = decodeSeed(uri);
        uriCount++;
      } else c.out.push(line);
    },
    prompt: async (label) => {
      if (label.startsWith("Administrator email")) return f.email;
      if (label.startsWith("Current administrator password")) return f.password;
      if (label.startsWith("Type ROTATE")) return "ROTATE";
      assert.equal(label, "New authenticator code: ");
      assert.deepEqual(current(), before);
      codePrompts++;
      return codePrompts === 1 ? null : code();
    },
  };
  try {
    assert.equal(await runLocalAdmin(cmd, f.env, io), 1);
    assert.deepEqual(current(), before);
    assert.equal(await runLocalAdmin(cmd, f.env, io), 0);
    assert.equal(uriCount, 2);
    assert.notEqual(current().factor.id, before.factor.id);
    assert.notEqual(
      current().factor.secret_envelope,
      before.factor.secret_envelope,
    );
    assert.ok(current().factor.confirmed_at_ms > 0);
    assert.ok(
      current().session.revoked_at_ms >= current().session.last_activity_at_ms,
    );
    assert.match(c.out.join(""), /New authenticator confirmed/);
    const combined = c.out.join("") + c.err.join("");
    assert.ok(!combined.includes(f.password));
    assert.ok(!combined.includes(f.email));
    assert.ok(!combined.includes("fixture-extra"));
    assert.ok(!combined.includes("otpauth://"));
  } finally {
    seed?.fill(0);
  }
  const probe = await acquireStartupDatabase(f.file);
  assert.equal(probe.status, "verified");
  await probe.release();
});

test("offline administrator can create a confirmed user and disable another account, never itself", async (t) => {
  const cmd = ["account-create-terminal"],
    f = await localPreviewFixture(t),
    c = consoleCapture();
  assert.equal(await runLocalAdmin(cmd, f.env, c.io), 2);
  assert.equal(
    await runLocalAdmin(["account-disable-terminal"], f.env, c.io),
    2,
  );
  const target = "recipient@fixture.invalid",
    pw = "An explicitly fictitious recipient passphrase";
  let seed = null;
  function setup(line) {
    const uri = line.split("\n").find((v) => v.startsWith("otpauth://"));
    if (!uri) {
      c.out.push(line);
      return;
    }
    const chars = new URL(uri).searchParams.get("secret"),
      alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    assert.match(chars, /^[A-Z2-7]{32}$/);
    seed?.fill(0);
    seed = Buffer.alloc(20);
    let carry = 0,
      bits = 0,
      offset = 0;
    for (const char of chars) {
      carry = (carry << 5) | alphabet.indexOf(char);
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        seed[offset++] = (carry >> bits) & 255;
        carry &= (1 << bits) - 1;
      }
    }
    assert.equal(offset, 20);
  }
  function targetCode() {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
    const mac = createHmac("sha1", seed).update(counter).digest();
    try {
      return String(
        (mac.readUInt32BE(mac[mac.length - 1] & 15) & 0x7fffffff) % 1000000,
      ).padStart(6, "0");
    } finally {
      mac.fill(0);
    }
  }
  const input = (fixture, answers, output = c.io.stdout) => ({
    ...c.io,
    stdout: output,
    prompt: async (label) => {
      if (label.startsWith("Administrator email")) return fixture.email;
      if (label.startsWith("Current administrator password"))
        return fixture.password;
      if (label.startsWith("Current administrator authenticator"))
        return localPreviewFixtureCode();
      const value = answers.shift();
      return typeof value === "function" ? value() : (value ?? null);
    },
  });
  assert.equal(
    await runLocalAdmin(
      cmd,
      f.env,
      input(f, [target, "observer", pw, pw, "CREATE", () => null], setup),
    ),
    1,
  );
  assert.equal(
    f.withDb(
      (db) => db.prepare("SELECT count(*) AS n FROM user_accounts").get().n,
    ),
    1,
  );
  try {
    assert.equal(
      await runLocalAdmin(
        cmd,
        f.env,
        input(f, [target, "observer", pw, pw, "CREATE", targetCode], setup),
      ),
      0,
    );
    const created = f.withDb((db) =>
      db
        .prepare(
          "SELECT id,role_key,is_active FROM user_accounts WHERE email_normalized=?",
        )
        .get(target),
    );
    assert.equal(created.role_key, "observer");
    assert.equal(created.is_active, 1);
    assert.ok(
      f.withDb(
        (db) =>
          db
            .prepare("SELECT confirmed_at_ms FROM totp_factors WHERE user_id=?")
            .get(created.id).confirmed_at_ms,
      ),
    );
    assert.equal(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM arr_instance_grants WHERE user_id=?",
            )
            .get(created.id).n,
      ),
      0,
    );
    assert.equal(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM offline_account_admin_events WHERE actor_id=? AND target_id=? AND action='account-created'",
            )
            .get(f.adminId, created.id).n,
      ),
      1,
    );
  } finally {
    seed?.fill(0);
  }
  const g = await localPreviewFixture(t);
  g.withDb((db) =>
    db
      .prepare(
        "INSERT INTO user_accounts VALUES(?,?,1,'user',CURRENT_TIMESTAMP)",
      )
      .run("test-disable-recipient", target),
  );
  assert.equal(
    await runLocalAdmin(
      ["account-disable-terminal"],
      g.env,
      input(g, [g.email, "DISABLE"]),
    ),
    1,
  );
  assert.equal(
    await runLocalAdmin(
      ["account-disable-terminal"],
      g.env,
      input(g, [target, "DISABLE"]),
    ),
    0,
  );
  assert.equal(
    g.withDb(
      (db) =>
        db
          .prepare(
            "SELECT is_active FROM user_accounts WHERE id='test-disable-recipient'",
          )
          .get().is_active,
    ),
    0,
  );
  assert.equal(
    g.withDb(
      (db) =>
        db
          .prepare("SELECT is_active FROM user_accounts WHERE id=?")
          .get(g.adminId).is_active,
    ),
    1,
  );
  const transcript = c.out.join("") + c.err.join("");
  assert.ok(!transcript.includes(pw));
  assert.ok(!transcript.includes(f.password));
  assert.ok(!transcript.includes("otpauth://"));
});

test("offline password recovery uses a private terminal, rejects cancellation and resets only after fresh factor proof", async (t) => {
  const cmd = ["password-reset-terminal"],
    f = await localPreviewFixture(t),
    c = consoleCapture();
  assert.equal(await runLocalAdmin(cmd, f.env, c.io), 2);
  const replacement = "An explicitly fictitious recovered passphrase";
  const snapshot = () =>
    f.withDb((db) => ({
      credential: db
        .prepare(
          "SELECT password_hash,updated_at_ms FROM account_password_credentials WHERE user_id=?",
        )
        .get(f.adminId),
      factor: db
        .prepare("SELECT * FROM totp_factors WHERE user_id=?")
        .get(f.adminId),
      session: db
        .prepare("SELECT revoked_at_ms FROM web_sessions WHERE user_id=?")
        .get(f.adminId),
    }));
  const before = snapshot();
  const input = (confirmation, code) => ({
    ...c.io,
    prompt: async (label) => {
      if (label.startsWith("Account email")) return f.email;
      if (label.startsWith("Current account authenticator")) return code();
      if (label.startsWith("Type RESET")) return confirmation;
      return replacement;
    },
  });
  assert.equal(
    await runLocalAdmin(
      cmd,
      f.env,
      input("RESET", () => "bad-code"),
    ),
    1,
  );
  assert.equal(
    await runLocalAdmin(cmd, f.env, input(null, localPreviewFixtureCode)),
    1,
  );
  assert.deepEqual(snapshot(), before);
  assert.equal(
    await runLocalAdmin(cmd, f.env, input("RESET", localPreviewFixtureCode)),
    0,
  );
  const after = snapshot();
  assert.notEqual(
    after.credential.password_hash,
    before.credential.password_hash,
  );
  assert.ok(after.factor.last_accepted_step > before.factor.last_accepted_step);
  assert.equal(after.factor.secret_envelope, before.factor.secret_envelope);
  assert.equal(after.factor.confirmed_at_ms, before.factor.confirmed_at_ms);
  assert.ok(after.session.revoked_at_ms > 0);
  assert.equal(
    f.withDb(
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM arr_account_security_notifications WHERE user_id=? AND code='password-reset-local'",
          )
          .get(f.adminId).n,
    ),
    1,
  );
  const output = c.out.join("") + c.err.join("");
  for (const secret of [replacement, f.password, f.email, f.previous])
    assert.ok(!output.includes(secret));
  const lease = await acquireStartupDatabase(f.file);
  assert.equal(lease.status, "verified");
  await lease.release();
});

test("private invitation terminal issues, accepts and cancels single-use invitations without leaking recipient credentials", async (t) => {
  const f = await localPreviewFixture(t),
    c = consoleCapture(),
    target = "invited@fixture.invalid",
    replacement = "An explicitly fictitious invited passphrase";
  const issue = ["invitation-issue-terminal"],
    accept = ["invitation-accept-terminal"],
    cancel = ["invitation-cancel-terminal"];
  assert.equal(await runLocalAdmin(accept, f.env, c.io), 2);
  const operator = (fixture, command, answer, step) => ({
    ...c.io,
    prompt: async (label) => {
      if (label.startsWith("Administrator email")) return fixture.email;
      if (label.startsWith("Current administrator password"))
        return fixture.password;
      if (label.startsWith("Current administrator authenticator"))
        return localPreviewFixtureCode(step);
      if (label.startsWith("Target account email")) return target;
      if (label.startsWith("New account role")) return "observer";
      if (label.startsWith("Type " + command)) return answer;
      return null;
    },
  });
  const step = Math.floor(Date.now() / 30000);
  assert.equal(
    await runLocalAdmin(issue, f.env, operator(f, "ISSUE", null, step)),
    1,
  );
  assert.equal(
    await runLocalAdmin(issue, f.env, operator(f, "ISSUE", "ISSUE", step)),
    0,
  );
  const token = c.out.join("").match(/ari1_[A-Za-z0-9_-]{43}/u)?.[0];
  assert.ok(token);
  assert.equal(
    f.withDb(
      (db) => db.prepare("SELECT count(*) AS n FROM user_accounts").get().n,
    ),
    1,
  );
  const stored = f.withDb((db) =>
    db
      .prepare(
        "SELECT token_digest,role_key FROM offline_account_invitations WHERE email_normalized=?",
      )
      .get(target),
  );
  assert.equal(stored.role_key, "observer");
  assert.match(stored.token_digest, /^[a-f0-9]{64}$/u);
  assert.notEqual(stored.token_digest, token);
  const recipient = consoleCapture();
  let seed = null;
  function captureSetup(line) {
    const uri = line.split("\n").find((v) => v.startsWith("otpauth://"));
    if (!uri) {
      recipient.out.push(line);
      return;
    }
    const chars = new URL(uri).searchParams.get("secret"),
      alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    assert.match(chars, /^[A-Z2-7]{32}$/u);
    seed?.fill(0);
    seed = Buffer.alloc(20);
    let carry = 0,
      bits = 0,
      offset = 0;
    for (const char of chars) {
      carry = (carry << 5) | alphabet.indexOf(char);
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        seed[offset++] = (carry >> bits) & 255;
        carry &= (1 << bits) - 1;
      }
    }
    assert.equal(offset, 20);
  }
  function freshCode() {
    const b = Buffer.alloc(8);
    b.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
    const mac = createHmac("sha1", seed).update(b).digest();
    try {
      return String(
        (mac.readUInt32BE(mac[mac.length - 1] & 15) & 0x7fffffff) % 1000000,
      ).padStart(6, "0");
    } finally {
      mac.fill(0);
    }
  }
  const receive = (bearer, confirmation) => ({
    ...recipient.io,
    stdout: captureSetup,
    prompt: async (label) => {
      if (label.startsWith("Invitation token")) return bearer;
      if (label.startsWith("Type ACCEPT")) return confirmation;
      if (label.startsWith("New account authenticator")) return freshCode();
      return replacement;
    },
  });
  try {
    assert.equal(
      await runLocalAdmin(accept, f.env, receive("invalid", "ACCEPT")),
      1,
    );
    assert.equal(await runLocalAdmin(accept, f.env, receive(token, null)), 1);
    assert.equal(
      await runLocalAdmin(accept, f.env, receive(token, "ACCEPT")),
      0,
    );
    assert.equal(
      await runLocalAdmin(accept, f.env, receive(token, "ACCEPT")),
      1,
    );
  } finally {
    seed?.fill(0);
  }
  assert.equal(
    f.withDb(
      (db) =>
        db
          .prepare("SELECT count(*) AS n FROM offline_account_invitations")
          .get().n,
    ),
    0,
  );
  assert.equal(
    f.withDb(
      (db) =>
        db
          .prepare(
            "SELECT role_key FROM user_accounts WHERE email_normalized=?",
          )
          .get(target).role_key,
    ),
    "observer",
  );
  const output = recipient.out.join("") + recipient.err.join("");
  assert.ok(!output.includes(token));
  assert.ok(!output.includes(replacement));
  assert.ok(!output.includes(f.password));
  const g = await localPreviewFixture(t),
    newStep = Math.floor(Date.now() / 30000);
  // Seed a separate pending invitation for the cancellation command; the
  // issue/reissue and exact unconsumed TOTP steps are covered in real DB tests.
  g.withDb((db) => {
    const credential = db
      .prepare(
        "SELECT updated_at_ms FROM account_password_credentials WHERE user_id=?",
      )
      .get(g.adminId);
    const factor = db
      .prepare("SELECT id FROM totp_factors WHERE user_id=?")
      .get(g.adminId);
    const now = Date.now();
    db.prepare(
      "INSERT INTO offline_account_invitations VALUES(?,?,?,?,?,?,?,?,?)",
    ).run(
      "11111111-1111-4111-8111-111111111111",
      target,
      "a".repeat(64),
      g.adminId,
      credential.updated_at_ms,
      factor.id,
      "observer",
      now,
      now + 172800000,
    );
  });
  assert.equal(
    await runLocalAdmin(
      cancel,
      g.env,
      operator(g, "CANCEL", "CANCEL", newStep),
    ),
    0,
  );
  assert.equal(
    g.withDb(
      (db) =>
        db
          .prepare("SELECT count(*) AS n FROM offline_account_invitations")
          .get().n,
    ),
    0,
  );
});

test("private password reset issuance and cancellation never mutate credentials or disclose recipient material", async (t) => {
  const f = await localPreviewFixture(t),
    c = consoleCapture();
  const issue = ["password-reset-issue-terminal"],
    cancel = ["password-reset-cancel-terminal"];
  const steps = (fixture, command, answer) => ({
    ...c.io,
    prompt: async (label) => {
      if (label.startsWith("Administrator email")) return fixture.email;
      if (label.startsWith("Current administrator password"))
        return fixture.password;
      if (label.startsWith("Current administrator authenticator"))
        return localPreviewFixtureCode();
      if (label.startsWith("Target account email")) return fixture.email;
      if (label.startsWith("Type " + command)) return answer;
      return null;
    },
  });
  const credential = () =>
    f.withDb((db) =>
      db
        .prepare(
          "SELECT password_hash,updated_at_ms FROM account_password_credentials WHERE user_id=?",
        )
        .get(f.adminId),
    );
  const before = credential();
  assert.equal(await runLocalAdmin(issue, f.env, steps(f, "ISSUE", null)), 1);
  assert.equal(
    await runLocalAdmin(issue, f.env, steps(f, "ISSUE", "ISSUE")),
    0,
  );
  const token = c.out.join("").match(/apr1_[A-Za-z0-9_-]{43}/u)?.[0];
  assert.ok(token);
  const stored = f.withDb((db) =>
    db
      .prepare(
        "SELECT token_digest,expires_at_ms-created_at_ms AS lifetime FROM password_reset_links WHERE target_id=?",
      )
      .get(f.adminId),
  );
  assert.match(stored.token_digest, /^[a-f0-9]{64}$/u);
  assert.notEqual(stored.token_digest, token);
  assert.equal(stored.lifetime, 1800000);
  assert.deepEqual(credential(), before);
  // A separate real fixture avoids reusing the issuer's just-consumed code.
  const g = await localPreviewFixture(t);
  g.withDb((db) => {
    const account = db
        .prepare(
          "SELECT c.updated_at_ms,f.id FROM account_password_credentials c JOIN totp_factors f ON c.user_id=f.user_id WHERE c.user_id=?",
        )
        .get(g.adminId),
      now = Date.now();
    db.prepare(
      "INSERT INTO password_reset_links(id,target_id,token_digest,issuer_id,issuer_credential_at_ms,issuer_factor_id,target_credential_at_ms,target_factor_id,target_role,created_at_ms,expires_at_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
    ).run(
      "22222222-2222-4222-8222-222222222222",
      g.adminId,
      "b".repeat(64),
      g.adminId,
      account.updated_at_ms,
      account.id,
      account.updated_at_ms,
      account.id,
      "administrator",
      now,
      now + 1800000,
    );
  });
  assert.equal(
    await runLocalAdmin(cancel, g.env, steps(g, "CANCEL", "CANCEL")),
    0,
  );
  assert.equal(
    g.withDb(
      (db) =>
        db.prepare("SELECT count(*) AS n FROM password_reset_links").get().n,
    ),
    0,
  );
  const output = c.out.join("") + c.err.join("");
  assert.ok(!output.includes(f.password));
  assert.ok(!output.includes(f.email));
});

test("private recovery-code terminal generates ten codes only after own password and fresh MFA proof", async (t) => {
  const f = await localPreviewFixture(t),
    c = consoleCapture();
  const cmd = ["recovery-codes-terminal"];
  const operator = (answer) => ({
    ...c.io,
    prompt: async (label) => {
      if (label.startsWith("Your account email")) return f.email;
      if (label.startsWith("Current account password")) return f.password;
      if (label.startsWith("Current authenticator code"))
        return localPreviewFixtureCode();
      if (label.startsWith("Type GENERATE")) return answer;
      return null;
    },
  });
  assert.equal(await runLocalAdmin(cmd, f.env, operator(null)), 1);
  assert.equal(await runLocalAdmin(cmd, f.env, operator("GENERATE")), 0);
  const output = c.out.join("");
  const codes = output.match(/arc1_[A-Za-z0-9_-]{22}/gu) ?? [];
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  const rows = f.withDb((db) =>
    db.prepare("SELECT digest,user_id FROM account_recovery_codes").all(),
  );
  assert.equal(rows.length, 10);
  for (const row of rows) {
    assert.match(row.digest, /^[a-f0-9]{64}$/u);
    assert.equal(row.user_id, f.adminId);
  }
  assert.ok(codes.every((code) => !JSON.stringify(rows).includes(code)));
  assert.ok(!output.includes(f.password));
  assert.ok(!output.includes(f.email));
});
