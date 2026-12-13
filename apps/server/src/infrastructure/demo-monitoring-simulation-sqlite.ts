import {
  maxDemoMonitoringHistory,
  readDemoMonitoringHistory,
  type DemoMonitoringHistoryEvent,
} from "@arrpilot/core";
import type { DatabaseSync } from "node:sqlite";
import type { DemoMonitoringSimulationStore } from "../application/demo-monitoring-simulation-journal.js";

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
  return {
    read(owner) {
      try {
        return read(owner);
      } catch {
        return null;
      }
    },
    append(owner, events) {
      if (
        !validOwner(owner) ||
        events.length < 1 ||
        events.length > maxDemoMonitoringHistory
      )
        return false;
      let begun = false;
      try {
        database.exec("BEGIN IMMEDIATE");
        begun = true;
        const current = read(owner);
        if (current === null) return false;
        let latest = current[0]?.changedAt;
        for (const row of events) {
          const parsed = event(row);
          if (!parsed || (latest !== undefined && parsed.changedAt < latest))
            return false;
          latest = parsed.changedAt;
          insert.run(owner, parsed.id, JSON.stringify(parsed));
        }
        prune.run(owner, owner, maxDemoMonitoringHistory);
        database.exec("COMMIT");
        begun = false;
        return true;
      } catch {
        return false;
      } finally {
        if (begun) {
          try {
            database.exec("ROLLBACK");
          } catch {
            // An unavailable database never reports a successful write.
          }
        }
      }
    },
  };
}
