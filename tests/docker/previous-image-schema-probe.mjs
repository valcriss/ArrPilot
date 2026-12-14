import assert from "node:assert/strict";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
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
  const { assertDatabaseSchema } =
    await import("file:///app/packages/database/dist/schema-check.mjs");
  assert.throws(() => assertDatabaseSchema(copy), {
    code: "DATABASE_SCHEMA_MIGRATION_UNKNOWN",
  });
  const result = await acquireStartupDatabase(copy);
  if (result.status === "verified") await result.release();
  assert.deepEqual(result, {
    status: "blocked",
    code: "DATABASE_SCHEMA_UNVERIFIED",
  });
} finally {
  await rm(scratch, { recursive: true, force: true });
}
