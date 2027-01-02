import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { assertDatabaseSchema } from "../src/schema-check.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

test("checks a Prisma database without changing the database or creating files in rollback mode", async () => {
  const fixture = await mkdtemp(join(tmpdir(), "arrpilot-schema-"));
  const file = join(fixture, "fixture.db");
  try {
    applyMigrations(file);
    const before = await readFile(file);
    const files = await readdir(fixture);
    assertDatabaseSchema(file);
    assert.deepEqual(await readFile(file), before);
    assert.deepEqual(await readdir(fixture), files);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("rejects unavailable, corrupted and incompatible databases", async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), "arrpilot-schema-"));
  const baseline = join(fixture, "baseline.db");
  const file = join(fixture, "fixture.db");
  t.after(() => rm(fixture, { recursive: true, force: true }));

  function rejects(code) {
    assert.throws(() => assertDatabaseSchema(file), { code, message: code });
  }

  await t.test("missing file: nothing is created", async () => {
    rejects("DATABASE_SCHEMA_FILE_UNAVAILABLE");
    assert.deepEqual(await readdir(fixture), []);
  });

  await t.test("invalid SQLite file: nothing is replaced", async () => {
    await writeFile(file, "not a database");
    rejects("DATABASE_SCHEMA_UNREADABLE");
    assert.equal(await readFile(file, "utf8"), "not a database");
    await rm(file);
  });

  await t.test("missing migration ledger", () => {
    const db = new DatabaseSync(file);
    db.exec("CREATE TABLE unrelated (id INTEGER)");
    db.close();
    rejects("DATABASE_SCHEMA_LEDGER_MISSING");
  });

  applyMigrations(baseline);
  const bytes = await readFile(baseline);

  for (const [label, sql, code] of [
    [
      "missing aggregate production goal consent",
      "DROP TABLE library_production_quality_goal_aggregate_consents",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "loose aggregate production goal consent",
      "DROP TABLE library_production_quality_goal_aggregate_consents; CREATE TABLE library_production_quality_goal_aggregate_consents(goal_id TEXT PRIMARY KEY,reference_kind TEXT,selection_digest TEXT)",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing named production goal consent",
      "DROP TABLE library_production_quality_goal_named_consents",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "loose named production goal consent",
      "DROP TABLE library_production_quality_goal_named_consents; CREATE TABLE library_production_quality_goal_named_consents(goal_id TEXT PRIMARY KEY,reference_kind TEXT,selection_digest TEXT)",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing explicit production group goal consent",
      "DROP TABLE library_production_quality_goal_group_consents",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "loose explicit production group goal consent",
      "DROP TABLE library_production_quality_goal_group_consents; CREATE TABLE library_production_quality_goal_group_consents(goal_id TEXT PRIMARY KEY,selection_digest TEXT)",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing production quality goal consent",
      "DROP TABLE library_production_quality_goal_consents",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "relaxed production quality goal consent",
      "DROP TABLE library_production_quality_goal_consents; CREATE TABLE library_production_quality_goal_consents(goal_id TEXT PRIMARY KEY,schedule_version INTEGER,definition_version INTEGER,assignment_revision INTEGER,factor_id TEXT,factor_confirmed_at_ms INTEGER,source_grant_revision TEXT)",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing production scheduler consent",
      "DROP TABLE arr_production_scheduler_consents",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "relaxed production scheduler consent",
      "DROP TABLE arr_production_scheduler_consents; CREATE TABLE arr_production_scheduler_consents(rule_id TEXT PRIMARY KEY,configuration_digest TEXT,assignment_revision INTEGER,factor_id TEXT,factor_confirmed_at_ms INTEGER)",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing production MCP statistics table",
      "DROP TABLE arr_production_mcp_daily_statistics",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "relaxed production MCP statistics constraints",
      "DROP TABLE arr_production_mcp_daily_statistics; CREATE TABLE arr_production_mcp_daily_statistics(day_start_ms INTEGER,tool TEXT,actor TEXT,client TEXT,calls INTEGER,errors INTEGER,latency_total_ms INTEGER,latency_min_ms INTEGER,latency_max_ms INTEGER,PRIMARY KEY(day_start_ms,tool,actor,client))",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "unknown migration",
      "UPDATE _prisma_migrations SET migration_name = 'unknown'",
      "DATABASE_SCHEMA_MIGRATION_UNKNOWN",
    ],
    [
      "unfinished migration",
      "UPDATE _prisma_migrations SET finished_at = NULL",
      "DATABASE_SCHEMA_MIGRATION_UNFINISHED",
    ],
    [
      "rolled back migration",
      "UPDATE _prisma_migrations SET rolled_back_at = '2026-12-07'",
      "DATABASE_SCHEMA_MIGRATION_UNFINISHED",
    ],
    [
      "checksum differs",
      "UPDATE _prisma_migrations SET checksum = 'changed'",
      "DATABASE_SCHEMA_MIGRATION_CHECKSUM",
    ],
    [
      "duplicate migration",
      "INSERT INTO _prisma_migrations SELECT 'duplicate', checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count FROM _prisma_migrations ORDER BY migration_name LIMIT 1",
      "DATABASE_SCHEMA_MIGRATION_DUPLICATE",
    ],
    [
      "absent baseline",
      "DELETE FROM _prisma_migrations",
      "DATABASE_SCHEMA_MIGRATION_MISSING",
    ],
    [
      "missing settings table",
      "DROP TABLE installation_settings",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing security notification MFA trigger",
      "DROP TRIGGER arr_account_security_mfa_confirmed",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing recovery code digest table",
      "DROP TABLE account_recovery_codes",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing recovery code owner index",
      "DROP INDEX account_recovery_codes_user_idx",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing pending password reset links table",
      "DROP TABLE password_reset_links",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing password reset quota index",
      "DROP INDEX password_reset_quota_target_idx",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing pending invitations table",
      "DROP TABLE offline_account_invitations",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing invitations expiry index",
      "DROP INDEX offline_account_invitations_expiry_idx",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing account administration audit table",
      "DROP TABLE offline_account_admin_events",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing account administration audit index",
      "DROP INDEX offline_account_admin_events_at_idx",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing download observations table",
      "DROP TABLE arr_download_observations",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing download stagnation table",
      "DROP TABLE arr_download_stagnation",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing quality goal table",
      "DROP TABLE library_quality_goals",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing quality goal target table",
      "DROP TABLE library_quality_goal_targets",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing quality goal progress table",
      "DROP TABLE library_quality_goal_progress",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing quality goal exact target index",
      "DROP INDEX library_quality_goal_targets_identity_idx",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "nonunique quality goal exact target index",
      "DROP INDEX library_quality_goal_targets_identity_idx; CREATE INDEX library_quality_goal_targets_identity_idx ON library_quality_goal_targets(goal_id,source_id,kind,native_id)",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing goal schedule table",
      "DROP TABLE library_quality_goal_schedules",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing global claim index",
      "DROP INDEX library_quality_goal_schedules_single_claim_idx",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing durable revocation trigger",
      "DROP TRIGGER library_quality_schedule_grant_deleted",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing calendar subscription table",
      "DROP TABLE arr_calendar_subscriptions",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing calendar subscription clock",
      "DROP TABLE arr_calendar_subscription_clock",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing calendar subscription revocation trigger",
      "DROP TRIGGER arr_calendar_subscriptions_connection_changed",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing goal group table",
      "DROP TABLE library_quality_goal_groups",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing goal notice preference table",
      "DROP TABLE library_quality_goal_notice_preferences",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing goal notice table",
      "DROP TABLE library_quality_goal_notices",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing goal notice dedup index",
      "DROP INDEX library_quality_goal_notices_dedup_idx",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing dashboard layout table",
      "DROP TABLE dashboard_layout_preferences",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing watch status table",
      "DROP TABLE library_watch_status",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing watch series index",
      "DROP INDEX library_watch_status_series_idx",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing personal list shares table",
      "DROP TABLE library_personal_list_shares",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing personal list order index",
      "DROP INDEX library_personal_list_items_order_idx",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing library taste preferences table",
      "DROP TABLE library_taste_preferences",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing library daily observations table",
      "DROP TABLE arr_library_daily_observations",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing library daily retention index",
      "DROP INDEX arr_library_daily_retention_idx",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing download observations retention index",
      "DROP INDEX arr_download_observations_retention_idx",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing passkey owner index",
      "DROP INDEX account_passkey_credentials_owner_idx",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "altered passkey owner index",
      "DROP INDEX account_passkey_credentials_owner_idx; CREATE INDEX account_passkey_credentials_owner_idx ON account_passkey_credentials(user_id)",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing passkey credentials table",
      "DROP TABLE account_passkey_credentials",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing accounts table",
      "DROP TABLE user_accounts",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing built-in role",
      "DELETE FROM roles WHERE key = 'observer'",
      "DATABASE_SCHEMA_LAYOUT",
    ],
    [
      "missing settings column",
      "ALTER TABLE installation_settings DROP COLUMN locale",
      "DATABASE_SCHEMA_UNREADABLE",
    ],
  ]) {
    await t.test(label, async () => {
      await writeFile(file, bytes);
      const db = new DatabaseSync(file);
      try {
        db.exec(sql);
      } finally {
        db.close();
      }
      const before = await readFile(file);
      rejects(code);
      assert.deepEqual(await readFile(file), before);
    });
  }

  await t.test(
    "WAL reads see committed changes, not only the main file",
    async () => {
      await writeFile(file, bytes);
      const writer = new DatabaseSync(file);
      try {
        assert.equal(
          writer.prepare("PRAGMA journal_mode = WAL").get().journal_mode,
          "wal",
        );
        writer.exec("PRAGMA wal_autocheckpoint = 0");
        assertDatabaseSchema(file);
        writer.exec("UPDATE _prisma_migrations SET checksum = 'changed'");
        assert.ok((await readFile(file + "-wal")).length > 32);
        rejects("DATABASE_SCHEMA_MIGRATION_CHECKSUM");
      } finally {
        writer.close();
      }
    },
  );
});

test("canonical schema refuses a missing or altered custom-role revision and revocation boundary", async () => {
  const fixture = await mkdtemp(join(tmpdir(), "arrpilot-custom-role-schema-"));
  const file = join(fixture, "fixture.db");
  try {
    applyMigrations(file);
    assertDatabaseSchema(file);
    const original = await readFile(file);
    for (const sql of [
      "DROP TRIGGER custom_role_definition_update_guard",
      "DROP TRIGGER account_role_assignment_changed",
      "DROP TRIGGER account_role_assignment_guard",
      "DROP INDEX custom_role_admin_events_at_idx",
      "DROP TRIGGER custom_source_grant_revision_insert",
      "DROP TRIGGER custom_source_grant_revision_delete",
      "DROP TRIGGER custom_source_grant_identity_guard; CREATE TRIGGER custom_source_grant_identity_guard BEFORE UPDATE ON arr_instance_grants BEGIN SELECT 1; END",
      "DROP INDEX custom_native_approval_events_at_idx",
      "ALTER TABLE custom_native_approval_revisions DROP COLUMN pin_revision",
      "DROP TRIGGER web_session_security_evidence_custom_insert_guard",
      "DROP TRIGGER production_oauth_security_evidence_custom_update_guard",
      "DROP TRIGGER custom_role_definition_changed; CREATE TRIGGER custom_role_definition_changed AFTER UPDATE ON custom_role_definitions BEGIN SELECT 1; END",
      "DROP TRIGGER custom_role_definition_insert_guard; CREATE TRIGGER custom_role_definition_insert_guard BEFORE INSERT ON custom_role_definitions BEGIN SELECT 1; END",
    ]) {
      await writeFile(file, original);
      const db = new DatabaseSync(file);
      try {
        db.exec(sql);
      } finally {
        db.close();
      }
      assert.throws(() => assertDatabaseSchema(file), {
        code: "DATABASE_SCHEMA_LAYOUT",
      });
    }
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test("canonical schema refuses tampered native command consent and immutable attribution guards", async () => {
  const fixture = await mkdtemp(
    join(tmpdir(), "arrpilot-native-command-schema-"),
  );
  const file = join(fixture, "fixture.db");
  try {
    applyMigrations(file);
    assertDatabaseSchema(file);
    const bytes = await readFile(file);
    for (const sql of [
      "DROP TRIGGER oauth_prod_native_command_intents_insert_guard",
      "DROP TRIGGER oauth_prod_native_command_intents_delete_guard",
      "DROP TRIGGER oauth_prod_native_command_bindings_immutable; CREATE TRIGGER oauth_prod_native_command_bindings_immutable BEFORE UPDATE ON oauth_prod_native_command_bindings BEGIN SELECT 1; END",
      "DROP TABLE oauth_prod_native_command_intents",
    ]) {
      await writeFile(file, bytes);
      const db = new DatabaseSync(file);
      try {
        db.exec(sql);
      } finally {
        db.close();
      }
      assert.throws(() => assertDatabaseSchema(file), {
        code: "DATABASE_SCHEMA_LAYOUT",
      });
    }
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
