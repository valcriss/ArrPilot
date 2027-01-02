import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { URL } from "node:url";

const migrationRoot = new URL("../prisma/migrations/", import.meta.url);

class DatabaseSchemaError extends Error {
  constructor(code) {
    super(code);
    this.name = "DatabaseSchemaError";
    this.code = code;
  }
}

function requireSchema(condition, code) {
  if (!condition) throw new DatabaseSchemaError(code);
}

function sha256(sql) {
  return createHash("sha256").update(sql).digest("hex");
}

export function expectedMigrations() {
  const entries = readdirSync(migrationRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => (a.name < b.name ? -1 : a.name === b.name ? 0 : 1));
  requireSchema(entries.length > 0, "DATABASE_SCHEMA_MANIFEST_INVALID");

  return new Map(
    entries.map(({ name }) => {
      requireSchema(
        /^\d{14}_[a-z0-9_]+$/.test(name),
        "DATABASE_SCHEMA_MANIFEST_INVALID",
      );
      const sql = readFileSync(new URL(name + "/migration.sql", migrationRoot));
      // Git checkouts on different platforms can differ only in line endings.
      const lf = sql.toString("utf8").replaceAll("\r\n", "\n");
      return [
        name,
        {
          sql: lf,
          checksums: new Set([
            sha256(sql),
            sha256(lf),
            sha256(lf.replaceAll("\n", "\r\n")),
          ]),
        },
      ];
    }),
  );
}

/**
 * Check an existing ArrPilot database; never open it for SQL writes or migrate.
 * This is a point-in-time check, not a lifecycle or maintenance lock.
 * SQLite can maintain WAL sidecars even on a read-only connection.
 */
export function assertDatabaseSchema(databasePath) {
  let manifest;
  try {
    manifest = expectedMigrations();
  } catch {
    throw new DatabaseSchemaError("DATABASE_SCHEMA_MANIFEST_INVALID");
  }

  let db;
  try {
    requireSchema(
      statSync(databasePath).isFile(),
      "DATABASE_SCHEMA_FILE_UNAVAILABLE",
    );
    db = new DatabaseSync(databasePath, {
      readOnly: true,
      allowExtension: false,
      allowBareNamedParameters: false,
    });
    db.exec("PRAGMA trusted_schema = OFF; BEGIN");
    const integrity = db.prepare("PRAGMA integrity_check(1)").get();
    requireSchema(
      integrity?.integrity_check === "ok",
      "DATABASE_SCHEMA_INTEGRITY_FAILED",
    );
    const table = db.prepare(
      "SELECT 1 FROM sqlite_schema WHERE name = ? AND type = 'table'",
    );
    requireSchema(
      table.get("_prisma_migrations"),
      "DATABASE_SCHEMA_LEDGER_MISSING",
    );

    const completed = new Set();
    for (const migration of db
      .prepare(
        "SELECT migration_name, checksum, finished_at, rolled_back_at FROM _prisma_migrations",
      )
      .iterate()) {
      const expected = manifest.get(migration.migration_name);
      requireSchema(expected, "DATABASE_SCHEMA_MIGRATION_UNKNOWN");
      requireSchema(
        migration.finished_at !== null && migration.rolled_back_at === null,
        "DATABASE_SCHEMA_MIGRATION_UNFINISHED",
      );
      requireSchema(
        expected.checksums.has(migration.checksum),
        "DATABASE_SCHEMA_MIGRATION_CHECKSUM",
      );
      requireSchema(
        !completed.has(migration.migration_name),
        "DATABASE_SCHEMA_MIGRATION_DUPLICATE",
      );
      completed.add(migration.migration_name);
    }
    requireSchema(
      completed.size === manifest.size,
      "DATABASE_SCHEMA_MIGRATION_MISSING",
    );
    requireSchema(table.get("installation_settings"), "DATABASE_SCHEMA_LAYOUT");
    db.prepare(
      "SELECT id, locale, timeZone FROM installation_settings LIMIT 0",
    );
    requireSchema(
      table.get("roles") && table.get("user_accounts"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    const roleCount = db
      .prepare(
        "SELECT count(*) AS count FROM roles WHERE is_builtin = 1 AND key IN ('administrator', 'user', 'observer')",
      )
      .get();
    requireSchema(roleCount?.count === 3, "DATABASE_SCHEMA_LAYOUT");
    db.prepare(
      "SELECT id, email_normalized, is_active, role_key, created_at FROM user_accounts LIMIT 0",
    );
    requireSchema(
      table.get("account_password_credentials"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT user_id, password_hash, updated_at_ms FROM account_password_credentials LIMIT 0",
    );
    requireSchema(table.get("web_sessions"), "DATABASE_SCHEMA_LAYOUT");
    db.prepare(
      "SELECT id, user_id, token_digest, created_at_ms, last_activity_at_ms, absolute_expires_at_ms, revoked_at_ms FROM web_sessions LIMIT 0",
    );
    const sessionDigestIndex = db
      .prepare(
        `SELECT name FROM pragma_index_list('web_sessions')
       WHERE name = 'web_sessions_token_digest_key' AND "unique" = 1 AND partial = 0`,
      )
      .get();
    const sessionDigestColumn = db
      .prepare(
        "SELECT name FROM pragma_index_info('web_sessions_token_digest_key')",
      )
      .all();
    requireSchema(
      sessionDigestIndex &&
        sessionDigestColumn.length === 1 &&
        sessionDigestColumn[0]?.name === "token_digest",
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(table.get("totp_factors"), "DATABASE_SCHEMA_LAYOUT");
    db.prepare(
      "SELECT id, user_id, secret_envelope, created_at_ms, confirmed_at_ms, last_accepted_step FROM totp_factors LIMIT 0",
    );
    const totpOwnerIndex = db
      .prepare(
        `SELECT name FROM pragma_index_list('totp_factors')
       WHERE name = 'totp_factors_user_id_key' AND "unique" = 1 AND partial = 0`,
      )
      .get();
    const totpOwnerColumn = db
      .prepare("SELECT name FROM pragma_index_info('totp_factors_user_id_key')")
      .all();
    const totpForeignKey = db
      .prepare(
        `SELECT 1 FROM pragma_foreign_key_list('totp_factors')
      WHERE "from" = 'user_id' AND "table" = 'user_accounts' AND "to" = 'id'
      AND on_delete = 'CASCADE' AND on_update = 'RESTRICT'`,
      )
      .get();
    requireSchema(
      totpOwnerIndex &&
        totpOwnerColumn.length === 1 &&
        totpOwnerColumn[0]?.name === "user_id" &&
        totpForeignKey,
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_instances") && table.get("arr_instance_grants"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare("SELECT id, kind, name, is_enabled FROM arr_instances LIMIT 0");
    db.prepare(
      "SELECT user_id, instance_id, level FROM arr_instance_grants LIMIT 0",
    );
    const grantKey = db
      .prepare(
        "SELECT name FROM pragma_table_info('arr_instance_grants') WHERE pk > 0 ORDER BY pk",
      )
      .all();
    const grantForeignKeys = db
      .prepare(
        `SELECT "from" AS name, "table" AS target FROM pragma_foreign_key_list('arr_instance_grants')
       WHERE "to" = 'id' AND on_delete = 'CASCADE' AND on_update = 'RESTRICT' ORDER BY "from"`,
      )
      .all();
    requireSchema(
      grantKey.length === 2 &&
        grantKey[0]?.name === "user_id" &&
        grantKey[1]?.name === "instance_id" &&
        grantForeignKeys.length === 2 &&
        grantForeignKeys[0]?.name === "instance_id" &&
        grantForeignKeys[0]?.target === "arr_instances" &&
        grantForeignKeys[1]?.name === "user_id" &&
        grantForeignKeys[1]?.target === "user_accounts",
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(table.get("arr_instance_drafts"), "DATABASE_SCHEMA_LAYOUT");
    db.prepare(
      "SELECT instance_id, base_url, api_key_envelope FROM arr_instance_drafts LIMIT 0",
    );
    const draftKey = db
      .prepare(
        "SELECT name FROM pragma_table_info('arr_instance_drafts') WHERE pk > 0",
      )
      .all();
    const draftForeignKey = db
      .prepare(
        `SELECT 1 FROM pragma_foreign_key_list('arr_instance_drafts')
         WHERE "from" = 'instance_id' AND "table" = 'arr_instances' AND "to" = 'id'
           AND on_delete = 'CASCADE' AND on_update = 'RESTRICT'`,
      )
      .get();
    requireSchema(
      draftKey.length === 1 &&
        draftKey[0]?.name === "instance_id" &&
        draftForeignKey,
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_instance_connections"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT instance_id, base_url, api_key_envelope, address, version, activated_at_ms, activation_id FROM arr_instance_connections LIMIT 0",
    );
    const connectionKey = db
      .prepare(
        "SELECT name FROM pragma_table_info('arr_instance_connections') WHERE pk > 0",
      )
      .all();
    const connectionForeignKey = db
      .prepare(
        `SELECT 1 FROM pragma_foreign_key_list('arr_instance_connections')
      WHERE "from"='instance_id' AND "table"='arr_instances' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
      )
      .get();
    requireSchema(
      connectionKey.length === 1 &&
        connectionKey[0]?.name === "instance_id" &&
        connectionForeignKey &&
        !db
          .prepare(
            "SELECT 1 FROM arr_instance_connections c JOIN arr_instance_drafts d ON c.instance_id=d.instance_id LIMIT 1",
          )
          .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    const privateHttpMigration = manifest.get(
      "20261230010000_arr_private_http_read",
    );
    requireSchema(privateHttpMigration, "DATABASE_SCHEMA_LAYOUT");
    const recreatedConnections =
      /^CREATE TABLE "arr_instance_connections_v13" \([\s\S]*?^\);/mu.exec(
        privateHttpMigration.sql,
      )?.[0];
    const actualConnectionTable = db
      .prepare(
        "SELECT sql FROM sqlite_schema WHERE name='arr_instance_connections' AND type='table'",
      )
      .get()?.sql;
    requireSchema(
      recreatedConnections &&
        actualConnectionTable ===
          recreatedConnections
            .replace(
              '"arr_instance_connections_v13"',
              '"arr_instance_connections"',
            )
            .replace(/;$/u, ""),
      "DATABASE_SCHEMA_LAYOUT",
    );
    const privateHttpTriggers = [
      ...privateHttpMigration.sql.matchAll(
        /^CREATE TRIGGER ([a-z0-9_]+) [\s\S]*?^END;/gmu,
      ),
    ];
    const newHttpTriggers = privateHttpTriggers.filter((match) =>
      match[1].startsWith("arr_http_read_only_"),
    );
    requireSchema(
      newHttpTriggers.length === 20 &&
        privateHttpTriggers.length === 30 &&
        db
          .prepare(
            "SELECT count(*) AS n FROM sqlite_schema WHERE type='trigger' AND name GLOB 'arr_http_read_only_*'",
          )
          .get()?.n === newHttpTriggers.length,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const [statement, name] of privateHttpTriggers) {
      requireSchema(
        db
          .prepare(
            "SELECT sql FROM sqlite_schema WHERE type='trigger' AND name=?",
          )
          .get(name)?.sql === statement.replace(/;$/u, ""),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    requireSchema(
      !db
        .prepare(
          "SELECT 1 FROM arr_instance_grants g JOIN arr_instance_connections c ON c.instance_id=g.instance_id WHERE substr(c.base_url,1,7)='http://' AND g.level<>'read' LIMIT 1",
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const grant of [
      "targeted_search",
      "release_grab",
      "movie_addition",
      "series_addition",
      "episode_monitoring",
      "movie_monitoring",
      "series_policy",
      "season_policy",
    ]) {
      requireSchema(
        !db
          .prepare(
            `SELECT 1 FROM arr_${grant}_grants g JOIN arr_instance_connections c ON c.instance_id=g.instance_id WHERE substr(c.base_url,1,7)='http://' LIMIT 1`,
          )
          .get(),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    requireSchema(
      table.get("arr_demo_draft_defaults"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT instance_id, provenance, profile_id, profile_name, folder_id, folder_path FROM arr_demo_draft_defaults LIMIT 0",
    );
    const demoDefaultsForeignKey = db
      .prepare(
        `SELECT 1 FROM pragma_foreign_key_list('arr_demo_draft_defaults')
       WHERE "from" = 'instance_id' AND "table" = 'arr_instance_drafts'
         AND "to" = 'instance_id' AND on_delete = 'CASCADE' AND on_update = 'RESTRICT'`,
      )
      .get();
    requireSchema(demoDefaultsForeignKey, "DATABASE_SCHEMA_LAYOUT");
    requireSchema(
      table.get("monitoring_rule_intents"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT id, creator_id, instance_id, item_ref, initial_monitored, desired_monitored, due_at_ms, status, suspension_reason FROM monitoring_rule_intents LIMIT 0",
    );
    requireSchema(
      table.get("monitoring_rule_suspension_events"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT id, rule_id, observed_at_ms, reason FROM monitoring_rule_suspension_events LIMIT 0",
    );
    requireSchema(
      table.get("monitoring_rule_episode_conditions"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("monitoring_rule_episode_positions"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT rule_id, mode FROM monitoring_rule_episode_conditions LIMIT 0",
    );
    db.prepare(
      "SELECT rule_id, ordinal, season, episode FROM monitoring_rule_episode_positions LIMIT 0",
    );
    requireSchema(
      table.get("arr_monitoring_automation_rules") &&
        table.get("arr_monitoring_automation_events") &&
        table.get("arr_monitoring_automation_runs") &&
        table.get("arr_monitoring_automation_revisions"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT id,creator_id,instance_id,activation_id,write_epoch,revision,target_kind,native_id,external_id,review_digest,rule_json,approved_at_ms,start_at_ms,updated_at_ms,status,reason,next_check_ms FROM arr_monitoring_automation_rules LIMIT 0",
    );
    db.prepare(
      "SELECT id,rule_id,observed_at_ms,status,reason,origin FROM arr_monitoring_automation_events LIMIT 0",
    );
    db.prepare(
      "SELECT id,rule_id,phase,claim_digest,claimed_at_ms,expires_at_ms,finished_at_ms,state,reason,child_id FROM arr_monitoring_automation_runs LIMIT 0",
    );
    db.prepare(
      "SELECT old_rule_id,new_rule_id,revised_at_ms FROM arr_monitoring_automation_revisions LIMIT 0",
    );
    for (const name of [
      "arr_monitoring_automation_revision_insert_guard",
      "arr_monitoring_automation_revision_no_update",
      "arr_monitoring_automation_revision_no_delete",
      "arr_monitoring_automation_run_insert_guard",
      "arr_monitoring_automation_run_immutable_guard",
      "arr_monitoring_automation_run_child_guard",
      "arr_monitoring_automation_run_no_delete",
      "arr_monitoring_automation_insert_guard",
      "arr_monitoring_automation_identity_guard",
      "arr_monitoring_automation_transition_guard",
      "arr_monitoring_automation_no_delete",
      "arr_monitoring_automation_event_no_update",
      "arr_monitoring_automation_event_no_delete",
      "arr_monitoring_automation_audit_insert",
      "arr_monitoring_automation_audit_update",
    ])
      requireSchema(
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name=? AND type='trigger'",
          )
          .get(name),
        "DATABASE_SCHEMA_LAYOUT",
      );
    for (const name of [
      "arr_monitoring_automation_rules_external_active_idx",
      "arr_monitoring_automation_rules_native_active_idx",
    ])
      requireSchema(
        db
          .prepare(
            `SELECT 1 FROM pragma_index_list('arr_monitoring_automation_rules') WHERE name=? AND "unique"=1 AND partial=1`,
          )
          .get(name),
        "DATABASE_SCHEMA_LAYOUT",
      );
    for (const name of [
      "arr_monitoring_automation_run_active_idx",
      "arr_monitoring_automation_run_child_idx",
      "arr_monitoring_automation_run_phase_idx",
    ])
      requireSchema(
        db
          .prepare(
            `SELECT 1 FROM pragma_index_list('arr_monitoring_automation_runs') WHERE name=? AND "unique"=1 AND partial=1`,
          )
          .get(name),
        "DATABASE_SCHEMA_LAYOUT",
      );
    requireSchema(
      table.get("arr_command_ledger_state") &&
        table.get("arr_command_intents") &&
        table.get("arr_command_events") &&
        table.get("arr_command_migration_review"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT id, write_hold, hold_reason FROM arr_command_ledger_state LIMIT 0",
    );
    db.prepare(
      "SELECT id, creator_id, instance_id, operation, channel, target_kind, media_id, item_id, tmdb_id, season_number, episode_number, state, reason, created_at_ms, updated_at_ms, claim_digest, dispatch_admitted_at_ms, native_command_id, source_activation_id, targeted_write_epoch, release_grab_write_epoch, reconciled_status, reconciled_queued_at_ms, reconciled_observed_at_ms, reconciled_at_ms, batch_ref, batch_position, batch_size, scheduler_run_id FROM arr_command_intents LIMIT 0",
    );
    db.prepare(
      "SELECT id, command_id, observed_at_ms, state, reason, origin FROM arr_command_events LIMIT 0",
    );
    requireSchema(
      table.get("arr_scheduled_search_drafts") &&
        table.get("arr_scheduled_search_draft_targets"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT id,creator_id,instance_id,activation_id,write_epoch,mode,status,version,created_at_ms,next_run_ms,interval_ms,per_run,per_day,cooldown_ms FROM arr_scheduled_search_drafts LIMIT 0",
    );
    db.prepare(
      "SELECT draft_id,ordinal,target_key,target_kind,media_id,item_id,tmdb_id,season_number,episode_number,profile_revision,priority FROM arr_scheduled_search_draft_targets LIMIT 0",
    );
    requireSchema(
      !db
        .prepare(
          "SELECT 1 FROM arr_scheduled_search_drafts WHERE status NOT IN ('draft','cancelled') LIMIT 1",
        )
        .get() &&
        db
          .prepare(
            `SELECT count(*) AS n FROM pragma_foreign_key_list('arr_scheduled_search_drafts') WHERE "to"='id' AND on_delete='SET NULL' AND on_update='RESTRICT' AND (("from"='creator_id' AND "table"='user_accounts') OR ("from"='instance_id' AND "table"='arr_instances'))`,
          )
          .get()?.n === 2 &&
        db
          .prepare(
            `SELECT 1 FROM pragma_foreign_key_list('arr_scheduled_search_draft_targets') WHERE "from"='draft_id' AND "table"='arr_scheduled_search_drafts' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
          )
          .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_scheduled_search_rules") &&
        table.get("arr_scheduled_search_runs") &&
        table.get("arr_scheduled_search_rule_events") &&
        table.get("arr_scheduler_maintenance_windows"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT id,draft_id,creator_id,instance_id,activation_id,write_epoch,draft_version,configuration_digest,approved_at_ms,updated_at_ms,next_run_ms,status,reason,failure_count FROM arr_scheduled_search_rules LIMIT 0",
    );
    const productionSchedulerConsentStatement = manifest
      .get("20270102145000_production_scheduler_consent")
      ?.sql.split(/\n(?=CREATE |COMMIT;)/u)
      .find((part) =>
        part.startsWith("CREATE TABLE arr_production_scheduler_consents "),
      );
    requireSchema(
      productionSchedulerConsentStatement &&
        table.get("arr_production_scheduler_consents") &&
        db
          .prepare(
            "SELECT sql FROM sqlite_schema WHERE name='arr_production_scheduler_consents' AND type='table'",
          )
          .get()
          ?.sql?.trim() ===
          productionSchedulerConsentStatement.trim().replace(/;$/u, ""),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT rule_id,configuration_digest,assignment_revision,factor_id,factor_confirmed_at_ms FROM arr_production_scheduler_consents LIMIT 0",
    );
    db.prepare(
      "SELECT id,rule_id,creator_id,instance_id,due_at_ms,started_at_ms,finished_at_ms,claim_digest,state,reason FROM arr_scheduled_search_runs LIMIT 0",
    );
    db.prepare(
      "SELECT id,rule_id,observed_at_ms,status,reason,origin FROM arr_scheduled_search_rule_events LIMIT 0",
    );
    db.prepare(
      "SELECT id,instance_id,creator_id,created_at_ms,starts_at_ms,duration_ms,repeat_ms,ends_at_ms,cancelled_at_ms FROM arr_scheduler_maintenance_windows LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          `SELECT count(*) AS n FROM pragma_foreign_key_list('arr_scheduler_maintenance_windows') WHERE "to"='id' AND on_delete='SET NULL' AND on_update='RESTRICT' AND (("from"='creator_id' AND "table"='user_accounts') OR ("from"='instance_id' AND "table"='arr_instances'))`,
        )
        .get()?.n === 2,
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_health_observations") &&
        table.get("arr_health_trackers") &&
        table.get("arr_health_incidents"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT instance_id,activation_id,observed_at_ms,slot,state,latency_ms FROM arr_health_observations LIMIT 0",
    );
    db.prepare(
      "SELECT instance_id,activation_id,last_observation_ms,consecutive_failures,suspected_since_ms,incident_since_ms FROM arr_health_trackers LIMIT 0",
    );
    db.prepare(
      "SELECT id,instance_id,activation_id,suspected_at_ms,opened_at_ms,closed_at_ms,reason,resolution FROM arr_health_incidents LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_health_incident_open_idx' AND type='index' AND sql LIKE '%WHERE %closed_at_ms% IS NULL%'",
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(table.get("arr_health_rollups"), "DATABASE_SCHEMA_LAYOUT");
    db.prepare(
      "SELECT instance_id,activation_id,period,bucket_start_ms,payload_json FROM arr_health_rollups LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          `SELECT 1 FROM pragma_foreign_key_list('arr_health_rollups') WHERE "from"='instance_id' AND "table"='arr_instances' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
        )
        .get() &&
        db
          .prepare(
            "SELECT count(*) AS n FROM pragma_table_info('arr_health_rollups') WHERE pk>0",
          )
          .get()?.n === 4 &&
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='arr_health_rollup_retention_idx' AND type='index'",
          )
          .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_health_alerts") && table.get("arr_health_alert_events"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT id,instance_id,activation_id,code,opened_at_ms,last_seen_ms,closed_at_ms,resolution FROM arr_health_alerts LIMIT 0",
    );
    db.prepare(
      "SELECT id,alert_id,observed_at_ms,kind FROM arr_health_alert_events LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_health_alerts_open_idx' AND type='index' AND sql LIKE '%WHERE %closed_at_ms% IS NULL%'",
        )
        .get() &&
        db
          .prepare(
            `SELECT 1 FROM pragma_foreign_key_list('arr_health_alert_events') WHERE "from"='alert_id' AND "table"='arr_health_alerts' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
          )
          .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_health_alert_acknowledgements"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT alert_id,actor_id,acknowledged_at_ms FROM arr_health_alert_acknowledgements LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          `SELECT count(*) AS n FROM pragma_foreign_key_list('arr_health_alert_acknowledgements') WHERE "to"='id' AND on_update='RESTRICT' AND (("from"='alert_id' AND "table"='arr_health_alerts' AND on_delete='CASCADE') OR ("from"='actor_id' AND "table"='user_accounts' AND on_delete='SET NULL'))`,
        )
        .get()?.n === 2 &&
        db
          .prepare(
            "SELECT count(*) AS n FROM pragma_table_info('arr_health_alert_acknowledgements') WHERE name='alert_id' AND pk=1",
          )
          .get()?.n === 1,
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_download_incidents"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT id,instance_id,activation_id,code,opened_at_ms,last_seen_ms,last_observed_count,acknowledged_at_ms,actor_id,closed_at_ms,resolution FROM arr_download_incidents LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          `SELECT count(*) AS n FROM pragma_foreign_key_list('arr_download_incidents') WHERE "to"='id' AND on_update='RESTRICT' AND (("from"='instance_id' AND "table"='arr_instances' AND on_delete='CASCADE') OR ("from"='actor_id' AND "table"='user_accounts' AND on_delete='SET NULL'))`,
        )
        .get()?.n === 2 &&
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='arr_download_incidents_open_idx' AND type='index' AND sql LIKE '%WHERE %closed_at_ms% IS NULL%'",
          )
          .get() &&
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='arr_download_incidents_retention_idx' AND type='index'",
          )
          .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_download_notification_preferences"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT user_id,instance_id,channel,mode,updated_at_ms FROM arr_download_notification_preferences LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          "SELECT count(*) AS n FROM pragma_table_info('arr_download_notification_preferences') WHERE pk>0",
        )
        .get()?.n === 3 &&
        db
          .prepare(
            `SELECT count(*) AS n FROM pragma_foreign_key_list('arr_download_notification_preferences') WHERE "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT' AND (("from"='user_id' AND "table"='user_accounts') OR ("from"='instance_id' AND "table"='arr_instances'))`,
          )
          .get()?.n === 2,
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_scheduled_diagnostics"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT instance_id,activation_id,period,slot_start_ms,captured_at_ms,payload_json FROM arr_scheduled_diagnostics LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          "SELECT count(*) AS n FROM pragma_table_info('arr_scheduled_diagnostics') WHERE pk>0",
        )
        .get()?.n === 4 &&
        db
          .prepare(
            `SELECT count(*) AS n FROM pragma_foreign_key_list('arr_scheduled_diagnostics') WHERE "from"='instance_id' AND "table"='arr_instances' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
          )
          .get()?.n === 1 &&
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='arr_scheduled_diagnostics_retention_idx' AND type='index'",
          )
          .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_transfer_condition_episodes"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT id,instance_id,activation_id,scope_hash,transfer_hash,code,opened_at_ms,last_seen_ms,acknowledged_at_ms,actor_id,closed_at_ms,resolution FROM arr_transfer_condition_episodes LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          `SELECT count(*) AS n FROM pragma_foreign_key_list('arr_transfer_condition_episodes') WHERE "to"='id' AND on_update='RESTRICT' AND (("from"='instance_id' AND "table"='arr_instances' AND on_delete='CASCADE') OR ("from"='actor_id' AND "table"='user_accounts' AND on_delete='SET NULL'))`,
        )
        .get()?.n === 2 &&
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='arr_transfer_condition_open_idx' AND type='index' AND sql LIKE '%WHERE %closed_at_ms% IS NULL%'",
          )
          .get() &&
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='arr_transfer_condition_retention_idx' AND type='index'",
          )
          .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_library_daily_observations"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT instance_id,activation_id,day_start_ms,captured_at_ms,kind,titles,monitored,reported,no_file,unknown_file,metric_known,metric_unknown,declared_total FROM arr_library_daily_observations LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          "SELECT count(*) AS n FROM pragma_table_info('arr_library_daily_observations') WHERE (name='instance_id' AND pk=1) OR (name='activation_id' AND pk=2) OR (name='day_start_ms' AND pk=3)",
        )
        .get()?.n === 3 &&
        db
          .prepare(
            `SELECT count(*) AS n FROM pragma_foreign_key_list('arr_library_daily_observations') WHERE "from"='instance_id' AND "table"='arr_instances' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
          )
          .get()?.n === 1 &&
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='arr_library_daily_retention_idx' AND type='index'",
          )
          .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_mcp_daily_statistics"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT day_start_ms,tool,actor,client,calls,errors,latency_total_ms,latency_min_ms,latency_max_ms FROM arr_mcp_daily_statistics LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          "SELECT count(*) AS n FROM pragma_table_info('arr_mcp_daily_statistics') WHERE pk>0",
        )
        .get()?.n === 4,
      "DATABASE_SCHEMA_LAYOUT",
    );
    const productionMcpStatisticsMigration = manifest.get(
      "20270102142000_production_mcp_statistics",
    );
    const productionMcpStatisticsStatement =
      productionMcpStatisticsMigration?.sql
        .split(/\n(?=CREATE |COMMIT;)/u)
        .find((part) =>
          part.startsWith("CREATE TABLE arr_production_mcp_daily_statistics "),
        );
    requireSchema(
      productionMcpStatisticsStatement &&
        table.get("arr_production_mcp_daily_statistics") &&
        db
          .prepare(
            "SELECT sql FROM sqlite_schema WHERE name='arr_production_mcp_daily_statistics' AND type='table'",
          )
          .get()
          ?.sql?.trim() ===
          productionMcpStatisticsStatement.trim().replace(/;$/u, ""),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT day_start_ms,tool,actor,client,calls,errors,latency_total_ms,latency_min_ms,latency_max_ms FROM arr_production_mcp_daily_statistics LIMIT 0",
    );
    for (const [name, columns, index] of [
      [
        "arr_service_version_observations",
        "instance_id,activation_id,hour_start_ms,observed_at_ms,sample_at_ms,version,branch",
        "arr_service_version_retention_idx",
      ],
      [
        "arr_service_update_observations",
        "instance_id,activation_id,day_start_ms,checked_at_ms,installed_version,branch,state,candidate_version",
        "arr_service_update_retention_idx",
      ],
    ]) {
      requireSchema(table.get(name), "DATABASE_SCHEMA_LAYOUT");
      db.prepare("SELECT " + columns + " FROM " + name + " LIMIT 0");
      requireSchema(
        db
          .prepare(
            "SELECT count(*) AS n FROM pragma_table_info('" +
              name +
              "') WHERE pk>0",
          )
          .get()?.n === 3 &&
          db
            .prepare(
              "SELECT 1 FROM sqlite_schema WHERE name=? AND type='index'",
            )
            .get(index) &&
          db
            .prepare(
              "SELECT 1 FROM pragma_foreign_key_list('" +
                name +
                "') WHERE \"from\"='instance_id' AND \"table\"='arr_instances' AND \"to\"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'",
            )
            .get(),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    for (const [name, columns, pk] of [
      [
        "arr_notification_events",
        "id,dedup_key,instance_id,activation_id,category,code,transition,severity,observed_at_ms,candidate_version",
        1,
      ],
      ["arr_notification_reads", "user_id,event_id,read_at_ms", 2],
      ["arr_notification_preferences", "user_id,instance_id,category,mode", 3],
      ["arr_notification_system_states", "code,active,observed_at_ms", 1],
    ]) {
      requireSchema(table.get(name), "DATABASE_SCHEMA_LAYOUT");
      db.prepare("SELECT " + columns + " FROM " + name + " LIMIT 0");
      requireSchema(
        db
          .prepare(
            "SELECT count(*) AS n FROM pragma_table_info('" +
              name +
              "') WHERE pk>0",
          )
          .get()?.n === pk,
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    requireSchema(
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_notification_source_idx' AND type='index'",
        )
        .get() &&
        db
          .prepare(
            "SELECT 1 FROM pragma_foreign_key_list('arr_notification_reads') WHERE \"from\"='event_id' AND \"table\"='arr_notification_events' AND on_delete='CASCADE'",
          )
          .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const [name, columns, pk] of [
      [
        "arr_notification_delivery_routes",
        "id,route_digest,actor_id,source_id,activation_id,channel,mode,approved_by,approved_at_ms,enabled",
        1,
      ],
      [
        "arr_notification_deliveries",
        "id,route_id,route_digest,actor_id,activation_id,window_key,item_count,truncated,state,attempts,due_at_ms,created_at_ms,updated_at_ms,claim_digest,reason",
        1,
      ],
      ["arr_notification_delivery_items", "delivery_id,event_id", 2],
    ]) {
      requireSchema(table.get(name), "DATABASE_SCHEMA_LAYOUT");
      db.prepare("SELECT " + columns + " FROM " + name + " LIMIT 0");
      requireSchema(
        db
          .prepare(
            "SELECT count(*) AS n FROM pragma_table_info('" +
              name +
              "') WHERE pk>0",
          )
          .get()?.n === pk,
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    for (const [name, columns, pk] of [
      ["arr_security_notifications", "id,code,slot,observed_at_ms", 1],
      [
        "arr_account_security_notifications",
        "id,user_id,code,observed_at_ms",
        1,
      ],
      [
        "arr_calendar_observations",
        "instance_id,activation_id,identity_digest,media_kind,observed_at_ms,air_at,cinema_date,digital_date,physical_date,file_state,finale_type",
        3,
      ],
      [
        "arr_calendar_scan_state",
        "instance_id,activation_id,window_kind,slot,status,observed_at_ms,row_count",
        3,
      ],
      [
        "arr_calendar_notification_details",
        "event_id,media_kind,native_id,series_id,season_number,episode_number,label,date_kind,previous_date,current_date",
        1,
      ],
      [
        "arr_calendar_notification_preferences",
        "user_id,instance_id,code,channel,mode,updated_at_ms",
        4,
      ],
    ]) {
      requireSchema(table.get(name), "DATABASE_SCHEMA_LAYOUT");
      db.prepare("SELECT " + columns + " FROM " + name + " LIMIT 0");
      requireSchema(
        db
          .prepare(
            "SELECT count(*) AS n FROM pragma_table_info('" +
              name +
              "') WHERE pk>0",
          )
          .get()?.n === pk,
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    for (const [name, columns, pk] of [
      [
        "arr_movie_addition_grants",
        "user_id,instance_id,activation_id,write_epoch,approved_at_ms",
        2,
      ],
      [
        "arr_movie_addition_intents",
        "id,creator_id,instance_id,activation_id,write_epoch,channel,tmdb_id,profile_id,folder_id,tags_json,minimum_availability,addition_mode,evidence_digest,state,reason,created_at_ms,updated_at_ms,claim_digest,dispatched_at_ms,native_movie_id",
        1,
      ],
      [
        "arr_movie_addition_events",
        "id,addition_id,observed_at_ms,state,reason",
        1,
      ],
    ]) {
      requireSchema(table.get(name), "DATABASE_SCHEMA_LAYOUT");
      db.prepare("SELECT " + columns + " FROM " + name + " LIMIT 0");
      requireSchema(
        db
          .prepare(
            "SELECT count(*) AS n FROM pragma_table_info('" +
              name +
              "') WHERE pk>0",
          )
          .get()?.n === pk,
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    requireSchema(
      db
        .prepare(
          `SELECT 1 FROM pragma_index_list('arr_movie_addition_intents') WHERE name='arr_movie_addition_duplicate_guard' AND "unique"=1 AND partial=1`,
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const name of [
      "arr_movie_addition_intent_identity_guard",
      "arr_movie_addition_intent_state_guard",
      "arr_movie_addition_intent_no_delete",
      "arr_movie_addition_event_no_update",
      "arr_movie_addition_event_no_delete",
      "arr_movie_addition_intent_audit_insert",
      "arr_movie_addition_intent_audit_update",
      "arr_movie_addition_grant_activation_guard",
      "arr_movie_addition_grant_revoke",
    ]) {
      requireSchema(
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name=? AND type='trigger'",
          )
          .get(name),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    for (const [name, columns, pk] of [
      [
        "arr_series_addition_grants",
        "user_id,instance_id,activation_id,write_epoch,approved_at_ms",
        2,
      ],
      [
        "arr_series_addition_intents",
        "id,creator_id,instance_id,activation_id,write_epoch,channel,tvdb_id,profile_id,folder_id,tags_json,series_type,season_folder,revision,addition_mode,evidence_digest,state,reason,created_at_ms,updated_at_ms,claim_digest,dispatched_at_ms,native_series_id",
        1,
      ],
      [
        "arr_series_addition_events",
        "id,addition_id,observed_at_ms,state,reason",
        1,
      ],
    ]) {
      requireSchema(table.get(name), "DATABASE_SCHEMA_LAYOUT");
      db.prepare("SELECT " + columns + " FROM " + name + " LIMIT 0");
      requireSchema(
        db
          .prepare(
            "SELECT count(*) AS n FROM pragma_table_info('" +
              name +
              "') WHERE pk>0",
          )
          .get()?.n === pk,
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    requireSchema(
      db
        .prepare(
          `SELECT 1 FROM pragma_index_list('arr_series_addition_intents') WHERE name='arr_series_addition_duplicate_guard' AND "unique"=1 AND partial=1`,
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const name of [
      "arr_series_addition_intent_identity_guard",
      "arr_series_addition_intent_state_guard",
      "arr_series_addition_intent_no_delete",
      "arr_series_addition_event_no_update",
      "arr_series_addition_event_no_delete",
      "arr_series_addition_intent_audit_insert",
      "arr_series_addition_intent_audit_update",
      "arr_series_addition_grant_activation_guard",
      "arr_series_addition_grant_revoke",
    ]) {
      requireSchema(
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name=? AND type='trigger'",
          )
          .get(name),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    for (const [name, columns, pk] of [
      [
        "arr_episode_monitoring_grants",
        "user_id,instance_id,activation_id,write_epoch,approved_at_ms",
        2,
      ],
      [
        "arr_episode_monitoring_intents",
        "id,creator_id,instance_id,activation_id,write_epoch,revision,channel,series_id,tvdb_id,operation,include_specials,targets_json,changed_ids_json,evidence_digest,expected_observation_digest,state,reason,created_at_ms,updated_at_ms,claim_digest,dispatched_at_ms",
        1,
      ],
      [
        "arr_episode_monitoring_events",
        "id,intent_id,observed_at_ms,state,reason",
        1,
      ],
      [
        "arr_episode_monitoring_reversals",
        "undo_intent_id,original_intent_id",
        1,
      ],
      [
        "arr_episode_mode_steps",
        "intent_id,review_id,step,decision_digest,before_observation_digest,prior_intent_id",
        1,
      ],
    ]) {
      requireSchema(table.get(name), "DATABASE_SCHEMA_LAYOUT");
      db.prepare("SELECT " + columns + " FROM " + name + " LIMIT 0");
      requireSchema(
        db
          .prepare(
            "SELECT count(*) AS n FROM pragma_table_info('" +
              name +
              "') WHERE pk>0",
          )
          .get()?.n === pk,
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    requireSchema(
      db
        .prepare(
          `SELECT 1 FROM pragma_index_list('arr_episode_monitoring_intents') WHERE name='arr_episode_monitoring_pending_guard' AND "unique"=1 AND partial=1`,
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      db
        .prepare(
          `SELECT 1 FROM pragma_index_list('arr_episode_mode_steps') WHERE name='arr_episode_mode_steps_review_step_idx' AND "unique"=1`,
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const name of [
      "arr_episode_monitoring_identity_guard",
      "arr_episode_monitoring_state_guard",
      "arr_episode_monitoring_insert_guard",
      "arr_episode_monitoring_intent_no_delete",
      "arr_episode_monitoring_event_no_update",
      "arr_episode_monitoring_event_no_delete",
      "arr_episode_monitoring_audit_insert",
      "arr_episode_monitoring_audit_update",
      "arr_episode_monitoring_grant_activation_guard",
      "arr_episode_monitoring_grant_revoke",
      "arr_episode_monitoring_grant_no_update",
      "arr_episode_monitoring_reversal_insert_guard",
      "arr_episode_monitoring_reversal_no_update",
      "arr_episode_monitoring_reversal_no_delete",
      "arr_episode_mode_step_insert_guard",
      "arr_episode_mode_step_no_update",
      "arr_episode_mode_step_no_delete",
    ]) {
      requireSchema(
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name=? AND type='trigger'",
          )
          .get(name),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    for (const [name, columns, pk] of [
      [
        "arr_movie_monitoring_grants",
        "user_id,instance_id,activation_id,write_epoch,approved_at_ms",
        2,
      ],
      [
        "arr_movie_monitoring_intents",
        "id,creator_id,instance_id,activation_id,write_epoch,revision,channel,native_movie_id,tmdb_id,before_monitored,monitored,evidence_digest,expected_observation_digest,state,reason,created_at_ms,updated_at_ms,claim_digest,dispatched_at_ms",
        1,
      ],
      [
        "arr_movie_monitoring_events",
        "id,intent_id,observed_at_ms,state,reason",
        1,
      ],
      [
        "arr_movie_monitoring_reversals",
        "undo_intent_id,original_intent_id",
        1,
      ],
    ]) {
      requireSchema(table.get(name), "DATABASE_SCHEMA_LAYOUT");
      db.prepare("SELECT " + columns + " FROM " + name + " LIMIT 0");
      requireSchema(
        db
          .prepare(
            "SELECT count(*) AS n FROM pragma_table_info('" +
              name +
              "') WHERE pk>0",
          )
          .get()?.n === pk,
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    requireSchema(
      db
        .prepare(
          `SELECT 1 FROM pragma_index_list('arr_movie_monitoring_intents') WHERE name='arr_movie_monitoring_pending_guard' AND "unique"=1 AND partial=1`,
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      db
        .prepare(
          `SELECT 1 FROM pragma_index_list('arr_movie_monitoring_intents') WHERE name='arr_movie_monitoring_native_pending_guard' AND "unique"=1 AND partial=1`,
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const name of [
      "arr_movie_monitoring_identity_guard",
      "arr_movie_monitoring_state_guard",
      "arr_movie_monitoring_insert_guard",
      "arr_movie_monitoring_intent_no_delete",
      "arr_movie_monitoring_event_no_update",
      "arr_movie_monitoring_event_no_delete",
      "arr_movie_monitoring_audit_insert",
      "arr_movie_monitoring_audit_update",
      "arr_movie_monitoring_grant_activation_guard",
      "arr_movie_monitoring_grant_revoke",
      "arr_movie_monitoring_grant_no_update",
      "arr_movie_monitoring_reversal_insert_guard",
      "arr_movie_monitoring_reversal_no_update",
      "arr_movie_monitoring_reversal_no_delete",
    ]) {
      requireSchema(
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name=? AND type='trigger'",
          )
          .get(name),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    for (const [name, columns, pk] of [
      [
        "arr_series_policy_grants",
        "user_id,instance_id,activation_id,write_epoch,approved_at_ms",
        2,
      ],
      [
        "arr_series_policy_intents",
        "id,creator_id,instance_id,activation_id,write_epoch,revision,channel,series_id,tvdb_id,policy_kind,before_enabled,enabled,evidence_digest,expected_observation_digest,state,reason,created_at_ms,updated_at_ms,claim_digest,dispatched_at_ms",
        1,
      ],
      [
        "arr_series_policy_events",
        "id,intent_id,observed_at_ms,state,reason",
        1,
      ],
      ["arr_series_policy_reversals", "undo_intent_id,original_intent_id", 1],
    ]) {
      requireSchema(table.get(name), "DATABASE_SCHEMA_LAYOUT");
      db.prepare("SELECT " + columns + " FROM " + name + " LIMIT 0");
      requireSchema(
        db
          .prepare(
            "SELECT count(*) AS n FROM pragma_table_info('" +
              name +
              "') WHERE pk>0",
          )
          .get()?.n === pk,
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    requireSchema(
      db
        .prepare(
          `SELECT 1 FROM pragma_index_list('arr_series_policy_intents') WHERE name='arr_series_policy_pending_guard' AND "unique"=1 AND partial=1`,
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      db
        .prepare(
          `SELECT 1 FROM pragma_index_list('arr_series_policy_intents') WHERE name='arr_series_policy_native_pending_guard' AND "unique"=1 AND partial=1`,
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const name of [
      "arr_series_policy_identity_guard",
      "arr_series_policy_state_guard",
      "arr_series_policy_insert_guard",
      "arr_series_policy_intent_no_delete",
      "arr_series_policy_event_no_update",
      "arr_series_policy_event_no_delete",
      "arr_series_policy_audit_insert",
      "arr_series_policy_audit_update",
      "arr_series_policy_grant_activation_guard",
      "arr_series_policy_grant_revoke",
      "arr_series_policy_grant_no_update",
      "arr_series_policy_reversal_insert_guard",
      "arr_series_policy_reversal_no_update",
      "arr_series_policy_reversal_no_delete",
      "arr_series_policy_episode_pending_guard",
      "arr_episode_monitoring_policy_pending_guard",
      "arr_series_policy_episode_later_undo_guard",
      "arr_episode_monitoring_policy_later_undo_guard",
    ]) {
      requireSchema(
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name=? AND type='trigger'",
          )
          .get(name),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    for (const [name, columns, pk] of [
      [
        "arr_season_policy_grants",
        "user_id,instance_id,activation_id,write_epoch,approved_at_ms",
        2,
      ],
      [
        "arr_season_policy_intents",
        "id,creator_id,instance_id,activation_id,write_epoch,revision,channel,series_id,tvdb_id,season_number,before_enabled,enabled,evidence_digest,expected_observation_digest,state,reason,created_at_ms,updated_at_ms,claim_digest,dispatched_at_ms",
        1,
      ],
      [
        "arr_season_policy_events",
        "id,intent_id,observed_at_ms,state,reason",
        1,
      ],
      ["arr_season_policy_reversals", "undo_intent_id,original_intent_id", 1],
    ]) {
      requireSchema(table.get(name), "DATABASE_SCHEMA_LAYOUT");
      db.prepare("SELECT " + columns + " FROM " + name + " LIMIT 0");
      requireSchema(
        db
          .prepare(
            "SELECT count(*) AS n FROM pragma_table_info('" +
              name +
              "') WHERE pk>0",
          )
          .get()?.n === pk,
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    requireSchema(
      db
        .prepare(
          `SELECT 1 FROM pragma_index_list('arr_season_policy_intents') WHERE name='arr_season_policy_pending_guard' AND "unique"=1 AND partial=1`,
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      db
        .prepare(
          `SELECT 1 FROM pragma_index_list('arr_season_policy_intents') WHERE name='arr_season_policy_native_pending_guard' AND "unique"=1 AND partial=1`,
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const name of [
      "arr_season_policy_identity_guard",
      "arr_season_policy_state_guard",
      "arr_season_policy_insert_guard",
      "arr_season_policy_intent_no_delete",
      "arr_season_policy_event_no_update",
      "arr_season_policy_event_no_delete",
      "arr_season_policy_audit_insert",
      "arr_season_policy_audit_update",
      "arr_season_policy_grant_activation_guard",
      "arr_season_policy_grant_revoke",
      "arr_season_policy_grant_no_update",
      "arr_season_policy_reversal_insert_guard",
      "arr_season_policy_reversal_no_update",
      "arr_season_policy_reversal_no_delete",
      "arr_season_policy_episode_pending_guard",
      "arr_episode_monitoring_season_policy_pending_guard",
      "arr_season_policy_episode_later_undo_guard",
      "arr_episode_monitoring_season_policy_later_undo_guard",
      "arr_season_policy_series_pending_guard",
      "arr_series_policy_season_policy_pending_guard",
      "arr_season_policy_series_later_undo_guard",
      "arr_series_policy_season_policy_later_undo_guard",
    ]) {
      requireSchema(
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name=? AND type='trigger'",
          )
          .get(name),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    requireSchema(
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_account_security_owner_idx' AND type='index'",
        )
        .get() &&
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='arr_account_security_retention_idx' AND type='index'",
          )
          .get() &&
        db
          .prepare(
            "SELECT 1 FROM pragma_foreign_key_list('arr_account_security_notifications') WHERE \"from\"='user_id' AND \"table\"='user_accounts' AND on_delete='CASCADE'",
          )
          .get() &&
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name='arr_account_security_mfa_confirmed' AND type='trigger' AND tbl_name='totp_factors'",
          )
          .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_security_notification_retention_idx' AND type='index'",
        )
        .get() &&
        db
          .prepare(
            "SELECT 1 FROM pragma_index_list('arr_security_notifications') AS i WHERE i.\"unique\"=1 AND (SELECT group_concat(name,',') FROM (SELECT name FROM pragma_index_info(i.name) ORDER BY seqno))='code,slot'",
          )
          .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_calendar_observation_retention_idx' AND type='index'",
        )
        .get() &&
        db
          .prepare(
            "SELECT 1 FROM pragma_foreign_key_list('arr_calendar_notification_details') WHERE \"from\"='event_id' AND \"table\"='arr_notification_events' AND on_delete='CASCADE'",
          )
          .get() &&
        db
          .prepare(
            "SELECT 1 FROM pragma_foreign_key_list('arr_notification_delivery_items') WHERE \"from\"='event_id' AND \"table\"='arr_notification_events' AND on_delete='CASCADE'",
          )
          .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_notification_delivery_claim_idx' AND type='index' AND sql LIKE '%WHERE claim_digest IS NOT NULL%'",
        )
        .get() &&
        db
          .prepare(
            "SELECT 1 FROM pragma_foreign_key_list('arr_notification_delivery_items') WHERE \"from\"='delivery_id' AND \"table\"='arr_notification_deliveries' AND on_delete='CASCADE'",
          )
          .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_download_observations"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT instance_id,activation_id,observed_at_ms,slot,state,queue_json,history_json FROM arr_download_observations LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_download_observations_retention_idx' AND type='index'",
        )
        .get() &&
        db
          .prepare(
            `SELECT 1 FROM pragma_foreign_key_list('arr_download_observations') WHERE "from"='instance_id' AND "table"='arr_instances' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
          )
          .get() &&
        db
          .prepare(
            `SELECT count(*) AS n FROM pragma_table_info('arr_download_observations') WHERE (name='instance_id' AND pk=1) OR (name='activation_id' AND pk=2) OR (name='slot' AND pk=3)`,
          )
          .get()?.n === 3,
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_download_stagnation"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT instance_id,activation_id,observed_at_ms,threshold_minutes,rows_json FROM arr_download_stagnation LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          `SELECT 1 FROM pragma_foreign_key_list('arr_download_stagnation') WHERE "from"='instance_id' AND "table"='arr_instances' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    const schedulerForeignKey = db
      .prepare(
        `SELECT 1 FROM pragma_foreign_key_list('arr_command_intents') WHERE "from"='scheduler_run_id' AND "table"='arr_scheduled_search_runs' AND "to"='id' AND on_delete='RESTRICT' AND on_update='RESTRICT'`,
      )
      .get();
    const schedulerSourceIndex = db
      .prepare(
        `SELECT sql FROM sqlite_schema WHERE name='arr_scheduled_search_runs_one_source' AND type='index'`,
      )
      .get()?.sql;
    const schedulerTargetIndex = db
      .prepare(
        `SELECT sql FROM sqlite_schema WHERE name='arr_command_scheduler_target_key' AND type='index'`,
      )
      .get()?.sql;
    requireSchema(
      schedulerForeignKey &&
        typeof schedulerSourceIndex === "string" &&
        schedulerSourceIndex
          .replace(/\s+/gu, " ")
          .endsWith(
            `ON "arr_scheduled_search_runs"("instance_id") WHERE "instance_id" IS NOT NULL AND "state"='claimed'`,
          ) &&
        typeof schedulerTargetIndex === "string" &&
        schedulerTargetIndex
          .replace(/\s+/gu, " ")
          .endsWith(
            `ON "arr_command_intents"("scheduler_run_id","target_kind","item_id") WHERE "scheduler_run_id" IS NOT NULL`,
          ) &&
        db
          .prepare(
            "SELECT count(*) AS n FROM sqlite_schema WHERE type='trigger' AND name IN ('arr_command_scheduler_identity_guard','arr_command_scheduler_identity_immutable','arr_command_event_origin_guard')",
          )
          .get()?.n === 3,
      "DATABASE_SCHEMA_LAYOUT",
    );
    const commandGate = db
      .prepare(
        "SELECT id, write_hold, hold_reason FROM arr_command_ledger_state",
      )
      .all();
    const migrationReview = db
      .prepare(
        "SELECT id,reviewer_id,reviewed_at_ms,evidence FROM arr_command_migration_review",
      )
      .all();
    const migrationReviewFk = db
      .prepare(
        `SELECT 1 FROM pragma_foreign_key_list('arr_command_migration_review') WHERE "from"='reviewer_id' AND "table"='user_accounts' AND "to"='id' AND on_delete='SET NULL' AND on_update='RESTRICT'`,
      )
      .get();
    const unresolvedIndex = db
      .prepare(
        `SELECT name FROM pragma_index_list('arr_command_intents') WHERE name = 'arr_command_unresolved_target_key' AND "unique" = 1 AND partial = 1`,
      )
      .get();
    const unresolvedColumns = db
      .prepare(
        "SELECT name FROM pragma_index_info('arr_command_unresolved_target_key') ORDER BY seqno",
      )
      .all();
    const unresolvedSql = db
      .prepare(
        "SELECT sql FROM sqlite_schema WHERE name = 'arr_command_unresolved_target_key' AND type='index'",
      )
      .get()?.sql;
    const batchIndex = db
      .prepare(
        `SELECT name FROM pragma_index_list('arr_command_intents') WHERE name='arr_command_batch_position_key' AND "unique"=1 AND partial=1`,
      )
      .get();
    const batchColumns = db
      .prepare(
        "SELECT name FROM pragma_index_info('arr_command_batch_position_key') ORDER BY seqno",
      )
      .all();
    const batchSql = db
      .prepare(
        "SELECT sql FROM sqlite_schema WHERE name='arr_command_batch_position_key' AND type='index'",
      )
      .get()?.sql;
    const eventIndex = db
      .prepare(
        `SELECT name FROM pragma_index_list('arr_command_events') WHERE name='arr_command_events_command_id_state_key' AND "unique"=1 AND partial=0`,
      )
      .get();
    const eventColumns = db
      .prepare(
        "SELECT name FROM pragma_index_info('arr_command_events_command_id_state_key') ORDER BY seqno",
      )
      .all();
    const cmdForeignKeys = db
      .prepare(
        `SELECT "from" AS name,"table" AS target FROM pragma_foreign_key_list('arr_command_intents') WHERE "to"='id' AND on_delete='SET NULL' AND on_update='RESTRICT' ORDER BY "from"`,
      )
      .all();
    const eventForeignKey = db
      .prepare(
        `SELECT 1 FROM pragma_foreign_key_list('arr_command_events') WHERE "from"='command_id' AND "table"='arr_command_intents' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
      )
      .get();
    requireSchema(
      commandGate.length === 1 &&
        commandGate[0]?.id === 1 &&
        ((commandGate[0].write_hold === 0 &&
          commandGate[0].hold_reason === "fresh") ||
          (commandGate[0].write_hold === 1 &&
            ["migration-review", "restored"].includes(
              commandGate[0].hold_reason,
            ))) &&
        migrationReviewFk &&
        migrationReview.length <= 1 &&
        migrationReview.every(
          (r) =>
            r.id === 1 &&
            r.evidence === "empty-migration-journal" &&
            typeof r.reviewed_at_ms === "number" &&
            Number.isSafeInteger(r.reviewed_at_ms) &&
            r.reviewed_at_ms > 0 &&
            commandGate[0].hold_reason !== "migration-review",
        ) &&
        unresolvedIndex &&
        JSON.stringify(unresolvedColumns.map((c) => c.name)) ===
          JSON.stringify(["instance_id", "target_kind", "item_id"]) &&
        typeof unresolvedSql === "string" &&
        unresolvedSql
          .replace(/\s+/gu, " ")
          .endsWith(
            `WHERE "instance_id" IS NOT NULL AND "state" IN ('reserved', 'dispatching', 'accepted', 'outcome-unknown') AND "reconciled_at_ms" IS NULL`,
          ) &&
        batchIndex &&
        JSON.stringify(batchColumns.map((c) => c.name)) ===
          JSON.stringify([
            "creator_id",
            "instance_id",
            "batch_ref",
            "batch_position",
          ]) &&
        typeof batchSql === "string" &&
        batchSql
          .replace(/\s+/gu, " ")
          .endsWith(
            'WHERE "creator_id" IS NOT NULL AND "instance_id" IS NOT NULL AND "batch_ref" IS NOT NULL',
          ) &&
        cmdForeignKeys.length === 2 &&
        cmdForeignKeys[0]?.name === "creator_id" &&
        cmdForeignKeys[0]?.target === "user_accounts" &&
        cmdForeignKeys[1]?.name === "instance_id" &&
        cmdForeignKeys[1]?.target === "arr_instances" &&
        eventForeignKey &&
        eventIndex &&
        JSON.stringify(eventColumns.map((c) => c.name)) ===
          JSON.stringify(["command_id", "state"]),
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const [name, columns, pk, index, fks] of [
      [
        "library_quality_goals",
        "id,creator_id,criterion,due_on,status,version,created_at_ms,updated_at_ms",
        ["id"],
        "library_quality_goals_creator_idx",
        [["creator_id", "user_accounts"]],
      ],
      [
        "library_quality_goal_targets",
        "goal_id,ordinal,source_id,activation_id,source_revision,kind,native_id,tmdb_id,series_id,season_number,episode_number,profile_revision",
        ["goal_id", "ordinal"],
        "library_quality_goal_targets_identity_idx",
        [["goal_id", "library_quality_goals"]],
      ],
      [
        "library_quality_goal_schedules",
        "goal_id,definition_version,version,interval_days,status,reason,next_due_at_ms,claim_id,claimed_at_ms",
        ["goal_id"],
        "library_quality_goal_schedules_due_idx",
        [["goal_id", "library_quality_goals"]],
      ],
      [
        "library_quality_goal_notices",
        "id,goal_id,definition_version,code,observed_at_ms,read_at_ms",
        ["id"],
        "library_quality_goal_notices_recent_idx",
        [["goal_id", "library_quality_goals"]],
      ],
      [
        "library_watch_status",
        "user_id,kind,canonical_id,season_number,episode_number,status,version,updated_at_ms",
        ["user_id", "kind", "canonical_id", "season_number", "episode_number"],
        "library_watch_status_series_idx",
        [["user_id", "user_accounts"]],
      ],
      [
        "library_personal_lists",
        "id,owner_id,name,kind,version,created_at_ms,updated_at_ms",
        ["id"],
        "library_personal_lists_owner_idx",
        [["owner_id", "user_accounts"]],
      ],
      [
        "library_personal_list_items",
        "list_id,kind,canonical_id,title,position,added_at_ms",
        ["list_id", "kind", "canonical_id"],
        "library_personal_list_items_order_idx",
        [["list_id", "library_personal_lists"]],
      ],
      [
        "library_personal_list_shares",
        "list_id,recipient_id,shared_at_ms",
        ["list_id", "recipient_id"],
        "library_personal_list_shares_recipient_idx",
        [
          ["list_id", "library_personal_lists"],
          ["recipient_id", "user_accounts"],
        ],
      ],
    ]) {
      requireSchema(table.get(name), "DATABASE_SCHEMA_LAYOUT");
      db.prepare(`SELECT ${columns} FROM ${name} LIMIT 0`);
      const primary = db
        .prepare(
          `SELECT name FROM pragma_table_info('${name}') WHERE pk>0 ORDER BY pk`,
        )
        .all()
        .map((row) => row.name);
      const relations = db
        .prepare(
          `SELECT "from" AS column_name,"table" AS target FROM pragma_foreign_key_list('${name}') WHERE "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
        )
        .all();
      requireSchema(
        JSON.stringify(primary) === JSON.stringify(pk) &&
          relations.length === fks.length &&
          fks.every(([column, target]) =>
            relations.some(
              (r) => r.column_name === column && r.target === target,
            ),
          ) &&
          db
            .prepare(
              "SELECT 1 FROM sqlite_schema WHERE name=? AND type='index'",
            )
            .get(index),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    requireSchema(
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='library_personal_lists_builtin_idx' AND type='index' AND sql LIKE '%WHERE %kind% IN%'",
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    const qualityGoalTargetIndex = db
      .prepare(
        "SELECT name, \"unique\" AS is_unique FROM pragma_index_list('library_quality_goal_targets') WHERE name='library_quality_goal_targets_identity_idx'",
      )
      .get();
    const qualityGoalTargetColumns = db
      .prepare(
        "SELECT name FROM pragma_index_info('library_quality_goal_targets_identity_idx') ORDER BY seqno",
      )
      .all()
      .map((row) => row.name);
    requireSchema(
      qualityGoalTargetIndex?.is_unique === 1 &&
        JSON.stringify(qualityGoalTargetColumns) ===
          JSON.stringify(["goal_id", "source_id", "kind", "native_id"]),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("library_quality_goal_progress"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT goal_id,definition_version,evaluated_at_ms,total,met,not_met,unknown,profile_changed FROM library_quality_goal_progress LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          "SELECT count(*) AS n FROM pragma_table_info('library_quality_goal_progress') WHERE name='goal_id' AND pk=1",
        )
        .get()?.n === 1 &&
        db
          .prepare(
            `SELECT count(*) AS n FROM pragma_foreign_key_list('library_quality_goal_progress') WHERE "from"='goal_id' AND "table"='library_quality_goals' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
          )
          .get()?.n === 1,
      "DATABASE_SCHEMA_LAYOUT",
    );
    const productionGoalConsentStatement = manifest
      .get("20270102153500_production_quality_goal_schedule")
      ?.sql.split(/\n(?=CREATE |COMMIT;)/u)
      .find((part) =>
        part.startsWith(
          "CREATE TABLE library_production_quality_goal_consents ",
        ),
      );
    requireSchema(
      productionGoalConsentStatement &&
        table.get("library_production_quality_goal_consents") &&
        db
          .prepare(
            "SELECT sql FROM sqlite_schema WHERE name='library_production_quality_goal_consents' AND type='table'",
          )
          .get()
          ?.sql?.trim() ===
          productionGoalConsentStatement.trim().replace(/;$/u, ""),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT goal_id,schedule_version,definition_version,assignment_revision,factor_id,factor_confirmed_at_ms,source_grant_revision FROM library_production_quality_goal_consents LIMIT 0",
    );
    const productionGroupGoalStatement = manifest
      .get("20270102174500_production_quality_goal_group_schedule")
      ?.sql.split(/\n(?=CREATE |COMMIT;)/u)
      .find((part) =>
        part.startsWith(
          "CREATE TABLE library_production_quality_goal_group_consents ",
        ),
      );
    requireSchema(
      productionGroupGoalStatement &&
        table.get("library_production_quality_goal_group_consents") &&
        db
          .prepare(
            "SELECT sql FROM sqlite_schema WHERE name='library_production_quality_goal_group_consents' AND type='table'",
          )
          .get()
          ?.sql?.trim() ===
          productionGroupGoalStatement.trim().replace(/;$/u, ""),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT goal_id,selection_digest FROM library_production_quality_goal_group_consents LIMIT 0",
    );
    const productionNamedGoalStatement = manifest
      .get("20270102193000_production_quality_goal_named_schedule")
      ?.sql.split(/\n(?=CREATE |COMMIT;)/u)
      .find((part) =>
        part.startsWith(
          "CREATE TABLE library_production_quality_goal_named_consents ",
        ),
      );
    requireSchema(
      productionNamedGoalStatement &&
        table.get("library_production_quality_goal_named_consents") &&
        db
          .prepare(
            "SELECT sql FROM sqlite_schema WHERE name='library_production_quality_goal_named_consents' AND type='table'",
          )
          .get()
          ?.sql?.trim() ===
          productionNamedGoalStatement.trim().replace(/;$/u, ""),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT goal_id,reference_kind,selection_digest FROM library_production_quality_goal_named_consents LIMIT 0",
    );
    const productionAggregateGoalStatement = manifest
      .get("20270102212000_production_quality_goal_aggregate_schedule")
      ?.sql.split(/\n(?=CREATE |COMMIT;)/u)
      .find((part) =>
        part.startsWith(
          "CREATE TABLE library_production_quality_goal_aggregate_consents ",
        ),
      );
    requireSchema(
      productionAggregateGoalStatement &&
        table.get("library_production_quality_goal_aggregate_consents") &&
        db
          .prepare(
            "SELECT sql FROM sqlite_schema WHERE name='library_production_quality_goal_aggregate_consents' AND type='table'",
          )
          .get()
          ?.sql?.trim() ===
          productionAggregateGoalStatement.trim().replace(/;$/u, ""),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT goal_id,reference_kind,selection_digest FROM library_production_quality_goal_aggregate_consents LIMIT 0",
    );
    const qualityScheduleClaimIndex = db
      .prepare(
        "SELECT sql FROM sqlite_schema WHERE type='index' AND name='library_quality_goal_schedules_single_claim_idx' AND tbl_name='library_quality_goal_schedules'",
      )
      .get()?.sql;
    requireSchema(
      typeof qualityScheduleClaimIndex === "string" &&
        qualityScheduleClaimIndex.replace(/\s+/gu, " ") ===
          "CREATE UNIQUE INDEX library_quality_goal_schedules_single_claim_idx ON library_quality_goal_schedules((1)) WHERE claim_id IS NOT NULL",
      "DATABASE_SCHEMA_LAYOUT",
    );
    const qualityScheduleTriggers = [
      "grant_deleted",
      "grant_moved",
      "owner_changed",
      "connection_deleted",
      "connection_changed",
      "instance_changed",
      "draft_created",
      "goal_changed",
    ];
    requireSchema(
      qualityScheduleTriggers.every(
        (name) =>
          !!db
            .prepare(
              "SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name=? AND sql LIKE '%UPDATE library_quality_goal_schedules SET status=''suspended''%'",
            )
            .get(`library_quality_schedule_${name}`),
      ),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_calendar_subscription_clock") &&
        table.get("arr_calendar_subscriptions"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT singleton,high_water_ms FROM arr_calendar_subscription_clock LIMIT 0",
    );
    db.prepare(
      "SELECT id,owner_id,sonarr_source_id,radarr_source_id,sonarr_revision,radarr_revision,digest,horizon_days,include_unmonitored,file_state,event_kind,monitoring,expires_at_ms FROM arr_calendar_subscriptions LIMIT 0",
    );
    const subscriptionGrants = db
      .prepare(
        `SELECT id,seq,"from","to","table",on_delete,on_update FROM pragma_foreign_key_list('arr_calendar_subscriptions') ORDER BY id,seq`,
      )
      .all();
    const subscriptionGrantKeys = new Map();
    for (const fk of subscriptionGrants) {
      requireSchema(
        fk.table === "arr_instance_grants" &&
          fk.on_delete === "CASCADE" &&
          fk.on_update === "RESTRICT",
        "DATABASE_SCHEMA_LAYOUT",
      );
      const entries = subscriptionGrantKeys.get(fk.id) ?? [];
      entries.push(fk.from + ":" + fk.to);
      subscriptionGrantKeys.set(fk.id, entries);
    }
    const subscriptionUnique = db
      .prepare(
        `SELECT name FROM pragma_index_list('arr_calendar_subscriptions') WHERE "unique"=1`,
      )
      .all()
      .some(
        (idx) =>
          JSON.stringify(
            db
              .prepare("SELECT name FROM pragma_index_info(?) ORDER BY seqno")
              .all(idx.name)
              .map((row) => row.name),
          ) === JSON.stringify(["digest"]),
      );
    requireSchema(
      JSON.stringify(
        [...subscriptionGrantKeys.values()].map((v) => v.join(",")).sort(),
      ) ===
        JSON.stringify([
          "owner_id:user_id,radarr_source_id:instance_id",
          "owner_id:user_id,sonarr_source_id:instance_id",
        ]) &&
        subscriptionUnique &&
        db
          .prepare(
            "SELECT count(*) AS n FROM arr_calendar_subscription_clock WHERE singleton=1 AND typeof(high_water_ms)='integer' AND high_water_ms BETWEEN 0 AND 253370764800000",
          )
          .get()?.n === 1 &&
        [
          "owner_changed",
          "connection_deleted",
          "connection_changed",
          "instance_changed",
          "draft_created",
        ].every(
          (name) =>
            !!db
              .prepare(
                "SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name=? AND sql LIKE '%DELETE FROM arr_calendar_subscriptions%'",
              )
              .get("arr_calendar_subscriptions_" + name),
        ),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("library_quality_goal_groups"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT goal_id,kind,source_id,native_id,provider_id,state,checked_at_ms,list_id,series_json,series_source_id FROM library_quality_goal_groups LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          `SELECT count(*) AS n FROM pragma_foreign_key_list('library_quality_goal_groups') WHERE "from"='goal_id' AND "table"='library_quality_goals' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
        )
        .get()?.n === 1,
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("library_quality_goal_notice_preferences"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT goal_id,mode,version FROM library_quality_goal_notice_preferences LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          "SELECT count(*) AS n FROM pragma_table_info('library_quality_goal_notice_preferences') WHERE name='goal_id' AND pk=1",
        )
        .get()?.n === 1 &&
        db
          .prepare(
            `SELECT count(*) AS n FROM pragma_foreign_key_list('library_quality_goal_notice_preferences') WHERE "from"='goal_id' AND "table"='library_quality_goals' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
          )
          .get()?.n === 1,
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      db
        .prepare(
          `SELECT count(*) AS n FROM pragma_index_list('library_quality_goal_notices') WHERE name='library_quality_goal_notices_dedup_idx' AND "unique"=1`,
        )
        .get()?.n === 1 &&
        JSON.stringify(
          db
            .prepare(
              "SELECT name FROM pragma_index_info('library_quality_goal_notices_dedup_idx') ORDER BY seqno",
            )
            .all()
            .map((row) => row.name),
        ) === JSON.stringify(["goal_id", "definition_version", "code"]),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("dashboard_layout_preferences"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT user_id,widgets,version,updated_at_ms FROM dashboard_layout_preferences LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          "SELECT count(*) AS n FROM pragma_table_info('dashboard_layout_preferences') WHERE name='user_id' AND pk=1",
        )
        .get()?.n === 1 &&
        db
          .prepare(
            `SELECT count(*) AS n FROM pragma_foreign_key_list('dashboard_layout_preferences') WHERE "from"='user_id' AND "table"='user_accounts' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
          )
          .get()?.n === 1,
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("library_taste_preferences"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT user_id,liked_genres,excluded_genres,minimum_rating_tenths,ended_series_only,version,updated_at_ms FROM library_taste_preferences LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          "SELECT count(*) AS n FROM pragma_table_info('library_taste_preferences') WHERE name='user_id' AND pk=1",
        )
        .get()?.n === 1 &&
        db
          .prepare(
            `SELECT count(*) AS n FROM pragma_foreign_key_list('library_taste_preferences') WHERE "from"='user_id' AND "table"='user_accounts' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
          )
          .get()?.n === 1,
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_personal_media_preferences"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT user_id,instance_id,binding_revision,target_key,priority,exclusion,until_ms,reason,version,updated_at_ms FROM arr_personal_media_preferences LIMIT 0",
    );
    const personalKey = db
      .prepare(
        "SELECT name FROM pragma_table_info('arr_personal_media_preferences') WHERE pk>0 ORDER BY pk",
      )
      .all();
    const personalFks = db
      .prepare(
        `SELECT "from" AS name,"table" AS target FROM pragma_foreign_key_list('arr_personal_media_preferences') WHERE "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT' ORDER BY "from"`,
      )
      .all();
    const personalIndex = db
      .prepare(
        "SELECT name FROM pragma_index_info('arr_personal_media_preferences_instance_id_idx') ORDER BY seqno",
      )
      .all();
    requireSchema(
      JSON.stringify(personalKey.map((c) => c.name)) ===
        JSON.stringify([
          "user_id",
          "instance_id",
          "binding_revision",
          "target_key",
        ]) &&
        personalFks.length === 2 &&
        personalFks[0]?.name === "instance_id" &&
        personalFks[0]?.target === "arr_instances" &&
        personalFks[1]?.name === "user_id" &&
        personalFks[1]?.target === "user_accounts" &&
        personalIndex.length === 1 &&
        personalIndex[0]?.name === "instance_id",
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_targeted_search_grants"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT user_id,instance_id,activation_id,write_epoch,approved_at_ms FROM arr_targeted_search_grants LIMIT 0",
    );
    const commandGrantPk = db
      .prepare(
        "SELECT name FROM pragma_table_info('arr_targeted_search_grants') WHERE pk>0 ORDER BY pk",
      )
      .all();
    const commandGrantFks = db
      .prepare(
        `SELECT "from" AS name,"table" AS target,"to" AS destination FROM pragma_foreign_key_list('arr_targeted_search_grants') WHERE on_delete='CASCADE' AND on_update='RESTRICT' ORDER BY "table","from"`,
      )
      .all();
    const commandGrantIndex = db
      .prepare(
        "SELECT name FROM pragma_index_info('arr_targeted_search_grants_instance_id_idx') ORDER BY seqno",
      )
      .all();
    requireSchema(
      JSON.stringify(commandGrantPk.map((c) => c.name)) ===
        JSON.stringify(["user_id", "instance_id"]) &&
        JSON.stringify(
          commandGrantFks.map((c) => [c.name, c.target, c.destination]),
        ) ===
          JSON.stringify([
            ["instance_id", "arr_instance_connections", "instance_id"],
            ["instance_id", "arr_instance_grants", "instance_id"],
            ["user_id", "arr_instance_grants", "user_id"],
          ]) &&
        commandGrantIndex.length === 1 &&
        commandGrantIndex[0]?.name === "instance_id",
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("arr_release_grab_grants"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT user_id,instance_id,activation_id,write_epoch,approved_at_ms FROM arr_release_grab_grants LIMIT 0",
    );
    const releaseGrantPk = db
      .prepare(
        "SELECT name FROM pragma_table_info('arr_release_grab_grants') WHERE pk>0 ORDER BY pk",
      )
      .all();
    const releaseGrantFks = db
      .prepare(
        `SELECT "from" AS name,"table" AS target,"to" AS destination FROM pragma_foreign_key_list('arr_release_grab_grants') WHERE on_delete='CASCADE' AND on_update='RESTRICT' ORDER BY "table","from"`,
      )
      .all();
    const releaseGrantIndex = db
      .prepare(
        "SELECT name FROM pragma_index_info('arr_release_grab_grants_instance_id_idx') ORDER BY seqno",
      )
      .all();
    requireSchema(
      JSON.stringify(releaseGrantPk.map((c) => c.name)) ===
        JSON.stringify(["user_id", "instance_id"]) &&
        JSON.stringify(
          releaseGrantFks.map((c) => [c.name, c.target, c.destination]),
        ) ===
          JSON.stringify([
            ["instance_id", "arr_instance_connections", "instance_id"],
            ["instance_id", "arr_instance_grants", "instance_id"],
            ["user_id", "arr_instance_grants", "user_id"],
          ]) &&
        releaseGrantIndex.length === 1 &&
        releaseGrantIndex[0]?.name === "instance_id",
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const name of [
      "arr_release_grab_epoch_guard",
      "arr_release_grab_epoch_immutable",
    ]) {
      requireSchema(
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name=? AND type='trigger'",
          )
          .get(name),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    requireSchema(
      table.get("arr_release_grab_evidence"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT command_id,version,key_generation,scope_digest,reference_digest,torrent_digest FROM arr_release_grab_evidence LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          "SELECT name FROM pragma_table_info('arr_release_grab_evidence') WHERE pk=1",
        )
        .get()?.name === "command_id",
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      db
        .prepare(
          `SELECT 1 FROM pragma_foreign_key_list('arr_release_grab_evidence') WHERE "from"='command_id' AND "table"='arr_command_intents' AND "to"='id' AND on_delete='CASCADE' AND on_update='RESTRICT'`,
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const name of [
      "arr_release_evidence_reservation_guard",
      "arr_release_evidence_immutable",
      "arr_release_evidence_erase_anonymized",
    ])
      requireSchema(
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name=? AND type='trigger'",
          )
          .get(name),
        "DATABASE_SCHEMA_LAYOUT",
      );
    requireSchema(
      table.get("oauth_provider_binding") && table.get("oauth_provider_state"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT id,binding_digest,high_water_ms,revocation_hold FROM oauth_provider_binding LIMIT 0",
    );
    db.prepare(
      "SELECT model,id_digest,uid_digest,grant_digest,expires_at_ms,envelope FROM oauth_provider_state LIMIT 0",
    );
    const providerKey = db
      .prepare(
        "SELECT name FROM pragma_table_info('oauth_provider_state') WHERE pk>0 ORDER BY pk",
      )
      .all()
      .map((row) => row.name);
    const bindingKey = db
      .prepare(
        "SELECT name FROM pragma_table_info('oauth_provider_binding') WHERE pk>0 ORDER BY pk",
      )
      .all()
      .map((row) => row.name);
    requireSchema(
      providerKey.join(",") === "model,id_digest" &&
        bindingKey.join(",") === "id" &&
        db
          .prepare(
            "SELECT count(*) AS n FROM oauth_provider_binding WHERE id<>1 OR length(binding_digest)<>64 OR high_water_ms<0",
          )
          .get()?.n === 0,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const [name, columns, unique] of [
      ["oauth_provider_state_model_uid_digest_key", "model,uid_digest", 1],
      ["oauth_provider_state_grant_digest_idx", "grant_digest", 0],
      ["oauth_provider_state_expires_at_ms_idx", "expires_at_ms", 0],
    ]) {
      requireSchema(
        db
          .prepare(
            `SELECT 1 FROM pragma_index_list('oauth_provider_state') WHERE name=? AND "unique"=? AND partial=0`,
          )
          .get(name, unique) &&
          db
            .prepare("SELECT name FROM pragma_index_info(?) ORDER BY seqno")
            .all(name)
            .map((row) => row.name)
            .join(",") === columns,
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    requireSchema(
      !db
        .prepare(
          "SELECT 1 FROM oauth_provider_state WHERE NOT EXISTS (SELECT 1 FROM oauth_provider_binding WHERE id=1) LIMIT 1",
        )
        .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(
      table.get("oauth_provider_revocations"),
      "DATABASE_SCHEMA_LAYOUT",
    );
    db.prepare(
      "SELECT grant_digest,expires_at_ms,reason FROM oauth_provider_revocations LIMIT 0",
    );
    requireSchema(
      db
        .prepare(
          `SELECT 1 FROM pragma_index_list('oauth_provider_revocations') WHERE name='oauth_provider_revocations_expires_at_ms_idx' AND "unique"=0 AND partial=0`,
        )
        .get() &&
        db
          .prepare(
            "SELECT name FROM pragma_table_info('oauth_provider_revocations') WHERE pk=1",
          )
          .get()?.name === "grant_digest" &&
        db
          .prepare(
            "SELECT name FROM pragma_index_info('oauth_provider_revocations_expires_at_ms_idx')",
          )
          .get()?.name === "expires_at_ms" &&
        !db
          .prepare(
            "SELECT 1 FROM oauth_provider_revocations WHERE NOT EXISTS (SELECT 1 FROM oauth_provider_binding WHERE id=1) LIMIT 1",
          )
          .get(),
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const name of [
      "oauth_read_consent_clock",
      "oauth_read_consents",
      "oauth_read_consent_sources",
    ])
      requireSchema(table.get(name), "DATABASE_SCHEMA_LAYOUT");
    db.prepare(
      "SELECT grant_digest,issuer_digest,client_digest,session_id,user_id,created_at_ms,expires_at_ms,revoked FROM oauth_read_consents LIMIT 0",
    );
    db.prepare(
      "SELECT grant_digest,user_id,source_id FROM oauth_read_consent_sources LIMIT 0",
    );
    const consentClock = db
      .prepare(
        "SELECT count(*) AS n,min(singleton) AS id,min(high_water_ms) AS t FROM oauth_read_consent_clock",
      )
      .get();
    requireSchema(
      consentClock?.n === 1 &&
        consentClock.id === 1 &&
        Number.isSafeInteger(consentClock.t) &&
        consentClock.t >= 0,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const [name, columns] of [
      ["oauth_read_consents", "grant_digest"],
      ["oauth_read_consent_sources", "grant_digest,source_id"],
      ["oauth_read_consent_clock", "singleton"],
    ]) {
      requireSchema(
        db
          .prepare(
            "SELECT name FROM pragma_table_info(?) WHERE pk>0 ORDER BY pk",
          )
          .all(name)
          .map((row) => row.name)
          .join(",") === columns,
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    for (const [tableName, indexName, columns, unique] of [
      ["web_sessions", "web_sessions_id_user_id_key", "id,user_id", 1],
      [
        "oauth_read_consents",
        "oauth_read_consents_grant_digest_user_id_key",
        "grant_digest,user_id",
        1,
      ],
      ["oauth_read_consents", "oauth_read_consents_user_id_idx", "user_id", 0],
      [
        "oauth_read_consents",
        "oauth_read_consents_session_id_idx",
        "session_id",
        0,
      ],
      [
        "oauth_read_consents",
        "oauth_read_consents_expires_at_ms_idx",
        "expires_at_ms",
        0,
      ],
      [
        "oauth_read_consent_sources",
        "oauth_read_consent_sources_user_id_source_id_idx",
        "user_id,source_id",
        0,
      ],
      [
        "oauth_read_consent_sources",
        "oauth_read_consent_sources_source_id_idx",
        "source_id",
        0,
      ],
    ]) {
      requireSchema(
        db
          .prepare(
            'SELECT 1 FROM pragma_index_list(?) WHERE name=? AND "unique"=? AND partial=0',
          )
          .get(tableName, indexName, unique) &&
          db
            .prepare("SELECT name FROM pragma_index_info(?) ORDER BY seqno")
            .all(indexName)
            .map((row) => row.name)
            .join(",") === columns,
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    for (const [tableName, target, from, to] of [
      [
        "oauth_read_consents",
        "web_sessions",
        "session_id,user_id",
        "id,user_id",
      ],
      [
        "oauth_read_consent_sources",
        "oauth_read_consents",
        "grant_digest,user_id",
        "grant_digest,user_id",
      ],
      [
        "oauth_read_consent_sources",
        "arr_instance_grants",
        "user_id,source_id",
        "user_id,instance_id",
      ],
    ]) {
      const keys = db
        .prepare(
          'SELECT id,seq,"from","to","table",on_delete,on_update FROM pragma_foreign_key_list(?) ORDER BY id,seq',
        )
        .all(tableName);
      const matching = keys.filter(
        (row) =>
          row.table === target &&
          row.on_delete === "CASCADE" &&
          row.on_update === "RESTRICT",
      );
      requireSchema(
        matching.length === 2 &&
          matching[0]?.id === matching[1]?.id &&
          matching.map((row) => row.from).join(",") === from &&
          matching.map((row) => row.to).join(",") === to,
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    for (const trigger of [
      "session_changed",
      "session_deleted",
      "owner_changed",
      "grant_changed",
      "grant_deleted",
      "connection_created",
      "connection_deleted",
      "connection_changed",
      "instance_changed",
      "draft_created",
    ]) {
      requireSchema(
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE name=? AND type='trigger' AND sql LIKE '%DELETE FROM oauth_read_consent_sources%'",
          )
          .get("oauth_read_consent_" + trigger),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    // The production grant table is security-critical. Compare every CREATE
    // statement (including exact checks and trigger bodies) from its canonical
    // migration with the installed SQLite schema, not just names or substrings.
    const productionGrantMigration = manifest.get(
      "20261230000000_oauth_production_read_grants",
    );
    requireSchema(productionGrantMigration, "DATABASE_SCHEMA_LAYOUT");
    const productionStatements = productionGrantMigration.sql
      .split(/\n(?=CREATE |INSERT |-- |COMMIT;)/u)
      .filter((part) => part.startsWith("CREATE "));
    const productionObjects = db
      .prepare(
        "SELECT name,sql FROM sqlite_schema WHERE name GLOB 'oauth_production_read_*' AND sql IS NOT NULL",
      )
      .all();
    requireSchema(
      productionStatements.length === productionObjects.length,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const statement of productionStatements) {
      const name =
        /^CREATE (?:TABLE|(?:UNIQUE )?INDEX|TRIGGER) ([a-z0-9_]+)/u.exec(
          statement,
        )?.[1];
      requireSchema(
        name &&
          productionObjects.some(
            (row) =>
              row.name === name &&
              row.sql.trim() === statement.trim().replace(/;$/u, ""),
          ),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const productionClock = db
      .prepare(
        "SELECT count(*) AS n,min(singleton) AS id,min(high_water_ms) AS t FROM oauth_production_read_clock",
      )
      .get();
    requireSchema(
      productionClock?.n === 1 &&
        productionClock.id === 1 &&
        Number.isSafeInteger(productionClock.t) &&
        productionClock.t >= 0 &&
        productionClock.t <= 253370764800000,
      "DATABASE_SCHEMA_LAYOUT",
    );
    const scopeMigration = manifest.get(
      "20270102115000_oauth_native_release_group",
    );
    requireSchema(scopeMigration, "DATABASE_SCHEMA_LAYOUT");
    const scopeObjects = scopeMigration.sql
      .split(/\n(?=CREATE |INSERT |DROP |ALTER |COMMIT;)/u)
      .filter((part) =>
        /^CREATE (?:TABLE|TRIGGER) oauth_prod_scope_sets/u.test(part),
      );
    const storedScopeObjects = db
      .prepare(
        "SELECT name,sql FROM sqlite_schema WHERE name GLOB 'oauth_prod_scope_sets*' AND sql IS NOT NULL",
      )
      .all();
    requireSchema(
      scopeObjects.length === 2 && storedScopeObjects.length === 2,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const statement of scopeObjects) {
      const name = /^CREATE (?:TABLE|TRIGGER) ([a-z0-9_]+)/u.exec(
        statement,
      )?.[1];
      requireSchema(
        name &&
          storedScopeObjects.some(
            (row) =>
              row.name === name &&
              row.sql.trim() === statement.trim().replace(/;$/u, ""),
          ),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const writeBindingMigration = manifest.get(
      "20270102013000_oauth_personal_preference_write_bindings",
    );
    requireSchema(writeBindingMigration, "DATABASE_SCHEMA_LAYOUT");
    const writeBindingObjects = writeBindingMigration.sql
      .split(/\n(?=CREATE |COMMIT;)/u)
      .filter((part) => part.startsWith("CREATE "));
    const storedWriteBindingObjects = db
      .prepare(
        "SELECT name,sql FROM sqlite_schema WHERE name GLOB 'oauth_prod_preference_write_bindings*' AND sql IS NOT NULL",
      )
      .all();
    requireSchema(
      writeBindingObjects.length === 2 &&
        storedWriteBindingObjects.length === 2,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const statement of writeBindingObjects) {
      const name = /^CREATE (?:TABLE|TRIGGER) ([a-z0-9_]+)/u.exec(
        statement,
      )?.[1];
      requireSchema(
        name &&
          storedWriteBindingObjects.some(
            (row) =>
              row.name === name &&
              row.sql.trim() === statement.trim().replace(/;$/u, ""),
          ),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const goalWriteBindingMigration = manifest.get(
      "20270102220500_oauth_quality_goal_write_bindings",
    );
    requireSchema(goalWriteBindingMigration, "DATABASE_SCHEMA_LAYOUT");
    const goalWriteBindingObjects = goalWriteBindingMigration.sql
      .split(/\n(?=CREATE |COMMIT;)/u)
      .filter((part) => part.startsWith("CREATE "));
    const storedGoalWriteBindingObjects = db
      .prepare(
        "SELECT name,sql FROM sqlite_schema WHERE name GLOB 'oauth_prod_goal_write_bindings*' AND sql IS NOT NULL",
      )
      .all();
    requireSchema(
      goalWriteBindingObjects.length === 2 &&
        storedGoalWriteBindingObjects.length === 2,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const statement of goalWriteBindingObjects) {
      const name = /^CREATE (?:TABLE|TRIGGER) ([a-z0-9_]+)/u.exec(
        statement,
      )?.[1];
      requireSchema(
        name &&
          storedGoalWriteBindingObjects.some(
            (row) =>
              row.name === name &&
              row.sql.trim() === statement.trim().replace(/;$/u, ""),
          ),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const upgradeDraftBindingMigration = manifest.get(
      "20270102231500_oauth_quality_upgrade_draft_bindings",
    );
    requireSchema(upgradeDraftBindingMigration, "DATABASE_SCHEMA_LAYOUT");
    const upgradeDraftBindingObjects = upgradeDraftBindingMigration.sql
      .split(/\n(?=CREATE |COMMIT;)/u)
      .filter((part) => part.startsWith("CREATE "));
    const storedUpgradeDraftBindingObjects = db
      .prepare(
        "SELECT name,sql FROM sqlite_schema WHERE name GLOB 'oauth_prod_upgrade_draft_bindings*' AND sql IS NOT NULL",
      )
      .all();
    requireSchema(
      upgradeDraftBindingObjects.length === 2 &&
        storedUpgradeDraftBindingObjects.length === 2,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const statement of upgradeDraftBindingObjects) {
      const name = /^CREATE (?:TABLE|TRIGGER) ([a-z0-9_]+)/u.exec(
        statement,
      )?.[1];
      requireSchema(
        name &&
          storedUpgradeDraftBindingObjects.some(
            (row) =>
              row.name === name &&
              row.sql.trim() === statement.trim().replace(/;$/u, ""),
          ),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const nativeMonitoringMigration = manifest.get(
      "20270102033500_oauth_native_monitoring_bindings",
    );
    requireSchema(nativeMonitoringMigration, "DATABASE_SCHEMA_LAYOUT");
    const nativeMonitoringObjects = nativeMonitoringMigration.sql
      .split(/\n(?=CREATE |COMMIT;)/u)
      .filter((part) => part.startsWith("CREATE "));
    const storedNativeMonitoringObjects = db
      .prepare(
        "SELECT name,sql FROM sqlite_schema WHERE name GLOB 'oauth_prod_native_monitoring_*' AND sql IS NOT NULL",
      )
      .all();
    requireSchema(
      nativeMonitoringObjects.length === 10 &&
        storedNativeMonitoringObjects.length === 10,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const statement of nativeMonitoringObjects) {
      const name = /^CREATE (?:TABLE|TRIGGER) ([a-z0-9_]+)/u.exec(
        statement,
      )?.[1];
      requireSchema(
        name &&
          storedNativeMonitoringObjects.some(
            (row) =>
              row.name === name &&
              row.sql.trim() === statement.trim().replace(/;$/u, ""),
          ),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const nativeAdditionMigration = manifest.get(
      "20270102040800_oauth_native_addition_bindings",
    );
    requireSchema(nativeAdditionMigration, "DATABASE_SCHEMA_LAYOUT");
    const nativeAdditionObjects = nativeAdditionMigration.sql
      .split(/\n(?=CREATE |COMMIT;)/u)
      .filter((part) => part.startsWith("CREATE "));
    const storedNativeAdditionObjects = db
      .prepare(
        "SELECT name,sql FROM sqlite_schema WHERE name GLOB 'oauth_prod_native_addition_*' AND sql IS NOT NULL",
      )
      .all();
    requireSchema(
      nativeAdditionObjects.length === 10 &&
        storedNativeAdditionObjects.length === 10,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const statement of nativeAdditionObjects) {
      const name = /^CREATE (?:TABLE|TRIGGER) ([a-z0-9_]+)/u.exec(
        statement,
      )?.[1];
      requireSchema(
        name &&
          storedNativeAdditionObjects.some(
            (row) =>
              row.name === name &&
              row.sql.trim() === statement.trim().replace(/;$/u, ""),
          ),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const nativeCommandMigration = manifest.get(
      "20270102044600_oauth_native_command_bindings",
    );
    requireSchema(nativeCommandMigration, "DATABASE_SCHEMA_LAYOUT");
    const nativeCommandObjects = nativeCommandMigration.sql
      .split(/\n(?=CREATE |COMMIT;)/u)
      .filter((part) => part.startsWith("CREATE "));
    const storedNativeCommandObjects = db
      .prepare(
        "SELECT name,sql FROM sqlite_schema WHERE name GLOB 'oauth_prod_native_command_*' AND sql IS NOT NULL",
      )
      .all();
    requireSchema(
      nativeCommandObjects.length === 6 &&
        storedNativeCommandObjects.length === 6,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const statement of nativeCommandObjects) {
      const name = /^CREATE (?:TABLE|TRIGGER) ([a-z0-9_]+)/u.exec(
        statement,
      )?.[1];
      requireSchema(
        name &&
          storedNativeCommandObjects.some(
            (row) =>
              row.name === name &&
              row.sql.trim() === statement.trim().replace(/;$/u, ""),
          ),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const policyMigration = manifest.get(
      "20270102085000_oauth_native_policy_bindings",
    );
    requireSchema(policyMigration, "DATABASE_SCHEMA_LAYOUT");
    const nativePolicyObjects = policyMigration.sql
      .split(/\n(?=CREATE |INSERT |DROP |ALTER |COMMIT;)/u)
      .filter((part) =>
        /^CREATE (?:TABLE|TRIGGER) oauth_prod_native_policy_/u.test(part),
      );
    const storedNativePolicyObjects = db
      .prepare(
        "SELECT name,sql FROM sqlite_schema WHERE name GLOB 'oauth_prod_native_policy_*' AND sql IS NOT NULL",
      )
      .all();
    requireSchema(
      nativePolicyObjects.length === 10 &&
        storedNativePolicyObjects.length === 10,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const statement of nativePolicyObjects) {
      const name = /^CREATE (?:TABLE|TRIGGER) ([a-z0-9_]+)/u.exec(
        statement,
      )?.[1];
      requireSchema(
        name &&
          storedNativePolicyObjects.some(
            (row) =>
              row.name === name &&
              row.sql.trim() === statement.trim().replace(/;$/u, ""),
          ),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const modeMigration = manifest.get(
      "20270102092000_oauth_native_episode_mode",
    );
    requireSchema(modeMigration, "DATABASE_SCHEMA_LAYOUT");
    const modeObjects = modeMigration.sql
      .split(/\n(?=CREATE |INSERT |DROP |ALTER |-- |COMMIT;)/u)
      .filter((part) =>
        /^CREATE (?:TABLE|TRIGGER) oauth_prod_native_episode_mode_intents/u.test(
          part,
        ),
      );
    const storedModeObjects = db
      .prepare(
        "SELECT name,sql FROM sqlite_schema WHERE name GLOB 'oauth_prod_native_episode_mode_intents*' AND sql IS NOT NULL",
      )
      .all();
    requireSchema(
      modeObjects.length === 5 && storedModeObjects.length === 5,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const statement of modeObjects) {
      const name = /^CREATE (?:TABLE|TRIGGER) ([a-z0-9_]+)/u.exec(
        statement,
      )?.[1];
      requireSchema(
        name &&
          storedModeObjects.some(
            (row) =>
              row.name === name &&
              row.sql.trim() === statement.trim().replace(/;$/u, ""),
          ),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const targetedBatchMigration = manifest.get(
      "20270102105000_oauth_native_targeted_batch",
    );
    requireSchema(targetedBatchMigration, "DATABASE_SCHEMA_LAYOUT");
    const targetedBatchObjects = targetedBatchMigration.sql
      .split(/\n(?=CREATE |INSERT |DROP |ALTER |-- |COMMIT;)/u)
      .filter((part) =>
        /^CREATE (?:TABLE|TRIGGER) oauth_prod_native_targeted_batch_intents/u.test(
          part,
        ),
      );
    const storedTargetedBatchObjects = db
      .prepare(
        "SELECT name,sql FROM sqlite_schema WHERE name GLOB 'oauth_prod_native_targeted_batch_intents*' AND sql IS NOT NULL",
      )
      .all();
    requireSchema(
      targetedBatchObjects.length === 5 &&
        storedTargetedBatchObjects.length === 5,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const statement of targetedBatchObjects) {
      const name = /^CREATE (?:TABLE|TRIGGER) ([a-z0-9_]+)/u.exec(
        statement,
      )?.[1];
      requireSchema(
        name &&
          storedTargetedBatchObjects.some(
            (row) =>
              row.name === name &&
              row.sql.trim() === statement.trim().replace(/;$/u, ""),
          ),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const releaseGroupObjects = scopeMigration.sql
      .split(/\n(?=CREATE |INSERT |DROP |ALTER |-- |COMMIT;)/u)
      .filter((part) =>
        /^CREATE (?:TABLE|TRIGGER) oauth_prod_native_release_group_intents/u.test(
          part,
        ),
      );
    const storedReleaseGroupObjects = db
      .prepare(
        "SELECT name,sql FROM sqlite_schema WHERE name GLOB 'oauth_prod_native_release_group_intents*' AND sql IS NOT NULL",
      )
      .all();
    requireSchema(
      releaseGroupObjects.length === 5 &&
        storedReleaseGroupObjects.length === 5,
      "DATABASE_SCHEMA_LAYOUT",
    );
    for (const statement of releaseGroupObjects) {
      const name = /^CREATE (?:TABLE|TRIGGER) ([a-z0-9_]+)/u.exec(
        statement,
      )?.[1];
      requireSchema(
        name &&
          storedReleaseGroupObjects.some(
            (row) =>
              row.name === name &&
              row.sql.trim() === statement.trim().replace(/;$/u, ""),
          ),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const securityNoticeMigration = manifest.get(
      "20261231070200_mfa_policy_assurance",
    );
    requireSchema(securityNoticeMigration, "DATABASE_SCHEMA_LAYOUT");
    for (const name of [
      "arr_account_security_notifications",
      "arr_account_security_mfa_confirmed",
    ]) {
      const found = db
        .prepare("SELECT sql FROM sqlite_schema WHERE name=?")
        .get(name)?.sql;
      requireSchema(
        typeof found === "string" &&
          securityNoticeMigration.sql.includes(found.trim() + ";"),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const accountAdminMigration = manifest.get(
      "20261230220000_offline_account_admin_events",
    );
    requireSchema(accountAdminMigration, "DATABASE_SCHEMA_LAYOUT");
    for (const name of [
      "offline_account_admin_events",
      "offline_account_admin_events_at_idx",
    ]) {
      const found = db
        .prepare("SELECT sql FROM sqlite_schema WHERE name=?")
        .get(name)?.sql;
      requireSchema(
        typeof found === "string" &&
          accountAdminMigration.sql.includes(found.trim() + ";"),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    db.prepare(
      "SELECT id,actor_id,target_id,action,target_role,observed_at_ms FROM offline_account_admin_events LIMIT 0",
    );
    const invitationsMigration = manifest.get(
      "20261231001500_offline_account_invitations",
    );
    requireSchema(invitationsMigration, "DATABASE_SCHEMA_LAYOUT");
    for (const name of [
      "offline_account_invitations",
      "offline_account_invitations_expiry_idx",
      "offline_account_invitations_issuer_idx",
      "offline_invitation_events",
      "offline_invitation_events_at_idx",
    ]) {
      const found = db
        .prepare("SELECT sql FROM sqlite_schema WHERE name=?")
        .get(name)?.sql;
      requireSchema(
        typeof found === "string" &&
          invitationsMigration.sql.includes(found.trim() + ";"),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    db.prepare(
      "SELECT id,email_normalized,token_digest,issuer_id,issuer_credential_at_ms,issuer_factor_id,role_key,created_at_ms,expires_at_ms FROM offline_account_invitations LIMIT 0",
    );
    const resetLinksMigration = manifest.get(
      "20261231004500_password_reset_links",
    );
    requireSchema(resetLinksMigration, "DATABASE_SCHEMA_LAYOUT");
    const policyResetLinksMigration = manifest.get(
      "20261231070200_mfa_policy_assurance",
    );
    requireSchema(policyResetLinksMigration, "DATABASE_SCHEMA_LAYOUT");
    for (const name of [
      "password_reset_links",
      "password_reset_links_expiry_idx",
      "password_reset_links_issuer_idx",
      "password_reset_quota",
      "password_reset_quota_target_idx",
      "password_reset_quota_at_idx",
      "password_reset_events",
      "password_reset_events_at_idx",
    ]) {
      const found = db
        .prepare("SELECT sql FROM sqlite_schema WHERE name=?")
        .get(name)?.sql;
      requireSchema(
        typeof found === "string" &&
          (name.startsWith("password_reset_links")
            ? policyResetLinksMigration
            : resetLinksMigration
          ).sql.includes(found.trim() + ";"),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    db.prepare(
      "SELECT id,target_id,token_digest,issuer_id,issuer_credential_at_ms,issuer_factor_id,target_credential_at_ms,target_factor_id,target_role,created_at_ms,expires_at_ms,target_assurance,target_policy_revision FROM password_reset_links LIMIT 0",
    );
    const recoveryCodesMigration = manifest.get(
      "20270101085500_custom_role_recovery_codes",
    );
    requireSchema(recoveryCodesMigration, "DATABASE_SCHEMA_LAYOUT");
    for (const name of [
      "account_recovery_codes",
      "account_recovery_codes_user_idx",
    ]) {
      const found = db
        .prepare("SELECT sql FROM sqlite_schema WHERE name=?")
        .get(name)?.sql;
      requireSchema(
        typeof found === "string" &&
          recoveryCodesMigration.sql.includes(found.trim() + ";"),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    db.prepare(
      "SELECT digest,user_id,role_key,factor_id,credential_at_ms,created_at_ms,role_revision,assignment_revision FROM account_recovery_codes LIMIT 0",
    );
    const passkeyMigration = manifest.get("20261231044800_account_passkeys");
    requireSchema(passkeyMigration, "DATABASE_SCHEMA_LAYOUT");
    for (const name of [
      "account_passkey_handles",
      "account_passkey_credentials",
      "account_passkey_credentials_owner_idx",
    ]) {
      const found = db
        .prepare("SELECT sql FROM sqlite_schema WHERE name=?")
        .get(name)?.sql;
      requireSchema(
        typeof found === "string" &&
          passkeyMigration.sql.includes(found.trim() + ";"),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    db.prepare("SELECT user_id,handle FROM account_passkey_handles LIMIT 0");
    db.prepare(
      "SELECT id,user_id,credential_id,public_key,counter,device_type,backed_up,transports_json,created_at_ms,last_used_at_ms,revoked_at_ms FROM account_passkey_credentials LIMIT 0",
    );
    const roleAdminMigration = manifest.get(
      "20270101090500_custom_role_admin_events",
    );
    requireSchema(roleAdminMigration, "DATABASE_SCHEMA_LAYOUT");
    for (const name of [
      "custom_role_admin_events",
      "custom_role_admin_events_at_idx",
      "custom_source_grant_revisions",
      "custom_source_grant_revision_insert",
      "custom_source_grant_revision_update",
      "custom_source_grant_identity_guard",
      "custom_source_grant_revision_delete",
      "custom_source_grant_events",
      "custom_source_grant_events_at_idx",
      "custom_native_approval_revisions",
      "custom_native_approval_events",
      "custom_native_approval_events_at_idx",
    ]) {
      const found = db
        .prepare("SELECT sql FROM sqlite_schema WHERE name=?")
        .get(name)?.sql;
      requireSchema(
        typeof found === "string" &&
          roleAdminMigration.sql.includes(found.trim() + ";"),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const customRoleMigration = manifest.get(
      "20270101082000_custom_role_definitions",
    );
    requireSchema(customRoleMigration, "DATABASE_SCHEMA_LAYOUT");
    for (const name of [
      "custom_role_definitions",
      "custom_role_definition_insert_guard",
      "custom_role_definition_update_guard",
      "custom_role_definition_delete_guard",
      "custom_role_definition_changed",
    ]) {
      const found = db
        .prepare("SELECT sql FROM sqlite_schema WHERE name=?")
        .get(name)?.sql;
      requireSchema(
        typeof found === "string" &&
          customRoleMigration.sql.includes(found.trim() + ";"),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    db.prepare(
      "SELECT role_key,revision,permissions_json,updated_at_ms FROM custom_role_definitions LIMIT 0",
    );
    const assuranceMigration = manifest.get(
      "20261231070200_mfa_policy_assurance",
    );
    requireSchema(assuranceMigration, "DATABASE_SCHEMA_LAYOUT");
    const assignmentRevisionMigration = manifest.get(
      "20270101085000_account_role_assignment_revision",
    );
    requireSchema(assignmentRevisionMigration, "DATABASE_SCHEMA_LAYOUT");
    for (const name of [
      "account_role_assignment_revisions",
      "account_role_assignment_created",
      "account_role_assignment_changed",
      "account_role_assignment_guard",
    ]) {
      const found = db
        .prepare("SELECT sql FROM sqlite_schema WHERE name=?")
        .get(name)?.sql;
      requireSchema(
        typeof found === "string" &&
          assignmentRevisionMigration.sql.includes(found.trim() + ";"),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    requireSchema(
      db
        .prepare(
          "SELECT count(*) AS n FROM user_accounts u LEFT JOIN account_role_assignment_revisions ar ON ar.user_id=u.id WHERE ar.user_id IS NULL",
        )
        .get()?.n === 0,
      "DATABASE_SCHEMA_LAYOUT",
    );
    const roleAssuranceMigration = manifest.get(
      "20270101082500_custom_role_assurance",
    );
    requireSchema(roleAssuranceMigration, "DATABASE_SCHEMA_LAYOUT");
    const customEvidenceObjects = [
      "web_session_security_evidence",
      "web_session_security_owner_idx",
      "production_oauth_security_evidence",
      "production_oauth_security_owner_idx",
      "web_session_security_evidence_custom_insert_guard",
      "web_session_security_evidence_custom_update_guard",
      "production_oauth_security_evidence_custom_insert_guard",
      "production_oauth_security_evidence_custom_update_guard",
    ];
    for (const name of customEvidenceObjects) {
      const found = db
        .prepare("SELECT sql FROM sqlite_schema WHERE name=?")
        .get(name)?.sql;
      requireSchema(
        typeof found === "string" &&
          roleAssuranceMigration.sql.includes(found.trim() + ";"),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    for (const name of [
      "installation_mfa_policy",
      "mfa_policy_events",
      "mfa_policy_events_at_idx",
      "web_mfa_evidence_account_changed",
      "web_mfa_evidence_password_changed",
      "web_mfa_evidence_password_removed",
      "web_mfa_evidence_factor_added",
      "web_mfa_evidence_factor_changed",
      "web_mfa_evidence_factor_removed",
    ]) {
      const found = db
        .prepare("SELECT sql FROM sqlite_schema WHERE name=?")
        .get(name)?.sql;
      requireSchema(
        typeof found === "string" &&
          assuranceMigration.sql.includes(found.trim() + ";"),
        "DATABASE_SCHEMA_LAYOUT",
      );
    }
    const policy = db
      .prepare(
        "SELECT singleton,mode,revision,updated_at_ms FROM installation_mfa_policy WHERE singleton=1",
      )
      .get();
    requireSchema(
      policy &&
        ["all", "administrator", "optional"].includes(policy.mode) &&
        Number.isSafeInteger(policy.revision) &&
        policy.revision >= 1,
      "DATABASE_SCHEMA_LAYOUT",
    );
    requireSchema(table.get("bootstrap_state"), "DATABASE_SCHEMA_LAYOUT");
    db.prepare(
      "SELECT id, token_digest, expires_at_ms, completed_at_ms FROM bootstrap_state LIMIT 0",
    );
    const bootstrap = db
      .prepare("SELECT count(*) AS count, min(id) AS id FROM bootstrap_state")
      .get();
    requireSchema(
      bootstrap?.count === 1 && bootstrap.id === 1,
      "DATABASE_SCHEMA_LAYOUT",
    );
    const bootstrapGuards = db
      .prepare(
        "SELECT count(*) AS count FROM sqlite_schema WHERE type = 'trigger' AND tbl_name = 'bootstrap_state' AND name IN ('bootstrap_state_no_insert', 'bootstrap_state_no_delete', 'bootstrap_state_guard_update')",
      )
      .get();
    requireSchema(bootstrapGuards?.count === 3, "DATABASE_SCHEMA_LAYOUT");
  } catch (error) {
    if (error instanceof DatabaseSchemaError) throw error;
    if (error?.code === "ENOENT" || error?.code === "EACCES") {
      throw new DatabaseSchemaError("DATABASE_SCHEMA_FILE_UNAVAILABLE");
    }
    // Never propagate driver details, filesystem paths, or database content.
    throw new DatabaseSchemaError("DATABASE_SCHEMA_UNREADABLE");
  } finally {
    db?.close();
  }
}
