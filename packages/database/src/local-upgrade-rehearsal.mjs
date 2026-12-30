import { createHash } from "node:crypto";
import {
  access,
  copyFile,
  lstat,
  mkdtemp,
  open,
  realpath,
  rm,
} from "node:fs/promises";
import { constants } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import {
  inspectLocalUpgradeReadiness,
  inspectUpgradeUnderLease,
  withLocalUpgradeSource,
} from "./local-upgrade-readiness.mjs";
import { measureUpgradeSpace } from "./local-upgrade-space.mjs";
import { assertDatabaseSchema, expectedMigrations } from "./schema-check.mjs";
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

async function withUpgradePaths({ database, snapshot }, action) {
  if (!isAbsolute(database) || !isAbsolute(snapshot))
    throw fail("RECOVERY_UPGRADE_SNAPSHOT_UNSAFE");
  const { canonical: archive, stat: originalArchive } =
    await privateSnapshotDirectory(dirname(snapshot));
  const target = join(archive, basename(snapshot));
  return withLocalUpgradeSource(database, async (source) => {
    const sourceDir = await entry(dirname(source));
    const { stat: archiveStat } = await privateSnapshotDirectory(archive);
    if (
      archiveStat.dev !== originalArchive.dev ||
      archiveStat.ino !== originalArchive.ino
    )
      throw fail("RECOVERY_UPGRADE_SNAPSHOT_UNSAFE");
    if (sourceDir?.dev === archiveStat.dev && sourceDir.ino === archiveStat.ino)
      throw fail("RECOVERY_UPGRADE_SAME_DIRECTORY");
    try {
      await access(archive, constants.W_OK | constants.X_OK);
    } catch {
      throw fail("RECOVERY_UPGRADE_SNAPSHOT_UNAVAILABLE");
    }
    return action({ source, archive, target });
  });
}

async function assessUpgradeSpace(
  { source, archive, target },
  statDestination,
) {
  await requireUnusedSnapshot(target);
  const before = await inspectUpgradeUnderLease(source, {
    includeDatabaseBytes: true,
  });
  if (before.status !== "migration-required")
    throw fail("DATABASE_UPGRADE_NOT_REQUIRED");
  const capacity = await measureUpgradeSpace(
    archive,
    before.databaseBytes,
    statDestination,
  );
  return { before, capacity };
}

export function planLocalUpgradeSpace({ database, snapshot, statDestination }) {
  // The prediction has no destination side effects, and holds no disk space.
  return withUpgradePaths({ database, snapshot }, async (paths) => {
    const { capacity } = await assessUpgradeSpace(paths, statDestination);
    return capacity;
  });
}

async function fingerprint(file) {
  const descriptor = await open(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW,
  );
  try {
    const before = await descriptor.stat({ bigint: true });
    if (
      !before.isFile() ||
      before.nlink !== 1n ||
      (before.mode & 0o077n) !== 0n
    )
      throw fail("RECOVERY_UPGRADE_SNAPSHOT_INVALID");
    const hash = createHash("sha256");
    for await (const chunk of descriptor.createReadStream({ autoClose: false }))
      hash.update(chunk);
    const after = await descriptor.stat({ bigint: true });
    const path = await entry(file);
    for (const key of ["dev", "ino", "size", "mtimeNs", "ctimeNs"]) {
      if (before[key] !== after[key] || before[key] !== path?.[key])
        throw fail("RECOVERY_UPGRADE_SNAPSHOT_CHANGED");
    }
    return hash.digest("hex");
  } finally {
    await descriptor.close();
  }
}

async function verifyRollbackCopy({
  target,
  archive,
  before,
  digest,
  expected,
}) {
  // Unlike the migration candidate, this copy is never handed to a runner.
  // Delete its private directory before returning any result.
  const scratch = await mkdtemp(join(archive, ".arrpilot-rollback-"));
  const file = join(scratch, "candidate.sqlite");
  try {
    await requireStandalone(target);
    if ((await fingerprint(target)) !== digest)
      throw fail("RECOVERY_UPGRADE_SNAPSHOT_CHANGED");
    await copyFile(target, file, constants.COPYFILE_EXCL);
    if ((await fingerprint(file)) !== digest)
      throw fail("RECOVERY_UPGRADE_SNAPSHOT_CHANGED");
    expectSamePrefix(before, await verifyLocalUpgradeSnapshot(file));
    if ((await fingerprint(target)) !== digest)
      throw fail("RECOVERY_UPGRADE_SNAPSHOT_CHANGED");
    return { status: "historical-copy-verified", lastMigration: expected };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/**
 * Test-only offline rehearsal. Preserve a new verified, pre-migration file,
 * but never publish the upgraded copy or run a server on it.
 * The pinned migration runner only sees the unpublished scratch pathname.
 */
export async function rehearseLocalUpgrade({
  database,
  snapshot,
  migrate,
  statDestination,
  rollbackTo,
}) {
  return withUpgradePaths({ database, snapshot }, (paths) => {
    const { source, archive, target } = paths;
    return withDatabaseMaintenance(target, async (lockedTarget) => {
      if (lockedTarget !== target)
        throw fail("RECOVERY_UPGRADE_SNAPSHOT_UNSAFE");
      const { before, capacity } = await assessUpgradeSpace(
        paths,
        statDestination,
      );
      if (
        rollbackTo !== undefined &&
        [...expectedMigrations().keys()][before.applied - 1] !== rollbackTo
      )
        throw fail("RECOVERY_ROLLBACK_MIGRATION_MISMATCH");
      if (capacity.status !== "enough-space")
        throw fail("RECOVERY_UPGRADE_SPACE_INSUFFICIENT");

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

      const digest =
        rollbackTo === undefined ? undefined : await fingerprint(target);
      const scratch = await mkdtemp(join(archive, ".arrpilot-rehearsal-"));
      const working = join(scratch, "candidate.sqlite");
      let after;
      try {
        await publishVerifiedCopy(target, working, async (staged) => {
          expectSamePrefix(before, await inspectLocalUpgradeReadiness(staged));
        });
        try {
          await migrate(working);
        } catch (error) {
          if (error?.code === "DATABASE_MIGRATION_TIMEOUT")
            throw fail("DATABASE_MIGRATION_TIMEOUT");
          throw fail("DATABASE_UPGRADE_REHEARSAL_MIGRATION_FAILED");
        }
        assertDatabaseSchema(working);
        after = await inspectLocalUpgradeReadiness(working);
        if (after.status !== "ready")
          throw fail("DATABASE_UPGRADE_REHEARSAL_INCOMPLETE");
      } finally {
        await rm(scratch, { recursive: true, force: true });
      }
      return {
        status: "rehearsed",
        applied: after.applied,
        upgraded: before.pending,
        ...(digest === undefined
          ? {}
          : {
              rollback: await verifyRollbackCopy({
                target,
                archive,
                before,
                digest,
                expected: rollbackTo,
              }),
            }),
      };
    });
  });
}
