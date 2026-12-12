import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createSecretEnvelope } from "@arrpilot/security";
import { transferLocalRecoveryArchive } from "../src/local-recovery-archive.mjs";
import {
  createDatedRecoveryArchive,
  exportDatedRecoveryArchive,
  preflightDatedRecoveryArchive,
  restoreDatedRecoveryArchive,
} from "../src/local-recovery-collection.mjs";
import { previewLocalRecoveryRetention } from "../src/local-recovery-retention.mjs";
import { withDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const at = Date.parse("2026-12-13T23:10:00Z");
const name = "2026-12-13T23-10-00Z.arrpilot";

async function setup(t) {
  const parent = await mkdtemp(join(tmpdir(), "arrpilot-transfer-"));
  const root = await realpath(parent);
  const from = join(root, "first");
  const to = join(root, "second");
  await mkdir(from, { mode: 0o700 });
  await mkdir(to, { mode: 0o700 });
  t.after(async () => {
    await chmod(from, 0o700);
    await rm(parent, { recursive: true, force: true });
  });
  const database = join(root, "source.sqlite");
  const restored = join(root, "restored.sqlite");
  applyMigrations(database);
  const secret = Buffer.alloc(32, 42);
  const vault = createSecretEnvelope("fixture", new Map([["fixture", secret]]));
  secret.fill(0);
  const db = new DatabaseSync(database);
  const seed = Buffer.alloc(20, 2);
  try {
    db.prepare("INSERT INTO installation_settings VALUES (1, ?, ?)").run(
      "fr",
      "Europe/Paris",
    );
    db.prepare(
      "INSERT INTO user_accounts VALUES ('test-admin', ?, 1, 'administrator', CURRENT_TIMESTAMP)",
    ).run("test@example.invalid");
    db.prepare(
      "INSERT INTO totp_factors VALUES ('fixture-factor', 'test-admin', ?, 1, 2, 0)",
    ).run(
      vault.seal(seed, {
        purpose: "totp",
        recordId: "fixture-factor",
        ownerId: "test-admin",
      }),
    );
  } finally {
    seed.fill(0);
    db.close();
  }
  assert.equal(await createDatedRecoveryArchive(database, from, at), name);
  return { root, from, to, restored, vault };
}

test("exports an exact copy from a read-only collection and restores it with a separately provided key", async (t) => {
  const { from, to, restored, vault } = await setup(t);
  const bytes = await readFile(join(from, name));
  await chmod(from, 0o500);
  await exportDatedRecoveryArchive(from, to, name);
  const transferred = join(to, name);
  assert.deepEqual(await readFile(transferred), bytes);
  assert.equal((await stat(transferred)).mode & 0o777, 0o600);
  assert.deepEqual(await readdir(from), [name]);
  assert.deepEqual(await readdir(to), [name]);
  await assert.rejects(exportDatedRecoveryArchive(from, to, name), {
    code: "RECOVERY_TARGET_EXISTS",
  });

  const plan = await previewLocalRecoveryRetention(to, {
    asOf: "2026-12-13T23:15:00Z",
    timeZone: "Europe/Paris",
  });
  assert.deepEqual(
    plan.entries.map(({ name, status }) => [name, status]),
    [[name, "keep"]],
  );
  await assert.rejects(preflightDatedRecoveryArchive(to, name), {
    code: "RECOVERY_KEY_UNAVAILABLE",
  });
  await assert.rejects(restoreDatedRecoveryArchive(to, name, restored), {
    code: "RECOVERY_KEY_UNAVAILABLE",
  });
  await assert.rejects(stat(restored), { code: "ENOENT" });
  assert.equal(
    await preflightDatedRecoveryArchive(to, name, () => vault),
    "keys-verified",
  );
  await restoreDatedRecoveryArchive(to, name, restored, () => vault);
  assert.equal((await stat(restored)).isFile(), true);
  assert.deepEqual(await readFile(transferred), bytes);
  assert.deepEqual(await readFile(join(from, name)), bytes);
});

test("rejects a corrupt, misdirected, untrusted or oversize source without publishing the copy", async (t) => {
  const { root, from, to } = await setup(t);
  const source = join(from, name);
  for (const candidate of [
    "latest",
    "../" + name,
    "2026-02-29T23-10-00Z.arrpilot",
  ]) {
    await assert.rejects(exportDatedRecoveryArchive(from, to, candidate), {
      code: "RECOVERY_ARCHIVE_ID",
    });
  }
  await assert.rejects(exportDatedRecoveryArchive(from, from, name), {
    code: "RECOVERY_TRANSFER_SAME_COLLECTION",
  });
  const alias = join(root, "alias");
  await symlink(to, alias);
  await assert.rejects(exportDatedRecoveryArchive(from, alias, name), {
    code: "RECOVERY_UNSAFE_PATH",
  });
  await chmod(source, 0o644);
  await assert.rejects(exportDatedRecoveryArchive(from, to, name), {
    code: "RECOVERY_ARCHIVE_UNAVAILABLE",
  });
  await chmod(source, 0o600);
  const corrupted = await readFile(source);
  corrupted[corrupted.length - 1] ^= 1;
  await writeFile(source, corrupted);
  await assert.rejects(exportDatedRecoveryArchive(from, to, name), {
    code: "RECOVERY_ARCHIVE_INTEGRITY",
  });
  await truncate(source, 513 * 1024 ** 2);
  await assert.rejects(exportDatedRecoveryArchive(from, to, name), {
    code: "RECOVERY_ARCHIVE_LIMIT",
  });
  await rm(source);
  await symlink(join(root, "source.sqlite"), source);
  await assert.rejects(exportDatedRecoveryArchive(from, to, name), {
    code: "RECOVERY_ARCHIVE_UNAVAILABLE",
  });
  assert.deepEqual(await readdir(to), []);
});

test("takes a destination lease, never replaces an existing link or file, and leaves no staging behind", async (t) => {
  const { from, to } = await setup(t);
  const destination = join(to, name);
  await withDatabaseMaintenance(destination, async () => {
    await assert.rejects(exportDatedRecoveryArchive(from, to, name), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
  });
  assert.deepEqual(await readdir(to), []);
  // Simulate an independent publisher appearing after verification and
  // immediately before the final link.
  await assert.rejects(
    transferLocalRecoveryArchive(join(from, name), destination, () =>
      writeFile(destination, "existing output", { mode: 0o600, flag: "wx" }),
    ),
    { code: "RECOVERY_TARGET_EXISTS" },
  );
  await assert.rejects(exportDatedRecoveryArchive(from, to, name), {
    code: "RECOVERY_TARGET_EXISTS",
  });
  assert.equal(await readFile(destination, "utf8"), "existing output");
  await rm(destination);
  await symlink(join(from, name), destination);
  await assert.rejects(exportDatedRecoveryArchive(from, to, name), {
    code: "RECOVERY_TARGET_EXISTS",
  });
  assert.deepEqual(await readdir(to), [name]);
});
