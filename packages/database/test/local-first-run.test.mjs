import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import childProcess from "node:child_process";
import { writeFileSync } from "node:fs";
import {
  lstat,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { initializeLocalDatabase } from "../src/local-first-run.mjs";
import { withDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import { deployPinnedPrismaMigrations } from "../src/pinned-prisma-deploy.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

async function setup(t) {
  const folder = await mkdtemp(join(tmpdir(), "arrpilot-first-run-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return { folder, file: join(folder, "first.sqlite") };
}

function mustNotMigrate() {
  assert.fail("only a missing target may run the migration");
}

test("a real migration publishes a private WAL database exactly once", async (t) => {
  const { folder, file } = await setup(t);
  let runs = 0;
  assert.equal(
    await initializeLocalDatabase(file, (staged) => {
      runs++;
      assert.notEqual(staged, file);
      assert.equal(dirname(dirname(staged)), folder);
      applyMigrations(staged);
    }),
    "initialized",
  );
  assert.equal(runs, 1);
  assert.deepEqual(await readdir(folder), ["first.sqlite"]);
  if (process.platform !== "win32")
    assert.equal((await lstat(file)).mode & 0o777, 0o600);

  const db = new DatabaseSync(file);
  try {
    assert.equal(db.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
    assert.equal(
      db.prepare("SELECT count(*) AS count FROM user_accounts").get().count,
      0,
    );
    db.prepare("INSERT INTO installation_settings VALUES (1, ?, ?)").run(
      "fr",
      "Europe/Paris",
    );
  } finally {
    db.close();
  }
  const before = await readFile(file);
  assert.equal(
    await initializeLocalDatabase(file, mustNotMigrate),
    "already-initialized",
  );
  assert.deepEqual(await readFile(file), before);
});

test("an invalid target, companion or competing lease is never modified", async (t) => {
  const { folder, file } = await setup(t);
  const invalid = "not a database";
  await writeFile(file, invalid);
  await assert.rejects(initializeLocalDatabase(file, mustNotMigrate));
  assert.equal(await readFile(file, "utf8"), invalid);
  await rm(file);
  await writeFile(file + "-wal", invalid);
  await assert.rejects(initializeLocalDatabase(file, mustNotMigrate), {
    code: "DATABASE_FIRST_RUN_ORPHANED",
  });
  assert.equal(await readFile(file + "-wal", "utf8"), invalid);
  await rm(file + "-wal");
  await withDatabaseMaintenance(file, async () => {
    await assert.rejects(initializeLocalDatabase(file, mustNotMigrate), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
  });
  assert.deepEqual(await readdir(folder), []);
});

test("a failed migration cannot leave a target or temporary files", async (t) => {
  const { folder, file } = await setup(t);
  await assert.rejects(
    initializeLocalDatabase(file, async (staged) => {
      await writeFile(staged, "incomplete fixture");
      throw new Error("test migration interrupted");
    }),
    /test migration interrupted/,
  );
  assert.deepEqual(await readdir(folder), []);
});

test(
  "a symbolic link is rejected without following its destination",
  { skip: process.platform === "win32" },
  async (t) => {
    const { folder, file } = await setup(t);
    const target = join(folder, "absent.sqlite");
    await symlink(target, file);
    await assert.rejects(initializeLocalDatabase(file, mustNotMigrate), {
      code: "DATABASE_FIRST_RUN_UNSAFE_PATH",
    });
    assert.deepEqual(await readdir(folder), ["first.sqlite"]);
  },
);

test("publication cannot replace a file created after the preflight", async (t) => {
  const { folder, file } = await setup(t);
  await assert.rejects(
    initializeLocalDatabase(file, async (staged) => {
      applyMigrations(staged);
      await writeFile(file, "keep this file", { flag: "wx" });
    }),
    { code: "DATABASE_FIRST_RUN_TARGET_APPEARED" },
  );
  assert.equal(await readFile(file, "utf8"), "keep this file");
  assert.deepEqual(await readdir(folder), ["first.sqlite"]);
});

test("an existing migrated database without WAL is refused rather than modified", async (t) => {
  const { file } = await setup(t);
  applyMigrations(file);
  const original = await readFile(file);
  await assert.rejects(initializeLocalDatabase(file, mustNotMigrate), {
    code: "DATABASE_FIRST_RUN_WAL_REQUIRED",
  });
  assert.deepEqual(await readFile(file), original);
});

test("the pinned offline runner allows a migration beyond 60 seconds and keeps its invocation bounded", async (t) => {
  const { file } = await setup(t);
  const original = childProcess.execFileSync;
  const simulatedDuration = 72_000;
  let runs = 0;
  const mock = t.mock.method(
    childProcess,
    "execFileSync",
    (command, args, options) => {
      runs++;
      assert.equal(command, process.execPath);
      assert.deepEqual(args.slice(1), ["migrate", "deploy"]);
      assert.equal(options.timeout, 300_000);
      assert.equal(options.killSignal, "SIGKILL");
      assert.ok(options.timeout > simulatedDuration);
      assert.equal(options.stdio, "pipe");
      assert.equal(options.maxBuffer, 256 * 1024);
      assert.deepEqual(Object.keys(options.env).sort(), [
        "ARRPILOT_MIGRATION_DATABASE_URL",
        "CHECKPOINT_DISABLE",
        "HOME",
        "PATH",
        "PRISMA_HIDE_UPDATE_MESSAGE",
        "TMPDIR",
      ]);
      assert.notEqual(
        fileURLToPath(options.env.ARRPILOT_MIGRATION_DATABASE_URL),
        file,
      );
      return original(command, args, options);
    },
  );
  syncBuiltinESMExports();
  try {
    assert.equal(
      await initializeLocalDatabase(file, deployPinnedPrismaMigrations),
      "initialized",
    );
    assert.equal(
      await initializeLocalDatabase(file, deployPinnedPrismaMigrations),
      "already-initialized",
    );
    assert.equal(runs, 1);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});

test("a timed-out pinned migration is redacted and leaves no published database or lease", async (t) => {
  const { folder, file } = await setup(t);
  const mock = t.mock.method(
    childProcess,
    "execFileSync",
    (_command, _args, options) => {
      // Simulate a child interrupted after creating an incomplete staged file.
      writeFileSync(
        fileURLToPath(options.env.ARRPILOT_MIGRATION_DATABASE_URL),
        "partial",
      );
      throw Object.assign(new Error("synthetic sensitive child error"), {
        code: "ETIMEDOUT",
        stderr: Buffer.from("synthetic child output"),
      });
    },
  );
  syncBuiltinESMExports();
  try {
    await assert.rejects(
      initializeLocalDatabase(file, deployPinnedPrismaMigrations),
      (error) => {
        assert.equal(error.code, "DATABASE_MIGRATION_TIMEOUT");
        assert.equal(error.message, "DATABASE_MIGRATION_TIMEOUT");
        assert.equal(error.stderr, undefined);
        assert.equal(error.cause, undefined);
        return true;
      },
    );
    assert.deepEqual(await readdir(folder), []);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(
    await initializeLocalDatabase(file, deployPinnedPrismaMigrations),
    "initialized",
  );
});
