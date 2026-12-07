import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { withDatabaseMaintenance } from "../src/maintenance-lock.mjs";

async function workspace(t) {
  const temp = await mkdtemp(join(tmpdir(), "arrpilot-maintenance-test-"));
  const directory = await realpath(temp);
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

const childFixture = fileURLToPath(
  new URL("./fixtures/maintenance-child.mjs", import.meta.url),
);

test("excludes another process using an alias of the same database", async (t) => {
  const directory = await workspace(t);
  const database = join(directory, "fixture.db");
  let alias = join(directory, "alias.db");
  await writeFile(database, "fixture");
  try {
    await symlink(database, alias, "file");
  } catch (error) {
    // Windows may lack the permission to make symlinks. Still test two processes.
    if (
      process.platform !== "win32" ||
      !["EPERM", "EACCES"].includes(error.code)
    )
      throw error;
    alias = database;
  }

  const child = fork(childFixture, [database, "hold"], { execArgv: [] });
  const exited = once(child, "exit");
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  });

  assert.equal(
    await Promise.race([
      once(child, "message").then(([message]) => message),
      exited.then(() => "early exit"),
    ]),
    "locked",
  );
  await assert.rejects(withDatabaseMaintenance(alias, assert.fail), {
    code: "DATABASE_MAINTENANCE_LOCKED",
  });
  assert.equal(
    await withDatabaseMaintenance(
      join(directory, "another.db"),
      async (file) => file,
    ),
    join(directory, "another.db"),
  );
  child.send("release");
  assert.deepEqual(await exited, [0, null]);
  assert.equal(
    await withDatabaseMaintenance(alias, async (file) => file),
    database,
  );
});

test("blocks subsequent maintenance when a process exits without releasing the lock", async (t) => {
  const directory = await workspace(t);
  const database = join(directory, "fixture.db");
  const child = fork(childFixture, [database, "interrupt"], { execArgv: [] });
  assert.deepEqual(await once(child, "exit"), [0, null]);
  await assert.rejects(withDatabaseMaintenance(database, assert.fail), {
    code: "DATABASE_MAINTENANCE_LOCKED",
  });
});

test("releases the acquired lock when maintenance throws", async (t) => {
  const directory = await workspace(t);
  const database = join(directory, "fixture.db");
  await assert.rejects(
    withDatabaseMaintenance(database, async () => {
      throw new Error("fixture operation failed");
    }),
    /fixture operation failed/,
  );
  assert.equal(
    await withDatabaseMaintenance(database, async () => "reacquired"),
    "reacquired",
  );
});
