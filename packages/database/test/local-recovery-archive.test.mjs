import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  createLocalRecoveryArchive,
  restoreLocalRecoveryArchive,
  verifyLocalRecoveryArchive,
} from "../src/local-recovery-archive.mjs";
import { withDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";

const magic = Buffer.from("ARRPILOT-SQLITE-ARCHIVE\n", "ascii");

async function setup(t) {
  const folder = await mkdtemp(join(tmpdir(), "arrpilot-envelope-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const db = join(folder, "database.sqlite");
  const archive = join(folder, "recovery.arrpilot");
  const restored = join(folder, "restored.sqlite");
  applyMigrations(db);
  await enableDatabaseWal(db);
  const writer = new DatabaseSync(db);
  try {
    writer
      .prepare("INSERT INTO installation_settings VALUES (1, ?, ?)")
      .run("fr", "Europe/Paris");
  } finally {
    writer.close();
  }
  return { folder, db, archive, restored };
}

test("creates a private atomic archive, verifies it and restores only a new database", async (t) => {
  const { db, archive, restored, folder } = await setup(t);
  const before = await readFile(db);
  await createLocalRecoveryArchive(db, archive);
  const packed = await readFile(archive);
  assert.ok(packed.subarray(0, magic.length).equals(magic));
  if (process.platform !== "win32")
    assert.equal((await stat(archive)).mode & 0o777, 0o600);
  await verifyLocalRecoveryArchive(archive);
  await restoreLocalRecoveryArchive(archive, restored);
  const reader = new DatabaseSync(restored, { readOnly: true });
  try {
    assert.equal(
      reader.prepare("SELECT timeZone FROM installation_settings").get()
        .timeZone,
      "Europe/Paris",
    );
  } finally {
    reader.close();
  }
  assert.deepEqual(await readFile(db), before);
  assert.deepEqual(await readFile(archive), packed);
  await assert.rejects(createLocalRecoveryArchive(db, archive), {
    code: "RECOVERY_TARGET_EXISTS",
  });
  await assert.rejects(restoreLocalRecoveryArchive(archive, restored), {
    code: "RECOVERY_TARGET_EXISTS",
  });
  assert.ok(
    !(await readdir(folder)).some((name) =>
      name.startsWith(".arrpilot-archive-"),
    ),
  );
});

test("rejects altered, truncated and unsupported archives without publishing a destination", async (t) => {
  const { db, archive, restored, folder } = await setup(t);
  await createLocalRecoveryArchive(db, archive);
  const packed = await readFile(archive);
  const tampered = Buffer.from(packed);
  tampered[tampered.length - 1] ^= 1;
  const newVersion = Buffer.from(packed);
  const versionAt = packed.indexOf('"version":1') + '"version":'.length;
  newVersion[versionAt] = 50;
  const hugeHeader = Buffer.from(packed);
  hugeHeader.writeUInt32BE(0xffff_ffff, magic.length);
  const manifestLength = packed.readUInt32BE(magic.length);
  const manifestOffset = magic.length + 4;
  const header = packed
    .subarray(manifestOffset, manifestOffset + manifestLength)
    .toString("ascii");
  const payload = packed.subarray(manifestOffset + manifestLength);
  const replaceHeader = (text) => {
    const encoded = Buffer.from(text, "ascii");
    const length = Buffer.alloc(4);
    length.writeUInt32BE(encoded.length);
    return Buffer.concat([magic, length, encoded, payload]);
  };
  const duplicateVersion = replaceHeader(
    header.replace('"version":1', '"version":1,"version":1'),
  );
  const missingHash = replaceHeader(
    JSON.stringify({
      format: "arrpilot-local-sqlite",
      version: 1,
      payloadBytes: payload.length,
    }),
  );
  const prefixed = Buffer.from(packed);
  prefixed[0] = 0;
  for (const [name, bytes, code] of [
    ["tampered", tampered, "RECOVERY_ARCHIVE_INTEGRITY"],
    [
      "truncated",
      packed.subarray(0, packed.length - 8),
      "RECOVERY_ARCHIVE_INTEGRITY",
    ],
    [
      "extended",
      Buffer.concat([packed, Buffer.from("extra")]),
      "RECOVERY_ARCHIVE_INTEGRITY",
    ],
    ["version", newVersion, "RECOVERY_ARCHIVE_FORMAT"],
    ["duplicate", duplicateVersion, "RECOVERY_ARCHIVE_FORMAT"],
    ["missing-hash", missingHash, "RECOVERY_ARCHIVE_FORMAT"],
    ["huge", hugeHeader, "RECOVERY_ARCHIVE_FORMAT"],
    ["wrong-magic", prefixed, "RECOVERY_ARCHIVE_FORMAT"],
    ["raw-legacy", await readFile(db), "RECOVERY_ARCHIVE_FORMAT"],
  ]) {
    const invalid = join(folder, name + ".arrpilot");
    await writeFile(invalid, bytes);
    await assert.rejects(verifyLocalRecoveryArchive(invalid), { code });
    await assert.rejects(restoreLocalRecoveryArchive(invalid, restored), {
      code,
    });
  }
  await assert.rejects(stat(restored), { code: "ENOENT" });
  assert.deepEqual(await readFile(archive), packed);
  assert.ok(
    !(await readdir(folder)).some((name) =>
      name.startsWith(".arrpilot-archive-"),
    ),
  );
});

test("missing, busy or nonregular archives fail before copying", async (t) => {
  const { db, archive, restored } = await setup(t);
  await assert.rejects(verifyLocalRecoveryArchive(archive), {
    code: "RECOVERY_ARCHIVE_UNAVAILABLE",
  });
  await createLocalRecoveryArchive(db, archive);
  await withDatabaseMaintenance(archive, async () => {
    await assert.rejects(restoreLocalRecoveryArchive(archive, restored), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
  });
  if (process.platform !== "win32") {
    await symlink(archive, restored);
    await assert.rejects(verifyLocalRecoveryArchive(restored), {
      code: "RECOVERY_ARCHIVE_UNAVAILABLE",
    });
  }
});
