import {
  maxDemoMonitoringHistory,
  readDemoMonitoringHistory,
  type DemoMonitoringHistoryEvent,
} from "@arrpilot/core";
import type { DatabaseSync } from "node:sqlite";
import type {
  DemoMonitoringSimulationStore,
  DemoMonitoringSimulationReceipt,
  DemoSimulationRetry,
} from "../application/demo-monitoring-simulation-journal.js";

const eventBytes = 2048;

function validOwner(owner: string) {
  return /^[a-zA-Z0-9_-]{1,128}$/u.test(owner);
}

function event(raw: unknown) {
  return readDemoMonitoringHistory({
    asOf: "9999-12-31T23:59:59.999Z",
    events: [raw],
  })?.events[0];
}

/** Standalone database for local fixtures only. Do not mount the
 * installation database here. Neither external keys nor session data enter it. */
export function createSqliteDemoMonitoringSimulationStore(
  database: DatabaseSync,
): DemoMonitoringSimulationStore {
  database.exec(`
    CREATE TABLE IF NOT EXISTS demo_monitoring_simulations (
      seq INTEGER PRIMARY KEY,
      owner TEXT NOT NULL CHECK (length(owner) BETWEEN 1 AND 128),
      event_id TEXT NOT NULL UNIQUE,
      payload TEXT NOT NULL CHECK (length(CAST(payload AS BLOB)) <= ${eventBytes})
    ) STRICT;
    CREATE INDEX IF NOT EXISTS demo_monitoring_simulations_owner
      ON demo_monitoring_simulations(owner, seq DESC);
    CREATE TABLE IF NOT EXISTS demo_monitoring_simulation_receipts (
      owner TEXT NOT NULL CHECK (length(owner) BETWEEN 1 AND 128),
      request_key TEXT NOT NULL CHECK (length(request_key) BETWEEN 1 AND 64),
      digest TEXT NOT NULL CHECK (length(digest) = 64),
      expires_ms INTEGER NOT NULL,
      event_ids TEXT NOT NULL CHECK (length(CAST(event_ids AS BLOB)) <= 1024),
      PRIMARY KEY (owner, request_key)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS demo_monitoring_simulation_receipts_expiry
      ON demo_monitoring_simulation_receipts(owner, expires_ms);
  `);
  const select = database.prepare(`
    SELECT event_id, payload FROM demo_monitoring_simulations
    WHERE owner = ? ORDER BY seq DESC LIMIT ?
  `);
  const insert = database.prepare(`
    INSERT INTO demo_monitoring_simulations (owner, event_id, payload)
    VALUES (?, ?, ?)
  `);
  const prune = database.prepare(`
    DELETE FROM demo_monitoring_simulations
    WHERE owner = ? AND seq IN (
      SELECT seq FROM demo_monitoring_simulations WHERE owner = ?
      ORDER BY seq DESC LIMIT -1 OFFSET ?
    )
  `);
  const lookup = database.prepare(`
    SELECT digest, event_ids FROM demo_monitoring_simulation_receipts
    WHERE owner = ? AND request_key = ?
  `);
  const addReceipt = database.prepare(`
    INSERT INTO demo_monitoring_simulation_receipts VALUES (?, ?, ?, ?, ?)
  `);
  const expireReceipts = database.prepare(`
    DELETE FROM demo_monitoring_simulation_receipts WHERE owner = ? AND expires_ms <= ?
  `);
  const countReceipts = database.prepare(`
    SELECT COUNT(*) AS count FROM demo_monitoring_simulation_receipts WHERE owner = ?
  `);

  function read(owner: string) {
    if (!validOwner(owner)) return null;
    const rows = select.all(owner, maxDemoMonitoringHistory + 1);
    if (rows.length > maxDemoMonitoringHistory) return null;
    const result: DemoMonitoringHistoryEvent[] = [];
    for (const { payload, event_id } of rows) {
      if (
        typeof payload !== "string" ||
        Buffer.byteLength(payload, "utf8") > eventBytes
      )
        return null;
      const parsed = event(JSON.parse(payload) as unknown);
      if (!parsed || parsed.id !== event_id) return null;
      result.push(parsed);
    }
    return result;
  }
  function record(
    owner: string,
    events: readonly DemoMonitoringHistoryEvent[],
    retry?: DemoSimulationRetry,
  ): DemoMonitoringSimulationReceipt | null {
    if (
      !validOwner(owner) ||
      events.length > maxDemoMonitoringHistory ||
      (!retry && events.length === 0)
    )
      return null;
    let begun = false;
    try {
      database.exec("BEGIN IMMEDIATE");
      begun = true;
      const current = read(owner);
      if (current === null) return null;
      if (retry) {
        const previous = lookup.get(owner, retry.key);
        if (previous) {
          if (
            previous.digest !== retry.digest ||
            events.length === 0 ||
            typeof previous.event_ids !== "string"
          )
            return { state: "stale" };
          const storedIds: unknown = JSON.parse(previous.event_ids);
          if (!Array.isArray(storedIds) || storedIds.length !== events.length)
            return { state: "stale" };
          const ids = new Set(current.map(({ id }) => id));
          const eventIds: string[] = [];
          for (const id of storedIds as unknown[]) {
            if (typeof id !== "string" || !ids.delete(id))
              return { state: "stale" };
            eventIds.push(id);
          }
          return { state: "recorded", eventIds };
        }
        if (!events.length) return { state: "no-changes" };
        expireReceipts.run(owner, retry.nowMs);
        // Never evict a live receipt and allow the same confirmation to append twice.
        const count = countReceipts.get(owner)?.count;
        if (typeof count !== "number" || count >= maxDemoMonitoringHistory)
          return null;
      }
      let latest = current[0]?.changedAt;
      const eventIds: string[] = [];
      for (const row of events) {
        const parsed = event(row);
        if (!parsed || (latest !== undefined && parsed.changedAt < latest))
          return null;
        latest = parsed.changedAt;
        insert.run(owner, parsed.id, JSON.stringify(parsed));
        eventIds.push(parsed.id);
      }
      prune.run(owner, owner, maxDemoMonitoringHistory);
      if (retry)
        addReceipt.run(
          owner,
          retry.key,
          retry.digest,
          retry.expiresMs,
          JSON.stringify(eventIds),
        );
      database.exec("COMMIT");
      begun = false;
      return { state: "recorded", eventIds };
    } catch {
      return null;
    } finally {
      if (begun) {
        try {
          database.exec("ROLLBACK");
        } catch {
          // An unavailable database never reports a successful write.
        }
      }
    }
  }
  return {
    read(owner) {
      try {
        return read(owner);
      } catch {
        return null;
      }
    },
    append(owner, events) {
      return record(owner, events)?.state === "recorded";
    },
    recordOnce(owner, retry, events) {
      return record(owner, events, retry);
    },
  };
}
