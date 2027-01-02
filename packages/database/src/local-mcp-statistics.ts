import {
  withArrConnectionRead as read,
  withArrConnectionWrite as write,
  signedInAdministrator,
} from "./arr-active-connection.js";
import type {
  McpToolObservation,
  McpStatisticsDays,
  LocalMcpStatistics,
  McpStatSummary,
  McpStatGroup,
} from "./local-mcp-statistics-types.js";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
const day = 86400000,
  toolPattern = /^[a-z][a-z0-9_]{0,63}$/u,
  identityPattern = /^[A-Za-z0-9_-]{1,128}$/u,
  productionActor = /^(?:unknown|actor-[a-f0-9]{64})$/u,
  productionClient = /^(?:unknown|client-[a-f0-9]{64})$/u,
  maxRows = 100000;
type StatisticsTable =
  "arr_mcp_daily_statistics" | "arr_production_mcp_daily_statistics";
const bounded = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
/** Fixed identifiers from verified callback dispatch only. Never accept or
 * persist messages, token contents, resource IDs, input/output or errors. */
export function recordMcpToolObservationUnderLease(
  file: string,
  input: McpToolObservation,
): boolean {
  return recordObservation(file, input, "arr_mcp_daily_statistics");
}
/** Production records only already pseudonymized actor/client identifiers. The
 * dedicated table is never populated by the local fixture writer. */
export function recordProductionMcpToolObservationUnderLease(
  file: string,
  input: McpToolObservation,
): boolean {
  return recordObservation(file, input, "arr_production_mcp_daily_statistics");
}
function recordObservation(
  file: string,
  input: McpToolObservation,
  table: StatisticsTable,
): boolean {
  const now = Date.now(),
    production = table === "arr_production_mcp_daily_statistics";
  if (
    !input ||
    Object.keys(input).length !== 5 ||
    typeof input.tool !== "string" ||
    !toolPattern.test(input.tool) ||
    typeof input.actor !== "string" ||
    !(production ? productionActor : identityPattern).test(input.actor) ||
    typeof input.client !== "string" ||
    !(production ? productionClient : identityPattern).test(input.client) ||
    !["success", "error"].includes(input.outcome) ||
    !bounded(input.latencyMs) ||
    input.latencyMs > 600000 ||
    !bounded(now)
  )
    return false;
  const start = Math.floor(now / day) * day,
    date = new Date(now),
    lastTargetDay = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 23, 0),
    ).getUTCDate();
  const cutoff = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth() - 24,
    Math.min(date.getUTCDate(), lastTargetDay),
  );
  return write(file, (db) => {
    db.prepare(`DELETE FROM ${table} WHERE day_start_ms<?`).run(cutoff);
    const exists = db
      .prepare(
        `SELECT calls FROM ${table} WHERE day_start_ms=? AND tool=? AND actor=? AND client=?`,
      )
      .get(start, input.tool, input.actor, input.client);
    if (
      (exists && Number(exists.calls) >= 100000) ||
      (!exists &&
        Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n) >=
          maxRows)
    )
      return false;
    return (
      db
        .prepare(
          `INSERT INTO ${table}(day_start_ms,tool,actor,client,calls,errors,latency_total_ms,latency_min_ms,latency_max_ms)
      VALUES(?,?,?,?,1,?,?,?,?)
      ON CONFLICT(day_start_ms,tool,actor,client) DO UPDATE SET calls=calls+1,errors=errors+excluded.errors,
      latency_total_ms=latency_total_ms+excluded.latency_total_ms,latency_min_ms=min(latency_min_ms,excluded.latency_min_ms),latency_max_ms=max(latency_max_ms,excluded.latency_max_ms)`,
        )
        .run(
          start,
          input.tool,
          input.actor,
          input.client,
          input.outcome === "error" ? 1 : 0,
          input.latencyMs,
          input.latencyMs,
          input.latencyMs,
        ).changes === 1
    );
  });
}
function summary(
  r: Record<string, SQLOutputValue> | undefined,
): McpStatSummary {
  const calls = Number(r?.calls ?? 0),
    errors = Number(r?.errors ?? 0),
    latencyTotalMs = Number(r?.total ?? 0);
  const latencyMinMs =
      r?.minimum === null || r?.minimum === undefined
        ? null
        : Number(r.minimum),
    latencyMaxMs =
      r?.maximum === null || r?.maximum === undefined
        ? null
        : Number(r.maximum);
  if (
    ![calls, errors, latencyTotalMs].every(bounded) ||
    errors > calls ||
    (calls === 0
      ? errors !== 0 ||
        latencyTotalMs !== 0 ||
        latencyMinMs !== null ||
        latencyMaxMs !== null
      : !(
          bounded(latencyMinMs) &&
          bounded(latencyMaxMs) &&
          latencyMinMs <= latencyMaxMs &&
          latencyTotalMs >= latencyMinMs * calls &&
          latencyTotalMs <= latencyMaxMs * calls
        ))
  )
    throw Error("MCP_STATISTICS_INVALID");
  return {
    calls,
    errors,
    latencyTotalMs,
    latencyMinMs,
    latencyMaxMs,
    latencyMeanMs: calls === 0 ? null : latencyTotalMs / calls,
  };
}
export function readLocalMcpStatisticsUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  days: McpStatisticsDays,
  mode?: "production",
): LocalMcpStatistics | null {
  if (
    typeof actor !== "string" ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32 ||
    ![1, 7, 30, 365].includes(days)
  )
    return null;
  return read(file, (db) => {
    const now = Date.now();
    if (!signedInAdministrator(db, actor, digest, now)) return null;
    return readStatistics(
      db,
      now,
      days,
      mode === "production"
        ? "arr_production_mcp_daily_statistics"
        : "arr_mcp_daily_statistics",
    );
  });
}
/** Internal production projection. Call only after exact administrative grant
 * and MFA authority have been checked within this same SQLite transaction. */
export function readAuthorizedProductionMcpStatistics(
  db: DatabaseSync,
  now: number,
  days: McpStatisticsDays,
): LocalMcpStatistics | null {
  if (!Number.isSafeInteger(now) || now <= 0 || ![1, 7, 30, 365].includes(days))
    return null;
  return readStatistics(db, now, days, "arr_production_mcp_daily_statistics");
}
function readStatistics(
  db: DatabaseSync,
  now: number,
  days: McpStatisticsDays,
  table: StatisticsTable,
): LocalMcpStatistics {
  const from = Math.floor(now / day) * day - (days - 1) * day;
  const projection =
    "sum(calls) AS calls,sum(errors) AS errors,sum(latency_total_ms) AS total,min(latency_min_ms) AS minimum,max(latency_max_ms) AS maximum";
  const where = `FROM ${table} WHERE day_start_ms>=? AND day_start_ms<=?`;
  const total = summary(
    db.prepare("SELECT " + projection + " " + where).get(from, now),
  );
  function group(col: "tool" | "actor" | "client") {
    const rows = db
      .prepare(
        "SELECT " +
          col +
          " AS key," +
          projection +
          " " +
          where +
          " GROUP BY " +
          col +
          " ORDER BY calls DESC,key LIMIT 101",
      )
      .all(from, now);
    const groups: McpStatGroup[] = rows.slice(0, 100).map((row) => {
      if (
        typeof row.key !== "string" ||
        !(
          col === "tool"
            ? toolPattern
            : table === "arr_production_mcp_daily_statistics"
              ? col === "actor"
                ? productionActor
                : productionClient
              : identityPattern
        ).test(row.key)
      )
        throw Error("MCP_STAT_GROUP");
      return { key: row.key, ...summary(row) };
    });
    return { groups, truncated: rows.length > 100 };
  }
  const tools = group("tool"),
    actors = group("actor"),
    clients = group("client");
  return {
    basis: "executed-tool-callbacks-only",
    fromMs: from,
    toMs: now,
    days,
    summary: total,
    tools: tools.groups,
    actors: actors.groups,
    clients: clients.groups,
    truncated: {
      tools: tools.truncated,
      actors: actors.truncated,
      clients: clients.truncated,
    },
  };
}
