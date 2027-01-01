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

function hasCommandLedger(db) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE name='arr_command_ledger_state' AND type='table'",
    )
    .get();
}
function quarantineCommands(db, now) {
  if (!hasCommandLedger(db)) return;
  const count = db
    .prepare(
      "SELECT count(*) AS n FROM arr_command_intents WHERE state IN ('reserved','dispatching')",
    )
    .get().n;
  if (count > 0) {
    const t = now();
    if (!Number.isSafeInteger(t) || t < 1 || t > 8_640_000_000_000_000)
      throw Object.assign(new Error("RECOVERY_COMMAND_CLOCK_INVALID"), {
        code: "RECOVERY_COMMAND_CLOCK_INVALID",
      });
    db.prepare(
      `INSERT INTO arr_command_events (command_id,observed_at_ms,state,reason,origin)
      SELECT id,?,'outcome-unknown','restored-uncertain','system' FROM arr_command_intents WHERE state IN ('reserved','dispatching')`,
    ).run(t);
    db.prepare(
      "UPDATE arr_command_intents SET state='outcome-unknown',reason='restored-uncertain',updated_at_ms=? WHERE state IN ('reserved','dispatching')",
    ).run(t);
  }
  db.exec(
    "UPDATE arr_command_ledger_state SET write_hold=1,hold_reason='restored' WHERE id=1",
  );
}

function hasScheduler(db) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE name='arr_scheduled_search_rules' AND type='table'",
    )
    .get();
}
function quarantineScheduler(db, now) {
  if (!hasScheduler(db)) return;
  const count = db
    .prepare(
      "SELECT count(*) AS n FROM arr_scheduled_search_rules WHERE status IN ('enabled','suspended') AND reason<>'restored'",
    )
    .get().n;
  const active = db
    .prepare(
      "SELECT count(*) AS n FROM arr_scheduled_search_runs WHERE state='claimed'",
    )
    .get().n;
  if (!count && !active) return;
  const t = now();
  if (!Number.isSafeInteger(t) || t < 1 || t > 8_640_000_000_000_000)
    throw Object.assign(new Error("RECOVERY_SCHEDULER_CLOCK_INVALID"), {
      code: "RECOVERY_SCHEDULER_CLOCK_INVALID",
    });
  db.prepare(
    `INSERT INTO arr_scheduled_search_rule_events(rule_id,observed_at_ms,status,reason,origin)
    SELECT id,?,'suspended','restored','system' FROM arr_scheduled_search_rules WHERE status IN ('enabled','suspended') AND reason<>'restored'`,
  ).run(t);
  db.prepare(
    "UPDATE arr_scheduled_search_rules SET status='suspended',reason='restored',next_run_ms=NULL,updated_at_ms=? WHERE status IN ('enabled','suspended') AND reason<>'restored'",
  ).run(t);
  db.prepare(
    "UPDATE arr_scheduled_search_runs SET state='uncertain',reason='restored',finished_at_ms=? WHERE state='claimed'",
  ).run(t);
}

function quarantineQualityGoalSchedules(db) {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE name='library_quality_goal_schedules' AND type='table'",
      )
      .get()
  )
    return;
  db.exec(
    "UPDATE library_quality_goal_schedules SET status='suspended',reason='restored',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL WHERE status IN ('enabled','suspended')",
  );
}

function quarantineMonitoringAutomations(db, now) {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE name='arr_monitoring_automation_rules' AND type='table'",
      )
      .get()
  )
    return;
  const count = db
    .prepare(
      "SELECT count(*) AS n FROM arr_monitoring_automation_rules WHERE status='scheduled'",
    )
    .get().n;
  if (
    !count &&
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE name='arr_monitoring_automation_runs' AND type='table'",
      )
      .get()
  )
    return;
  const t = now();
  if (!Number.isSafeInteger(t) || t < 1 || t > 8640000000000000)
    throw Error("RECOVERY_MONITORING_AUTOMATION_CLOCK_INVALID");
  db.prepare(
    "UPDATE arr_monitoring_automation_rules SET status='suspended',reason='restored',next_check_ms=NULL,updated_at_ms=max(updated_at_ms,?) WHERE status='scheduled'",
  ).run(t);
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE name='arr_monitoring_automation_runs' AND type='table'",
      )
      .get()
  ) {
    // Native ledgers were quarantined before this point. No claimed child
    // survives restore; no-child claims also require a new explicit review.
    db.prepare(
      `UPDATE arr_monitoring_automation_runs SET state=CASE WHEN child_id IS NULL THEN 'suspended' ELSE 'unknown' END,
      reason='restored',finished_at_ms=max(claimed_at_ms,?) WHERE state='claimed'`,
    ).run(t);
  }
}

function hasHealth(db) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE name='arr_health_trackers' AND type='table'",
    )
    .get();
}
function hasHealthAlerts(db) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE name='arr_health_alerts' AND type='table'",
    )
    .get();
}
function hasDownloadIncidents(db) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE name='arr_download_incidents' AND type='table'",
    )
    .get();
}
function hasTransferConditionEpisodes(db) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE name='arr_transfer_condition_episodes' AND type='table'",
    )
    .get();
}
function quarantineHealth(db, now) {
  if (!hasHealth(db)) return;
  const t = now();
  if (!Number.isSafeInteger(t) || t < 1)
    throw Error("RECOVERY_HEALTH_CLOCK_INVALID");
  // An archive cannot establish that an old outage resolved. Preserve evidence
  // and terminate its observation history explicitly, not as recovery.
  db.prepare(
    "UPDATE arr_health_incidents SET closed_at_ms=max(opened_at_ms,?),resolution='restored' WHERE closed_at_ms IS NULL",
  ).run(t);
  db.exec("DELETE FROM arr_health_trackers");
  if (hasDownloadIncidents(db))
    db.prepare(
      "UPDATE arr_download_incidents SET closed_at_ms=max(last_seen_ms,?),resolution='restored' WHERE closed_at_ms IS NULL",
    ).run(t);
  if (hasTransferConditionEpisodes(db))
    db.prepare(
      "UPDATE arr_transfer_condition_episodes SET closed_at_ms=max(last_seen_ms,?),resolution='restored' WHERE closed_at_ms IS NULL",
    ).run(t);
  if (hasHealthAlerts(db)) {
    db.prepare(
      `INSERT INTO arr_health_alert_events(alert_id,observed_at_ms,kind)
      SELECT id,max(last_seen_ms,?),'interrupted' FROM arr_health_alerts WHERE closed_at_ms IS NULL`,
    ).run(t);
    db.prepare(
      "UPDATE arr_health_alerts SET closed_at_ms=max(last_seen_ms,?),resolution='restored' WHERE closed_at_ms IS NULL",
    ).run(t);
  }
}
function hasNotificationDelivery(db) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE name='arr_notification_delivery_routes' AND type='table'",
    )
    .get();
}
function hasCalendarNotifications(db) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE name='arr_calendar_notification_preferences' AND type='table'",
    )
    .get();
}
function quarantineCalendarNotifications(db, now) {
  if (!hasCalendarNotifications(db)) return;
  const t = now();
  if (!Number.isSafeInteger(t) || t < 1)
    throw Error("RECOVERY_CALENDAR_CLOCK_INVALID");
  db.prepare(
    "UPDATE arr_calendar_notification_preferences SET mode='none',updated_at_ms=max(updated_at_ms,?) WHERE channel<>'internal' AND mode<>'none'",
  ).run(t);
  db.prepare(
    "UPDATE arr_calendar_scan_state SET status='unavailable',observed_at_ms=max(observed_at_ms,?),row_count=NULL WHERE status='claimed'",
  ).run(t);
}
function quarantineNotificationDelivery(db, now) {
  if (!hasNotificationDelivery(db)) return;
  const t = now();
  if (!Number.isSafeInteger(t) || t < 1)
    throw Error("RECOVERY_NOTIFICATION_CLOCK_INVALID");
  db.exec("UPDATE arr_notification_delivery_routes SET enabled=0");
  db.prepare(
    "UPDATE arr_notification_deliveries SET state='cancelled',reason='restored',claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE state IN ('pending','reserved')",
  ).run(t);
  db.prepare(
    "UPDATE arr_notification_deliveries SET state='unknown',reason='restored',claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE state='dispatching'",
  ).run(t);
}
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
    // A restored backup must never resurrect an old calendar bearer token.
    // Grant deletion also cascades, but clear capabilities explicitly before
    // reconstructing drafts so restored access fails even on older SQLite paths.
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_calendar_subscriptions' AND type='table'",
        )
        .get()
    )
      db.exec("DELETE FROM arr_calendar_subscriptions");
    // A backup may predate issuance cancellation or redemption. Never revive
    // an invitation bearer, even if its issuing administrator still matches.
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='offline_account_invitations' AND type='table'",
        )
        .get()
    )
      db.exec("DELETE FROM offline_account_invitations");
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='password_reset_links' AND type='table'",
        )
        .get()
    )
      db.exec("DELETE FROM password_reset_links");
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='account_recovery_codes' AND type='table'",
        )
        .get()
    )
      db.exec("DELETE FROM account_recovery_codes");

    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='account_passkey_credentials' AND type='table'",
        )
        .get()
    )
      db.exec("DELETE FROM account_passkey_credentials");
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='account_passkey_handles' AND type='table'",
        )
        .get()
    )
      db.exec("DELETE FROM account_passkey_handles");
    // Restoring a backup is never allowed to resurrect OAuth credentials,
    // authorization codes, client registrations or the old binding epoch.
    for (const name of [
      "oauth_production_read_sources",
      "oauth_production_read_grants",
      "oauth_read_consent_sources",
      "oauth_read_consents",
      "oauth_provider_state",
      "oauth_provider_revocations",
      "oauth_provider_binding",
    ]) {
      if (
        db
          .prepare("SELECT 1 FROM sqlite_schema WHERE name=? AND type='table'")
          .get(name)
      )
        db.exec("DELETE FROM " + name);
    }
    quarantineCommands(db, now);
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_movie_addition_intents' AND type='table'",
        )
        .get()
    ) {
      const pending = db
        .prepare(
          "SELECT 1 FROM arr_movie_addition_intents WHERE state IN ('reserved','dispatching') LIMIT 1",
        )
        .get();
      if (pending) {
        const t = now();
        if (!Number.isSafeInteger(t) || t < 1)
          throw Error("RECOVERY_MOVIE_ADDITION_CLOCK_INVALID");
        db.prepare(
          "UPDATE arr_movie_addition_intents SET state='outcome-unknown',reason='restored-uncertain',claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE state IN ('reserved','dispatching')",
        ).run(t);
      }
      db.exec("DELETE FROM arr_movie_addition_grants");
    }
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_series_addition_intents' AND type='table'",
        )
        .get()
    ) {
      const pending = db
        .prepare(
          "SELECT 1 FROM arr_series_addition_intents WHERE state IN ('reserved','dispatching') LIMIT 1",
        )
        .get();
      if (pending) {
        const t = now();
        if (!Number.isSafeInteger(t) || t < 1)
          throw Error("RECOVERY_SERIES_ADDITION_CLOCK_INVALID");
        db.prepare(
          "UPDATE arr_series_addition_intents SET state='outcome-unknown',reason='restored-uncertain',claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE state IN ('reserved','dispatching')",
        ).run(t);
      }
      db.exec("DELETE FROM arr_series_addition_grants");
    }
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_episode_monitoring_intents' AND type='table'",
        )
        .get()
    ) {
      const pending = db
        .prepare(
          "SELECT 1 FROM arr_episode_monitoring_intents WHERE state IN ('reserved','dispatching','reported') LIMIT 1",
        )
        .get();
      if (pending) {
        const t = now();
        if (!Number.isSafeInteger(t) || t < 1)
          throw Error("RECOVERY_EPISODE_MONITORING_CLOCK_INVALID");
        db.prepare(
          `UPDATE arr_episode_monitoring_intents SET state=CASE WHEN dispatched_at_ms IS NULL THEN 'refused' ELSE 'outcome-unknown' END,
          reason=CASE WHEN dispatched_at_ms IS NULL THEN 'interrupted-before-dispatch' ELSE 'restored-uncertain' END,
          claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE state IN ('reserved','dispatching','reported')`,
        ).run(t);
      }
      db.exec("DELETE FROM arr_episode_monitoring_grants");
    }
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_movie_monitoring_intents' AND type='table'",
        )
        .get()
    ) {
      const pending = db
        .prepare(
          "SELECT 1 FROM arr_movie_monitoring_intents WHERE state IN ('reserved','dispatching','reported') LIMIT 1",
        )
        .get();
      if (pending) {
        const t = now();
        if (!Number.isSafeInteger(t) || t < 1)
          throw Error("RECOVERY_MOVIE_MONITORING_CLOCK_INVALID");
        db.prepare(
          `UPDATE arr_movie_monitoring_intents SET state=CASE WHEN dispatched_at_ms IS NULL THEN 'refused' ELSE 'outcome-unknown' END,
          reason=CASE WHEN dispatched_at_ms IS NULL THEN 'interrupted-before-dispatch' ELSE 'restored-uncertain' END,
          claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE state IN ('reserved','dispatching','reported')`,
        ).run(t);
      }
      db.exec("DELETE FROM arr_movie_monitoring_grants");
    }
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_series_policy_intents' AND type='table'",
        )
        .get()
    ) {
      const pending = db
        .prepare(
          "SELECT 1 FROM arr_series_policy_intents WHERE state IN ('reserved','dispatching','reported') LIMIT 1",
        )
        .get();
      if (pending) {
        const t = now();
        if (!Number.isSafeInteger(t) || t < 1)
          throw Error("RECOVERY_SERIES_POLICY_CLOCK_INVALID");
        db.prepare(
          `UPDATE arr_series_policy_intents SET state=CASE WHEN dispatched_at_ms IS NULL THEN 'refused' ELSE 'outcome-unknown' END,
          reason=CASE WHEN dispatched_at_ms IS NULL THEN 'interrupted-before-dispatch' ELSE 'restored-uncertain' END,
          claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE state IN ('reserved','dispatching','reported')`,
        ).run(t);
      }
      db.exec("DELETE FROM arr_series_policy_grants");
    }
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_season_policy_intents' AND type='table'",
        )
        .get()
    ) {
      const pending = db
        .prepare(
          "SELECT 1 FROM arr_season_policy_intents WHERE state IN ('reserved','dispatching','reported') LIMIT 1",
        )
        .get();
      if (pending) {
        const t = now();
        if (!Number.isSafeInteger(t) || t < 1)
          throw Error("RECOVERY_SEASON_POLICY_CLOCK_INVALID");
        db.prepare(
          `UPDATE arr_season_policy_intents SET state=CASE WHEN dispatched_at_ms IS NULL THEN 'refused' ELSE 'outcome-unknown' END,
          reason=CASE WHEN dispatched_at_ms IS NULL THEN 'interrupted-before-dispatch' ELSE 'restored-uncertain' END,
          claim_digest=NULL,updated_at_ms=max(updated_at_ms,?) WHERE state IN ('reserved','dispatching','reported')`,
        ).run(t);
      }
      db.exec("DELETE FROM arr_season_policy_grants");
    }
    quarantineScheduler(db, now);
    quarantineQualityGoalSchedules(db);
    quarantineMonitoringAutomations(db, now);
    quarantineHealth(db, now);
    quarantineNotificationDelivery(db, now);
    quarantineCalendarNotifications(db, now);
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_download_notification_preferences' AND type='table'",
        )
        .get()
    ) {
      const at = now();
      if (!Number.isSafeInteger(at) || at < 1)
        throw Error("RECOVERY_DOWNLOAD_NOTIFICATION_CLOCK_INVALID");
      db.prepare(
        "UPDATE arr_download_notification_preferences SET mode='none',updated_at_ms=? WHERE channel IN ('smtp','webhook') AND mode<>'none'",
      ).run(at);
    }

    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_download_stagnation' AND type='table'",
        )
        .get()
    )
      db.exec("DELETE FROM arr_download_stagnation");
    // Restored credentials are retained, but become inactive drafts. A fresh
    // operator approval and a successful connection test are mandatory.
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_instance_connections' AND type='table'",
        )
        .get()
    ) {
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='arr_targeted_search_grants' AND type='table'",
          )
          .get()
      )
        db.exec("DELETE FROM arr_targeted_search_grants");
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='arr_release_grab_grants' AND type='table'",
          )
          .get()
      )
        db.exec("DELETE FROM arr_release_grab_grants");

      db.exec(`INSERT INTO arr_instance_drafts (instance_id,base_url,api_key_envelope)
        SELECT instance_id,base_url,api_key_envelope FROM arr_instance_connections;
        DELETE FROM arr_instance_connections;`);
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
    const oauthReadCount = [
      "oauth_read_consents",
      "oauth_production_read_grants",
    ].reduce(
      (total, table) =>
        total +
        (db
          .prepare("SELECT 1 FROM sqlite_schema WHERE name=? AND type='table'")
          .get(table)
          ? count(table)
          : 0),
      0,
    );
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
      reset: {
        ...Object.fromEntries(
          changes.map(([name, table, where]) => [name, count(table, where)]),
        ),
        ...(db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='oauth_provider_state' AND type='table'",
          )
          .get() && count("oauth_provider_state") > 0
          ? { oauthProviderRecordsInvalidated: count("oauth_provider_state") }
          : {}),
        ...(db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='oauth_provider_revocations' AND type='table'",
          )
          .get() && count("oauth_provider_revocations") > 0
          ? {
              oauthProviderRevocationsInvalidated: count(
                "oauth_provider_revocations",
              ),
            }
          : {}),
        ...(db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='account_passkey_credentials' AND type='table'",
          )
          .get() && count("account_passkey_credentials") > 0
          ? { passkeysInvalidated: count("account_passkey_credentials") }
          : {}),
        ...(oauthReadCount > 0
          ? { oauthReadConsentRecordsInvalidated: oauthReadCount }
          : {}),
        ...(db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='account_recovery_codes' AND type='table'",
          )
          .get() && count("account_recovery_codes") > 0
          ? { recoveryCodesInvalidated: count("account_recovery_codes") }
          : {}),
        ...(db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='password_reset_links' AND type='table'",
          )
          .get() && count("password_reset_links") > 0
          ? { passwordResetLinksInvalidated: count("password_reset_links") }
          : {}),
        ...(db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='offline_account_invitations' AND type='table'",
          )
          .get() && count("offline_account_invitations") > 0
          ? {
              invitationTokensInvalidated: count("offline_account_invitations"),
            }
          : {}),

        ...(db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='arr_monitoring_automation_rules' AND type='table'",
          )
          .get()
          ? {
              monitoringRulesSuspended:
                count("monitoring_rule_intents", "WHERE status='scheduled'") +
                count(
                  "arr_monitoring_automation_rules",
                  "WHERE status='scheduled'",
                ),
            }
          : {}),
        ...(hasScheduler(db)
          ? {
              scheduledRulesSuspended: count(
                "arr_scheduled_search_rules",
                "WHERE status IN ('enabled','suspended') AND reason<>'restored'",
              ),
              schedulerRunsQuarantined: count(
                "arr_scheduled_search_runs",
                "WHERE state='claimed'",
              ),
            }
          : {}),
        ...(hasHealth(db)
          ? {
              healthIncidentsQuarantined: count(
                "arr_health_incidents",
                "WHERE closed_at_ms IS NULL",
              ),
              healthTrackersCleared: count("arr_health_trackers"),
            }
          : {}),
        ...(hasDownloadIncidents(db)
          ? {
              downloadIncidentsQuarantined:
                count("arr_download_incidents", "WHERE closed_at_ms IS NULL") +
                (hasTransferConditionEpisodes(db)
                  ? count(
                      "arr_transfer_condition_episodes",
                      "WHERE closed_at_ms IS NULL",
                    )
                  : 0),
            }
          : {}),
        ...(hasHealthAlerts(db)
          ? {
              healthAlertsQuarantined: count(
                "arr_health_alerts",
                "WHERE closed_at_ms IS NULL",
              ),
            }
          : {}),
        ...(hasNotificationDelivery(db)
          ? {
              notificationRoutesDisabled: count(
                "arr_notification_delivery_routes",
                "WHERE enabled=1",
              ),
              notificationDeliveriesQuarantined: count(
                "arr_notification_deliveries",
                "WHERE state IN ('pending','reserved','dispatching')",
              ),
            }
          : {}),
        ...(db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='arr_download_notification_preferences' AND type='table'",
          )
          .get()
          ? {
              downloadExternalPreferencesDisabled: count(
                "arr_download_notification_preferences",
                "WHERE channel IN ('smtp','webhook') AND mode<>'none'",
              ),
            }
          : {}),
        ...(hasCalendarNotifications(db)
          ? {
              calendarExternalPreferencesDisabled: count(
                "arr_calendar_notification_preferences",
                "WHERE channel<>'internal' AND mode<>'none'",
              ),
              calendarClaimsQuarantined: count(
                "arr_calendar_scan_state",
                "WHERE status='claimed'",
              ),
            }
          : {}),
        ...(hasCommandLedger(db)
          ? {
              commandsQuarantined: count(
                "arr_command_intents",
                "WHERE state IN ('reserved','dispatching')",
              ),
              commandWritesHeld: count(
                "arr_command_ledger_state",
                "WHERE write_hold=0",
              ),
            }
          : {}),
      },
    };
  } finally {
    db.close();
  }
}
