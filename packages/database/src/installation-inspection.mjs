import { lstat } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";

const unchecked = Object.freeze({
  administrator: "unchecked",
  secondFactor: "unchecked",
});

async function classifyFile(file) {
  try {
    const info = await lstat(file);
    return info.isFile() && info.nlink === 1 ? "present" : "unsupported-file";
  } catch (error) {
    return error?.code === "ENOENT" ? "missing" : "unavailable";
  }
}

function readInstallationFlags(db) {
  if (db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal") {
    return { database: "wal-required", ...unchecked };
  }
  // Select only existence flags, not account IDs, hash, tokens or seed.
  const flags = db
    .prepare(
      `
        WITH admins AS (
          SELECT a.is_active AS active,
                 c.user_id IS NOT NULL AS has_password,
                 t.user_id IS NOT NULL AS has_factor,
                 t.confirmed_at_ms IS NOT NULL AS confirmed
          FROM user_accounts a
          JOIN roles r ON r.key = a.role_key
          LEFT JOIN account_password_credentials c ON c.user_id = a.id
          LEFT JOIN totp_factors t ON t.user_id = a.id
          WHERE r.key = 'administrator' AND r.is_builtin = 1
        )
        SELECT EXISTS(SELECT 1 FROM admins) AS admin_exists,
               EXISTS(SELECT 1 FROM admins WHERE active) AS active_admin,
               EXISTS(SELECT 1 FROM admins WHERE active AND has_password) AS has_password,
               EXISTS(SELECT 1 FROM admins WHERE active AND has_password AND has_factor) AS factor_exists,
               EXISTS(SELECT 1 FROM admins WHERE active AND has_password AND confirmed) AS factor_confirmed
  `,
    )
    .get();
  const administrator = !flags.admin_exists
    ? "missing"
    : !flags.active_admin
      ? "inactive"
      : !flags.has_password
        ? "password-required"
        : "configured";
  return {
    database: "verified",
    administrator,
    secondFactor:
      administrator !== "configured"
        ? "unchecked"
        : flags.factor_confirmed
          ? "confirmed"
          : flags.factor_exists
            ? "pending"
            : "missing",
  };
}

/** Startup admission only, redacted flags under the verified lease. No
 * unauthenticated HTTP or account data surface. */
export function readInstallationAdmissionUnderLease(canonical) {
  const db = new DatabaseSync(canonical, {
    readOnly: true,
    allowExtension: false,
  });
  try {
    db.exec("PRAGMA query_only = ON; BEGIN");
    return readInstallationFlags(db);
  } finally {
    db.close();
  }
}

/** Only for the already-held, schema-verified startup lease. Authorization
 * and redacted flags are read in the very same SQLite snapshot. */
export function readAdministratorInstallationUnderLease(canonical, actorId) {
  const db = new DatabaseSync(canonical, {
    readOnly: true,
    allowExtension: false,
  });
  try {
    db.exec("PRAGMA query_only = ON; BEGIN");
    const allowed = db
      .prepare(
        `
      SELECT 1 FROM user_accounts a JOIN roles r ON r.key = a.role_key
      WHERE a.id = ? AND a.is_active = 1 AND r.key = 'administrator' AND r.is_builtin = 1
    `,
      )
      .get(actorId);
    if (!allowed) return { state: "forbidden" };
    return { state: "available", report: readInstallationFlags(db) };
  } finally {
    db.close();
  }
}

/** A local offline snapshot. It takes the existing cooperative lease and
 * never opens SQLite in write mode or selects credential material. */
export async function inspectLocalInstallation(file) {
  const presence = await classifyFile(file);
  if (presence !== "present") return { database: presence, ...unchecked };

  try {
    return await withDatabaseMaintenance(file, async (canonical) => {
      const current = await classifyFile(file);
      if (current !== "present") return { database: current, ...unchecked };
      try {
        assertDatabaseSchema(canonical);
      } catch {
        return { database: "schema-unverified", ...unchecked };
      }
      const db = new DatabaseSync(canonical, {
        readOnly: true,
        allowExtension: false,
      });
      try {
        db.exec("PRAGMA query_only = ON; BEGIN");
        return readInstallationFlags(db);
      } finally {
        db.close();
      }
    });
  } catch (error) {
    return {
      database:
        error?.code === "DATABASE_MAINTENANCE_LOCKED" ? "busy" : "unavailable",
      ...unchecked,
    };
  }
}
