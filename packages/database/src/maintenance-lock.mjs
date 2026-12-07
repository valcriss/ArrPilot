import { mkdir, realpath, rmdir } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

async function canonicalDatabasePath(file) {
  const fullPath = resolve(file);
  try {
    return await realpath(fullPath);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    // A restore may target a file that has not been created yet.
    return join(await realpath(dirname(fullPath)), basename(fullPath));
  }
}

/**
 * Cooperative process lock on a database path in a private local directory.
 * Only an explicit offline recovery procedure may clear a stale lock.
 */
export async function withDatabaseMaintenance(file, operation) {
  const database = await canonicalDatabasePath(file);
  const marker = `${database}.arrpilot-maintenance.lock`;

  try {
    // Non-recursive creation is atomic and refuses any existing entry.
    await mkdir(marker, { mode: 0o700 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    throw Object.assign(
      new Error("Database maintenance lock is already held"),
      {
        code: "DATABASE_MAINTENANCE_LOCKED",
      },
    );
  }

  try {
    return await operation(database);
  } finally {
    // Do not remove content placed there by anyone else; fail closed instead.
    await rmdir(marker);
  }
}
