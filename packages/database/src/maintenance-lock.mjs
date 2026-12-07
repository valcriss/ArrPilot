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
export async function acquireDatabaseMaintenance(file) {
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

  let releasing;
  return {
    database,
    release() {
      // Only remove this acquisition once, including concurrent callers.
      // Never recursively remove content or retry after a stale release.
      return (releasing ??= rmdir(marker));
    },
  };
}

/**
 * @template T
 * @param {string} file
 * @param {(database: string) => T | Promise<T>} operation
 * @returns {Promise<T>}
 */
export async function withDatabaseMaintenance(file, operation) {
  const lease = await acquireDatabaseMaintenance(file);
  try {
    return await operation(lease.database);
  } finally {
    await lease.release();
  }
}
