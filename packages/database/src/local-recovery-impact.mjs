import { DatabaseSync } from "node:sqlite";

// Only these hard-coded, schema-verified records are reset. The preview
// counts the same rows that restoration changes, without exposing identities.
const changes = [
  ["sessionsInvalidated", "web_sessions", "", "DELETE FROM web_sessions"],
  [
    "grantsRemoved",
    "arr_instance_grants",
    "",
    "DELETE FROM arr_instance_grants",
  ],
  [
    "sourcesDisabled",
    "arr_instances",
    "WHERE is_enabled <> 0",
    "UPDATE arr_instances SET is_enabled = 0",
  ],
  [
    "monitoringRulesSuspended",
    "monitoring_rule_intents",
    "WHERE status = 'scheduled'",
    "UPDATE monitoring_rule_intents SET status = 'suspended', suspension_reason = 'restored'",
  ],
  [
    "pendingFactorsDiscarded",
    "totp_factors",
    "WHERE confirmed_at_ms IS NULL",
    "DELETE FROM totp_factors",
  ],
  [
    "bootstrapTokensCleared",
    "bootstrap_state",
    "WHERE completed_at_ms IS NULL AND token_digest IS NOT NULL",
    "UPDATE bootstrap_state SET token_digest = NULL, expires_at_ms = NULL",
  ],
];

export function resetRestoredAccess(file, now = Date.now) {
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema = OFF; BEGIN IMMEDIATE");
    if (
      db
        .prepare(
          "SELECT 1 FROM monitoring_rule_intents WHERE status = 'scheduled' LIMIT 1",
        )
        .get()
    ) {
      const observedAt = now();
      if (
        !Number.isSafeInteger(observedAt) ||
        observedAt < 1 ||
        observedAt > 8_640_000_000_000_000
      )
        throw Object.assign(new Error("RECOVERY_MONITORING_CLOCK_INVALID"), {
          code: "RECOVERY_MONITORING_CLOCK_INVALID",
        });
      db.prepare(
        `INSERT INTO monitoring_rule_suspension_events (rule_id, observed_at_ms, reason)
                  SELECT id, ?, 'restored' FROM monitoring_rule_intents WHERE status = 'scheduled'`,
      ).run(observedAt);
    }
    for (const [, , where, statement] of changes)
      db.exec(statement + " " + where);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

export function previewRestoreImpact(file, archive, format, installationKey) {
  const db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema = OFF; BEGIN");
    const count = (table, where = "") =>
      db.prepare("SELECT count(*) AS n FROM " + table + " " + where).get().n;
    return {
      status: "archive-verified",
      archive,
      format,
      installationKey,
      preserved: {
        accounts: count("user_accounts"),
        confirmedFactors: count(
          "totp_factors",
          "WHERE confirmed_at_ms IS NOT NULL",
        ),
      },
      reset: Object.fromEntries(
        changes.map(([name, table, where]) => [name, count(table, where)]),
      ),
    };
  } finally {
    db.close();
  }
}
