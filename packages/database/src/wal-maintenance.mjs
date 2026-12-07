import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";

function walError(code) {
  return Object.assign(new Error(code), { code });
}

/** Explicit offline maintenance step, never called during server startup. */
export async function enableDatabaseWal(databasePath) {
  return withDatabaseMaintenance(databasePath, (canonical) => {
    assertDatabaseSchema(canonical);
    const uri = pathToFileURL(canonical);
    // String form preserves the SQLite URI parameter; URL objects do not.
    uri.searchParams.set("mode", "rw");

    let db;
    try {
      db = new DatabaseSync(uri.href, { timeout: 0, allowExtension: false });
      const { version } = db
        .prepare("SELECT sqlite_version() AS version")
        .get();
      const [major, minor, patch] = version.split(".").map(Number);
      // The pinned runtime is newer; fail closed if a different runtime
      // uses a SQLite version older than the upstream WAL fix.
      if (!(
        major > 3 ||
        (major === 3 && (minor > 51 || (minor === 51 && patch >= 3)))
      )) {
        throw walError("DATABASE_WAL_ENGINE_UNSUPPORTED");
      }
      const before = db.prepare("PRAGMA journal_mode").get().journal_mode;
      if (before === "wal") return { changed: false };
      const after = db.prepare("PRAGMA journal_mode = WAL").get().journal_mode;
      if (after !== "wal") throw walError("DATABASE_WAL_UNAVAILABLE");
      return { changed: true };
    } catch (error) {
      // Do not surface SQLite errors that can include local paths.
      if (error?.code === "DATABASE_WAL_ENGINE_UNSUPPORTED") throw error;
      throw walError("DATABASE_WAL_UNAVAILABLE");
    } finally {
      db?.close();
    }
  });
}
