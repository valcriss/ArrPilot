import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import {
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
import { createSecretEnvelope, hashPassword } from "@arrpilot/security";
import {
  inspectLocalInstallation,
  readAdministratorInstallationUnderLease,
} from "../src/installation-inspection.mjs";
import { withDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

async function setup(t) {
  const folder = await mkdtemp(join(tmpdir(), "arrpilot-inspect-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return { folder, file: join(folder, "fixture.sqlite") };
}

const report = (
  database,
  administrator = "unchecked",
  secondFactor = "unchecked",
) => ({ database, administrator, secondFactor });

test("missing, invalid, not in WAL, and busy are separate without repairing anything", async (t) => {
  const { file, folder } = await setup(t);
  assert.deepEqual(await inspectLocalInstallation(file), report("missing"));
  assert.deepEqual(await readdir(folder), []);

  const original = "fixture-content-not-sqlite";
  await writeFile(file, original);
  assert.deepEqual(
    await inspectLocalInstallation(file),
    report("schema-unverified"),
  );
  assert.equal(await readFile(file, "utf8"), original);
  await rm(file);
  applyMigrations(file);
  assert.deepEqual(
    await inspectLocalInstallation(file),
    report("wal-required"),
  );

  await enableDatabaseWal(file);
  await withDatabaseMaintenance(file, async () => {
    assert.deepEqual(await inspectLocalInstallation(file), report("busy"));
  });
  assert.deepEqual(
    await inspectLocalInstallation(file),
    report("verified", "missing"),
  );
  assert.ok(!(await readdir(folder)).some((name) => name.endsWith(".lock")));
});

test("doctor only reports presence flags as a fictitious account moves through setup", async (t) => {
  const { file } = await setup(t);
  applyMigrations(file);
  await enableDatabaseWal(file);
  const admin = { id: "local-doctor-fixture" };
  const db = new DatabaseSync(file);
  try {
    db.prepare(
      `INSERT INTO user_accounts VALUES (?, ?, 1, 'administrator', CURRENT_TIMESTAMP)`,
    ).run(admin.id, "private-fixture@example.invalid");
    db.prepare("INSERT INTO account_password_credentials VALUES (?, ?, 1)").run(
      admin.id,
      await hashPassword("Fictitious inspection fixture passphrase"),
    );
    assert.deepEqual(
      await inspectLocalInstallation(file),
      report("verified", "configured", "missing"),
    );
    db.prepare("UPDATE user_accounts SET is_active = 0 WHERE id = ?").run(
      admin.id,
    );
    assert.deepEqual(
      await inspectLocalInstallation(file),
      report("verified", "inactive"),
    );
    db.prepare("UPDATE user_accounts SET is_active = 1 WHERE id = ?").run(
      admin.id,
    );
    const vault = createSecretEnvelope(
      "fixture-key",
      new Map([["fixture-key", Buffer.alloc(32, 7)]]),
    );
    const envelope = vault.seal(Buffer.alloc(20, 1), {
      purpose: "totp",
      ownerId: admin.id,
      recordId: "test-factor",
    });
    db.prepare("INSERT INTO totp_factors VALUES (?, ?, ?, 1, NULL, NULL)").run(
      "test-factor",
      admin.id,
      envelope,
    );
    assert.deepEqual(
      await inspectLocalInstallation(file),
      report("verified", "configured", "pending"),
    );
    db.prepare(
      "UPDATE totp_factors SET confirmed_at_ms = 2, last_accepted_step = 0 WHERE id = ?",
    ).run("test-factor");
    assert.deepEqual(
      await inspectLocalInstallation(file),
      report("verified", "configured", "confirmed"),
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
      0,
    );
    db.prepare(
      "DELETE FROM account_password_credentials WHERE user_id = ?",
    ).run(admin.id);
    assert.deepEqual(
      await inspectLocalInstallation(file),
      report("verified", "password-required"),
    );
  } finally {
    db.close();
  }
});

test(
  "directory and symbolic link are not followed",
  { skip: process.platform === "win32" },
  async (t) => {
    const { file, folder } = await setup(t);
    await symlink(folder, file);
    assert.deepEqual(
      await inspectLocalInstallation(file),
      report("unsupported-file"),
    );
    assert.deepEqual(
      await inspectLocalInstallation(folder),
      report("unsupported-file"),
    );
  },
);

test("administrator reports require a current built-in role in the same snapshot", async (t) => {
  const { file } = await setup(t);
  applyMigrations(file);
  await enableDatabaseWal(file);
  await withDatabaseMaintenance(file, async (canonical) => {
    const db = new DatabaseSync(canonical);
    try {
      db.prepare(
        `INSERT INTO user_accounts VALUES (?, ?, 1, 'administrator', CURRENT_TIMESTAMP)`,
      ).run("admin-fixture", "diagnostic-fixture@example.invalid");
      assert.deepEqual(
        readAdministratorInstallationUnderLease(canonical, "admin-fixture"),
        {
          state: "available",
          report: report("verified", "password-required"),
        },
      );
      assert.deepEqual(
        readAdministratorInstallationUnderLease(canonical, "other-fixture"),
        { state: "forbidden" },
      );
      db.prepare(
        "UPDATE user_accounts SET role_key = 'observer' WHERE id = ?",
      ).run("admin-fixture");
      assert.deepEqual(
        readAdministratorInstallationUnderLease(canonical, "admin-fixture"),
        { state: "forbidden" },
      );
    } finally {
      db.close();
    }
  });
});
