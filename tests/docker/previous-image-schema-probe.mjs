import assert from "node:assert/strict";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { acquireStartupDatabase } from "@arrpilot/database";

const source = "/var/lib/arrpilot/data/arrpilot.sqlite";
const scratch = await mkdtemp("/tmp/arrpilot-previous-schema-");
try {
  const copy = join(scratch, "candidate.sqlite");
  // The runner owns this quiescent restored volume. Copy WAL if present:
  // opening the mounted database on a read-only volume could create sidecars.
  await copyFile(source, copy);
  await copyFile(source + "-wal", copy + "-wal").catch((error) => {
    if (error?.code !== "ENOENT") throw error;
  });
  const db = new DatabaseSync(copy, { allowExtension: false });
  try {
    db.exec("PRAGMA journal_mode = WAL");
    // Make only the tmpfs copy incompatible; the actual recovery volume
    // remains untouched and is never exposed to an incompatible boot.
    assert.equal(
      db
        .prepare(
          "DELETE FROM _prisma_migrations WHERE migration_name = (SELECT MAX(migration_name) FROM _prisma_migrations)",
        )
        .run().changes,
      1,
    );
  } finally {
    db.close();
  }
  const result = await acquireStartupDatabase(copy);
  if (result.status === "verified") await result.release();
  assert.deepEqual(result, {
    status: "blocked",
    code: "DATABASE_SCHEMA_UNVERIFIED",
  });
} finally {
  await rm(scratch, { recursive: true, force: true });
}
