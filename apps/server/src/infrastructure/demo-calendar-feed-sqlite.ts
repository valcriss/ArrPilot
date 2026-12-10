import type { DatabaseSync } from "node:sqlite";
import {
  decodeDemoCalendarFeed,
  demoCalendarFeedCapacity,
  isDemoCalendarFeedClock,
  pruneDemoCalendarFeeds,
  type DemoCalendarFeed,
  type DemoCalendarFeedStore,
} from "../application/demo-calendar-feed-store.js";

/** Only for an explicitly provided, separate fixture database. The regular
 * server and normal migration path must never call this factory. */
export function createSqliteDemoCalendarFeedStore(
  database: DatabaseSync,
): DemoCalendarFeedStore {
  function withinTransaction<T>(work: () => T): T {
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

  withinTransaction(() =>
    database.exec(`
    CREATE TABLE IF NOT EXISTS demo_calendar_feed_clock (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      high_water INTEGER NOT NULL CHECK (high_water >= 0)
    ) STRICT;
    INSERT OR IGNORE INTO demo_calendar_feed_clock (singleton, high_water)
      VALUES (1, 0);
    CREATE TABLE IF NOT EXISTS demo_calendar_feeds (
      id TEXT PRIMARY KEY NOT NULL,
      owner TEXT NOT NULL,
      digest TEXT NOT NULL UNIQUE,
      allowed_sources TEXT NOT NULL,
      selection TEXT NOT NULL,
      expires_at INTEGER NOT NULL CHECK (expires_at > 0)
    ) STRICT;
  `),
  );

  const readClock = database.prepare(
    "SELECT high_water FROM demo_calendar_feed_clock WHERE singleton = 1",
  );
  const saveClock = database.prepare(
    "UPDATE demo_calendar_feed_clock SET high_water = ? WHERE singleton = 1",
  );
  const rows = database.prepare(`
    SELECT id, owner, digest, allowed_sources, selection, expires_at
    FROM demo_calendar_feeds ORDER BY rowid LIMIT ?
  `);
  const remove = database.prepare(
    "DELETE FROM demo_calendar_feeds WHERE id = ?",
  );
  const write = database.prepare(`
    INSERT INTO demo_calendar_feeds (id, owner, digest, allowed_sources, selection, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET digest = excluded.digest
  `);

  return {
    transact(raw, operation) {
      if (!isDemoCalendarFeedClock(raw)) throw new Error("Invalid demo clock");
      return withinTransaction(() => {
        const previous = readClock.get()?.high_water;
        if (typeof previous !== "number" || !isDemoCalendarFeedClock(previous))
          throw new Error("Invalid stored demo clock");
        const at = Math.max(raw, previous);
        const saved = rows.all(demoCalendarFeedCapacity + 1);
        if (saved.length > demoCalendarFeedCapacity)
          throw new Error("Invalid demo feed capacity");
        const original = new Map<string, DemoCalendarFeed>();
        for (const row of saved) {
          if (
            typeof row.selection !== "string" ||
            typeof row.allowed_sources !== "string"
          )
            throw new Error("Invalid stored demo feed encoding");
          const feed = decodeDemoCalendarFeed({
            id: row.id,
            owner: row.owner,
            digest: row.digest,
            expiresAt: row.expires_at,
            selection: JSON.parse(row.selection) as unknown,
            allowedSources: JSON.parse(row.allowed_sources) as unknown,
          });
          original.set(feed.id, feed);
        }
        const feeds = new Map(original);
        pruneDemoCalendarFeeds(feeds, at);
        const result = operation(feeds, at);
        if (feeds.size > demoCalendarFeedCapacity)
          throw new Error("Invalid demo feed capacity");
        for (const id of original.keys()) if (!feeds.has(id)) remove.run(id);
        for (const feed of feeds.values()) {
          if (feed === original.get(feed.id)) continue;
          write.run(
            feed.id,
            feed.owner,
            feed.digest,
            JSON.stringify(feed.allowedSources),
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
