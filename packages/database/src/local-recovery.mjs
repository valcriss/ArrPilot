import { lstat, open, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";
import { publishVerifiedCopy } from "./snapshots.mjs";
import { enableDatabaseWal } from "./wal-maintenance.mjs";
import { resetRestoredAccess } from "./local-recovery-impact.mjs";

const companions = ["-wal", "-shm", "-journal"];

function recoveryError(code) {
  return Object.assign(new Error(code), { code });
}

async function entry(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function privatePath(value) {
  if (typeof value !== "string" || !isAbsolute(value) || value.includes("\0"))
    throw recoveryError("RECOVERY_UNSAFE_PATH");
  const path = resolve(value);
  return join(await realpath(dirname(path)), basename(path));
}

async function requireSource(source) {
  const stat = await entry(source);
  if (!stat?.isFile() || stat.nlink !== 1)
    throw recoveryError("RECOVERY_SOURCE_UNAVAILABLE");
}

async function requireStandalone(file) {
  for (const suffix of companions) {
    if (await entry(file + suffix))
      throw recoveryError("RECOVERY_COMPANION_PRESENT");
  }
}

async function requireFreshTarget(file) {
  if (await entry(file)) throw recoveryError("RECOVERY_TARGET_EXISTS");
  await requireStandalone(file);
}

async function withOfflinePaths(from, to, operation) {
  const [source, target] = await Promise.all([
    privatePath(from),
    privatePath(to),
  ]);
  if (source === target) throw recoveryError("RECOVERY_TARGET_EXISTS");
  await requireSource(source);
  await requireFreshTarget(target);
  return withDatabaseMaintenance(source, (lockedSource) =>
    withDatabaseMaintenance(target, async (lockedTarget) => {
      if (lockedSource !== source || lockedTarget !== target)
        throw recoveryError("RECOVERY_UNSAFE_PATH");
      await requireSource(source);
      await requireFreshTarget(target);
      try {
        return await operation(source, target);
      } catch (error) {
        if (error?.code === "EEXIST")
          throw recoveryError("RECOVERY_TARGET_EXISTS");
        throw error;
      }
    }),
  );
}

async function flushStandalone(file) {
  await requireStandalone(file);
  const handle = await open(file, "r+");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

function requireNoRestoredAccess(file) {
  const db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
  try {
    const { present } = db
      .prepare(
        `
      SELECT
        EXISTS(SELECT 1 FROM web_sessions)
        OR EXISTS(SELECT 1 FROM arr_instance_grants)
        OR EXISTS(SELECT 1 FROM arr_instances WHERE is_enabled <> 0)
        OR EXISTS(SELECT 1 FROM monitoring_rule_intents WHERE status = 'scheduled')
        OR EXISTS(SELECT 1 FROM totp_factors WHERE confirmed_at_ms IS NULL)
        OR EXISTS(SELECT 1 FROM bootstrap_state WHERE token_digest IS NOT NULL)
        AS present
    `,
      )
      .get();
    if (present !== 0) throw recoveryError("RECOVERY_ACCESS_REMAINS");
    for (const name of [
      "oauth_production_read_sources",
      "oauth_production_read_grants",
      "oauth_read_consent_sources",
      "oauth_read_consents",
      "oauth_provider_state",
      "oauth_provider_revocations",
      "oauth_provider_binding",
      "offline_account_invitations",
      "password_reset_links",
      "account_passkey_credentials",
      "account_passkey_handles",
      "account_recovery_codes",
    ]) {
      if (
        db
          .prepare("SELECT 1 FROM sqlite_schema WHERE name=? AND type='table'")
          .get(name) &&
        db.prepare("SELECT 1 FROM " + name + " LIMIT 1").get()
      )
        throw recoveryError("RECOVERY_ACCESS_REMAINS");
    }

    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='library_quality_goal_schedules' AND type='table'",
        )
        .get() &&
      db
        .prepare(
          "SELECT 1 FROM library_quality_goal_schedules WHERE status='enabled' OR claim_id IS NOT NULL LIMIT 1",
        )
        .get()
    )
      throw recoveryError("RECOVERY_ACCESS_REMAINS");
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_monitoring_automation_rules' AND type='table'",
        )
        .get() &&
      db
        .prepare(
          "SELECT 1 FROM arr_monitoring_automation_rules WHERE status='scheduled' LIMIT 1",
        )
        .get()
    )
      throw recoveryError("RECOVERY_ACCESS_REMAINS");
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_monitoring_automation_runs' AND type='table'",
        )
        .get() &&
      db
        .prepare(
          "SELECT 1 FROM arr_monitoring_automation_runs WHERE state='claimed' LIMIT 1",
        )
        .get()
    )
      throw recoveryError("RECOVERY_ACCESS_REMAINS");
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_instance_connections' AND type='table'",
        )
        .get() &&
      db.prepare("SELECT 1 FROM arr_instance_connections LIMIT 1").get()
    )
      throw recoveryError("RECOVERY_ACCESS_REMAINS");
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_command_ledger_state' AND type='table'",
        )
        .get()
    ) {
      const gate = db
        .prepare(
          "SELECT write_hold,hold_reason FROM arr_command_ledger_state WHERE id=1",
        )
        .get();
      const active = db
        .prepare(
          "SELECT 1 FROM arr_command_intents WHERE state IN ('reserved','dispatching') LIMIT 1",
        )
        .get();
      if (gate?.write_hold !== 1 || gate.hold_reason !== "restored" || active)
        throw recoveryError("RECOVERY_ACCESS_REMAINS");
    }
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_movie_addition_intents' AND type='table'",
        )
        .get() &&
      (db
        .prepare(
          "SELECT 1 FROM arr_movie_addition_intents WHERE state IN ('reserved','dispatching') LIMIT 1",
        )
        .get() ||
        db.prepare("SELECT 1 FROM arr_movie_addition_grants LIMIT 1").get())
    )
      throw recoveryError("RECOVERY_ACCESS_REMAINS");
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_series_addition_intents' AND type='table'",
        )
        .get() &&
      (db
        .prepare(
          "SELECT 1 FROM arr_series_addition_intents WHERE state IN ('reserved','dispatching') LIMIT 1",
        )
        .get() ||
        db.prepare("SELECT 1 FROM arr_series_addition_grants LIMIT 1").get())
    )
      throw recoveryError("RECOVERY_ACCESS_REMAINS");
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_episode_monitoring_intents' AND type='table'",
        )
        .get() &&
      (db
        .prepare(
          "SELECT 1 FROM arr_episode_monitoring_intents WHERE state IN ('reserved','dispatching','reported') LIMIT 1",
        )
        .get() ||
        db.prepare("SELECT 1 FROM arr_episode_monitoring_grants LIMIT 1").get())
    )
      throw recoveryError("RECOVERY_ACCESS_REMAINS");
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_movie_monitoring_intents' AND type='table'",
        )
        .get() &&
      (db
        .prepare(
          "SELECT 1 FROM arr_movie_monitoring_intents WHERE state IN ('reserved','dispatching','reported') LIMIT 1",
        )
        .get() ||
        db.prepare("SELECT 1 FROM arr_movie_monitoring_grants LIMIT 1").get())
    )
      throw recoveryError("RECOVERY_ACCESS_REMAINS");
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_series_policy_intents' AND type='table'",
        )
        .get() &&
      (db
        .prepare(
          "SELECT 1 FROM arr_series_policy_intents WHERE state IN ('reserved','dispatching','reported') LIMIT 1",
        )
        .get() ||
        db.prepare("SELECT 1 FROM arr_series_policy_grants LIMIT 1").get())
    )
      throw recoveryError("RECOVERY_ACCESS_REMAINS");
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_season_policy_intents' AND type='table'",
        )
        .get() &&
      (db
        .prepare(
          "SELECT 1 FROM arr_season_policy_intents WHERE state IN ('reserved','dispatching','reported') LIMIT 1",
        )
        .get() ||
        db.prepare("SELECT 1 FROM arr_season_policy_grants LIMIT 1").get())
    )
      throw recoveryError("RECOVERY_ACCESS_REMAINS");
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_notification_delivery_routes' AND type='table'",
        )
        .get() &&
      (db
        .prepare(
          "SELECT 1 FROM arr_notification_delivery_routes WHERE enabled=1 LIMIT 1",
        )
        .get() ||
        db
          .prepare(
            "SELECT 1 FROM arr_notification_deliveries WHERE state IN ('pending','reserved','dispatching') LIMIT 1",
          )
          .get())
    )
      throw recoveryError("RECOVERY_ACCESS_REMAINS");
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_calendar_notification_preferences' AND type='table'",
        )
        .get() &&
      (db
        .prepare(
          "SELECT 1 FROM arr_calendar_notification_preferences WHERE channel<>'internal' AND mode<>'none' LIMIT 1",
        )
        .get() ||
        db
          .prepare(
            "SELECT 1 FROM arr_calendar_scan_state WHERE status='claimed' LIMIT 1",
          )
          .get())
    )
      throw recoveryError("RECOVERY_ACCESS_REMAINS");
  } finally {
    db.close();
  }
}

function makePortableCopy(file) {
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    if (
      db.prepare("PRAGMA journal_mode = DELETE").get()?.journal_mode !==
      "delete"
    )
      throw recoveryError("RECOVERY_ARCHIVE_UNAVAILABLE");
  } finally {
    db.close();
  }
}

/** Manual offline snapshot into a new private standalone SQLite file. */
export function backupLocalInstallation(database, snapshot) {
  return withOfflinePaths(database, snapshot, async (source, target) => {
    assertDatabaseSchema(source);
    await publishVerifiedCopy(source, target, async (staged) => {
      assertDatabaseSchema(staged);
      makePortableCopy(staged);
      await flushStandalone(staged);
    });
  });
}

/** Internal online snapshot; only the startup lease holder may invoke this
 * via its dedicated backup lane. SQLite backup() observes a consistent
 * database including WAL commits; it does not copy an open file or replace
 * the source, and the target remains a new private standalone snapshot. */
export async function backupLocalInstallationUnderLease(database, snapshot) {
  const [source, target] = await Promise.all([
    privatePath(database),
    privatePath(snapshot),
  ]);
  if (source !== database || source === target || target !== snapshot)
    throw recoveryError("RECOVERY_UNSAFE_PATH");
  await requireSource(source);
  return withDatabaseMaintenance(target, async (lockedTarget) => {
    if (lockedTarget !== target) throw recoveryError("RECOVERY_UNSAFE_PATH");
    await requireFreshTarget(target);
    // Verify the *snapshot*, not a potentially concurrent version of rows
    // read independently from the live database. Startup verified the schema.
    await publishVerifiedCopy(source, target, async (staged) => {
      assertDatabaseSchema(staged);
      makePortableCopy(staged);
      await flushStandalone(staged);
    });
  });
}

/** Restore only into a new file, using an archive made by this installation. */
export function restoreLocalInstallation(snapshot, newDatabase, { now } = {}) {
  return withOfflinePaths(snapshot, newDatabase, async (source, target) => {
    await requireStandalone(source);
    assertDatabaseSchema(source);
    await publishVerifiedCopy(source, target, async (staged) => {
      resetRestoredAccess(staged, now);
      assertDatabaseSchema(staged);
      requireNoRestoredAccess(staged);
      await enableDatabaseWal(staged);
      await flushStandalone(staged);
    });
  });
}
