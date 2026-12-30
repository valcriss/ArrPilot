import {
  chmod,
  link,
  lstat,
  mkdtemp,
  open,
  realpath,
  rm,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";
import { enableDatabaseWal } from "./wal-maintenance.mjs";
import {
  initializeMissingInstallationSettings,
  validateInitialInstallationSettings,
} from "./local-installation-settings.mjs";

const companions = ["-wal", "-shm", "-journal"];

function initError(code) {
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

async function refuseOrphans(file) {
  for (const suffix of companions) {
    if (await entry(file + suffix)) {
      throw initError("DATABASE_FIRST_RUN_ORPHANED");
    }
  }
}

function requireRegularFile(info) {
  if (info && (!info.isFile() || info.nlink !== 1)) {
    throw initError("DATABASE_FIRST_RUN_UNSAFE_PATH");
  }
}

/**
 * Explicit offline first run in a private local directory. Never runs as
 * part of server startup and never upgrades, deletes or replaces a target.
 * The pinned migration runner supplied by the caller sees only a new file.
 */
export async function initializeLocalDatabase(file, migrate, settings) {
  const initialSettings = validateInitialInstallationSettings(settings);
  if (typeof file !== "string" || !isAbsolute(file)) {
    throw initError("DATABASE_FIRST_RUN_UNSAFE_PATH");
  }
  const input = resolve(file);
  const target = join(await realpath(dirname(input)), basename(input));
  requireRegularFile(await entry(target));

  return withDatabaseMaintenance(target, async (lockedTarget) => {
    if (lockedTarget !== target) {
      throw initError("DATABASE_FIRST_RUN_UNSAFE_PATH");
    }
    const existing = await entry(target);
    requireRegularFile(existing);
    if (existing) {
      assertDatabaseSchema(target);
      const db = new DatabaseSync(target, {
        readOnly: true,
        allowExtension: false,
      });
      try {
        if (db.prepare("PRAGMA journal_mode").get().journal_mode !== "wal") {
          throw initError("DATABASE_FIRST_RUN_WAL_REQUIRED");
        }
      } finally {
        db.close();
      }
      return "already-initialized";
    }

    await refuseOrphans(target);
    const stage = await mkdtemp(join(dirname(target), ".arrpilot-first-run-"));
    const staged = join(stage, "new.sqlite");
    try {
      await migrate(staged);
      requireRegularFile(await entry(staged));
      await enableDatabaseWal(staged);
      await initializeMissingInstallationSettings(staged, initialSettings);
      // A standalone published file cannot depend on companion data.
      await refuseOrphans(staged);
      await chmod(staged, 0o600);
      const handle = await open(staged, "r+");
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
      await refuseOrphans(target);
      // A hard link publishes the complete file without replacing a target
      // that may have appeared since the initial check.
      try {
        await link(staged, target);
      } catch (error) {
        if (error?.code === "EEXIST") {
          throw initError("DATABASE_FIRST_RUN_TARGET_APPEARED");
        }
        throw error;
      }
      return "initialized";
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
  });
}
