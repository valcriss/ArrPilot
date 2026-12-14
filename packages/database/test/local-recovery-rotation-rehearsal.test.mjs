import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createSecretKey } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  statfs,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createSecretEnvelope } from "@arrpilot/security";
import { applyMigrations } from "./prisma-fixture.mjs";
import { acquireDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import {
  createSealedRecoveryArchive,
  restoreSealedRecoveryArchive,
} from "../src/local-recovery-sealed.mjs";
import {
  isolatePreparedRecoveryArchive,
  prepareRecoveryRotation,
} from "../src/local-recovery-rotation-rehearsal.mjs";

test("isolates only the confirmed verified archive, resumes without overwrite and restores separately", async (t) => {
  const tempfs =
    (await statfs(tmpdir(), { bigint: true })).type === 0x01021994n
      ? tmpdir()
      : "/dev/shm";
  if ((await statfs(tempfs, { bigint: true })).type !== 0x01021994n) {
    t.skip("requires a Linux tmpfs for private plaintext scratch");
    return;
  }
  const fixtureRoot = await mkdtemp(join(tempfs, "arrpilot-rotation-fixture-"));
  t.after(() => rm(fixtureRoot, { recursive: true, force: true }));
  const [source, quarantine, scratch] = [
    "inventory",
    "quarantine",
    "scratch",
  ].map((name) => join(fixtureRoot, name));
  for (const dir of [source, quarantine, scratch])
    await mkdir(dir, { mode: 0o700 });
  const database = join(fixtureRoot, "source.sqlite");
  const restored = join(fixtureRoot, "restored.sqlite");
  const loadKey = () => createSecretKey(Buffer.alloc(32, 63));
  const loadVault = () =>
    createSecretEnvelope(
      "fixture",
      new Map([["fixture", Buffer.alloc(32, 42)]]),
    );
  applyMigrations(database);
  const db = new DatabaseSync(database);
  try {
    db.prepare("INSERT INTO installation_settings VALUES (1, ?, ?)").run(
      "fr",
      "Europe/Paris",
    );
    db.prepare(
      "INSERT INTO user_accounts VALUES ('fixture-admin', 'rotation@example.invalid', 1, 'administrator', CURRENT_TIMESTAMP)",
    ).run();
    const secret = loadVault().seal(Buffer.alloc(20, 2), {
      purpose: "totp",
      recordId: "fixture-factor",
      ownerId: "fixture-admin",
    });
    db.prepare(
      "INSERT INTO totp_factors VALUES ('fixture-factor', 'fixture-admin', ?, 1, 2, 0)",
    ).run(secret);
    db.exec("PRAGMA journal_mode = WAL");
  } finally {
    db.close();
  }
  const create = (iso) =>
    createSealedRecoveryArchive(
      database,
      source,
      scratch,
      Date.parse(iso),
      loadKey,
    );
  const keep = await create("2026-12-13T23:10:00Z");
  const old = await create("2025-11-07T10:00:00Z");
  const changed = await create("2025-12-07T10:00:00Z");
  const linkName = "2024-12-11T00-00-00Z.arrpilot.enc";
  const badName = "2024-12-12T00-00-00Z.arrpilot.enc";
  const unknown = "unrecognized.arrpilot.enc";
  await symlink(old, join(source, linkName));
  await writeFile(join(source, badName), "bad archive", { mode: 0o600 });
  await writeFile(join(source, unknown), "unknown", { mode: 0o600 });
  const opts = {
    fixtureRoot,
    source: "inventory",
    quarantine: "quarantine",
    scratch: "scratch",
    asOf: "2026-12-14T01:00:00Z",
    timeZone: "Europe/Paris",
    archive: old,
    loadKey,
    loadVault,
  };
  const expected = await readFile(join(source, old));
  const original = await readFile(database);
  const kept = await readFile(join(source, keep));
  const refused = { status: "refused" };
  for (const archive of [
    keep,
    linkName,
    badName,
    unknown,
    "../outside.arrpilot.enc",
  ])
    assert.deepEqual(
      await prepareRecoveryRotation({ ...opts, archive }),
      refused,
    );
  assert.deepEqual(
    await prepareRecoveryRotation({ ...opts, source: "../outside" }),
    refused,
  );

  const changedOpts = { ...opts, archive: changed };
  const changePlan = await prepareRecoveryRotation(changedOpts);
  assert.equal(changePlan.status, "prepared");
  const changedFile = join(source, changed);
  // Same authenticated bytes, but a replaced inode after preview.
  await copyFile(changedFile, join(fixtureRoot, "replacement"));
  await rename(join(fixtureRoot, "replacement"), changedFile);
  assert.deepEqual(
    await isolatePreparedRecoveryArchive(changedOpts, changePlan, changed),
    refused,
  );

  const plan = await prepareRecoveryRotation(opts);
  assert.equal(plan.status, "prepared");
  assert.doesNotMatch(JSON.stringify(plan), /\/tmp|rotation@example/u);
  assert.deepEqual(await readdir(quarantine), []);
  assert.deepEqual(
    await isolatePreparedRecoveryArchive(opts, plan, keep),
    refused,
  );
  assert.deepEqual(
    await isolatePreparedRecoveryArchive(
      { ...opts, asOf: "2026-12-14T01:11:00Z" },
      plan,
      old,
    ),
    refused,
  );
  assert.deepEqual(
    await isolatePreparedRecoveryArchive(
      {
        ...opts,
        loadVault: () =>
          createSecretEnvelope(
            "fixture",
            new Map([["fixture", Buffer.alloc(32, 11)]]),
          ),
      },
      plan,
      old,
    ),
    { status: "failed" },
  );
  assert.deepEqual(await readdir(quarantine), []);
  assert.deepEqual(await readFile(join(source, old)), expected);
  const lookalike = join(quarantine, old);
  await writeFile(lookalike, "unrelated", { mode: 0o600 });
  assert.deepEqual(await isolatePreparedRecoveryArchive(opts, plan, old), {
    status: "destination-conflict",
  });
  assert.equal(await readFile(lookalike, "utf8"), "unrelated");
  await unlink(lookalike);

  const lease = await acquireDatabaseMaintenance(join(source, old));
  try {
    assert.deepEqual(await isolatePreparedRecoveryArchive(opts, plan, old), {
      status: "busy",
    });
  } finally {
    await lease.release();
  }
  assert.deepEqual(
    await isolatePreparedRecoveryArchive(
      {
        ...opts,
        afterCopy() {
          throw Error("interrupted fixture after verified transfer");
        },
      },
      plan,
      old,
    ),
    { status: "failed" },
  );
  assert.deepEqual(await readFile(lookalike), expected);
  assert.deepEqual(await readFile(join(source, old)), expected);
  // With the newer backups absent, 'old' becomes the last verified backup;
  // even a staged copy must not cause it to be removed from its inventory.
  await rename(join(source, keep), join(fixtureRoot, keep));
  await rename(join(source, changed), join(fixtureRoot, changed));
  assert.deepEqual(
    await isolatePreparedRecoveryArchive(opts, plan, old),
    refused,
  );
  await rename(join(fixtureRoot, keep), join(source, keep));
  await rename(join(fixtureRoot, changed), join(source, changed));

  assert.deepEqual(await isolatePreparedRecoveryArchive(opts, plan, old), {
    status: "isolated",
  });
  assert.deepEqual(await isolatePreparedRecoveryArchive(opts, plan, old), {
    status: "already-isolated",
  });
  assert.deepEqual(await readdir(quarantine), [old]);
  assert.deepEqual(await readFile(lookalike), expected);
  assert.deepEqual(
    (await readdir(source)).sort(),
    [keep, changed, linkName, badName, unknown].sort(),
  );
  assert.deepEqual(await readFile(join(source, keep)), kept);
  await restoreSealedRecoveryArchive(
    quarantine,
    old,
    scratch,
    restored,
    loadKey,
    loadVault,
  );
  const restoredDb = new DatabaseSync(restored, { readOnly: true });
  try {
    assert.equal(
      restoredDb.prepare("SELECT count(*) AS n FROM user_accounts").get().n,
      1,
    );
    assert.equal(
      restoredDb
        .prepare("SELECT timeZone FROM installation_settings WHERE id = 1")
        .get().timeZone,
      "Europe/Paris",
    );
    assert.equal(
      restoredDb.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
      0,
    );
  } finally {
    restoredDb.close();
  }
  assert.deepEqual(await readFile(database), original);
  assert.deepEqual(await readFile(lookalike), expected);
  assert.deepEqual(await readdir(scratch), []);
});
