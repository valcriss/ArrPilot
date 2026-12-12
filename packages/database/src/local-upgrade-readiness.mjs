import { lstat } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { expectedMigrations } from "./schema-check.mjs";

class UpgradeReadinessError extends Error {
  constructor(code) {
    super(code);
    this.name = "UpgradeReadinessError";
    this.code = code;
  }
}

function requireReady(condition, code) {
  if (!condition) throw new UpgradeReadinessError(code);
}

async function requirePrivateRegularFile(file) {
  const stat = await lstat(file);
  requireReady(
    stat.isFile() && stat.nlink === 1,
    "DATABASE_SCHEMA_FILE_UNAVAILABLE",
  );
  return stat;
}

async function refuseUnsafeCompanions(file) {
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    try {
      const entry = await lstat(file + suffix);
      requireReady(
        entry.isFile() && entry.nlink === 1,
        "DATABASE_SCHEMA_UNSAFE_COMPANION",
      );
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
}

function readPrefix(db, manifest) {
  const ledger = db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE name = '_prisma_migrations' AND type = 'table'",
    )
    .get();
  requireReady(ledger, "DATABASE_SCHEMA_LEDGER_MISSING");

  const expected = [...manifest.keys()];
  const seen = new Set();
  let lastFinish = 0;
  // Prisma inserts each record before executing its migration. Row order is
  // required as well as consistent timestamps; ties are possible in milliseconds.
  for (const row of db
    .prepare(
      `
    SELECT migration_name, checksum, started_at, finished_at, rolled_back_at, applied_steps_count
    FROM _prisma_migrations
    ORDER BY rowid
  `,
    )
    .iterate()) {
    const entry = manifest.get(row.migration_name);
    requireReady(entry, "DATABASE_SCHEMA_MIGRATION_UNKNOWN");
    requireReady(
      !seen.has(row.migration_name),
      "DATABASE_SCHEMA_MIGRATION_DUPLICATE",
    );
    requireReady(
      row.rolled_back_at === null &&
        row.finished_at !== null &&
        row.applied_steps_count === 1,
      "DATABASE_SCHEMA_MIGRATION_UNFINISHED",
    );
    requireReady(
      entry.checksums.has(row.checksum),
      "DATABASE_SCHEMA_MIGRATION_CHECKSUM",
    );
    requireReady(
      row.migration_name === expected[seen.size] &&
        Number.isSafeInteger(row.started_at) &&
        row.started_at >= lastFinish &&
        Number.isSafeInteger(row.finished_at) &&
        row.finished_at >= row.started_at,
      "DATABASE_SCHEMA_MIGRATION_SEQUENCE",
    );
    seen.add(row.migration_name);
    lastFinish = row.finished_at;
  }
  requireReady(seen.size > 0, "DATABASE_SCHEMA_MIGRATION_MISSING");
  return {
    applied: expected.slice(0, seen.size),
    pending: expected.slice(seen.size),
  };
}

function readLayout(db) {
  return db
    .prepare(
      `
    SELECT type, name, tbl_name, sql FROM sqlite_schema
    WHERE substr(name, 1, 7) <> 'sqlite_'
      AND NOT (type = 'table' AND name = '_prisma_migrations')
    ORDER BY type, name
  `,
    )
    .all()
    .map(({ type, name, tbl_name, sql }) => [
      type,
      name,
      tbl_name,
      sql?.replaceAll("\r\n", "\n") ?? null,
    ]);
}

function assertPrefixLayout(db, manifest, applied) {
  // Execute exclusively packaged, checksum-verified scripts, on an empty
  // in-memory database. Never run schema text found in the candidate.
  const reference = new DatabaseSync(":memory:", {
    allowExtension: false,
    enableForeignKeyConstraints: false,
  });
  try {
    for (const name of applied) reference.exec(manifest.get(name).sql);
    const layout = readLayout(reference);
    requireReady(
      JSON.stringify(readLayout(db)) === JSON.stringify(layout),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireReady(
      !db.prepare("PRAGMA foreign_key_check").get(),
      "DATABASE_SCHEMA_INTEGRITY_FAILED",
    );
    const hasTable = (table) =>
      layout.some(([type, name]) => type === "table" && name === table);
    if (hasTable("roles")) {
      requireReady(
        db
          .prepare(
            "SELECT count(*) AS count FROM roles WHERE is_builtin = 1 AND key IN ('administrator', 'user', 'observer')",
          )
          .get()?.count === 3,
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    if (hasTable("bootstrap_state")) {
      const row = db
        .prepare("SELECT count(*) AS count, min(id) AS id FROM bootstrap_state")
        .get();
      requireReady(row?.count === 1 && row.id === 1, "DATABASE_SCHEMA_LAYOUT");
    }
  } finally {
    reference.close();
  }
}

/**
 * Local offline diagnosis, not authorization to migrate. Acquires the
 * cooperative lease but never opens the candidate for SQL writes. SQLite
 * may still maintain WAL sidecars. No account data or raw errors are returned.
 */
export async function inspectLocalUpgradeReadiness(file) {
  try {
    const original = await requirePrivateRegularFile(file);
    return await withDatabaseMaintenance(file, async (canonical) => {
      const current = await requirePrivateRegularFile(file);
      requireReady(
        current.dev === original.dev && current.ino === original.ino,
        "DATABASE_SCHEMA_FILE_UNAVAILABLE",
      );
      await refuseUnsafeCompanions(canonical);
      let manifest;
      try {
        manifest = expectedMigrations();
      } catch {
        throw new UpgradeReadinessError("DATABASE_SCHEMA_MANIFEST_INVALID");
      }
      const db = new DatabaseSync(canonical, {
        readOnly: true,
        allowExtension: false,
      });
      try {
        db.exec("PRAGMA trusted_schema = OFF; PRAGMA query_only = ON; BEGIN");
        requireReady(
          db.prepare("PRAGMA integrity_check(1)").get()?.integrity_check ===
            "ok",
          "DATABASE_SCHEMA_INTEGRITY_FAILED",
        );
        const { applied, pending } = readPrefix(db, manifest);
        assertPrefixLayout(db, manifest, applied);
        return {
          status: pending.length === 0 ? "ready" : "migration-required",
          applied: applied.length,
          pending,
        };
      } finally {
        db.close();
      }
    });
  } catch (error) {
    if (error instanceof UpgradeReadinessError) throw error;
    if (error?.code === "DATABASE_MAINTENANCE_LOCKED") {
      throw new UpgradeReadinessError("DATABASE_MAINTENANCE_LOCKED");
    }
    if (
      error?.code === "ENOENT" ||
      error?.code === "EACCES" ||
      error?.code === "EPERM"
    ) {
      throw new UpgradeReadinessError("DATABASE_SCHEMA_FILE_UNAVAILABLE");
    }
    throw new UpgradeReadinessError("DATABASE_SCHEMA_UNREADABLE");
  }
}
