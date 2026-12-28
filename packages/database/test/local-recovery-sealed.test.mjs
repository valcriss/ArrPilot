import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createSecretKey } from "node:crypto";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  statfs,
  truncate,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createSecretEnvelope } from "@arrpilot/security";
import {
  createDatedRecoveryArchive,
  verifyDatedRecoveryArchive,
} from "../src/local-recovery-collection.mjs";
import { previewLocalRecoveryRetention } from "../src/local-recovery-retention.mjs";
import {
  createSealedRecoveryArchive,
  exportSealedRecoveryArchive,
  preflightSealedRecoveryArchive,
  previewSealedRecoveryArchive,
  restoreSealedRecoveryArchive,
} from "../src/local-recovery-sealed.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";
import { acquireStartupDatabase } from "../dist/index.mjs";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";
import { acquireDatabaseMaintenance } from "../src/maintenance-lock.mjs";

const at = Date.parse("2026-12-13T23:10:00Z");
const name = "2026-12-13T23-10-00Z.arrpilot.enc";
const magic = Buffer.from("ARRPILOT-SQLITE-SEALED\n");
const loadKey = () => createSecretKey(Buffer.alloc(32, 54));
const wrongKey = () => createSecretKey(Buffer.alloc(32, 81));
const loadVault = () =>
  createSecretEnvelope("fixture", new Map([["fixture", Buffer.alloc(32, 12)]]));
const context = {
  purpose: "totp",
  recordId: "test-factor",
  ownerId: "test-admin",
};
const marker = "fixture-sealed-admin@example.invalid";

async function setup(t, addFactor = true) {
  let scratch;
  for (const candidate of [tmpdir(), "/dev/shm"]) {
    try {
      const root = await realpath(candidate);
      if ((await statfs(root, { bigint: true })).type === 0x01021994n) {
        scratch = await mkdtemp(join(root, "arrpilot-sealed-test-"));
        break;
      }
    } catch (error) {
      if (!["EACCES", "ENOENT", "EPERM"].includes(error?.code)) throw error;
    }
  }
  if (!scratch) {
    t.skip("requires a writable Linux tmpfs for private plaintext scratch");
    return null;
  }
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const temp = await mkdtemp(join(tmpdir(), "arrpilot-sealed-fixture-"));
  const root = await realpath(temp);
  const archives = join(root, "archives");
  const transferred = join(root, "transferred");
  await mkdir(archives);
  await mkdir(transferred);
  t.after(async () => {
    await chmod(archives, 0o700);
    await rm(temp, { recursive: true, force: true });
  });
  const database = join(root, "source.sqlite");
  const restored = join(root, "restored.sqlite");
  applyMigrations(database);
  const db = new DatabaseSync(database);
  try {
    db.prepare("INSERT INTO installation_settings VALUES (1, ?, ?)").run(
      "fr",
      "Europe/Paris",
    );
    db.prepare(
      "INSERT INTO user_accounts VALUES ('test-admin', ?, 1, 'administrator', CURRENT_TIMESTAMP)",
    ).run(marker);
    if (addFactor) {
      const seed = Buffer.alloc(20, 2);
      try {
        db.prepare(
          "INSERT INTO totp_factors VALUES ('test-factor', 'test-admin', ?, 1, 2, 0)",
        ).run(loadVault().seal(seed, context));
      } finally {
        seed.fill(0);
      }
    }
  } finally {
    db.close();
  }
  return { scratch, archives, transferred, database, restored };
}

test("previews an encrypted archive without exposing identities or leaving plaintext", async (t) => {
  const f = await setup(t);
  if (!f) return;
  const { scratch, archives, database, restored } = f;
  await createSealedRecoveryArchive(database, archives, scratch, at, loadKey);
  const sealed = await readFile(join(archives, name));
  const original = await readFile(database);
  await chmod(archives, 0o500);
  await assert.rejects(
    previewSealedRecoveryArchive(archives, name, scratch, wrongKey, loadVault),
    { code: "RECOVERY_SEALED_INTEGRITY" },
  );
  await assert.rejects(
    previewSealedRecoveryArchive(archives, name, scratch, loadKey),
    { code: "RECOVERY_KEY_UNAVAILABLE" },
  );
  const preview = await previewSealedRecoveryArchive(
    archives,
    name,
    scratch,
    loadKey,
    loadVault,
  );
  assert.deepEqual(preview, {
    status: "archive-verified",
    archive: name,
    format: "encrypted",
    installationKey: "keys-verified",
    preserved: { accounts: 1, confirmedFactors: 1 },
    reset: {
      sessionsInvalidated: 0,
      grantsRemoved: 0,
      sourcesDisabled: 0,
      monitoringRulesSuspended: 0,
      pendingFactorsDiscarded: 0,
      bootstrapTokensCleared: 0,
      commandsQuarantined: 0,
      commandWritesHeld: 1,
      scheduledRulesSuspended: 0,
      schedulerRunsQuarantined: 0,
      healthIncidentsQuarantined: 0,
      healthTrackersCleared: 0,
      healthAlertsQuarantined: 0,
      downloadIncidentsQuarantined: 0,
      downloadExternalPreferencesDisabled: 0,
      notificationRoutesDisabled: 0,
      notificationDeliveriesQuarantined: 0,
      calendarExternalPreferencesDisabled: 0,
      calendarClaimsQuarantined: 0,
    },
  });
  assert.equal(JSON.stringify(preview).includes(marker), false);
  assert.deepEqual(await readdir(scratch), []);
  await assert.rejects(stat(restored), { code: "ENOENT" });
  assert.deepEqual(await readFile(join(archives, name)), sealed);
  assert.deepEqual(await readFile(database), original);
});

test("seals the complete archive and only restores authenticated bytes with both separate keys", async (t) => {
  const f = await setup(t);
  if (!f) return;
  const { scratch, archives, transferred, database, restored } = f;
  const original = await readFile(database);
  assert.equal(
    await createSealedRecoveryArchive(database, archives, scratch, at, loadKey),
    name,
  );
  const path = join(archives, name);
  const sealed = await readFile(path);
  assert.ok(sealed.subarray(0, magic.length).equals(magic));
  assert.equal(sealed.includes(marker), false);
  assert.equal(sealed.includes("SQLite format 3"), false);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.deepEqual(await readdir(archives), [name]);
  assert.deepEqual(await readdir(scratch), []);
  await assert.rejects(
    createSealedRecoveryArchive(database, archives, scratch, at + 100, loadKey),
    { code: "RECOVERY_TARGET_EXISTS" },
  );
  await assert.rejects(verifyDatedRecoveryArchive(archives, name), {
    code: "RECOVERY_ARCHIVE_ID",
  });

  const inventory = await previewLocalRecoveryRetention(archives, {
    asOf: "2026-12-14T01:00:00Z",
    timeZone: "Europe/Paris",
  });
  assert.deepEqual(inventory.entries, [
    { name, status: "protected", reasons: ["encrypted-not-verified"] },
  ]);
  await chmod(archives, 0o500);
  await assert.rejects(
    exportSealedRecoveryArchive(archives, transferred, name, scratch, wrongKey),
    { code: "RECOVERY_SEALED_INTEGRITY" },
  );
  assert.deepEqual(await readdir(transferred), []);
  await exportSealedRecoveryArchive(
    archives,
    transferred,
    name,
    scratch,
    loadKey,
  );
  await assert.rejects(
    exportSealedRecoveryArchive(archives, transferred, name, scratch, loadKey),
    { code: "RECOVERY_TARGET_EXISTS" },
  );
  assert.deepEqual(await readdir(transferred), [name]);
  assert.deepEqual(await readFile(join(transferred, name)), sealed);
  await assert.rejects(
    preflightSealedRecoveryArchive(
      archives,
      name,
      scratch,
      undefined,
      loadVault,
    ),
    { code: "RECOVERY_SEALED_KEY_UNAVAILABLE" },
  );
  await assert.rejects(
    preflightSealedRecoveryArchive(archives, name, scratch, loadKey),
    { code: "RECOVERY_KEY_UNAVAILABLE" },
  );
  await assert.rejects(
    restoreSealedRecoveryArchive(
      archives,
      name,
      scratch,
      restored,
      wrongKey,
      loadVault,
    ),
    { code: "RECOVERY_SEALED_INTEGRITY" },
  );
  await assert.rejects(stat(restored), { code: "ENOENT" });
  assert.equal(
    await preflightSealedRecoveryArchive(
      archives,
      name,
      scratch,
      loadKey,
      loadVault,
    ),
    "keys-verified",
  );
  await restoreSealedRecoveryArchive(
    transferred,
    name,
    scratch,
    restored,
    loadKey,
    loadVault,
  );
  const db = new DatabaseSync(restored, { readOnly: true });
  try {
    assert.equal(
      db.prepare("SELECT email_normalized FROM user_accounts").get()
        .email_normalized,
      marker,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM totp_factors").get().n,
      1,
    );
  } finally {
    db.close();
  }
  assert.deepEqual(await readFile(database), original);
  assert.deepEqual(await readFile(path), sealed);
  assert.deepEqual(await readdir(archives), [name]);
  assert.deepEqual(await readdir(scratch), []);
});

test("rejects ciphertext, header, tag, length, oversize and name changes without creating a destination", async (t) => {
  const f = await setup(t, false);
  if (!f) return;
  const { scratch, archives, database, restored } = f;
  await createSealedRecoveryArchive(database, archives, scratch, at, loadKey);
  const path = join(archives, name);
  const sealed = await readFile(path);
  const reject = async (changed, code) => {
    await writeFile(path, changed);
    await assert.rejects(
      restoreSealedRecoveryArchive(archives, name, scratch, restored, loadKey),
      { code },
    );
    assert.deepEqual(await readdir(scratch), []);
    await assert.rejects(stat(restored), { code: "ENOENT" });
  };
  const alteredVersion = Buffer.from(sealed);
  alteredVersion[magic.length] ^= 1;
  await reject(alteredVersion, "RECOVERY_SEALED_FORMAT");
  for (const offset of [
    magic.length + 5,
    Math.floor(sealed.length / 2),
    sealed.length - 1,
  ]) {
    const changed = Buffer.from(sealed);
    changed[offset] ^= 1;
    await reject(changed, "RECOVERY_SEALED_INTEGRITY");
  }
  await reject(sealed.subarray(0, -1), "RECOVERY_SEALED_INTEGRITY");
  await reject(
    Buffer.concat([sealed, Buffer.from("excess")]),
    "RECOVERY_SEALED_INTEGRITY",
  );
  await truncate(path, 513 * 1024 ** 2);
  await assert.rejects(
    preflightSealedRecoveryArchive(archives, name, scratch, loadKey),
    { code: "RECOVERY_SEALED_LIMIT" },
  );
  await writeFile(path, sealed);
  const alternate = "2026-12-13T23-10-01Z.arrpilot.enc";
  assert.equal(
    await createSealedRecoveryArchive(
      database,
      archives,
      scratch,
      at + 1000,
      loadKey,
    ),
    alternate,
  );
  const independent = await readFile(join(archives, alternate));
  assert.notDeepEqual(
    independent.subarray(magic.length + 5, magic.length + 49),
    sealed.subarray(magic.length + 5, magic.length + 49),
  );
  await copyFile(path, join(archives, alternate));
  await assert.rejects(
    preflightSealedRecoveryArchive(archives, alternate, scratch, loadKey),
    { code: "RECOVERY_SEALED_INTEGRITY" },
  );
  await assert.rejects(
    preflightSealedRecoveryArchive(archives, "../" + name, scratch, loadKey),
    { code: "RECOVERY_ARCHIVE_ID" },
  );
  assert.equal(
    await preflightSealedRecoveryArchive(archives, name, scratch, loadKey),
    "keys-not-required",
  );
});

test("classifies authenticated sealed IDs with plain archives and previews the selected archive", async (t) => {
  const f = await setup(t);
  if (!f) return;
  const { scratch, archives, database, restored } = f;
  const older = Date.parse("2025-11-07T10:00:00Z");
  const regular = Date.parse("2026-12-11T09:00:00Z");
  const old = await createSealedRecoveryArchive(
    database,
    archives,
    scratch,
    older,
    loadKey,
  );
  const dated = await createDatedRecoveryArchive(database, archives, regular);
  await createSealedRecoveryArchive(database, archives, scratch, at, loadKey);
  const future = await createSealedRecoveryArchive(
    database,
    archives,
    scratch,
    at + 86_400_000,
    loadKey,
  );
  const renamed = "2026-12-13T23-11-00Z.arrpilot.enc";
  await copyFile(join(archives, name), join(archives, renamed));
  const corrupted = await createSealedRecoveryArchive(
    database,
    archives,
    scratch,
    at + 120_000,
    loadKey,
  );
  const bytes = await readFile(join(archives, corrupted));
  bytes[bytes.length - 1] ^= 1;
  await writeFile(join(archives, corrupted), bytes);
  const oversized = "2026-12-13T23-13-00Z.arrpilot.enc";
  await writeFile(join(archives, oversized), Buffer.alloc(0), { mode: 0o600 });
  await truncate(join(archives, oversized), 513 * 1024 ** 2);

  const observed = [old, dated, name, future, renamed, corrupted];
  const before = await Promise.all(
    observed.map((id) => readFile(join(archives, id))),
  );
  const original = await readFile(database);
  await chmod(archives, 0o500);

  const options = { asOf: "2026-12-14T01:00:00Z", timeZone: "Europe/Paris" };
  let keyReads = 0;
  const verified = await previewLocalRecoveryRetention(archives, {
    ...options,
    sealed: {
      scratch,
      loadKey: () => {
        keyReads++;
        return loadKey();
      },
    },
  });
  assert.equal(keyReads, 1);
  const entries = new Map(verified.entries.map((entry) => [entry.name, entry]));
  assert.deepEqual(entries.get(name), {
    name,
    status: "keep",
    reasons: ["daily", "weekly", "monthly"],
    restorePreview: { command: "preview-encrypted", archiveId: name },
  });
  assert.deepEqual(entries.get(dated), {
    name: dated,
    status: "keep",
    reasons: ["daily", "weekly"],
  });
  assert.deepEqual(entries.get(old), {
    name: old,
    status: "outside-policy",
    reasons: [],
    restorePreview: { command: "preview-encrypted", archiveId: old },
  });
  for (const [protectedId, reason] of [
    [future, "future-date"],
    [renamed, "verification-failed"],
    [corrupted, "verification-failed"],
    [oversized, "verification-limit"],
  ]) {
    assert.deepEqual(entries.get(protectedId), {
      name: protectedId,
      status: "protected",
      reasons: [reason],
    });
  }

  for (const [key, reason] of [
    [undefined, "archive-key-unavailable"],
    [wrongKey, "verification-failed"],
  ]) {
    const report = await previewLocalRecoveryRetention(archives, {
      ...options,
      sealed: { scratch, loadKey: key },
    });
    assert.deepEqual(
      report.entries.find((entry) => entry.name === name),
      {
        name,
        status: "protected",
        reasons: [reason],
      },
    );
    assert.equal(
      report.entries.find(({ name: id }) => id === dated).status,
      "keep",
    );
  }

  const selected = entries.get(name).restorePreview.archiveId;
  await assert.rejects(
    previewSealedRecoveryArchive(archives, selected, scratch, loadKey),
    {
      code: "RECOVERY_KEY_UNAVAILABLE",
    },
  );
  const assessment = await previewSealedRecoveryArchive(
    archives,
    selected,
    scratch,
    loadKey,
    loadVault,
  );
  assert.equal(assessment.archive, name);
  assert.equal(assessment.installationKey, "keys-verified");
  assert.deepEqual(assessment.preserved, { accounts: 1, confirmedFactors: 1 });
  assert.equal(
    JSON.stringify({ verified, assessment }).includes(marker),
    false,
  );
  assert.deepEqual(await readdir(scratch), []);
  await assert.rejects(stat(restored), { code: "ENOENT" });
  assert.deepEqual(await readdir(archives), [...observed, oversized].sort());
  assert.deepEqual(
    await Promise.all(observed.map((id) => readFile(join(archives, id)))),
    before,
  );
  assert.deepEqual(await readFile(database), original);
});

test("binds inventory verification to the file examined before loading a key", async (t) => {
  const f = await setup(t, false);
  if (!f) return;
  const { scratch, archives, database } = f;
  await createSealedRecoveryArchive(database, archives, scratch, at, loadKey);
  const path = join(archives, name);
  const original = await readFile(path);
  const report = await previewLocalRecoveryRetention(archives, {
    asOf: "2026-12-14T01:00:00Z",
    timeZone: "UTC",
    sealed: {
      scratch,
      async loadKey() {
        // Even a rewrite with identical ciphertext must not bypass the
        // metadata binding or cause the same archive to be counted twice.
        await writeFile(path, original);
        await utimes(path, 0, 0);
        return loadKey();
      },
    },
  });
  assert.deepEqual(report.entries, [
    { name, status: "protected", reasons: ["changed-during-check"] },
  ]);
  assert.deepEqual(await readdir(scratch), []);
  assert.deepEqual(await readFile(path), original);
});

test("refuses a disk-backed scratch directory before creating a plaintext file", async (t) => {
  if ((await statfs(process.cwd(), { bigint: true })).type === 0x01021994n) {
    t.skip("workspace is tmpfs");
    return;
  }
  const f = await setup(t, false);
  if (!f) return;
  await assert.rejects(
    createSealedRecoveryArchive(
      f.database,
      f.archives,
      process.cwd(),
      at,
      loadKey,
    ),
    { code: "RECOVERY_SEALED_SCRATCH" },
  );
  assert.deepEqual(await readdir(f.archives), []);
});

test("live daily backup uses the verified startup lease, persists evidence and never credits a changed archive", async (t) => {
  const f = await setup(t);
  if (!f) return;
  const { database, archives, scratch, transferred } = f;
  await chmod(archives, 0o700);
  await chmod(transferred, 0o700);
  await enableDatabaseWal(database);
  const at = Date.parse("2026-12-14T03:01:00Z");
  const opts = {
    archives,
    scratch,
    journal: join(transferred, "live.sqlite"),
    timeZone: "UTC",
    now: at,
    loadArchiveKey: loadKey,
    loadVault,
  };
  let lease = await acquireStartupDatabase(database);
  assert.equal(lease.status, "verified");
  try {
    await assert.rejects(acquireDatabaseMaintenance(database), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
    const before = await lease.runLiveDailyBackup({
      ...opts,
      now: at - 120000,
    });
    assert.equal(before.state, "unknown");
    assert.equal(before.lastSuccessAtMs, null);
    assert.deepEqual(await readdir(archives), []);
    // A committed WAL update is present in the consistent online snapshot.
    const writer = new DatabaseSync(database);
    try {
      writer
        .prepare("UPDATE installation_settings SET locale='en' WHERE id=1")
        .run();
    } finally {
      writer.close();
    }
    const result = await lease.runLiveDailyBackup(opts);
    assert.equal(result.state, "verified");
    assert.equal(result.archiveEvidence, "verified");
    assert.equal(result.attemptsToday, 1);
    assert.equal(result.lastSuccessAtMs, at);
    assert.equal(result.overdue, false);
    assert.doesNotMatch(
      JSON.stringify(result),
      /\.sqlite|\.arrpilot|fixture-sealed-admin/,
    );
    const files = await readdir(archives);
    assert.equal(files.length, 1);
    assert.match(files[0], /\.arrpilot\.enc$/u);
    assert.ok(
      !(await readFile(join(archives, files[0]))).includes(Buffer.from(marker)),
    );
    const restored = join(dirname(database), "live-restored.sqlite");
    await restoreSealedRecoveryArchive(
      archives,
      files[0],
      scratch,
      restored,
      loadKey,
      loadVault,
    );
    const copy = new DatabaseSync(restored, { readOnly: true });
    try {
      assert.equal(
        copy
          .prepare("SELECT locale FROM installation_settings WHERE id=1")
          .get().locale,
        "en",
      );
    } finally {
      copy.close();
    }
    assert.deepEqual(await readdir(scratch), []);
    assert.equal(
      (await lease.runLiveDailyBackup({ ...opts, now: at + 60000 }))
        .attemptsToday,
      1,
    );
    await lease.release();
    lease = await acquireStartupDatabase(database);
    assert.equal(lease.status, "verified");
    assert.equal(
      (await lease.runLiveDailyBackup({ ...opts, now: at + 120000 }))
        .lastSuccessAtMs,
      at,
    );
    const wrongCurrentKey = await lease.runLiveDailyBackup({
      ...opts,
      now: at + 150000,
      verifyExistingArchive: true,
      loadArchiveKey: wrongKey,
    });
    assert.equal(wrongCurrentKey.state, "failed");
    assert.equal(wrongCurrentKey.archiveEvidence, "unknown");
    assert.equal(wrongCurrentKey.lastSuccessAtMs, at);
    const reverified = await lease.runLiveDailyBackup({
      ...opts,
      now: at + 160000,
      verifyExistingArchive: true,
    });
    assert.equal(reverified.archiveEvidence, "verified");
    await utimes(join(archives, files[0]), new Date(0), new Date(0));
    const changed = await lease.runLiveDailyBackup({
      ...opts,
      now: at + 180000,
    });
    assert.equal(changed.archiveEvidence, "missing-or-changed");
    assert.equal(changed.lastSuccessAtMs, at);
    assert.equal(changed.attemptsToday, 1);
    assert.deepEqual(await readdir(archives), files);
    await assert.rejects(
      lease.runLiveDailyBackup({ ...opts, journal: database }),
    );
  } finally {
    await lease.release();
  }
});

test("live backup retention keeps the newest verified archive and protects manually supplied or changed archives", async (t) => {
  const f = await setup(t);
  if (!f) return;
  const { database, archives, scratch, transferred } = f;
  await chmod(archives, 0o700);
  await chmod(transferred, 0o700);
  await enableDatabaseWal(database);
  const a = Date.parse("2026-01-03T03:01:00Z"),
    b = Date.parse("2026-03-03T03:01:00Z"),
    c = Date.parse("2026-06-03T03:01:00Z");
  const opts = {
    archives,
    scratch,
    journal: join(transferred, "live.sqlite"),
    timeZone: "UTC",
    retention: { daily: 1, weekly: 1, monthly: 1 },
    loadArchiveKey: loadKey,
    loadVault,
  };
  const lease = await acquireStartupDatabase(database);
  assert.equal(lease.status, "verified");
  try {
    await assert.rejects(
      lease.validateLiveBackup({
        ...opts,
        retention: { daily: 0, weekly: 1, monthly: 1 },
      }),
    );
    const foreign = join(transferred, "foreign.sqlite");
    const external = new DatabaseSync(foreign);
    try {
      external.exec(
        "CREATE TABLE unrelated(data TEXT); INSERT INTO unrelated VALUES('preserve')",
      );
    } finally {
      external.close();
    }
    await chmod(foreign, 0o600);
    const original = await readFile(foreign);
    await assert.rejects(
      lease.validateLiveBackup({ ...opts, journal: foreign }),
    );
    await assert.rejects(
      lease.runLiveDailyBackup({ ...opts, journal: foreign, now: a }),
    );
    assert.deepEqual(await readFile(foreign), original);
    assert.equal(
      (await lease.runLiveDailyBackup({ ...opts, now: a })).state,
      "verified",
    );
    const [old] = await readdir(archives);
    await writeFile(join(archives, "operator-owned.txt"), "manual content", {
      mode: 0o600,
    });
    assert.equal(
      (await lease.runLiveDailyBackup({ ...opts, now: b })).state,
      "verified",
    );
    const files = await readdir(archives);
    assert.ok(!files.includes(old));
    assert.ok(files.includes("operator-owned.txt"));
    const retained = files.find((name) => name.endsWith(".enc"));
    await utimes(join(archives, retained), new Date(0), new Date(0));
    assert.equal(
      (await lease.runLiveDailyBackup({ ...opts, now: c })).state,
      "verified",
    );
    const after = await readdir(archives);
    assert.ok(after.includes(retained));
    assert.ok(after.includes("operator-owned.txt"));
    assert.equal(after.filter((name) => name.endsWith(".enc")).length, 2);
  } finally {
    await lease.release();
  }
});

test("live backup adopts an interrupted publication only after authenticated contents and never overwrites it", async (t) => {
  const f = await setup(t);
  if (!f) return;
  const { database, archives, scratch, transferred } = f;
  await chmod(archives, 0o700);
  await chmod(transferred, 0o700);
  await enableDatabaseWal(database);
  const at = Date.parse("2026-12-14T03:01:00Z");
  const opts = {
    archives,
    scratch,
    journal: join(transferred, "live.sqlite"),
    timeZone: "UTC",
    now: at,
    loadArchiveKey: loadKey,
    loadVault,
  };
  let lease = await acquireStartupDatabase(database);
  assert.equal(lease.status, "verified");
  try {
    assert.equal((await lease.runLiveDailyBackup(opts)).state, "verified");
    const [file] = await readdir(archives),
      original = await readFile(join(archives, file));
    await lease.release();
    // Model a crash after atomic archive publication but before committing
    // the journal verification. The pending intent is already durable.
    const journal = new DatabaseSync(opts.journal);
    try {
      journal.exec(
        "UPDATE live_daily_backup SET attempts=0,stage='pending',attempted_at=NULL,verified_at=NULL,proof=NULL",
      );
    } finally {
      journal.close();
    }
    lease = await acquireStartupDatabase(database);
    assert.equal(lease.status, "verified");
    const wrong = await lease.runLiveDailyBackup({
      ...opts,
      now: at + 60000,
      loadArchiveKey: wrongKey,
    });
    assert.equal(wrong.state, "failed");
    assert.equal(wrong.lastSuccessAtMs, null);
    assert.deepEqual(await readFile(join(archives, file)), original);
    const recovered = await lease.runLiveDailyBackup({
      ...opts,
      now: at + 120000,
    });
    assert.equal(recovered.state, "verified");
    assert.equal(recovered.attemptsToday, 2);
    assert.equal(recovered.lastSuccessAtMs, at + 120000);
    assert.deepEqual(await readFile(join(archives, file)), original);
    assert.deepEqual(await readdir(archives), [file]);
  } finally {
    await lease.release();
  }
});
