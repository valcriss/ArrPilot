import { lstat, mkdtemp, open, realpath, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import {
  inspectLocalUpgradeReadiness,
  inspectUpgradeUnderLease,
  withLocalUpgradeSource,
} from "./local-upgrade-readiness.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";
import { publishVerifiedCopy } from "./snapshots.mjs";

function fail(code) {
  return Object.assign(new Error(code), { code });
}

const companions = ["-wal", "-shm", "-journal"];

async function entry(file) {
  try {
    return await lstat(file, { bigint: true });
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function requireStandalone(file) {
  for (const suffix of companions) {
    if (await entry(file + suffix))
      throw fail("RECOVERY_UPGRADE_COMPANION_PRESENT");
  }
}

async function requireUnusedSnapshot(snapshot) {
  if (await entry(snapshot)) throw fail("RECOVERY_TARGET_EXISTS");
  await requireStandalone(snapshot);
}

async function flush(file) {
  const descriptor = await open(file, "r");
  try {
    await descriptor.sync();
  } finally {
    await descriptor.close();
  }
}

function makePortable(file) {
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    if (
      db.prepare("PRAGMA journal_mode = DELETE").get()?.journal_mode !==
      "delete"
    )
      throw fail("RECOVERY_UPGRADE_SNAPSHOT_INVALID");
  } finally {
    db.close();
  }
}

function expectSamePrefix(expected, observed) {
  if (
    observed.status !== "migration-required" ||
    observed.applied !== expected.applied ||
    observed.pending.join("\n") !== expected.pending.join("\n")
  ) {
    throw fail("RECOVERY_UPGRADE_SNAPSHOT_INVALID");
  }
}

async function privateSnapshotDirectory(path) {
  const canonical = await realpath(path);
  const stat = await entry(canonical);
  if (!stat?.isDirectory() || (stat.mode & 0o077n) !== 0n)
    throw fail("RECOVERY_UPGRADE_SNAPSHOT_UNSAFE");
  return { canonical, stat };
}

/** Verify an existing private, standalone pre-upgrade copy (no source or key). */
export async function verifyLocalUpgradeSnapshot(snapshot) {
  await privateSnapshotDirectory(dirname(snapshot));
  const file = await entry(snapshot);
  if (!file?.isFile() || file.nlink !== 1n || (file.mode & 0o077n) !== 0n)
    throw fail("RECOVERY_UPGRADE_SNAPSHOT_INVALID");
  const report = await withLocalUpgradeSource(snapshot, async (locked) => {
    await requireStandalone(locked);
    return inspectUpgradeUnderLease(locked);
  });
  if (report.status !== "migration-required")
    throw fail("RECOVERY_UPGRADE_SNAPSHOT_INVALID");
  return report;
}

/**
 * Test-only offline rehearsal. Preserve a new verified, pre-migration file,
 * but never publish the upgraded copy or run a server on it.
 * The pinned migration runner only sees the unpublished scratch pathname.
 */
export async function rehearseLocalUpgrade({ database, snapshot, migrate }) {
  if (!isAbsolute(database) || !isAbsolute(snapshot))
    throw fail("RECOVERY_UPGRADE_SNAPSHOT_UNSAFE");
  const { canonical: archive, stat: archiveStat } =
    await privateSnapshotDirectory(dirname(snapshot));
  const target = join(archive, basename(snapshot));
  return withLocalUpgradeSource(database, async (source) => {
    const sourceDir = await entry(dirname(source));
    if (sourceDir?.dev === archiveStat.dev && sourceDir.ino === archiveStat.ino)
      throw fail("RECOVERY_UPGRADE_SAME_DIRECTORY");
    return withDatabaseMaintenance(target, async (lockedTarget) => {
      if (lockedTarget !== target)
        throw fail("RECOVERY_UPGRADE_SNAPSHOT_UNSAFE");
      await requireUnusedSnapshot(target);
      const before = await inspectUpgradeUnderLease(source);
      if (before.status !== "migration-required")
        throw fail("DATABASE_UPGRADE_NOT_REQUIRED");

      try {
        await publishVerifiedCopy(source, target, async (staged) => {
          makePortable(staged);
          expectSamePrefix(before, await inspectLocalUpgradeReadiness(staged));
          await requireStandalone(staged);
          await flush(staged);
        });
      } catch (error) {
        if (error?.code === "EEXIST") throw fail("RECOVERY_TARGET_EXISTS");
        throw error;
      }
      // A failure after publishing the pre-upgrade copy never removes it.
      await flush(archive);

      const scratch = await mkdtemp(join(archive, ".arrpilot-rehearsal-"));
      const working = join(scratch, "candidate.sqlite");
      try {
        await publishVerifiedCopy(target, working, async (staged) => {
          expectSamePrefix(before, await inspectLocalUpgradeReadiness(staged));
        });
        try {
          await migrate(working);
        } catch {
          throw fail("DATABASE_UPGRADE_REHEARSAL_MIGRATION_FAILED");
        }
        assertDatabaseSchema(working);
        const after = await inspectLocalUpgradeReadiness(working);
        if (after.status !== "ready")
          throw fail("DATABASE_UPGRADE_REHEARSAL_INCOMPLETE");
        return {
          status: "rehearsed",
          applied: after.applied,
          upgraded: before.pending,
        };
      } finally {
        await rm(scratch, { recursive: true, force: true });
      }
    });
  });
}
