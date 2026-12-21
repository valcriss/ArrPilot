import type { DatabaseSync } from "node:sqlite";
import {
  decodePrivateAgendaSubscription,
  isPrivateAgendaSubscriptionTime,
  privateAgendaSubscriptionCapacity,
  prunePrivateAgendaSubscriptions,
  type PrivateAgendaSubscriptionRecord,
  type PrivateAgendaSubscriptionStore,
} from "../application/private-agenda-subscription-store.js";

/** Only for an explicitly provided separate local rehearsal database.
 * No normal startup, schema migration or HTTP path uses this factory. */
export function createSqlitePrivateAgendaSubscriptionStore(
  database: DatabaseSync,
): PrivateAgendaSubscriptionStore {
  function transaction<T>(work: () => T): T {
    database.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      database.exec("COMMIT");
      return result;
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }

  transaction(() =>
    database.exec(`
    CREATE TABLE IF NOT EXISTS private_agenda_subscription_clock (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      high_water INTEGER NOT NULL CHECK (high_water >= 0)
    ) STRICT;
    INSERT OR IGNORE INTO private_agenda_subscription_clock VALUES (1, 0);
    CREATE TABLE IF NOT EXISTS private_agenda_subscriptions (
      id TEXT PRIMARY KEY NOT NULL,
      owner TEXT NOT NULL,
      digest TEXT NOT NULL UNIQUE,
      selection TEXT NOT NULL,
      expires_at INTEGER NOT NULL CHECK (expires_at > 0)
    ) STRICT;
  `),
  );

  const readClock = database.prepare(
    "SELECT high_water FROM private_agenda_subscription_clock WHERE singleton = 1",
  );
  const saveClock = database.prepare(
    "UPDATE private_agenda_subscription_clock SET high_water = ? WHERE singleton = 1",
  );
  const readRows = database.prepare(
    "SELECT id, owner, digest, selection, expires_at FROM private_agenda_subscriptions ORDER BY rowid LIMIT ?",
  );
  const remove = database.prepare(
    "DELETE FROM private_agenda_subscriptions WHERE id = ?",
  );
  const write = database.prepare(`
    INSERT INTO private_agenda_subscriptions (id, owner, digest, selection, expires_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET owner = excluded.owner, digest = excluded.digest,
      selection = excluded.selection, expires_at = excluded.expires_at
  `);

  return {
    transact(raw, operation) {
      if (!isPrivateAgendaSubscriptionTime(raw))
        throw new Error("Invalid subscription clock");
      return transaction(() => {
        const previous = readClock.get()?.high_water;
        if (
          typeof previous !== "number" ||
          !isPrivateAgendaSubscriptionTime(previous)
        )
          throw new Error("Invalid stored subscription clock");
        const at = Math.max(raw, previous);
        const rows = readRows.all(privateAgendaSubscriptionCapacity + 1);
        if (rows.length > privateAgendaSubscriptionCapacity)
          throw new Error("Invalid stored subscription capacity");
        const original = new Map<string, PrivateAgendaSubscriptionRecord>();
        for (const row of rows) {
          if (typeof row.selection !== "string" || row.selection.length > 512)
            throw new Error("Invalid stored subscription selection");
          const feed = decodePrivateAgendaSubscription({
            id: row.id,
            owner: row.owner,
            digest: row.digest,
            selection: JSON.parse(row.selection) as unknown,
            expiresAt: row.expires_at,
          });
          original.set(feed.id, feed);
        }
        const feeds = new Map(original);
        prunePrivateAgendaSubscriptions(feeds, at);
        const result = operation(feeds, at);
        if (feeds.size > privateAgendaSubscriptionCapacity)
          throw new Error("Subscription capacity exceeded");
        for (const id of original.keys()) if (!feeds.has(id)) remove.run(id);
        for (const feed of feeds.values()) {
          if (feed === original.get(feed.id)) continue;
          write.run(
            feed.id,
            feed.owner,
            feed.digest,
            JSON.stringify(feed.selection),
            feed.expiresAt,
          );
        }
        if (at !== previous) saveClock.run(at);
        return result;
      });
    },
  };
}
