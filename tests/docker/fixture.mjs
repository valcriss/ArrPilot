import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { issueOfflineBootstrapToken } from "@arrpilot/database";

// This is a throwaway fixture builder, not an installer or migration command.
const file = process.env.ARRPILOT_DATABASE_FILE;
assert.equal(file, "/var/lib/arrpilot/data/smoke.sqlite");
const migrations = "../../packages/database/prisma/migrations";
const db = new DatabaseSync(file);
try {
  db.exec(`CREATE TABLE _prisma_migrations (
    migration_name TEXT NOT NULL, checksum TEXT NOT NULL,
    finished_at TEXT NOT NULL, rolled_back_at TEXT
  )`);
  const ledger = db.prepare(
    "INSERT INTO _prisma_migrations VALUES (?, ?, 'fixture', NULL)",
  );
  for (const name of readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()) {
    const sql = readFileSync(join(migrations, name, "migration.sql"));
    db.exec(sql.toString("utf8"));
    ledger.run(name, createHash("sha256").update(sql).digest("hex"));
  }
  db.exec("PRAGMA journal_mode = WAL");
} finally {
  db.close();
}
// A time-limited test proof is created but never emitted or used to create an account.
if (!(await issueOfflineBootstrapToken(file))) {
  throw new Error("Unable to seed the disposable setup fixture");
}
