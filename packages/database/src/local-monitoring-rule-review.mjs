import { lstat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { rehearseMonitoringRule } from "./monitoring-rule-eligibility.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

async function requireRegular(file) {
  const stat = await lstat(file).catch(() => null);
  if (!stat?.isFile() || stat.nlink !== 1)
    fail("RECOVERY_MONITORING_DATABASE_UNAVAILABLE");
}

async function withVerifiedRuleDatabase(file, id, callback) {
  if (
    typeof id !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(id) ||
    /\s/u.test(id)
  )
    fail("RECOVERY_MONITORING_RULE_ID");
  if (typeof file !== "string" || !isAbsolute(file) || resolve(file) !== file)
    fail("RECOVERY_MONITORING_DATABASE_UNAVAILABLE");
  await requireRegular(file);
  return withDatabaseMaintenance(file, async (locked) => {
    if (locked !== file) fail("RECOVERY_MONITORING_DATABASE_UNAVAILABLE");
    await requireRegular(file);
    for (const suffix of ["-wal", "-shm", "-journal"]) {
      const companion = file + suffix;
      try {
        const stat = await lstat(companion);
        if (!stat.isFile() || stat.nlink !== 1)
          fail("RECOVERY_MONITORING_DATABASE_UNAVAILABLE");
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
      }
    }
    assertDatabaseSchema(file);
    return callback(file);
  });
}

/** Maintenance-only local evidence for one explicitly identified rule. */
export async function reviewLocalMonitoringRule(file, id) {
  return withVerifiedRuleDatabase(file, id, (verified) => {
    const db = new DatabaseSync(verified, {
      readOnly: true,
      allowExtension: false,
    });
    try {
      db.exec("PRAGMA trusted_schema = OFF; BEGIN");
      const row = db
        .prepare(
          `
        SELECT r.status, r.suspension_reason, r.due_at_ms, (SELECT e.observed_at_ms FROM monitoring_rule_suspension_events AS e
                 WHERE e.rule_id = r.id AND e.reason = r.suspension_reason
                 ORDER BY e.id DESC LIMIT 1) AS suspended_at_ms, r.initial_monitored,
               r.desired_monitored, u.is_active, a.is_enabled, g.level
        FROM monitoring_rule_intents AS r
        LEFT JOIN user_accounts AS u ON u.id = r.creator_id
        LEFT JOIN arr_instances AS a ON a.id = r.instance_id
        LEFT JOIN arr_instance_grants AS g
          ON g.user_id = r.creator_id AND g.instance_id = r.instance_id
        WHERE r.id = ?
      `,
        )
        .get(id);
      if (!row) return { status: "not-found", mode: "read-only" };
      return {
        status: row.status,
        reason: row.suspension_reason,
        dueAt: new Date(row.due_at_ms).toISOString(),
        suspensionObservedAt:
          row.suspended_at_ms === null
            ? null
            : new Date(row.suspended_at_ms).toISOString(),

        initialMonitored: row.initial_monitored === 1,
        desiredMonitored: row.desired_monitored === 1,
        creator:
          row.is_active === null
            ? "missing"
            : row.is_active === 1
              ? "active"
              : "inactive",
        source:
          row.is_enabled === null
            ? "missing"
            : row.is_enabled === 1
              ? "enabled"
              : "disabled",
        localGrant:
          row.level === "write"
            ? "write-recorded"
            : row.level === "read"
              ? "read-only-recorded"
              : "not-recorded",
        externalState: "not-checked",
        mode: "read-only",
      };
    } finally {
      db.close();
    }
  });
}

function parseEpisodeHypotheses(values) {
  if (!Array.isArray(values) || values.length > 20)
    fail("RECOVERY_MONITORING_SCENARIO");
  const seen = new Set();
  return values.map((value) => {
    const match =
      typeof value === "string" &&
      /^(0|[1-9][0-9]{0,3}):([1-9][0-9]{0,3})=(missing|present|below-cutoff|at-cutoff)$/u.exec(
        value,
      );
    if (!match || match[0] !== value) fail("RECOVERY_MONITORING_SCENARIO");
    const [, season, episode, state] = match;
    const key = season + ":" + episode;
    if (seen.has(key)) fail("RECOVERY_MONITORING_SCENARIO");
    seen.add(key);
    return { season: Number(season), episode: Number(episode), state };
  });
}

/** Evaluate a hypothetical flag on an explicitly selected offline test rule. */
export async function rehearseLocalMonitoringRule(
  file,
  id,
  scenarioAt,
  assumedState,
  assumedEpisodes = [],
) {
  const nowMs =
    typeof scenarioAt === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u.test(scenarioAt)
      ? Date.parse(scenarioAt)
      : NaN;
  if (
    !Number.isSafeInteger(nowMs) ||
    nowMs < 1 ||
    new Date(nowMs).toISOString() !== scenarioAt.replace("Z", ".000Z") ||
    !["monitored", "unmonitored", "unknown"].includes(assumedState)
  )
    fail("RECOVERY_MONITORING_SCENARIO");

  const episodes = parseEpisodeHypotheses(assumedEpisodes);
  return withVerifiedRuleDatabase(file, id, async (verified) => {
    const report = await rehearseMonitoringRule(
      verified,
      id,
      nowMs,
      (target) =>
        assumedState === "unknown"
          ? null
          : { ...target, monitored: assumedState === "monitored", episodes },
    );
    return {
      ...report,
      scenarioAt: new Date(nowMs).toISOString(),
      assumedState,
      externalState: "not-checked",
    };
  });
}
