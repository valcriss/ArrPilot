import { lstat, open, realpath } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  createSealedRecoveryArchive,
  preflightSealedRecoveryArchive,
} from "./local-recovery-sealed.mjs";
import {
  formatRecoveryArchiveName,
  parseRecoveryArchiveName,
  resolveRecoveryCollection,
} from "./local-recovery-collection.mjs";

const maxAttempts = 3;
const maxJournalDays = 32;

export function dailyBackupWindow(now, timeZone) {
  if (!Number.isSafeInteger(now)) throw new RangeError("Invalid fixture time");
  if (typeof timeZone !== "string" || timeZone.length === 0)
    throw new RangeError("Explicit fixture time zone required");
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    calendar: "iso8601",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const fields = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  const day = [fields.year, fields.month, fields.day].join("-");
  if (!/^[2-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/u.test(day))
    throw new RangeError("Invalid fixture time");
  return { day, due: Number(fields.hour) >= 3 };
}

const present = (file) =>
  lstat(file).then(
    () => true,
    (error) => {
      if (error.code === "ENOENT") return false;
      throw error;
    },
  );

async function immediate(db, work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = await work();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** Explicit single tick for disposable offline fixtures. No timers. Use a
 * dedicated, private archive folder and journal; do not share with manuals.
 * A committed intent reserves one exact name. Work runs under a separate
 * SQLite transaction so a process exit releases the runner without losing
 * the intent; a later tick verifies the existing archive before adoption. */
export async function rehearseDailyBackup({
  now,
  timeZone,
  journal,
  database,
  archives,
  scratch,
  loadArchiveKey,
  loadVault,
  afterPublish = () => {},
}) {
  const { day, due } = dailyBackupWindow(now, timeZone);
  if (!due) return { status: "not-due", day };
  const { root } = await resolveRecoveryCollection(archives);
  if (
    journal !== resolve(journal) ||
    database !== resolve(database) ||
    dirname(journal) === dirname(database) ||
    root === dirname(database) ||
    root === dirname(journal) ||
    (await realpath(database)) !== database ||
    (await realpath(dirname(journal))) !== dirname(journal)
  )
    return { status: "blocked", day };
  // Different container mount paths can still point at the same volume.
  const directories = await Promise.all(
    [root, dirname(database), dirname(journal)].map((path) =>
      lstat(path, { bigint: true }),
    ),
  );
  if (
    new Set(directories.map(({ dev, ino }) => `${dev}:${ino}`)).size !==
    directories.length
  )
    return { status: "blocked", day };
  const handle = await open(journal, "wx", 0o600).catch((error) => {
    if (error.code === "EEXIST") return null;
    throw error;
  });
  await handle?.close();
  const state = await lstat(journal);
  if (!state.isFile() || state.nlink !== 1 || (state.mode & 0o077) !== 0)
    return { status: "blocked", day };
  const db = new DatabaseSync(journal, { allowExtension: false, timeout: 0 });
  try {
    const row = () =>
      db
        .prepare(
          "SELECT archive, attempts, stage FROM daily_backup WHERE day = ?",
        )
        .get(day);
    const intent = await immediate(db, async () => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS fixture_zone (id INTEGER PRIMARY KEY, zone TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS daily_backup (
          day TEXT PRIMARY KEY, archive TEXT NOT NULL UNIQUE,
          attempts INTEGER NOT NULL, stage TEXT NOT NULL
        )
      `);
      db.prepare("INSERT OR IGNORE INTO fixture_zone VALUES (1, ?)").run(
        timeZone,
      );
      if (
        db.prepare("SELECT zone FROM fixture_zone WHERE id = 1").get().zone !==
        timeZone
      )
        return "blocked";
      const newest = db
        .prepare("SELECT MAX(day) AS day FROM daily_backup")
        .get().day;
      if (newest && newest > day) return "past-day";
      if (row()) return "allowed";
      const archive = formatRecoveryArchiveName(now) + ".enc";
      if (await present(join(root, archive))) return "archive-conflict";
      db.prepare("INSERT INTO daily_backup VALUES (?, ?, 0, 'pending')").run(
        day,
        archive,
      );
      db.prepare(
        "DELETE FROM daily_backup WHERE day IN (SELECT day FROM daily_backup ORDER BY day DESC LIMIT -1 OFFSET ?)",
      ).run(maxJournalDays);
      return "allowed";
    });
    if (intent !== "allowed") return { status: intent, day };

    return await immediate(db, async () => {
      const current = row();
      if (!current) return { status: "past-day", day };
      if (
        db.prepare("SELECT MAX(day) AS day FROM daily_backup").get().day !== day
      )
        return { status: "past-day", day };
      if (current.stage === "verified")
        return { status: "already-verified", day };
      if (current.attempts >= maxAttempts)
        return { status: "retry-exhausted", day };
      const { archive } = current;
      // The persisted name encodes the UTC start of the first attempt.
      const at = parseRecoveryArchiveName(archive.slice(0, -4));
      if (at === null) return { status: "blocked", day };
      try {
        if (!(await present(join(root, archive)))) {
          const created = await createSealedRecoveryArchive(
            database,
            root,
            scratch,
            at,
            loadArchiveKey,
          );
          if (created !== archive)
            throw new Error("Unexpected fixture archive");
          await afterPublish();
        }
        await preflightSealedRecoveryArchive(
          root,
          archive,
          scratch,
          loadArchiveKey,
          loadVault,
        );
      } catch (error) {
        if (error?.code === "DATABASE_MAINTENANCE_LOCKED")
          return { status: "busy", day };
        db.prepare(
          "UPDATE daily_backup SET attempts = attempts + 1, stage = 'failed' WHERE day = ?",
        ).run(day);
        return { status: "failed", day };
      }
      db.prepare(
        "UPDATE daily_backup SET attempts = attempts + 1, stage = 'verified' WHERE day = ?",
      ).run(day);
      return { status: "verified", day };
    });
  } catch (error) {
    if (typeof error?.errcode === "number" && (error.errcode & 255) === 5)
      return { status: "busy", day };
    throw error;
  } finally {
    db.close();
  }
}
