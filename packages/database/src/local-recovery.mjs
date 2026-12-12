import { lstat, open, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";
import { publishVerifiedCopy } from "./snapshots.mjs";
import { enableDatabaseWal } from "./wal-maintenance.mjs";

const companions = ["-wal", "-shm", "-journal"];

function recoveryError(code) {
  return Object.assign(new Error(code), { code });
}

async function entry(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function privatePath(value) {
  if (typeof value !== "string" || !isAbsolute(value) || value.includes("\0"))
    throw recoveryError("RECOVERY_UNSAFE_PATH");
  const path = resolve(value);
  return join(await realpath(dirname(path)), basename(path));
}

async function requireSource(source) {
  const stat = await entry(source);
  if (!stat?.isFile() || stat.nlink !== 1)
    throw recoveryError("RECOVERY_SOURCE_UNAVAILABLE");
}

async function requireStandalone(file) {
  for (const suffix of companions) {
    if (await entry(file + suffix))
      throw recoveryError("RECOVERY_COMPANION_PRESENT");
  }
}

async function requireFreshTarget(file) {
  if (await entry(file)) throw recoveryError("RECOVERY_TARGET_EXISTS");
  await requireStandalone(file);
}

async function withOfflinePaths(from, to, operation) {
  const [source, target] = await Promise.all([
    privatePath(from),
    privatePath(to),
  ]);
  if (source === target) throw recoveryError("RECOVERY_TARGET_EXISTS");
  await requireSource(source);
  await requireFreshTarget(target);
  return withDatabaseMaintenance(source, (lockedSource) =>
    withDatabaseMaintenance(target, async (lockedTarget) => {
      if (lockedSource !== source || lockedTarget !== target)
        throw recoveryError("RECOVERY_UNSAFE_PATH");
      await requireSource(source);
      await requireFreshTarget(target);
      try {
        return await operation(source, target);
      } catch (error) {
        if (error?.code === "EEXIST")
          throw recoveryError("RECOVERY_TARGET_EXISTS");
        throw error;
      }
    }),
  );
}

async function flushStandalone(file) {
  await requireStandalone(file);
  const handle = await open(file, "r+");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

function removeRestoredAccess(file) {
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema = OFF; BEGIN IMMEDIATE");
    // All changes are confined to the unpublished copy. Keep the primary
    // credentials and verified factor; future sign-in still needs both.
    db.exec(`
      DELETE FROM web_sessions;
      DELETE FROM arr_instance_grants;
      UPDATE arr_instances SET is_enabled = 0 WHERE is_enabled <> 0;
      DELETE FROM totp_factors WHERE confirmed_at_ms IS NULL;
      UPDATE bootstrap_state SET token_digest = NULL, expires_at_ms = NULL
         WHERE completed_at_ms IS NULL AND token_digest IS NOT NULL;
    `);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

function requireNoRestoredAccess(file) {
  const db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
  try {
    const { present } = db
      .prepare(
        `
      SELECT
        EXISTS(SELECT 1 FROM web_sessions)
        OR EXISTS(SELECT 1 FROM arr_instance_grants)
        OR EXISTS(SELECT 1 FROM arr_instances WHERE is_enabled <> 0)
        OR EXISTS(SELECT 1 FROM totp_factors WHERE confirmed_at_ms IS NULL)
        OR EXISTS(SELECT 1 FROM bootstrap_state WHERE token_digest IS NOT NULL)
        AS present
    `,
      )
      .get();
    if (present !== 0) throw recoveryError("RECOVERY_ACCESS_REMAINS");
  } finally {
    db.close();
  }
}

function makePortableCopy(file) {
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    if (
      db.prepare("PRAGMA journal_mode = DELETE").get()?.journal_mode !==
      "delete"
    )
      throw recoveryError("RECOVERY_ARCHIVE_UNAVAILABLE");
  } finally {
    db.close();
  }
}

/** Manual offline snapshot into a new private standalone SQLite file. */
export function backupLocalInstallation(database, snapshot) {
  return withOfflinePaths(database, snapshot, async (source, target) => {
    assertDatabaseSchema(source);
    await publishVerifiedCopy(source, target, async (staged) => {
      assertDatabaseSchema(staged);
      makePortableCopy(staged);
      await flushStandalone(staged);
    });
  });
}

/** Restore only into a new file, using an archive made by this installation. */
export function restoreLocalInstallation(snapshot, newDatabase) {
  return withOfflinePaths(snapshot, newDatabase, async (source, target) => {
    await requireStandalone(source);
    assertDatabaseSchema(source);
    await publishVerifiedCopy(source, target, async (staged) => {
      removeRestoredAccess(staged);
      assertDatabaseSchema(staged);
      requireNoRestoredAccess(staged);
      await enableDatabaseWal(staged);
      await flushStandalone(staged);
    });
  });
}
