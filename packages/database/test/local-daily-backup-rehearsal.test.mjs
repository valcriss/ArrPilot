import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import { createSecretKey } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  statfs,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { URL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createSecretEnvelope } from "@arrpilot/security";
import { applyMigrations } from "./prisma-fixture.mjs";
import { acquireDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import {
  dailyBackupWindow,
  rehearseDailyBackup,
} from "../src/local-daily-backup-rehearsal.mjs";
import { initializeLocalDatabase } from "../src/local-first-run.mjs";
import { formatRecoveryArchiveName } from "../src/local-recovery-collection.mjs";

const timeZone = "Europe/Paris";
const at = Date.parse("2026-03-29T01:00:00Z");
const day = "2026-03-29";

test("the 03:00 local window follows spring and autumn offset shifts, not fixed UTC", () => {
  for (const [instant, due] of [
    ["2026-03-28T01:59:59Z", false],
    ["2026-03-28T02:00:00Z", true],
    ["2026-03-29T00:59:59Z", false],
    ["2026-03-29T01:00:00Z", true],
    ["2026-10-25T00:30:00Z", false],
    ["2026-10-25T01:30:00Z", false],
    ["2026-10-25T02:00:00Z", true],
  ])
    assert.equal(dailyBackupWindow(Date.parse(instant), timeZone).due, due);
  assert.deepEqual(
    dailyBackupWindow(Date.parse("2026-03-28T23:00:00Z"), timeZone),
    { day, due: false },
  );
  assert.throws(() => dailyBackupWindow(at, "not-a-zone"), RangeError);
  assert.throws(() => dailyBackupWindow(at), RangeError);
});

test("one verified archive survives restart; concurrency, maintenance and failed verification do not report success", async (t) => {
  const tempfs =
    (await statfs(tmpdir(), { bigint: true })).type === 0x01021994n
      ? tmpdir()
      : "/dev/shm";
  if ((await statfs(tempfs, { bigint: true })).type !== 0x01021994n) {
    t.skip("requires Linux tmpfs to rehearse encryption");
    return;
  }
  const temp = await mkdtemp(join(tempfs, "arrpilot-daily-proof-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const archives = join(temp, "archives"),
    scratch = join(temp, "scratch"),
    database = join(temp, "source.sqlite");
  await mkdir(archives);
  await mkdir(scratch);
  await mkdir(join(temp, "journal"));
  await initializeLocalDatabase(database, applyMigrations);
  const opts = {
    database,
    archives,
    scratch,
    timeZone,
    now: at,
    journal: join(temp, "journal", "journal.sqlite"),
    loadArchiveKey: () => createSecretKey(Buffer.alloc(32, 63)),
    loadVault: () =>
      createSecretEnvelope(
        "fixture",
        new Map([["fixture", Buffer.alloc(32, 42)]]),
      ),
  };
  const account = new DatabaseSync(database);
  try {
    account
      .prepare(
        "INSERT INTO user_accounts VALUES ('fixture-daily-admin', 'daily@example.invalid', 1, 'administrator', CURRENT_TIMESTAMP)",
      )
      .run();
    const envelope = opts.loadVault().seal(Buffer.alloc(20, 2), {
      purpose: "totp",
      recordId: "fixture-factor",
      ownerId: "fixture-daily-admin",
    });
    account
      .prepare(
        "INSERT INTO totp_factors VALUES ('fixture-factor', 'fixture-daily-admin', ?, 1, 2, 0)",
      )
      .run(envelope);
  } finally {
    account.close();
  }
  const sourceBefore = await readFile(database);
  const run = (options = {}) => rehearseDailyBackup({ ...opts, ...options });
  assert.deepEqual(await run({ now: at - 1 }), { status: "not-due", day });
  assert.deepEqual(await readdir(archives), []);
  assert.deepEqual(await run({ journal: database }), {
    status: "blocked",
    day,
  });
  const lease = await acquireDatabaseMaintenance(database);
  try {
    assert.deepEqual(await run(), { status: "busy", day });
  } finally {
    await lease.release();
  }
  const published = Promise.withResolvers(),
    resume = Promise.withResolvers();
  const interrupted = run({
    async afterPublish() {
      published.resolve();
      await resume.promise;
      throw new Error("fixture interruption before state commit");
    },
  });
  await Promise.race([
    published.promise,
    interrupted.then((value) => assert.fail(JSON.stringify(value))),
  ]);
  try {
    assert.deepEqual(await run(), { status: "busy", day });
  } finally {
    resume.resolve();
  }
  assert.deepEqual(await interrupted, { status: "failed", day });
  const [file] = await readdir(archives);
  const written = await readFile(join(archives, file));
  assert.equal(written.includes("SQLite format 3"), false);
  assert.deepEqual(
    await run({ loadArchiveKey: () => createSecretKey(Buffer.alloc(32, 19)) }),
    { status: "failed", day },
  );
  assert.deepEqual(await run(), { status: "verified", day });
  assert.deepEqual(await run({ now: at + 3600000 }), {
    status: "already-verified",
    day,
  });
  assert.deepEqual(await readdir(archives), [file]);
  assert.deepEqual(await readFile(join(archives, file)), written);
  assert.deepEqual(await readFile(database), sourceBefore);
  assert.deepEqual(await readdir(scratch), []);
  const later = at + 4 * 86400000;
  const moduleUrl = new URL(
    "../src/local-daily-backup-rehearsal.mjs",
    import.meta.url,
  );
  const closed = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import process from "node:process";
    import { Buffer } from "node:buffer";
    import { createSecretKey } from "node:crypto";
    import { rehearseDailyBackup } from ${JSON.stringify(moduleUrl.href)};
    await rehearseDailyBackup({
      ...JSON.parse(process.argv[1]),
      loadArchiveKey: () => createSecretKey(Buffer.alloc(32, 63)),
      afterPublish: () => process.exit(71),
    });
  `,
      JSON.stringify({ ...opts, now: later }),
    ],
    { encoding: "utf8", timeout: 15_000 },
  );
  assert.equal(closed.status, 71, closed.stderr);
  const reopened = new DatabaseSync(opts.journal);
  try {
    assert.equal(
      reopened
        .prepare("SELECT stage FROM daily_backup ORDER BY day DESC LIMIT 1")
        .get().stage,
      "pending",
    );
  } finally {
    reopened.close();
  }

  assert.equal(
    (
      await run({
        now: later,
        loadVault: () =>
          createSecretEnvelope(
            "fixture",
            new Map([["fixture", Buffer.alloc(32, 11)]]),
          ),
      })
    ).status,
    "failed",
  );
  assert.equal((await run({ now: later })).status, "verified");
  assert.equal((await run()).status, "past-day");
  assert.equal((await readdir(archives)).length, 2);
  assert.equal((await run({ now: later, timeZone: "UTC" })).status, "not-due");
  assert.equal(
    (await run({ now: later + 3 * 3600000, timeZone: "UTC" })).status,
    "blocked",
  );
  const conflict = later + 86400000;
  await writeFile(
    join(archives, formatRecoveryArchiveName(conflict) + ".enc"),
    "unrelated",
  );
  assert.equal((await run({ now: conflict })).status, "archive-conflict");
  const failing = conflict + 86400000;
  for (let attempt = 0; attempt < 3; attempt++)
    assert.equal(
      (
        await run({
          now: failing,
          loadArchiveKey: () => {
            throw Error("offline fixture key");
          },
        })
      ).status,
      "failed",
    );
  assert.equal((await run({ now: failing })).status, "retry-exhausted");
  const db = new DatabaseSync(opts.journal, { readOnly: true });
  try {
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM daily_backup WHERE stage = 'verified'",
        )
        .get().n,
      2,
    );
  } finally {
    db.close();
  }
  for (let offset = 1; offset <= 33; offset++) {
    const skipped = await run({
      now: failing + offset * 86400000,
      loadArchiveKey: () => {
        throw Error("offline fixture key");
      },
    });
    assert.equal(skipped.status, "failed");
  }
  const bounded = new DatabaseSync(opts.journal, { readOnly: true });
  try {
    assert.equal(
      bounded.prepare("SELECT count(*) AS n FROM daily_backup").get().n,
      32,
    );
  } finally {
    bounded.close();
  }
  assert.equal((await run()).status, "past-day");
  assert.equal((await readdir(archives)).length, 3);
});
