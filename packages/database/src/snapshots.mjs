import { chmod, link, mkdtemp, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";

function verifyIntegrity(file) {
  const db = new DatabaseSync(file, { readOnly: true, allowExtension: false });

  try {
    db.exec("PRAGMA trusted_schema = OFF");
    const rows = db.prepare("PRAGMA integrity_check").all();
    if (rows.length !== 1 || rows[0].integrity_check !== "ok") {
      throw new Error("SQLite integrity check failed");
    }
  } finally {
    db.close();
  }
}

// Only maintenance code in a private local directory may call this.
// The caller stops any unrelated SQLite writers before migrating.
export async function publishVerifiedCopy(source, destination, finalize) {
  const finalPath = resolve(destination);
  const stage = await mkdtemp(join(dirname(finalPath), ".arrpilot-snapshot-"));
  const stagedFile = join(stage, "snapshot.db");

  try {
    const db = new DatabaseSync(resolve(source), {
      readOnly: true,
      allowExtension: false,
    });
    try {
      await backup(db, stagedFile);
    } finally {
      db.close();
    }

    await chmod(stagedFile, 0o600);
    verifyIntegrity(stagedFile);
    await finalize?.(stagedFile);
    // Publish only the validated result. link() fails if any entry already
    // exists, instead of replacing it like rename() can do.
    await link(stagedFile, finalPath);
    return finalPath;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

export async function migrateWithVerifiedSnapshot({
  database,
  snapshot,
  migrate,
}) {
  return withDatabaseMaintenance(database, async (lockedDatabase) => {
    const verifiedSnapshot = await publishVerifiedCopy(
      lockedDatabase,
      snapshot,
    );
    // A failed migration leaves the snapshot in place. Do not repair or
    // automatically replace the live database here.
    await migrate(lockedDatabase);
    return verifiedSnapshot;
  });
}

export async function restoreSnapshotToNewFile(snapshot, destination) {
  return withDatabaseMaintenance(destination, async (lockedDestination) => {
    verifyIntegrity(resolve(snapshot));
    return publishVerifiedCopy(snapshot, lockedDestination);
  });
}
