import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { URL } from "node:url";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { applyMigrations } from "./prisma-fixture.mjs";

function readSettings(db) {
  const row = db
    .prepare("SELECT locale, timeZone FROM installation_settings WHERE id = 1")
    .get();
  return row ? { ...row } : undefined;
}

test("applies the baseline to a new file, reruns safely and backs up committed WAL data", async () => {
  const sandbox = await mkdtemp(join(tmpdir(), "arrpilot-sqlite-test-"));
  const file = join(sandbox, "fixture.db");
  const snapshot = join(sandbox, "snapshot.db");

  try {
    applyMigrations(file);
    const writer = new DatabaseSync(file);
    try {
      assert.equal(readSettings(writer), undefined);
      assert.equal(
        writer.prepare("PRAGMA journal_mode = WAL").get().journal_mode,
        "wal",
      );
      writer.exec("PRAGMA wal_autocheckpoint = 0");
      writer
        .prepare(
          "INSERT INTO installation_settings (id, locale, timeZone) VALUES (?, ?, ?)",
        )
        .run(1, "fr", "Europe/Paris");
      assert.throws(
        () =>
          writer.exec(
            "INSERT INTO installation_settings VALUES (2, 'en', 'UTC')",
          ),
        /CHECK constraint failed/,
      );
      assert.ok((await stat(file + "-wal")).size > 32);
      await backup(writer, snapshot);

      writer.exec(
        "UPDATE installation_settings SET locale = 'en' WHERE id = 1",
      );
      assert.equal(readSettings(writer).locale, "en");
      const copy = new DatabaseSync(snapshot, { readOnly: true });
      try {
        assert.equal(
          copy.prepare("PRAGMA integrity_check").get().integrity_check,
          "ok",
        );
        assert.deepEqual(readSettings(copy), {
          locale: "fr",
          timeZone: "Europe/Paris",
        });
      } finally {
        copy.close();
      }
    } finally {
      writer.close();
    }

    applyMigrations(file);
    const rerun = new DatabaseSync(file, { readOnly: true });
    try {
      const ledger = rerun
        .prepare(
          "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name",
        )
        .all();
      assert.deepEqual(
        ledger.map((row) => row.migration_name),
        [
          "20261207114500_installation_settings",
          "20261207164000_accounts_roles",
          "20261207184500_bootstrap_state",
          "20261207201500_password_credentials",
          "20261208044500_web_sessions",
          "20261208104500_totp_factors",
          "20261209021500_arr_read_grants",
          "20261209024500_arr_instance_drafts",
          "20261209064500_arr_demo_draft_defaults",
          "20261214225500_monitoring_rule_intents",
          "20261215032000_monitoring_rule_suspension_events",
          "20261216005000_monitoring_rule_episode_conditions",
          "20261222114500_arr_command_ledger",
          "20261222125000_arr_active_connections",
          "20261223040000_arr_command_source_provenance",
          "20261223071500_arr_personal_media_preferences",
          "20261223093000_arr_targeted_search_grants",
          "20261223102000_arr_command_reconciliation",
          "20261223103200_arr_command_batch_link",
          "20261223105400_arr_empty_migration_review",
          "20261223115000_arr_scheduled_search_drafts",
          "20261223122000_arr_scheduler_provenance",
          "20261223132500_arr_health_observations",
          "20261223140000_arr_health_rollups",
          "20261223142000_arr_mcp_statistics",
          "20261223152000_arr_service_versions",
          "20261223153000_arr_notifications",
          "20261223155000_arr_notification_delivery",
          "20261223162000_arr_calendar_notifications",
          "20261223163800_arr_security_notifications",
          "20261223172200_arr_account_security_notifications",
          "20261223183400_arr_movie_additions",
          "20261223200000_arr_series_additions",
          "20261223215500_arr_episode_monitoring",
          "20261223230000_arr_movie_monitoring",
          "20261224001500_arr_movie_monitoring_reversals",
          "20261224003500_arr_episode_monitoring_reversals",
          "20261224014500_arr_series_monitoring_policy",
          "20261224024500_arr_season_monitoring_policy",
          "20261224034000_arr_episode_mode_fence",
          "20261224044000_arr_monitoring_automation_rules",
          "20261224054000_arr_monitoring_automation_revisions",
          "20261224064000_arr_release_grab_grants",
          "20261224074000_arr_release_grab_evidence",
          "20261224090000_arr_download_observations",
          "20261224210000_arr_download_stagnation",
          "20261228074000_arr_health_alert_acknowledgements",
          "20261228094500_arr_download_incidents",
          "20261228100000_arr_download_notifications",
          "20261228102000_arr_scheduled_diagnostics",
          "20261228105000_arr_transfer_condition_episodes",
          "20261228123000_arr_library_daily_observations",
          "20261228132000_library_taste_preferences",
          "20261228134000_library_personal_lists",
          "20261228140700_library_watch_status",
          "20261228144500_dashboard_layout_preferences",
          "20261229000500_library_quality_goals",
          "20261229005000_library_quality_goal_schedules",
          "20261229011000_library_quality_goal_notices",
          "20261229014500_library_quality_goal_groups",
          "20261229021500_library_quality_goal_personal_lists",
          "20261229024500_library_quality_goal_sonarr_aggregates",
          "20261229031500_library_quality_goal_mixed_lists",
          "20261229060000_arr_calendar_subscriptions",
          "20261229220000_oauth_provider_state",
          "20261229224500_oauth_read_consents",
          "20261229230000_oauth_grant_revocation_fence",
          "20261230000000_oauth_production_read_grants",
          "20261230001000_oauth_replay_notice",
          "20261230010000_arr_private_http_read",
          "20261230020000_oauth_production_read_scope_sets",
          "20261230220000_offline_account_admin_events",
          "20261230230000_offline_password_recovery_notice",
          "20261231001500_offline_account_invitations",
          "20261231004500_password_reset_links",
          "20261231011500_account_recovery_codes",
          "20261231033000_web_password_change_notice",
          "20261231044800_account_passkeys",
          "20261231070200_mfa_policy_assurance",
          "20270101082000_custom_role_definitions",
          "20270101082500_custom_role_assurance",
          "20270101085000_account_role_assignment_revision",
          "20270101085500_custom_role_recovery_codes",
          "20270101090500_custom_role_admin_events",
          "20270102013000_oauth_personal_preference_write_bindings",
          "20270102033500_oauth_native_monitoring_bindings",
          "20270102040800_oauth_native_addition_bindings",
          "20270102044600_oauth_native_command_bindings",
          "20270102062000_oauth_production_group_scope_capacity",
          "20270102085000_oauth_native_policy_bindings",
          "20270102092000_oauth_native_episode_mode",
          "20270102105000_oauth_native_targeted_batch",
          "20270102115000_oauth_native_release_group",
          "20270102142000_production_mcp_statistics",
          "20270102145000_production_scheduler_consent",
          "20270102153500_production_quality_goal_schedule",
          "20270102174500_production_quality_goal_group_schedule",
          "20270102193000_production_quality_goal_named_schedule",
          "20270102212000_production_quality_goal_aggregate_schedule",
          "20270102220500_oauth_quality_goal_write_bindings",
          "20270102231500_oauth_quality_upgrade_draft_bindings",
        ],
      );
      assert.deepEqual(readSettings(rerun), {
        locale: "en",
        timeZone: "Europe/Paris",
      });
    } finally {
      rerun.close();
    }
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("Web password-change notice migration preserves existing owner history and retains the closed notice vocabulary", async () => {
  const sandbox = await mkdtemp(
    join(tmpdir(), "arrpilot-web-password-notice-"),
  );
  const file = join(sandbox, "fixture.db"),
    root = new URL("../prisma/migrations/", import.meta.url),
    name = "20261231033000_web_password_change_notice";
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
    const migrations = readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory())
      .map((x) => x.name)
      .sort();
    assert.ok(migrations.includes(name));
    for (const migration of migrations.filter((x) => x < name))
      db.exec(
        readFileSync(new URL(migration + "/migration.sql", root), "utf8"),
      );
    db.prepare(
      "INSERT INTO user_accounts VALUES('fixture-owner','owner@fixture.invalid',1,'administrator',CURRENT_TIMESTAMP)",
    ).run();
    db.prepare(
      "INSERT INTO arr_account_security_notifications VALUES(?,?,?,?)",
    ).run(
      "a0000000-0000-4000-8000-000000000001",
      "fixture-owner",
      "recovery-code-used",
      1800000000000,
    );
    const before = {
      ...db.prepare("SELECT * FROM arr_account_security_notifications").get(),
    };
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    assert.deepEqual(
      {
        ...db.prepare("SELECT * FROM arr_account_security_notifications").get(),
      },
      before,
    );
    db.prepare(
      "INSERT INTO arr_account_security_notifications VALUES(?,?,?,?)",
    ).run(
      "a0000000-0000-4000-8000-000000000002",
      "fixture-owner",
      "password-changed-web",
      1800000000001,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "INSERT INTO arr_account_security_notifications VALUES(?,?,?,?)",
          )
          .run(
            "a0000000-0000-4000-8000-000000000003",
            "fixture-owner",
            "invalid-notice",
            1800000000002,
          ),
      /CHECK constraint failed/,
    );
    assert.equal(
      db
        .prepare("SELECT count(*) AS n FROM arr_account_security_notifications")
        .get().n,
      2,
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM sqlite_schema WHERE name IN ('arr_account_security_owner_idx','arr_account_security_retention_idx','arr_account_security_mfa_confirmed')",
        )
        .get().n,
      3,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});
test("passkey migration preserves account security events and bounds new public credential records", async () => {
  const sandbox = await mkdtemp(join(tmpdir(), "arrpilot-passkeys-schema-"));
  const file = join(sandbox, "fixture.db"),
    root = new URL("../prisma/migrations/", import.meta.url),
    name = "20261231044800_account_passkeys";
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
    const migrations = readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory())
      .map((x) => x.name)
      .sort();
    assert.ok(migrations.includes(name));
    for (const migration of migrations.filter((x) => x < name))
      db.exec(
        readFileSync(new URL(migration + "/migration.sql", root), "utf8"),
      );
    db.exec(
      "INSERT INTO user_accounts VALUES('fixture-owner','owner@fixture.invalid',1,'administrator',CURRENT_TIMESTAMP)",
    );
    const id = "a0000000-0000-4000-8000-000000000001";
    db.prepare(
      "INSERT INTO arr_account_security_notifications VALUES(?,?,?,?)",
    ).run(id, "fixture-owner", "password-changed-web", 1800000000000);
    const before = {
      ...db.prepare("SELECT * FROM arr_account_security_notifications").get(),
    };
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    assert.deepEqual(
      {
        ...db.prepare("SELECT * FROM arr_account_security_notifications").get(),
      },
      before,
    );
    for (const [index, code] of [
      "passkey-enrolled",
      "passkey-used",
      "passkey-revoked",
    ].entries())
      db.prepare(
        "INSERT INTO arr_account_security_notifications VALUES(?,?,?,?)",
      ).run(
        "a0000000-0000-4000-8000-00000000000" + (index + 2),
        "fixture-owner",
        code,
        1800000000000 + index,
      );
    assert.throws(
      () =>
        db
          .prepare(
            "INSERT INTO arr_account_security_notifications VALUES(?,?,?,?)",
          )
          .run(
            "a0000000-0000-4000-8000-000000000005",
            "fixture-owner",
            "unknown-event",
            1800000000000,
          ),
      /CHECK constraint failed/,
    );
    const handle = "A".repeat(43),
      credential = "a0000000-0000-4000-8000-000000000006";
    db.prepare("INSERT INTO account_passkey_handles VALUES(?,?)").run(
      "fixture-owner",
      handle,
    );
    const insert = db.prepare(
      "INSERT INTO account_passkey_credentials VALUES(?,?,?,?,?,?,?,?,?,?,?)",
    );
    insert.run(
      credential,
      "fixture-owner",
      "AA",
      new Uint8Array(32),
      0,
      "singleDevice",
      0,
      "[]",
      1800000000000,
      null,
      null,
    );
    assert.throws(
      () =>
        db.prepare("UPDATE account_passkey_credentials SET counter=-1").run(),
      /CHECK constraint failed/,
    );
    assert.throws(
      () =>
        db
          .prepare("UPDATE account_passkey_credentials SET counter=4294967296")
          .run(),
      /CHECK constraint failed/,
    );
    assert.throws(
      () =>
        db.prepare("UPDATE account_passkey_credentials SET backed_up=1").run(),
      /CHECK constraint failed/,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "UPDATE account_passkey_credentials SET transports_json='{}'",
          )
          .run(),
      /CHECK constraint failed/,
    );
    assert.throws(
      () =>
        db
          .prepare("UPDATE account_passkey_credentials SET revoked_at_ms=1")
          .run(),
      /CHECK constraint failed/,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    db.prepare("DELETE FROM account_passkey_handles WHERE user_id=?").run(
      "fixture-owner",
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM account_passkey_credentials").get()
        .n,
      0,
    );
  } finally {
    db.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});
import { Buffer } from "node:buffer";
test("MFA policy migration backfills only coherent prior proofs, preserves reset and history, permanently fences account changes", async () => {
  const sandbox = await mkdtemp(join(tmpdir(), "arrpilot-mfa-policy-upgrade-")),
    file = join(sandbox, "fixture.db"),
    root = new URL("../prisma/migrations/", import.meta.url),
    name = "20261231070200_mfa_policy_assurance";
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL");
    for (const entry of readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory() && x.name < name)
      .sort((a, b) => a.name.localeCompare(b.name)))
      db.exec(
        readFileSync(new URL(entry.name + "/migration.sql", root), "utf8"),
      );
    const { createSecretEnvelope } = await import("@arrpilot/security");
    const vault = createSecretEnvelope(
      "fixture",
      new Map([["fixture", Buffer.alloc(32, 11)]]),
    );
    const hash =
        "$argon2id$v=19$m=65536,t=3,p=1$qHm7yN+uN+qc3kf1Nm4KPg$v7lC79NHhD8EVbXXcza4c78peoBWfC0/Hot51B0DbH0",
      time = 1800000000000;
    for (const [id, role] of [
      ["admin", "administrator"],
      ["other", "observer"],
    ]) {
      db.prepare(
        "INSERT INTO user_accounts VALUES(?,?,1,?,CURRENT_TIMESTAMP)",
      ).run(id, id + "@fixture.invalid", role);
      db.prepare("INSERT INTO account_password_credentials VALUES(?,?,?)").run(
        id,
        hash,
        time - 1000,
      );
    }
    db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)").run(
      "admin-factor",
      "admin",
      vault.seal(Buffer.alloc(20, 12), {
        purpose: "totp",
        ownerId: "admin",
        recordId: "admin-factor",
      }),
      time - 2000,
      time - 1000,
      0,
    );
    const insert = db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,?)");
    insert.run(
      "good",
      "admin",
      Buffer.alloc(32, 1),
      time,
      time,
      time + 60000,
      null,
    );
    insert.run(
      "unknown",
      "other",
      Buffer.alloc(32, 2),
      time,
      time,
      time + 60000,
      null,
    );
    insert.run(
      "stale",
      "admin",
      Buffer.alloc(32, 3),
      time - 2000,
      time,
      time + 60000,
      null,
    );
    insert.run(
      "revoked",
      "admin",
      Buffer.alloc(32, 4),
      time,
      time,
      time + 60000,
      time,
    );
    const grant = db.prepare(
      "INSERT INTO oauth_production_read_grants VALUES(?,?,?,'manual-client',?,?,'library:read',?,?,?,0)",
    );
    grant.run(
      "a".repeat(64),
      "b".repeat(64),
      "c".repeat(64),
      "good",
      "admin",
      time,
      time,
      time + 7776000000,
    );
    grant.run(
      "d".repeat(64),
      "b".repeat(64),
      "c".repeat(64),
      "unknown",
      "other",
      time,
      time,
      time + 7776000000,
    );
    const resetId = "a0000000-0000-4000-8000-000000000011",
      noticeId = "a0000000-0000-4000-8000-000000000012";
    db.prepare(
      "INSERT INTO password_reset_links VALUES(?,?,?,?,?,?,?,?,?,?,?)",
    ).run(
      resetId,
      "admin",
      "e".repeat(64),
      "admin",
      time - 1000,
      "admin-factor",
      time - 1000,
      "admin-factor",
      "administrator",
      time,
      time + 1800000,
    );
    db.prepare(
      "INSERT INTO arr_account_security_notifications VALUES(?,?,?,?)",
    ).run(noticeId, "admin", "passkey-used", time);
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    assert.deepEqual(
      {
        ...db
          .prepare(
            "SELECT mode,revision,updated_at_ms FROM installation_mfa_policy",
          )
          .get(),
      },
      { mode: "administrator", revision: 1, updated_at_ms: null },
    );
    assert.deepEqual(
      db
        .prepare(
          "SELECT session_id,assurance FROM web_session_security_evidence ORDER BY session_id",
        )
        .all()
        .map((row) => ({ ...row })),
      [{ session_id: "good", assurance: "mfa" }],
    );
    assert.deepEqual(
      db
        .prepare(
          "SELECT grant_digest,assurance FROM production_oauth_security_evidence",
        )
        .all()
        .map((row) => ({ ...row })),
      [{ grant_digest: "a".repeat(64), assurance: "mfa" }],
    );
    assert.deepEqual(
      {
        ...db
          .prepare(
            "SELECT id,target_assurance,target_factor_id,target_policy_revision FROM password_reset_links",
          )
          .get(),
      },
      {
        id: resetId,
        target_assurance: "mfa",
        target_factor_id: "admin-factor",
        target_policy_revision: null,
      },
    );
    assert.equal(
      db
        .prepare(
          "SELECT code FROM arr_account_security_notifications WHERE id=?",
        )
        .get(noticeId).code,
      "passkey-used",
    );
    assert.throws(
      () =>
        db
          .prepare(
            "UPDATE password_reset_links SET target_assurance='password-only',target_factor_id=NULL",
          )
          .run(),
      /CHECK constraint failed/,
    );
    db.prepare(
      "UPDATE totp_factors SET last_accepted_step=1 WHERE user_id='admin'",
    ).run();
    assert.equal(
      db
        .prepare("SELECT count(*) AS n FROM web_session_security_evidence")
        .get().n,
      1,
    );
    db.exec(
      "UPDATE user_accounts SET role_key='observer' WHERE id='admin';UPDATE user_accounts SET role_key='administrator' WHERE id='admin';",
    );
    assert.equal(
      db
        .prepare("SELECT count(*) AS n FROM web_session_security_evidence")
        .get().n,
      0,
    );
    assert.equal(
      db
        .prepare("SELECT count(*) AS n FROM production_oauth_security_evidence")
        .get().n,
      0,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("group scope capacity preserves existing consent text and MAC, immutable identity and grant cascade", async () => {
  const sandbox = await mkdtemp(
    join(tmpdir(), "arrpilot-group-scope-migration-"),
  );
  const file = join(sandbox, "fixture.db"),
    root = new URL("../prisma/migrations/", import.meta.url),
    name = "20270102062000_oauth_production_group_scope_capacity";
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
    const migrations = readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory())
      .map((x) => x.name)
      .sort();
    assert.ok(migrations.includes(name));
    for (const migration of migrations.filter((x) => x < name))
      db.exec(
        readFileSync(new URL(migration + "/migration.sql", root), "utf8"),
      );
    db.prepare(
      "INSERT INTO user_accounts VALUES('fixture-owner','owner@fixture.invalid',1,'administrator',CURRENT_TIMESTAMP)",
    ).run();
    const grantA = "a".repeat(64),
      grantB = "b".repeat(64),
      issuer = "c".repeat(64),
      client = "d".repeat(64),
      mac = "e".repeat(64);
    for (const id of [grantA, grantB]) {
      db.prepare(
        "INSERT INTO oauth_production_read_grants VALUES(?,?,?,'manual-client',?,?,'library:read',?,?,?,0)",
      ).run(
        id,
        issuer,
        client,
        "fixture-session",
        "fixture-owner",
        1,
        1,
        7776000001,
      );
    }
    const existing = "library:read calendar:read preferences:read";
    db.prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)").run(
      grantA,
      existing,
      mac,
    );
    const before = db
      .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
      .get(grantA);
    const full = [
      "library:read",
      "calendar:read",
      "statistics:read",
      "downloads:read",
      "history:read",
      "health:read",
      "diagnostics:read",
      "preferences:read",
      "media:search",
      "supervision:read",
      "quality:read",
      "releases:search",
      "preferences:write",
      "monitoring:write",
      "media:add",
      "series:add",
      "downloads:write",
      "release:grab",
      "monitoring:bulk",
      "media:bulk",
      "series:bulk",
    ].join(" ");
    assert.equal(full.length, 299);
    assert.throws(
      () =>
        db
          .prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)")
          .run(grantB, full, mac),
      /CHECK constraint failed/,
    );
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    assert.deepEqual(
      db
        .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
        .get(grantA),
      before,
    );
    assert.equal(
      db
        .prepare(
          "SELECT revoked FROM oauth_production_read_grants WHERE grant_digest=?",
        )
        .get(grantA).revoked,
      0,
    );
    assert.throws(
      () =>
        db
          .prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)")
          .run(grantB, full + " ", mac),
      /CHECK constraint failed/,
    );
    db.prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)").run(
      grantB,
      full,
      mac,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "UPDATE oauth_prod_scope_sets SET scope_set=? WHERE grant_digest=?",
          )
          .run(existing, grantB),
      /OAUTH_SCOPE_CONSENT_IMMUTABLE/,
    );
    db.prepare(
      "DELETE FROM oauth_production_read_grants WHERE grant_digest=?",
    ).run(grantB);
    assert.equal(
      db
        .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
        .get(grantB),
      undefined,
    );
    assert.deepEqual(
      db
        .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
        .get(grantA),
      before,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("policy scope capacity preserves existing consent text and MAC, immutable identity and grant cascade", async () => {
  const sandbox = await mkdtemp(
    join(tmpdir(), "arrpilot-policy-scope-migration-"),
  );
  const file = join(sandbox, "fixture.db"),
    root = new URL("../prisma/migrations/", import.meta.url),
    name = "20270102085000_oauth_native_policy_bindings";
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
    const migrations = readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory())
      .map((x) => x.name)
      .sort();
    assert.ok(migrations.includes(name));
    for (const migration of migrations.filter((x) => x < name))
      db.exec(
        readFileSync(new URL(migration + "/migration.sql", root), "utf8"),
      );
    db.prepare(
      "INSERT INTO user_accounts VALUES('fixture-owner','owner@fixture.invalid',1,'administrator',CURRENT_TIMESTAMP)",
    ).run();
    const grantA = "a".repeat(64),
      grantB = "b".repeat(64),
      issuer = "c".repeat(64),
      client = "d".repeat(64),
      mac = "e".repeat(64);
    for (const id of [grantA, grantB]) {
      db.prepare(
        "INSERT INTO oauth_production_read_grants VALUES(?,?,?,'manual-client',?,?,'library:read',?,?,?,0)",
      ).run(
        id,
        issuer,
        client,
        "fixture-session",
        "fixture-owner",
        1,
        1,
        7776000001,
      );
    }
    const existing = "library:read monitoring:write monitoring:bulk";
    db.prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)").run(
      grantA,
      existing,
      mac,
    );
    const before = db
      .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
      .get(grantA);
    const full = [
      "library:read",
      "calendar:read",
      "statistics:read",
      "downloads:read",
      "history:read",
      "health:read",
      "diagnostics:read",
      "preferences:read",
      "media:search",
      "supervision:read",
      "quality:read",
      "releases:search",
      "preferences:write",
      "monitoring:write",
      "media:add",
      "series:add",
      "downloads:write",
      "release:grab",
      "monitoring:bulk",
      "media:bulk",
      "series:bulk",
      "series:policy",
      "season:policy",
    ].join(" ");
    assert.equal(full.length, 327);
    assert.throws(
      () =>
        db
          .prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)")
          .run(grantB, full, mac),
      /CHECK constraint failed/,
    );
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    assert.deepEqual(
      db
        .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
        .get(grantA),
      before,
    );
    assert.equal(
      db
        .prepare(
          "SELECT revoked FROM oauth_production_read_grants WHERE grant_digest=?",
        )
        .get(grantA).revoked,
      0,
    );
    assert.throws(
      () =>
        db
          .prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)")
          .run(grantB, full + " ", mac),
      /CHECK constraint failed/,
    );
    db.prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)").run(
      grantB,
      full,
      mac,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "UPDATE oauth_prod_scope_sets SET scope_set=? WHERE grant_digest=?",
          )
          .run(existing, grantB),
      /OAUTH_SCOPE_CONSENT_IMMUTABLE/,
    );
    db.prepare(
      "DELETE FROM oauth_production_read_grants WHERE grant_digest=?",
    ).run(grantB);
    assert.equal(
      db
        .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
        .get(grantB),
      undefined,
    );
    assert.deepEqual(
      db
        .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
        .get(grantA),
      before,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("episode mode scope capacity preserves existing consent text and MAC, immutable identity and grant cascade", async () => {
  const sandbox = await mkdtemp(
    join(tmpdir(), "arrpilot-mode-scope-migration-"),
  );
  const file = join(sandbox, "fixture.db"),
    root = new URL("../prisma/migrations/", import.meta.url),
    name = "20270102092000_oauth_native_episode_mode";
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
    const migrations = readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory())
      .map((x) => x.name)
      .sort();
    assert.ok(migrations.includes(name));
    for (const migration of migrations.filter((x) => x < name))
      db.exec(
        readFileSync(new URL(migration + "/migration.sql", root), "utf8"),
      );
    db.prepare(
      "INSERT INTO user_accounts VALUES('fixture-owner','owner@fixture.invalid',1,'administrator',CURRENT_TIMESTAMP)",
    ).run();
    const grantA = "a".repeat(64),
      grantB = "b".repeat(64),
      issuer = "c".repeat(64),
      client = "d".repeat(64),
      mac = "e".repeat(64);
    for (const id of [grantA, grantB]) {
      db.prepare(
        "INSERT INTO oauth_production_read_grants VALUES(?,?,?,'manual-client',?,?,'library:read',?,?,?,0)",
      ).run(
        id,
        issuer,
        client,
        "fixture-session",
        "fixture-owner",
        1,
        1,
        7776000001,
      );
    }
    const existing =
      "library:read monitoring:write monitoring:bulk series:policy season:policy";
    db.prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)").run(
      grantA,
      existing,
      mac,
    );
    const before = db
      .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
      .get(grantA);
    const full = [
      "library:read",
      "calendar:read",
      "statistics:read",
      "downloads:read",
      "history:read",
      "health:read",
      "diagnostics:read",
      "preferences:read",
      "media:search",
      "supervision:read",
      "quality:read",
      "releases:search",
      "preferences:write",
      "monitoring:write",
      "media:add",
      "series:add",
      "downloads:write",
      "release:grab",
      "monitoring:bulk",
      "media:bulk",
      "series:bulk",
      "series:policy",
      "season:policy",
      "monitoring:mode",
    ].join(" ");
    assert.equal(full.length, 343);
    assert.throws(
      () =>
        db
          .prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)")
          .run(grantB, full, mac),
      /CHECK constraint failed/,
    );
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    assert.deepEqual(
      db
        .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
        .get(grantA),
      before,
    );
    assert.equal(
      db
        .prepare(
          "SELECT revoked FROM oauth_production_read_grants WHERE grant_digest=?",
        )
        .get(grantA).revoked,
      0,
    );
    assert.throws(
      () =>
        db
          .prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)")
          .run(grantB, full + " ", mac),
      /CHECK constraint failed/,
    );
    db.prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)").run(
      grantB,
      full,
      mac,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "UPDATE oauth_prod_scope_sets SET scope_set=? WHERE grant_digest=?",
          )
          .run(existing, grantB),
      /OAUTH_SCOPE_CONSENT_IMMUTABLE/,
    );
    db.prepare(
      "DELETE FROM oauth_production_read_grants WHERE grant_digest=?",
    ).run(grantB);
    assert.equal(
      db
        .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
        .get(grantB),
      undefined,
    );
    assert.deepEqual(
      db
        .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
        .get(grantA),
      before,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("targeted batch scope capacity preserves prior consent and constrains exact immutable child attribution", async () => {
  const sandbox = await mkdtemp(
    join(tmpdir(), "arrpilot-targeted-batch-migration-"),
  );
  const file = join(sandbox, "fixture.db"),
    root = new URL("../prisma/migrations/", import.meta.url),
    name = "20270102105000_oauth_native_targeted_batch";
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
    const migrations = readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory())
      .map((x) => x.name)
      .sort();
    assert.ok(migrations.includes(name));
    for (const migration of migrations.filter((x) => x < name))
      db.exec(
        readFileSync(new URL(migration + "/migration.sql", root), "utf8"),
      );
    db.prepare(
      "INSERT INTO user_accounts VALUES('fixture-owner','owner@fixture.invalid',1,'administrator',CURRENT_TIMESTAMP)",
    ).run();
    const grantA = "a".repeat(64),
      grantB = "b".repeat(64),
      issuer = "c".repeat(64),
      client = "d".repeat(64),
      mac = "e".repeat(64);
    for (const id of [grantA, grantB]) {
      db.prepare(
        "INSERT INTO oauth_production_read_grants VALUES(?,?,?,'manual-client',?,?,'library:read',?,?,?,0)",
      ).run(
        id,
        issuer,
        client,
        "fixture-session",
        "fixture-owner",
        1,
        1,
        7776000001,
      );
    }
    const existing =
      "library:read monitoring:write monitoring:bulk series:policy season:policy";
    db.prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)").run(
      grantA,
      existing,
      mac,
    );
    const before = db
      .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
      .get(grantA);
    const full = [
      "library:read",
      "calendar:read",
      "statistics:read",
      "downloads:read",
      "history:read",
      "health:read",
      "diagnostics:read",
      "preferences:read",
      "media:search",
      "supervision:read",
      "quality:read",
      "releases:search",
      "preferences:write",
      "monitoring:write",
      "media:add",
      "series:add",
      "downloads:write",
      "release:grab",
      "monitoring:bulk",
      "media:bulk",
      "series:bulk",
      "series:policy",
      "season:policy",
      "monitoring:mode",
      "downloads:bulk",
    ].join(" ");
    assert.equal(full.length, 358);
    assert.throws(
      () =>
        db
          .prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)")
          .run(grantB, full, mac),
      /CHECK constraint failed/,
    );
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    assert.deepEqual(
      db
        .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
        .get(grantA),
      before,
    );
    assert.equal(
      db
        .prepare(
          "SELECT revoked FROM oauth_production_read_grants WHERE grant_digest=?",
        )
        .get(grantA).revoked,
      0,
    );
    assert.throws(
      () =>
        db
          .prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)")
          .run(grantB, full + " ", mac),
      /CHECK constraint failed/,
    );
    db.prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)").run(
      grantB,
      full,
      mac,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "UPDATE oauth_prod_scope_sets SET scope_set=? WHERE grant_digest=?",
          )
          .run(existing, grantB),
      /OAUTH_SCOPE_CONSENT_IMMUTABLE/,
    );
    db.prepare(
      "DELETE FROM oauth_production_read_grants WHERE grant_digest=?",
    ).run(grantB);
    assert.equal(
      db
        .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
        .get(grantB),
      undefined,
    );
    assert.deepEqual(
      db
        .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
        .get(grantA),
      before,
    );
    const source = "arr-11111111-2222-4333-8444-555555555555",
      batch = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001",
      child = "aaaaaaaa-bbbb-4ccc-8ddd-000000000002",
      web = "aaaaaaaa-bbbb-4ccc-8ddd-000000000003",
      singleton = "aaaaaaaa-bbbb-4ccc-8ddd-000000000004",
      activation = "11111111-2222-4333-8444-555555555555",
      epoch = "44444444-4444-4444-8444-444444444444";
    db.prepare(
      "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'radarr','Fixture',1)",
    ).run(source);
    const add = (id, channel, position, group) =>
      db
        .prepare(
          "INSERT INTO arr_command_intents(id,creator_id,instance_id,operation,channel,target_kind,media_id,item_id,tmdb_id,state,reason,created_at_ms,updated_at_ms,source_activation_id,targeted_write_epoch,batch_ref,batch_position,batch_size) VALUES(?,'fixture-owner',?,'targeted-search',?,'film',?,?,?,'reserved','confirmed-intent',1,1,?,?,?,?,?)",
        )
        .run(
          id,
          source,
          channel,
          position ?? 3,
          position ?? 3,
          (position ?? 3) + 100,
          activation,
          epoch,
          group ? batch : null,
          position,
          group ? 2 : null,
        );
    add(child, "mcp", 1, true);
    add(web, "web", 2, true);
    add(singleton, "mcp", null, false);
    const bind = (id, position, size = 2) =>
      db
        .prepare(
          "INSERT INTO oauth_prod_native_targeted_batch_intents VALUES(?,?,?,?,?,?,?,?,?)",
        )
        .run(id, mac, mac, mac, mac, batch, mac, position, size);
    assert.throws(
      () => bind(child, 2),
      /OAUTH_NATIVE_TARGETED_BATCH_INTENT_NOT_RESERVED/,
    );
    assert.throws(
      () => bind(child, 1, 3),
      /OAUTH_NATIVE_TARGETED_BATCH_INTENT_NOT_RESERVED/,
    );
    assert.throws(
      () => bind(web, 2),
      /OAUTH_NATIVE_TARGETED_BATCH_INTENT_NOT_RESERVED/,
    );
    assert.throws(
      () => bind(singleton, 1),
      /OAUTH_NATIVE_TARGETED_BATCH_INTENT_NOT_RESERVED/,
    );
    bind(child, 1);
    assert.throws(
      () =>
        db
          .prepare(
            "UPDATE oauth_prod_native_targeted_batch_intents SET plan_digest=? WHERE intent_id=?",
          )
          .run("f".repeat(64), child),
      /OAUTH_NATIVE_TARGETED_BATCH_INTENT_IMMUTABLE/,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "DELETE FROM oauth_prod_native_targeted_batch_intents WHERE intent_id=?",
          )
          .run(child),
      /OAUTH_NATIVE_TARGETED_BATCH_INTENT_IMMUTABLE/,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "INSERT INTO oauth_prod_native_command_intents VALUES(?,?,?,?)",
          )
          .run(child, mac, mac, mac),
      /OAUTH_NATIVE_TARGETED_BATCH_INTENT_IMMUTABLE|OAUTH_NATIVE_COMMAND_INTENT_NOT_RESERVED/,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("release group migration preserves all prior scope bytes and excludes mixed, unbound or mutable release children", async () => {
  const sandbox = await mkdtemp(
    join(tmpdir(), "arrpilot-release-group-migration-"),
  );
  const file = join(sandbox, "fixture.db"),
    root = new URL("../prisma/migrations/", import.meta.url),
    name = "20270102115000_oauth_native_release_group";
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
    const migrations = readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory())
      .map((x) => x.name)
      .sort();
    assert.ok(migrations.includes(name));
    for (const migration of migrations.filter((x) => x < name))
      db.exec(
        readFileSync(new URL(migration + "/migration.sql", root), "utf8"),
      );
    db.exec(
      "INSERT INTO user_accounts VALUES('fixture-owner','owner@fixture.invalid',1,'administrator',CURRENT_TIMESTAMP)",
    );
    const digest = (char) => char.repeat(64),
      grantA = digest("a"),
      grantB = digest("b"),
      mac = digest("e"),
      revision = digest("f");
    for (const id of [grantA, grantB]) {
      db.prepare(
        "INSERT INTO oauth_production_read_grants VALUES(?,?,?,'manual-client',?,?,'library:read',?,?,?,0)",
      ).run(
        id,
        digest("c"),
        digest("d"),
        "fixture-session",
        "fixture-owner",
        1,
        1,
        7776000001,
      );
    }
    const previous =
      "library:read calendar:read statistics:read downloads:read history:read health:read diagnostics:read preferences:read media:search supervision:read quality:read releases:search preferences:write monitoring:write media:add series:add downloads:write release:grab monitoring:bulk media:bulk series:bulk series:policy season:policy monitoring:mode downloads:bulk";
    const next = previous + " release:bulk";
    assert.equal(previous.length, 358);
    assert.equal(next.length, 371);
    const consent = (id, value) =>
      db
        .prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)")
        .run(id, value, mac);
    consent(grantA, previous);
    const before = db
      .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
      .get(grantA);
    assert.throws(() => consent(grantB, next), /CHECK constraint failed/);
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    assert.deepEqual(
      db
        .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
        .get(grantA),
      before,
    );
    assert.throws(() => consent(grantB, next + " "), /CHECK constraint failed/);
    consent(grantB, next);
    assert.throws(
      () =>
        db
          .prepare(
            "UPDATE oauth_prod_scope_sets SET scope_set=? WHERE grant_digest=?",
          )
          .run(previous, grantB),
      /OAUTH_SCOPE_CONSENT_IMMUTABLE/,
    );
    db.prepare(
      "DELETE FROM oauth_production_read_grants WHERE grant_digest=?",
    ).run(grantB);
    assert.equal(
      db
        .prepare("SELECT * FROM oauth_prod_scope_sets WHERE grant_digest=?")
        .get(grantB),
      undefined,
    );
    const source = "arr-11111111-2222-4333-8444-555555555555",
      activation = "11111111-2222-4333-8444-555555555555",
      epoch = "44444444-4444-4444-8444-444444444444",
      group = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
    db.prepare(
      "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'radarr','Fixture',1)",
    ).run(source);
    db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,?)").run(
      "fixture-owner",
      source,
      "write",
    );
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
    ).run(
      source,
      "https://fixture.invalid/",
      "fixture-envelope",
      "192.168.10.2",
      "7.0.3.10918",
      1,
      activation,
    );
    db.prepare("INSERT INTO arr_release_grab_grants VALUES(?,?,?,?,?)").run(
      "fixture-owner",
      source,
      activation,
      epoch,
      1,
    );
    const add = (i, channel = "mcp", evidence = true) => {
      const id = "bbbbbbbb-bbbb-4ccc-8ddd-" + String(i).padStart(12, "0");
      db.prepare(
        "INSERT INTO arr_command_intents(id,creator_id,instance_id,operation,channel,target_kind,media_id,item_id,tmdb_id,state,reason,created_at_ms,updated_at_ms,source_activation_id,release_grab_write_epoch) VALUES(?,'fixture-owner',?,'release-grab',?,'film',?,?,?,'reserved','confirmed-intent',1,1,?,?)",
      ).run(id, source, channel, i, i, i + 100, activation, epoch);
      if (evidence)
        db.prepare(
          "INSERT INTO arr_release_grab_evidence VALUES(?,1,?,?,?,NULL)",
        ).run(id, mac, mac, mac);
      return id;
    };
    const first = add(1),
      second = add(2),
      web = add(3, "web"),
      noEvidence = add(4, "mcp", false),
      singleton = add(5),
      third = add(6);
    db.prepare(
      "INSERT INTO oauth_prod_native_command_intents VALUES(?,?,?,?)",
    ).run(singleton, revision, mac, mac);
    const bind = (
      id,
      position,
      size = 2,
      plan = mac,
      grant = mac,
      stamp = mac,
    ) =>
      db
        .prepare(
          "INSERT INTO oauth_prod_native_release_group_intents VALUES(?,?,?,?,?,?,?,?,?)",
        )
        .run(
          id,
          revision,
          grant,
          stamp,
          digest("1"),
          group,
          plan,
          position,
          size,
        );
    const blocked = /OAUTH_NATIVE_RELEASE_GROUP_INTENT_NOT_RESERVED/;
    assert.throws(() => bind(web, 1), blocked);
    assert.throws(() => bind(noEvidence, 1), blocked);
    assert.throws(() => bind(singleton, 1), blocked);
    assert.throws(() => bind(first, 1, 11), /CHECK constraint failed/);
    bind(first, 1);
    assert.throws(() => bind(second, 2, 3), blocked);
    assert.throws(() => bind(second, 2, 2, digest("2")), blocked);
    assert.throws(() => bind(second, 2, 2, mac, digest("2")), blocked);
    assert.throws(() => bind(second, 2, 2, mac, mac, digest("2")), blocked);
    bind(second, 2);
    assert.throws(() => bind(third, 2), /UNIQUE constraint failed/);
    assert.throws(
      () =>
        db
          .prepare(
            "UPDATE oauth_prod_native_release_group_intents SET plan_digest=? WHERE intent_id=?",
          )
          .run(digest("2"), first),
      /OAUTH_NATIVE_RELEASE_GROUP_INTENT_IMMUTABLE/,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "DELETE FROM oauth_prod_native_release_group_intents WHERE intent_id=?",
          )
          .run(first),
      /OAUTH_NATIVE_RELEASE_GROUP_INTENT_IMMUTABLE/,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "INSERT INTO oauth_prod_native_command_intents VALUES(?,?,?,?)",
          )
          .run(first, revision, mac, mac),
      /OAUTH_NATIVE_RELEASE_GROUP_INTENT_IMMUTABLE/,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("production MCP statistics migration isolates legacy callback identities and accepts only pseudonymous bounded aggregates", async () => {
  const sandbox = await mkdtemp(
    join(tmpdir(), "arrpilot-prod-mcp-stat-migration-"),
  );
  const file = join(sandbox, "fixture.db"),
    root = new URL("../prisma/migrations/", import.meta.url),
    name = "20270102142000_production_mcp_statistics";
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
    const migrations = readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory())
      .map((x) => x.name)
      .sort();
    assert.ok(migrations.includes(name));
    for (const migration of migrations.filter((x) => x < name))
      db.exec(
        readFileSync(new URL(migration + "/migration.sql", root), "utf8"),
      );
    db.prepare(
      "INSERT INTO arr_mcp_daily_statistics VALUES(?,?,?,?,?,?,?,?,?)",
    ).run(
      86400000,
      "list_instances",
      "raw-actor",
      "raw-client",
      1,
      0,
      10,
      10,
      10,
    );
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM arr_production_mcp_daily_statistics",
        )
        .get().n,
      0,
    );
    assert.equal(
      db.prepare("SELECT actor FROM arr_mcp_daily_statistics").get().actor,
      "raw-actor",
    );
    const insert = db.prepare(
      "INSERT INTO arr_production_mcp_daily_statistics VALUES(?,?,?,?,?,?,?,?,?)",
    );
    const actor = "actor-" + "a".repeat(64),
      client = "client-" + "b".repeat(64);
    assert.equal(
      insert.run(86400000, "list_instances", actor, client, 1, 0, 10, 10, 10)
        .changes,
      1,
    );
    assert.equal(
      insert.run(
        86400000,
        "get_system_health",
        "unknown",
        "unknown",
        1,
        1,
        10,
        10,
        10,
      ).changes,
      1,
    );
    for (const [tool, a, c] of [
      ["raw tool", actor, client],
      ["1tool", actor, client],
      ["get_system_health", "raw-actor", client],
      ["get_system_health", actor, "raw-client"],
      ["get_system_health", "actor-" + "G".repeat(64), client],
      ["get_system_health", actor, "client-" + "b".repeat(63)],
    ])
      assert.throws(
        () => insert.run(86400000, tool, a, c, 1, 0, 10, 10, 10),
        /CHECK constraint failed/,
      );
    assert.throws(
      () =>
        insert.run(
          86400000,
          "get_mcp_statistics",
          actor,
          client,
          1,
          0,
          30,
          10,
          10,
        ),
      /CHECK constraint failed/,
    );
  } finally {
    db.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("production scheduler migration leaves historical approvals local only and enforces exact rule provenance", async () => {
  const sandbox = await mkdtemp(
    join(tmpdir(), "arrpilot-production-scheduler-migration-"),
  );
  const file = join(sandbox, "fixture.db"),
    root = new URL("../prisma/migrations/", import.meta.url),
    name = "20270102145000_production_scheduler_consent";
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
    const names = readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory())
      .map((x) => x.name)
      .sort();
    for (const n of names.filter((n) => n < name))
      db.exec(readFileSync(new URL(n + "/migration.sql", root), "utf8"));
    const draft = "00000000-0000-4000-8000-000000000001",
      rule = "00000000-0000-4000-8000-000000000002",
      activation = "00000000-0000-4000-8000-000000000003",
      epoch = "00000000-0000-4000-8000-000000000004",
      digest = "a".repeat(64);
    db.prepare(
      "INSERT INTO arr_scheduled_search_drafts VALUES(?,NULL,NULL,?,?,'missing','draft',1,1,86400001,86400000,10,50,86400000)",
    ).run(draft, activation, epoch);
    db.prepare(
      "INSERT INTO arr_scheduled_search_rules(id,draft_id,creator_id,instance_id,activation_id,write_epoch,draft_version,configuration_digest,approved_at_ms,updated_at_ms,next_run_ms,status,reason) VALUES(?,?,NULL,NULL,?,?,1,?,1,1,86400001,'enabled','approved')",
    ).run(rule, draft, activation, epoch, digest);
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    assert.equal(
      db
        .prepare("SELECT count(*) AS n FROM arr_production_scheduler_consents")
        .get().n,
      0,
    );
    assert.equal(
      db
        .prepare("SELECT status FROM arr_scheduled_search_rules WHERE id=?")
        .get(rule).status,
      "enabled",
    );
    const insert = db.prepare(
      "INSERT INTO arr_production_scheduler_consents VALUES(?,?,?,?,?)",
    );
    assert.throws(
      () => insert.run(activation, digest, 1, "factor", 2),
      /FOREIGN KEY constraint failed/,
    );
    assert.throws(
      () => insert.run(rule, "bad", 1, "factor", 2),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insert.run(rule, digest, 0, "factor", 2),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insert.run(rule, digest, 1, "", 2),
      /CHECK constraint failed/,
    );
    assert.equal(insert.run(rule, digest, 1, "factor", 2).changes, 1);
    assert.throws(
      () => insert.run(rule, digest, 2, "factor", 2),
      /UNIQUE constraint failed/,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("production personal goal schedule migration preserves legacy schedules without granting consent", async () => {
  const sandbox = await mkdtemp(
    join(tmpdir(), "arrpilot-production-goal-schedule-migration-"),
  );
  const file = join(sandbox, "fixture.db"),
    root = new URL("../prisma/migrations/", import.meta.url),
    name = "20270102153500_production_quality_goal_schedule";
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
    const names = readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory())
      .map((x) => x.name)
      .sort();
    for (const n of names.filter((n) => n < name))
      db.exec(readFileSync(new URL(n + "/migration.sql", root), "utf8"));
    const goal = "00000000-0000-4000-8000-000000000001",
      missing = "00000000-0000-4000-8000-000000000002",
      grant = "a".repeat(32);
    db.exec(
      "INSERT INTO user_accounts VALUES('fixture-owner','owner@fixture.invalid',1,'administrator',CURRENT_TIMESTAMP)",
    );
    db.prepare(
      "INSERT INTO library_quality_goals VALUES(?,'fixture-owner','declared-file',NULL,'active',1,1,1)",
    ).run(goal);
    db.prepare(
      "INSERT INTO library_quality_goal_schedules VALUES(?,1,1,1,'enabled','configured',86400001,NULL,NULL)",
    ).run(goal);
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_consents",
        )
        .get().n,
      0,
    );
    assert.equal(
      db
        .prepare(
          "SELECT status FROM library_quality_goal_schedules WHERE goal_id=?",
        )
        .get(goal).status,
      "enabled",
    );
    const insert = db.prepare(
      "INSERT INTO library_production_quality_goal_consents VALUES(?,?,?,?,?,?,?)",
    );
    assert.throws(
      () => insert.run(missing, 1, 1, 1, "factor", 2, grant),
      /FOREIGN KEY constraint failed/,
    );
    assert.throws(
      () => insert.run(goal, 0, 1, 1, "factor", 2, grant),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insert.run(goal, 1, 1, 1, "factor", 2, "bad"),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insert.run(goal, 1, 1, 1, "", 2, grant),
      /CHECK constraint failed/,
    );
    assert.equal(insert.run(goal, 1, 1, 1, "factor", 2, grant).changes, 1);
    assert.throws(
      () => insert.run(goal, 1, 1, 1, "factor", 2, grant),
      /UNIQUE constraint failed/,
    );
    db.prepare("DELETE FROM library_quality_goals WHERE id=?").run(goal);
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_consents",
        )
        .get().n,
      0,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("production group goal migration never enrolls a prior consent and enforces selection digest and cascade", async () => {
  const sandbox = await mkdtemp(
    join(tmpdir(), "arrpilot-production-group-goal-migration-"),
  );
  const file = join(sandbox, "fixture.db"),
    root = new URL("../prisma/migrations/", import.meta.url),
    name = "20270102174500_production_quality_goal_group_schedule";
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL");
    const migrations = readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory())
      .map((x) => x.name)
      .sort();
    for (const n of migrations.filter((n) => n < name))
      db.exec(readFileSync(new URL(n + "/migration.sql", root), "utf8"));
    const goal = "00000000-0000-4000-8000-000000000001",
      missing = "00000000-0000-4000-8000-000000000002";
    db.exec(
      "INSERT INTO user_accounts VALUES('fixture-owner','owner@fixture.invalid',1,'administrator',CURRENT_TIMESTAMP)",
    );
    db.prepare(
      "INSERT INTO library_quality_goals VALUES(?,'fixture-owner','declared-file',NULL,'active',1,1,1)",
    ).run(goal);
    db.prepare(
      "INSERT INTO library_quality_goal_schedules VALUES(?,1,1,1,'enabled','configured',86400001,NULL,NULL)",
    ).run(goal);
    db.prepare(
      "INSERT INTO library_production_quality_goal_consents VALUES(?,1,1,1,'factor',1,?)",
    ).run(goal, "a".repeat(32));
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_group_consents",
        )
        .get().n,
      0,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "INSERT INTO library_production_quality_goal_group_consents VALUES(?,?)",
          )
          .run(missing, "b".repeat(64)),
      /FOREIGN KEY constraint failed/,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "INSERT INTO library_production_quality_goal_group_consents VALUES(?,?)",
          )
          .run(goal, "bad"),
      /CHECK constraint failed/,
    );
    assert.equal(
      db
        .prepare(
          "INSERT INTO library_production_quality_goal_group_consents VALUES(?,?)",
        )
        .run(goal, "b".repeat(64)).changes,
      1,
    );
    db.prepare(
      "DELETE FROM library_production_quality_goal_consents WHERE goal_id=?",
    ).run(goal);
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_group_consents",
        )
        .get().n,
      0,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("named production goal schedule migration never enrolls old schedules and enforces exact digest kind and cascade", async () => {
  const sandbox = await mkdtemp(
      join(tmpdir(), "arrpilot-production-named-goal-migration-"),
    ),
    file = join(sandbox, "fixture.db"),
    root = new URL("../prisma/migrations/", import.meta.url),
    name = "20270102193000_production_quality_goal_named_schedule";
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL");
    for (const n of readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory())
      .map((x) => x.name)
      .sort()
      .filter((n) => n < name))
      db.exec(readFileSync(new URL(n + "/migration.sql", root), "utf8"));
    const goal = "00000000-0000-4000-8000-000000000001",
      missing = "00000000-0000-4000-8000-000000000002";
    db.exec(
      "INSERT INTO user_accounts VALUES('fixture-owner','owner@fixture.invalid',1,'administrator',CURRENT_TIMESTAMP)",
    );
    db.prepare(
      "INSERT INTO library_quality_goals VALUES(?,'fixture-owner','declared-file',NULL,'active',1,1,1)",
    ).run(goal);
    db.prepare(
      "INSERT INTO library_quality_goal_schedules VALUES(?,1,1,1,'enabled','configured',86400001,NULL,NULL)",
    ).run(goal);
    db.prepare(
      "INSERT INTO library_production_quality_goal_consents VALUES(?,1,1,1,'factor',1,?)",
    ).run(goal, "a".repeat(32));
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_named_consents",
        )
        .get().n,
      0,
    );
    const ins = db.prepare(
      "INSERT INTO library_production_quality_goal_named_consents VALUES(?,?,?)",
    );
    assert.throws(
      () => ins.run(goal, "mixed-personal-list", "b".repeat(64)),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => ins.run(goal, "radarr-collection", "invalid"),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => ins.run(missing, "radarr-collection", "b".repeat(64)),
      /FOREIGN KEY constraint failed/,
    );
    assert.equal(ins.run(goal, "radarr-collection", "b".repeat(64)).changes, 1);
    db.prepare(
      "DELETE FROM library_production_quality_goal_consents WHERE goal_id=?",
    ).run(goal);
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_named_consents",
        )
        .get().n,
      0,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("aggregate production goal schedule migration preserves named consent without enrolling existing aggregate goals", async () => {
  const sandbox = await mkdtemp(
      join(tmpdir(), "arrpilot-production-aggregate-goal-migration-"),
    ),
    file = join(sandbox, "fixture.db"),
    root = new URL("../prisma/migrations/", import.meta.url),
    name = "20270102212000_production_quality_goal_aggregate_schedule";
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL");
    for (const n of readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory())
      .map((x) => x.name)
      .sort()
      .filter((n) => n < name))
      db.exec(readFileSync(new URL(n + "/migration.sql", root), "utf8"));
    const goal = "00000000-0000-4000-8000-000000000001",
      missing = "00000000-0000-4000-8000-000000000002";
    db.exec(
      "INSERT INTO user_accounts VALUES('fixture-owner','owner@fixture.invalid',1,'administrator',CURRENT_TIMESTAMP)",
    );
    db.prepare(
      "INSERT INTO library_quality_goals VALUES(?,'fixture-owner','declared-file',NULL,'active',1,1,1)",
    ).run(goal);
    db.prepare(
      "INSERT INTO library_quality_goal_schedules VALUES(?,1,1,1,'enabled','configured',86400001,NULL,NULL)",
    ).run(goal);
    db.prepare(
      "INSERT INTO library_production_quality_goal_consents VALUES(?,1,1,1,'factor',1,?)",
    ).run(goal, "a".repeat(32));
    db.prepare(
      "INSERT INTO library_production_quality_goal_named_consents VALUES(?,?,?)",
    ).run(goal, "sonarr-series", "c".repeat(64));
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
    assert.deepEqual(
      {
        ...db
          .prepare(
            "SELECT reference_kind,selection_digest FROM library_production_quality_goal_named_consents WHERE goal_id=?",
          )
          .get(goal),
      },
      { reference_kind: "sonarr-series", selection_digest: "c".repeat(64) },
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_aggregate_consents",
        )
        .get().n,
      0,
    );
    const ins = db.prepare(
      "INSERT INTO library_production_quality_goal_aggregate_consents VALUES(?,?,?)",
    );
    assert.throws(
      () => ins.run(goal, "mixed-personal-list", "b".repeat(64)),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => ins.run(goal, "sonarr-instance", "invalid"),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => ins.run(missing, "sonarr-instance", "b".repeat(64)),
      /FOREIGN KEY constraint failed/,
    );
    assert.equal(ins.run(goal, "sonarr-instance", "b".repeat(64)).changes, 1);
    db.prepare(
      "DELETE FROM library_production_quality_goal_consents WHERE goal_id=?",
    ).run(goal);
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_aggregate_consents",
        )
        .get().n,
      0,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});
