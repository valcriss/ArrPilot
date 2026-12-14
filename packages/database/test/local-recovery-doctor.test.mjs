import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createSecretKey } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  statfs,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createSecretEnvelope } from "@arrpilot/security";
import { applyMigrations } from "./prisma-fixture.mjs";
import { createSealedRecoveryArchive } from "../src/local-recovery-sealed.mjs";
import { inspectSealedRecoveryHealth } from "../src/local-recovery-doctor.mjs";

test("offline archive doctor distinguishes freshness, missing archives and failed verification without restoring", async (t) => {
  const tempfs =
    (await statfs(tmpdir(), { bigint: true })).type === 0x01021994n
      ? tmpdir()
      : "/dev/shm";
  if ((await statfs(tempfs, { bigint: true })).type !== 0x01021994n) {
    t.skip("requires a Linux tmpfs for private plaintext scratch");
    return;
  }
  const root = await mkdtemp(join(tempfs, "arrpilot-doctor-fixture-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, "archives"),
    scratch = join(root, "scratch"),
    source = join(root, "source.sqlite");
  await mkdir(directory, { mode: 0o700 });
  await mkdir(scratch, { mode: 0o700 });
  applyMigrations(source);
  const loadVault = () =>
    createSecretEnvelope(
      "fixture",
      new Map([["fixture", Buffer.alloc(32, 42)]]),
    );
  const loadArchiveKey = () => createSecretKey(Buffer.alloc(32, 63));
  const db = new DatabaseSync(source);
  try {
    db.prepare("INSERT INTO installation_settings VALUES (1, ?, ?)").run(
      "fr",
      "Europe/Paris",
    );
    db.prepare(
      "INSERT INTO user_accounts VALUES ('fixture-doctor', 'doctor@example.invalid', 1, 'administrator', CURRENT_TIMESTAMP)",
    ).run();
    const envelope = loadVault().seal(Buffer.alloc(20, 2), {
      purpose: "totp",
      recordId: "fixture-factor",
      ownerId: "fixture-doctor",
    });
    db.prepare(
      "INSERT INTO totp_factors VALUES ('fixture-factor', 'fixture-doctor', ?, 1, 2, 0)",
    ).run(envelope);
    db.exec("PRAGMA journal_mode = WAL");
  } finally {
    db.close();
  }
  const at = Date.parse("2026-03-29T01:00:00Z");
  const archive = await createSealedRecoveryArchive(
    source,
    directory,
    scratch,
    at,
    loadArchiveKey,
  );
  const run = (options = {}) =>
    inspectSealedRecoveryHealth({
      directory,
      scratch,
      archive,
      loadVault,
      loadArchiveKey,
      now: at,
      ...options,
    });
  const expected = {
    archive,
    freshness: "fresh",
    timeSource: "declared-archive-id",
    freshForHours: 36,
    status: "verified",
    schema: "compatible",
    installationKey: "keys-verified",
  };
  const report = await run();
  assert.deepEqual(report, expected);
  assert.doesNotMatch(
    JSON.stringify(report),
    /\/tmp|doctor@example|fixture-factor/u,
  );
  assert.deepEqual(await run({ now: at + 36 * 3600000 }), expected);
  assert.deepEqual(await run({ now: at + 36 * 3600000 + 1 }), {
    ...expected,
    freshness: "stale",
  });
  assert.deepEqual(await run({ now: at - 1 }), {
    ...expected,
    freshness: "future",
  });
  await assert.rejects(run({ archive: "latest" }), {
    code: "RECOVERY_ARCHIVE_ID",
  });
  await assert.rejects(run({ now: NaN }), { code: "RECOVERY_DOCTOR_TIME" });
  assert.equal(
    (await run({ directory: join(root, "absent") })).reason,
    "collection-unavailable",
  );
  assert.equal(
    (await run({ archive: "2025-01-01T00-00-00Z.arrpilot.enc" })).reason,
    "archive-missing",
  );
  const aliased = "2024-01-01T00-00-00Z.arrpilot.enc";
  await symlink(archive, join(directory, aliased));
  assert.equal((await run({ archive: aliased })).reason, "archive-unavailable");
  assert.equal(
    (await run({ loadArchiveKey: undefined })).reason,
    "archive-key-unavailable",
  );
  assert.equal(
    (await run({ loadArchiveKey: () => createSecretKey(Buffer.alloc(32, 19)) }))
      .reason,
    "archive-authentication-failed",
  );
  const noKey = await run({ loadVault: undefined });
  assert.equal(noKey.reason, "installation-key-unavailable");
  assert.equal(noKey.schema, "compatible");
  assert.equal(
    (
      await run({
        loadVault: () =>
          createSecretEnvelope(
            "fixture",
            new Map([["fixture", Buffer.alloc(32, 17)]]),
          ),
      })
    ).reason,
    "installation-key-incompatible",
  );
  const raw = await readFile(join(directory, archive));
  raw[raw.length - 1] ^= 1;
  await writeFile(join(directory, archive), raw);
  assert.equal((await run()).reason, "archive-authentication-failed");
  assert.deepEqual(await readFile(join(directory, archive)), raw);
  assert.deepEqual(await readdir(scratch), []);
  assert.ok(!(await readdir(root)).includes("restore.sqlite"));
});
