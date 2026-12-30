import { lstat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";

function settingsError(code) {
  return Object.assign(new Error(code), { code });
}

export function validateInitialInstallationSettings(settings = {}) {
  const locale = settings.locale ?? "en";
  const timeZone = settings.timeZone ?? "UTC";
  if (
    !["fr", "en"].includes(locale) ||
    typeof timeZone !== "string" ||
    !/^[A-Za-z][A-Za-z0-9_+/-]{0,127}$/u.test(timeZone)
  )
    throw settingsError("DATABASE_INSTALLATION_SETTINGS_INVALID");
  try {
    new Intl.DateTimeFormat("en", { timeZone });
  } catch {
    throw settingsError("DATABASE_INSTALLATION_SETTINGS_INVALID");
  }
  return { locale, timeZone };
}

export function readInitialInstallationSettings(env = {}) {
  return validateInitialInstallationSettings({
    locale: env.ARRPILOT_DEFAULT_LANGUAGE,
    timeZone: env.TZ,
  });
}

/** Explicit offline operation, on a verified existing database only. Never
 * overwrites preferences or touches account/session/credential material. */
export async function initializeMissingInstallationSettings(file, settings) {
  const { locale, timeZone } = validateInitialInstallationSettings(settings);
  if (typeof file !== "string" || !isAbsolute(file))
    throw settingsError("DATABASE_INSTALLATION_SETTINGS_PATH_INVALID");
  return withDatabaseMaintenance(file, async (canonical) => {
    const entry = await lstat(canonical);
    if (!entry.isFile() || entry.nlink !== 1 || canonical !== file)
      throw settingsError("DATABASE_INSTALLATION_SETTINGS_PATH_INVALID");
    assertDatabaseSchema(canonical);
    const uri = pathToFileURL(canonical);
    uri.searchParams.set("mode", "rw");
    const db = new DatabaseSync(uri.href, {
      timeout: 0,
      allowExtension: false,
    });
    try {
      if (db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal")
        throw settingsError("DATABASE_INSTALLATION_SETTINGS_WAL_REQUIRED");
      db.exec("BEGIN IMMEDIATE");
      try {
        const existing = db
          .prepare("SELECT 1 AS present FROM installation_settings WHERE id=1")
          .get();
        if (existing?.present === 1) {
          db.exec("COMMIT");
          return "settings-already-present";
        }
        db.prepare(
          "INSERT INTO installation_settings (id, locale, timeZone) VALUES (1, ?, ?)",
        ).run(locale, timeZone);
        db.exec("COMMIT");
        return "settings-created";
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    } finally {
      db.close();
    }
  });
}
