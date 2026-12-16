import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";

function readIntent(file, ruleId) {
  const db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema = OFF; PRAGMA busy_timeout = 500; BEGIN");
    const row = db
      .prepare(
        `
        SELECT r.status, r.suspension_reason, r.due_at_ms, r.creator_id,
               r.instance_id, r.item_ref, r.initial_monitored, r.desired_monitored,
               u.is_active, role.key AS builtin_role, a.is_enabled, a.kind, g.level
        FROM monitoring_rule_intents AS r
        LEFT JOIN user_accounts AS u ON u.id = r.creator_id
        LEFT JOIN roles AS role ON role.key = u.role_key AND role.is_builtin = 1
        LEFT JOIN arr_instances AS a ON a.id = r.instance_id
        LEFT JOIN arr_instance_grants AS g
          ON g.user_id = r.creator_id AND g.instance_id = r.instance_id
        WHERE r.id = ?
      `,
      )
      .get(ruleId);
    if (!row) return null;
    const condition = readStoredMonitoringCondition(db, ruleId, row.kind);
    return condition ? { ...row, condition } : row;
  } finally {
    db.close();
  }
}

/** Reads only the saved shape within the caller's authorized SQLite snapshot. */
export function readStoredMonitoringCondition(db, ruleId, kind) {
  const condition = db
    .prepare(
      "SELECT mode FROM monitoring_rule_episode_conditions WHERE rule_id = ?",
    )
    .get(ruleId);
  if (!condition) return undefined;
  if (
    kind !== "sonarr" ||
    !["files-present", "profile-cutoff"].includes(condition.mode)
  )
    return { state: "unavailable" };
  const rows = db
    .prepare(
      "SELECT season, episode FROM monitoring_rule_episode_positions WHERE rule_id = ? ORDER BY ordinal LIMIT 21",
    )
    .all(ruleId);
  const positions = rows.map(({ season, episode }) => ({ season, episode }));
  if (
    positions.length < 1 ||
    positions.length > 20 ||
    positions.some(
      ({ season, episode }) =>
        !Number.isInteger(season) ||
        season < 0 ||
        season > 9999 ||
        !Number.isInteger(episode) ||
        episode < 1 ||
        episode > 9999,
    ) ||
    new Set(positions.map(({ season, episode }) => `${season}:${episode}`))
      .size !== positions.length
  )
    return { state: "unavailable" };
  return { state: "recorded", mode: condition.mode, positions };
}

function localDecision(row, nowMs) {
  if (!row) return "not-found";
  if (row.status === "suspended") return "suspended";
  if (row.status !== "scheduled") return "not-scheduled";
  if (row.due_at_ms > nowMs) return "not-due";
  if (row.is_active !== 1) return "creator-unavailable";
  if (
    !["administrator", "user"].includes(row.builtin_role) ||
    row.level !== "write"
  )
    return "write-access-not-recorded";
  if (row.is_enabled !== 1 || !["sonarr", "radarr"].includes(row.kind))
    return "source-unavailable";
  if (row.condition?.state === "unavailable") return "condition-invalid";
  return null;
}

function conditionDecision(condition, episodes) {
  if (
    !Array.isArray(episodes) ||
    episodes.length !== condition.positions.length
  )
    return "condition-unverified";

  const selected = new Set(
    condition.positions.map(({ season, episode }) => `${season}:${episode}`),
  );
  let missing = false;
  let belowCutoff = false;
  let unknownQuality = false;
  for (const row of episodes) {
    if (
      !Number.isInteger(row?.season) ||
      !Number.isInteger(row?.episode) ||
      !selected.delete(`${row.season}:${row.episode}`) ||
      !["missing", "present", "below-cutoff", "at-cutoff"].includes(row.state)
    )
      return "condition-unverified";
    missing ||= row.state === "missing";
    belowCutoff ||= row.state === "below-cutoff";
    unknownQuality ||= row.state === "present";
  }
  if (missing) return "waiting-for-files";
  if (condition.mode === "profile-cutoff") {
    if (unknownQuality) return "condition-unverified";
    if (belowCutoff) return "waiting-for-quality";
  }
  return "condition-matches-at-review";
}

/**
 * Consultative rehearsal only. Wrappers must own the verified DB lease and supply
 * an isolated, trusted fixture observer, not client JSON or a live Arr endpoint.
 * Opens fresh read-only snapshots, with no transaction held during observation.
 * This is neither an execution authorization nor a lock for a future write.
 */
export async function rehearseMonitoringRule(
  file,
  ruleId,
  nowMs,
  observeFixture,
) {
  if (
    typeof ruleId !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(ruleId) ||
    !Number.isSafeInteger(nowMs) ||
    nowMs < 1 ||
    nowMs > 8_640_000_000_000_000 ||
    typeof observeFixture !== "function"
  )
    throw new TypeError("Invalid monitoring rehearsal input");

  const result = (state) => ({
    state,
    mode: "rehearsal",
    execution: "not-attempted",
  });
  const first = readIntent(file, ruleId);
  const local = localDecision(first, nowMs);
  if (local) return result(local);
  const target = Object.freeze({
    instanceId: first.instance_id,
    itemRef: first.item_ref,
    kind: first.kind,
  });

  let observed;
  let evaluated;
  try {
    const evidence = await observeFixture(target);
    if (
      evidence?.instanceId === target.instanceId &&
      evidence?.itemRef === target.itemRef &&
      evidence?.kind === target.kind &&
      typeof evidence?.monitored === "boolean"
    ) {
      if (first.condition)
        evaluated = conditionDecision(first.condition, evidence.episodes);
      observed = evidence.monitored;
    }
  } catch {
    // Fixture failure and missing evidence never count as a matching observation.
  }

  const latest = readIntent(file, ruleId);
  const changedDecision = localDecision(latest, nowMs);
  if (changedDecision) return result(changedDecision);
  if (!isDeepStrictEqual(first, latest)) return result("intent-changed");
  if (observed === undefined) return result("observation-unverified");
  if (observed !== (latest.initial_monitored === 1))
    return result("external-conflict");
  if (latest.initial_monitored === latest.desired_monitored)
    return result("no-change");
  return result(evaluated ?? "matches-at-review");
}
