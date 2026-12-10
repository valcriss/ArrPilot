import type { DatabaseSync } from "node:sqlite";
import {
  demoDigestOccurrencesPerOwner,
  demoDigestOwnerCapacity,
  isDemoDigestOccurrence,
  type DemoDigestClaim,
  type DemoDigestOccurrenceStore,
} from "../application/demo-digest-occurrence-store.js";

/** Only for an explicitly provided, disposable fixture database. */
export function createSqliteDemoDigestOccurrenceStore(
  database: DatabaseSync,
): DemoDigestOccurrenceStore {
  database.exec(`
    CREATE TABLE IF NOT EXISTS demo_digest_occurrences (
      owner TEXT NOT NULL,
      at TEXT NOT NULL,
      PRIMARY KEY (owner, at)
    ) STRICT, WITHOUT ROWID;
  `);
  const slot = database.prepare(
    "SELECT 1 FROM demo_digest_occurrences WHERE owner = ? AND at = ?",
  );
  const occurrences = database.prepare(
    "SELECT COUNT(*) AS count FROM demo_digest_occurrences WHERE owner = ?",
  );
  const owners = database.prepare(
    "SELECT COUNT(DISTINCT owner) AS count FROM demo_digest_occurrences",
  );
  const insert = database.prepare(
    "INSERT INTO demo_digest_occurrences (owner, at) VALUES (?, ?)",
  );
  function claim(owner: string, at: string): DemoDigestClaim {
    if (slot.get(owner, at) !== undefined) return "already-simulated";
    const count = occurrences.get(owner)?.count;
    if (typeof count !== "number" || count >= demoDigestOccurrencesPerOwner)
      return "unavailable";
    if (count === 0) {
      const accountCount = owners.get()?.count;
      if (
        typeof accountCount !== "number" ||
        accountCount >= demoDigestOwnerCapacity
      )
        return "unavailable";
    }
    insert.run(owner, at);
    return "created";
  }

  return {
    claim(owner, at) {
      if (!isDemoDigestOccurrence(owner, at)) return "unavailable";
      let begun = false;
      try {
        database.exec("BEGIN IMMEDIATE");
        begun = true;
        const result = claim(owner, at);
        database.exec("COMMIT");
        return result;
      } catch {
        if (begun) {
          try {
            database.exec("ROLLBACK");
          } catch {
            // The unavailable connection must not masquerade as success.
          }
        }
        return "unavailable";
      }
    },
  };
}
