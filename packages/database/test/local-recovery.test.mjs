import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import {
  lstat,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  createBootstrapToken,
  createSecretEnvelope,
  hashPassword,
} from "@arrpilot/security";
import {
  backupLocalInstallation,
  restoreLocalInstallation,
} from "../src/local-recovery.mjs";
import { withDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

async function setup(t) {
  const folder = await mkdtemp(join(tmpdir(), "arrpilot-recovery-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const db = join(folder, "source.sqlite");
  applyMigrations(db);
  await enableDatabaseWal(db);
  return {
    folder,
    db,
    archive: join(folder, "archive.sqlite"),
    recovered: join(folder, "recovered.sqlite"),
  };
}
const admin = "fixture-admin";
const second = "fixture-observer";

function read(path, query) {
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  try {
    return db.prepare(query).get();
  } finally {
    db.close();
  }
}

async function seed(path) {
  const db = new DatabaseSync(path, { allowExtension: false });
  try {
    db.prepare("INSERT INTO installation_settings VALUES (1, ?, ?)").run(
      "fr",
      "Europe/Paris",
    );
    const account = db.prepare(
      "INSERT INTO user_accounts VALUES (?, ?, 1, ?, CURRENT_TIMESTAMP)",
    );
    account.run(admin, "recovery-fixture@example.invalid", "administrator");
    account.run(second, "observer-fixture@example.invalid", "observer");
    const hash = await hashPassword("Fictitious offline recovery fixture");
    db.prepare("INSERT INTO account_password_credentials VALUES (?, ?, 1)").run(
      admin,
      hash,
    );
    const vault = createSecretEnvelope(
      "fixture-key",
      new Map([["fixture-key", Buffer.alloc(32, 3)]]),
    );
    const factor = db.prepare(
      "INSERT INTO totp_factors VALUES (?, ?, ?, 1, ?, ?)",
    );
    factor.run(
      "confirmed-fixture",
      admin,
      vault.seal(Buffer.alloc(20, 2), {
        purpose: "totp",
        ownerId: admin,
        recordId: "confirmed-fixture",
      }),
      2,
      0,
    );
    factor.run(
      "pending-fixture",
      second,
      vault.seal(Buffer.alloc(20, 4), {
        purpose: "totp",
        ownerId: second,
        recordId: "pending-fixture",
      }),
      null,
      null,
    );
    db.prepare(
      "INSERT INTO web_sessions VALUES (?, ?, ?, 1, 1, 1000, NULL)",
    ).run("test-session", admin, Buffer.alloc(32, 42));
    db.prepare("INSERT INTO arr_instances VALUES (?, 'sonarr', ?, 1)").run(
      "fixture-source",
      "Local fictitious Arr",
    );
    db.prepare("INSERT INTO arr_instance_grants VALUES (?, ?, 'read')").run(
      second,
      "fixture-source",
    );
    return hash;
  } finally {
    db.close();
  }
}

test("snapshot contains the settings and restored copy cannot reuse the old access", async (t) => {
  const { db, archive, recovered } = await setup(t);
  const oldHash = await seed(db);
  const speculativeWriter = new DatabaseSync(db, { allowExtension: false });
  try {
    const goal = "33333333-3333-4333-8333-333333333333";
    speculativeWriter
      .prepare(
        "INSERT INTO library_quality_goals VALUES(?,?, 'declared-file',NULL,'active',1,1,1)",
      )
      .run(goal, admin);
    speculativeWriter
      .prepare(
        "INSERT INTO library_quality_goal_schedules VALUES(?,1,1,1,'enabled','configured',2,?,3)",
      )
      .run(goal, "44444444-4444-4444-8444-444444444444");
  } finally {
    speculativeWriter.close();
  }
  const original = await readFile(db);
  await backupLocalInstallation(db, archive);
  const archived = await readFile(archive);
  assert.deepEqual(await readFile(db), original);
  assert.equal(read(archive, "PRAGMA journal_mode").journal_mode, "delete");
  assert.equal(read(archive, "SELECT count(*) AS n FROM web_sessions").n, 1);
  await restoreLocalInstallation(archive, recovered);
  assert.deepEqual(await readFile(archive), archived);
  assert.deepEqual(await readFile(db), original);
  assert.equal(read(recovered, "PRAGMA journal_mode").journal_mode, "wal");
  assert.equal(
    read(recovered, "SELECT timeZone FROM installation_settings").timeZone,
    "Europe/Paris",
  );
  assert.equal(
    read(recovered, "SELECT password_hash FROM account_password_credentials")
      .password_hash,
    oldHash,
  );
  assert.equal(
    read(
      recovered,
      "SELECT count(*) AS n FROM totp_factors WHERE confirmed_at_ms IS NOT NULL",
    ).n,
    1,
  );
  assert.equal(
    read(
      recovered,
      "SELECT count(*) AS n FROM totp_factors WHERE confirmed_at_ms IS NULL",
    ).n,
    0,
  );
  assert.equal(read(recovered, "SELECT count(*) AS n FROM web_sessions").n, 0);
  assert.equal(
    read(recovered, "SELECT count(*) AS n FROM arr_instance_grants").n,
    0,
  );
  assert.equal(
    read(recovered, "SELECT is_enabled FROM arr_instances").is_enabled,
    0,
  );
  assert.equal(read(db, "SELECT is_enabled FROM arr_instances").is_enabled, 1);
  const scheduleSql =
    "SELECT status,reason,next_due_at_ms,claim_id,claimed_at_ms FROM library_quality_goal_schedules";
  assert.deepEqual(
    { ...read(recovered, scheduleSql) },
    {
      status: "suspended",
      reason: "restored",
      next_due_at_ms: null,
      claim_id: null,
      claimed_at_ms: null,
    },
  );
  assert.equal(read(db, scheduleSql).status, "enabled");
  assert.equal(read(archive, scheduleSql).status, "enabled");

  if (process.platform !== "win32") {
    assert.equal((await lstat(archive)).mode & 0o777, 0o600);
    assert.equal((await lstat(recovered)).mode & 0o777, 0o600);
  }
  await assert.rejects(backupLocalInstallation(db, archive), {
    code: "RECOVERY_TARGET_EXISTS",
  });
  await assert.rejects(restoreLocalInstallation(archive, recovered), {
    code: "RECOVERY_TARGET_EXISTS",
  });
});

test("recovery clears a pending bootstrap proof only on the new database", async (t) => {
  const { db, archive, recovered } = await setup(t);
  const proof = createBootstrapToken();
  const writer = new DatabaseSync(db);
  try {
    writer
      .prepare("UPDATE bootstrap_state SET token_digest = ?, expires_at_ms = ?")
      .run(proof.digest, Date.now() + 60_000);
  } finally {
    writer.close();
  }
  await backupLocalInstallation(db, archive);
  await restoreLocalInstallation(archive, recovered);
  assert.equal(
    read(
      recovered,
      "SELECT token_digest IS NULL AS cleared FROM bootstrap_state",
    ).cleared,
    1,
  );
  assert.equal(
    read(archive, "SELECT token_digest IS NULL AS cleared FROM bootstrap_state")
      .cleared,
    0,
  );
  assert.equal(
    read(db, "SELECT token_digest IS NULL AS cleared FROM bootstrap_state")
      .cleared,
    0,
  );
});

test("a corrupt archive, an orphan companion or a busy source never creates a target", async (t) => {
  const { db, archive, recovered, folder } = await setup(t);
  await writeFile(archive, "damaged-fixture");
  await assert.rejects(restoreLocalInstallation(archive, recovered));
  assert.equal(await readFile(archive, "utf8"), "damaged-fixture");
  await rm(archive);
  await writeFile(archive + "-wal", "orphan");
  await assert.rejects(backupLocalInstallation(db, archive), {
    code: "RECOVERY_COMPANION_PRESENT",
  });
  await rm(archive + "-wal");
  await withDatabaseMaintenance(db, async () =>
    assert.rejects(backupLocalInstallation(db, archive), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    }),
  );
  if (process.platform !== "win32") {
    await symlink(db, archive);
    await assert.rejects(restoreLocalInstallation(archive, recovered), {
      code: "RECOVERY_SOURCE_UNAVAILABLE",
    });
    await rm(archive);
  }
  assert.deepEqual(await readdir(folder), ["source.sqlite"]);
});

test("records an observed restoration suspension once, preserving unknown older dates", async (t) => {
  const { db, archive, recovered, folder } = await setup(t);
  const writer = new DatabaseSync(db);
  try {
    writer.exec(`
      INSERT INTO monitoring_rule_intents VALUES
        ('scheduled-rule', NULL, NULL, 101, 0, 1, 2000, 'scheduled', NULL),
        ('old-suspended', NULL, NULL, 102, 1, 0, 3000, 'suspended', 'operator'),
        ('draft-rule', NULL, NULL, 103, 0, 1, 4000, 'draft', NULL);
    `);
  } finally {
    writer.close();
  }
  const last =
    "SELECT rule_id, observed_at_ms, reason FROM monitoring_rule_suspension_events";
  await backupLocalInstallation(db, archive);
  const originalArchive = await readFile(archive);
  await assert.rejects(
    restoreLocalInstallation(archive, recovered, { now: () => NaN }),
    {
      code: "RECOVERY_MONITORING_CLOCK_INVALID",
    },
  );
  assert.equal((await readdir(folder)).includes("recovered.sqlite"), false);
  await restoreLocalInstallation(archive, recovered, { now: () => 10_000 });
  assert.deepEqual(
    { ...read(recovered, last) },
    {
      rule_id: "scheduled-rule",
      observed_at_ms: 10_000,
      reason: "restored",
    },
  );
  assert.equal(
    read(
      recovered,
      "SELECT count(*) AS n FROM monitoring_rule_suspension_events",
    ).n,
    1,
  );
  assert.equal(
    read(
      recovered,
      "SELECT suspension_reason FROM monitoring_rule_intents WHERE id = 'old-suspended'",
    ).suspension_reason,
    "operator",
  );
  assert.equal(read(db, last), undefined);
  assert.deepEqual(await readFile(archive), originalArchive);
  const copyArchive = join(folder, "copy.sqlite");
  const secondRestore = join(folder, "second.sqlite");
  await backupLocalInstallation(recovered, copyArchive);
  await restoreLocalInstallation(copyArchive, secondRestore, {
    now: () => 20_000,
  });
  assert.deepEqual(read(secondRestore, last), read(recovered, last));
  assert.equal(
    read(
      secondRestore,
      "SELECT count(*) AS n FROM monitoring_rule_suspension_events",
    ).n,
    1,
  );
});
