import { DatabaseSync } from "node:sqlite";
import { readStoredMonitoringCondition } from "./monitoring-rule-eligibility.mjs";

const visibleSuspensions = `
        SELECT r.id, r.suspension_reason, r.due_at_ms, (SELECT e.observed_at_ms FROM monitoring_rule_suspension_events AS e
                 WHERE e.rule_id = r.id AND e.reason = r.suspension_reason
                 ORDER BY e.id DESC LIMIT 1) AS suspended_at_ms, r.initial_monitored,
               r.desired_monitored, a.is_enabled, a.kind, g.level
        FROM monitoring_rule_intents AS r
        JOIN user_accounts AS u ON u.id = r.creator_id AND u.is_active = 1
        JOIN roles AS role ON role.key = u.role_key AND role.is_builtin = 1
        JOIN arr_instances AS a ON a.id = r.instance_id
        JOIN arr_instance_grants AS g
          ON g.user_id = u.id AND g.instance_id = a.id
        WHERE u.id = ? AND r.status = 'suspended'
          AND role.key IN ('administrator', 'user', 'observer')
          AND g.level IN ('read', 'write')
`;

function toReview(row) {
  return {
    state: "suspended",
    reason: row.suspension_reason,
    dueAt: new Date(row.due_at_ms).toISOString(),
    suspensionObservedAt:
      row.suspended_at_ms === null
        ? null
        : new Date(row.suspended_at_ms).toISOString(),
    initialMonitored: row.initial_monitored === 1,
    desiredMonitored: row.desired_monitored === 1,
    source: row.is_enabled === 1 ? "enabled" : "disabled",
    access: row.level === "write" ? "write-recorded" : "read-only-recorded",
    externalState: "not-checked",
  };
}

/** Read one redacted suspension under the server's verified startup lease.
 * The application must authenticate the caller and check its channel scope.
 * Missing rules, non-owners, and revoked source rights are indistinguishable. */
export function readPrivateMonitoringRuleUnderLease(
  file,
  subjectId,
  ruleId,
  sourceId,
) {
  const db = new DatabaseSync(file, {
    readOnly: true,
    allowExtension: false,
  });
  try {
    db.exec("PRAGMA trusted_schema = OFF; PRAGMA busy_timeout = 500; BEGIN");
    const row = db
      .prepare(
        `
        ${visibleSuspensions}
          AND r.id = ? AND (? IS NULL OR a.id = ?)
      `,
      )
      .get(subjectId, ruleId, sourceId ?? null, sourceId ?? null);
    if (!row) return { state: "not-visible" };
    const condition = readStoredMonitoringCondition(db, row.id, row.kind);
    return { ...toReview(row), ...(condition ? { condition } : {}) };
  } finally {
    db.close();
  }
}

/** Source-specific inventory under the same owner/current-grant snapshot as review. */
export function listPrivateMonitoringRulesUnderLease(
  file,
  subjectId,
  sourceId,
  after,
) {
  const db = new DatabaseSync(file, {
    readOnly: true,
    allowExtension: false,
  });
  try {
    db.exec("PRAGMA trusted_schema = OFF; PRAGMA busy_timeout = 500");
    const rows = db
      .prepare(
        `${visibleSuspensions}
          AND a.id = ?
          AND r.id GLOB '[a-zA-Z0-9]*'
          AND r.id NOT GLOB '*[^a-zA-Z0-9._:-]*'
          AND (? IS NULL OR (r.due_at_ms, r.id) > (?, ?))
        ORDER BY r.due_at_ms, r.id
        LIMIT 21
      `,
      )
      .all(
        subjectId,
        sourceId,
        after?.dueMs ?? null,
        after?.dueMs ?? null,
        after?.ruleId ?? null,
      );
    const last = rows.length > 20 ? rows[19] : undefined;
    return {
      state: "listed",
      next: last ? { dueMs: last.due_at_ms, ruleId: last.id } : null,
      rules: rows
        .slice(0, 20)
        .map((row) => ({ ruleId: row.id, ...toReview(row) })),
    };
  } finally {
    db.close();
  }
}
