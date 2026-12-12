import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  createDatedRecoveryArchive,
  restoreDatedRecoveryArchive,
  verifyDatedRecoveryArchive,
} from "../src/local-recovery-collection.mjs";
import { previewLocalRecoveryRetention } from "../src/local-recovery-retention.mjs";
import { withDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const firstTime = Date.parse("2026-12-13T23:10:00.789Z");
const nextTime = Date.parse("2026-12-13T23:11:00.000Z");
const first = "2026-12-13T23-10-00Z.arrpilot";
const later = "2026-12-13T23-11-00Z.arrpilot";

async function setup(t) {
  const temp = await mkdtemp(join(tmpdir(), "arrpilot-collection-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = await realpath(temp);
  const collection = join(root, "archives");
  await mkdir(collection, { mode: 0o700 });
  const source = join(root, "source.sqlite");
  const restored = join(root, "restored.sqlite");
  applyMigrations(source);
  const db = new DatabaseSync(source);
  try {
    db.prepare("INSERT INTO installation_settings VALUES (1, ?, ?)").run(
      "fr",
      "Europe/Paris",
    );
  } finally {
    db.close();
  }
  return { collection, source, restored, root };
}

function timeZone(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db
      .prepare("SELECT timeZone FROM installation_settings WHERE id = 1")
      .get().timeZone;
  } finally {
    db.close();
  }
}

test("creates dated entries and restores the explicit older choice, not the latest", async (t) => {
  const { collection, source, restored } = await setup(t);
  assert.equal(
    await createDatedRecoveryArchive(source, collection, firstTime),
    first,
  );
  const original = await readFile(join(collection, first));
  const db = new DatabaseSync(source);
  try {
    db.prepare(
      "UPDATE installation_settings SET timeZone = ? WHERE id = 1",
    ).run("UTC");
  } finally {
    db.close();
  }
  assert.equal(
    await createDatedRecoveryArchive(source, collection, nextTime),
    later,
  );
  const newest = await readFile(join(collection, later));
  assert.notDeepEqual(original, newest);
  await assert.rejects(
    createDatedRecoveryArchive(source, collection, firstTime + 1),
    { code: "RECOVERY_TARGET_EXISTS" },
  );
  const view = await previewLocalRecoveryRetention(collection, {
    asOf: "2026-12-13T23:15:00Z",
    timeZone: "Europe/Paris",
  });
  assert.deepEqual(
    view.entries.map(({ name, status }) => [name, status]),
    [
      [later, "keep"],
      [first, "outside-policy"],
    ],
  );

  await verifyDatedRecoveryArchive(collection, first);
  await restoreDatedRecoveryArchive(collection, first, restored);
  assert.equal(timeZone(restored), "Europe/Paris");
  assert.equal(timeZone(source), "UTC");
  await assert.rejects(
    restoreDatedRecoveryArchive(collection, later, restored),
    { code: "RECOVERY_TARGET_EXISTS" },
  );
  assert.equal(timeZone(restored), "Europe/Paris");
  assert.deepEqual(await readFile(join(collection, first)), original);
  assert.deepEqual(await readFile(join(collection, later)), newest);
  assert.deepEqual((await readdir(collection)).sort(), [first, later]);
});

test("rejects filenames outside the exact dated collection and does not fall back", async (t) => {
  const { collection, source, restored } = await setup(t);
  await createDatedRecoveryArchive(source, collection, nextTime);
  for (const value of [
    "",
    "latest",
    "recovery.arrpilot",
    "../" + later,
    "sub/" + later,
    "sub\\" + later,
    join(collection, later),
    later + "\n",
    later + "\0",
    "2026-02-29T23-10-00Z.arrpilot",
    "2026-12-13T24-10-00Z.arrpilot",
  ]) {
    await assert.rejects(verifyDatedRecoveryArchive(collection, value), {
      code: "RECOVERY_ARCHIVE_ID",
    });
    await assert.rejects(
      restoreDatedRecoveryArchive(collection, value, restored),
      { code: "RECOVERY_ARCHIVE_ID" },
    );
  }
  await assert.rejects(
    restoreDatedRecoveryArchive(collection, first, restored),
    { code: "RECOVERY_ARCHIVE_UNAVAILABLE" },
  );
  await assert.rejects(stat(restored), { code: "ENOENT" });
  assert.deepEqual(await readdir(collection), [later]);
});

test("protects new destinations from corrupt, linked, unsupported or busy selections", async (t) => {
  const { collection, source, restored, root } = await setup(t);
  await createDatedRecoveryArchive(source, collection, firstTime);
  const firstPath = join(collection, first);
  const laterPath = join(collection, later);
  const original = await readFile(firstPath);
  const invalid = Buffer.from(original);
  invalid[invalid.length - 1] ^= 1;
  await writeFile(laterPath, invalid, { mode: 0o600 });
  await assert.rejects(
    restoreDatedRecoveryArchive(collection, later, restored),
    { code: "RECOVERY_ARCHIVE_INTEGRITY" },
  );
  const version = original.indexOf('"version":1') + '"version":'.length;
  invalid[version] = 50;
  await writeFile(laterPath, invalid);
  await assert.rejects(verifyDatedRecoveryArchive(collection, later), {
    code: "RECOVERY_ARCHIVE_FORMAT",
  });
  await assert.rejects(
    restoreDatedRecoveryArchive(collection, later, restored),
    { code: "RECOVERY_ARCHIVE_FORMAT" },
  );
  await rm(laterPath);
  await symlink(firstPath, laterPath);
  await assert.rejects(
    restoreDatedRecoveryArchive(collection, later, restored),
    { code: "RECOVERY_ARCHIVE_UNAVAILABLE" },
  );
  const linkedCollection = join(root, "alias");
  await symlink(collection, linkedCollection);
  await assert.rejects(verifyDatedRecoveryArchive(linkedCollection, first), {
    code: "RECOVERY_UNSAFE_PATH",
  });

  await withDatabaseMaintenance(firstPath, async () => {
    await assert.rejects(
      restoreDatedRecoveryArchive(collection, first, restored),
      { code: "DATABASE_MAINTENANCE_LOCKED" },
    );
  });
  await assert.rejects(stat(restored), { code: "ENOENT" });
  assert.deepEqual(await readFile(firstPath), original);
});
